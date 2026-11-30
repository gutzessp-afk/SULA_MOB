/**
 * cancelar-proyecto.ts
 * ────────────────────
 * Baja REVERSIBLE de un pedido (estado 'cancelado' en proyectos.estado_id) y su reactivación.
 * No borra nada: partidas, avances, explosión y notificaciones se quedan.
 *   · El estado que tenía se guarda en el Historial (activity_log, pedido_cancelado → detalle.estado_anterior)
 *     y la reactivación lo regresa; si no hay registro, queda 'en_proceso'.
 * Solo servidor; el rol lo revisa cada ruta. Devuelven avisos cuando el cambio sí se guardó pero el
 * Historial o la campana fallaron (se dice, no se oculta).
 *
 * RUTA: src/lib/cancelar-proyecto.ts
 */

import type { Supabase } from '@/lib/explosion-servidor'
import { relacion } from '@/lib/resumen-produccion'
import { avisarRol } from '@/lib/notificar-erp'
import { registrarActividad } from '@/lib/registrar-actividad'
import type { Sesion } from '@/lib/sesion'

type Resultado = { ok: true; codigo: string; avisos: string[] } | { ok: false; error: string; status: number }

interface Fila {
  id: string
  codigo: string | null
  nombre: string
  progreso: number | null
  estado_id: string | null
  estados: { nombre: string } | { nombre: string }[] | null
}

const ETIQUETA_ROL: Record<string, string> = { admin: 'Administrador', madera: 'Madera' }
const nombreCorto = (s: Sesion) => (s.nombre || s.correo || 'Usuario').trim().split(/\s+/)[0]

/** El pedido y el id del estado 'cancelado' (o del nombre pedido) */
async function leer(sb: Supabase, id: string, estado: string): Promise<{ fila: Fila; estadoId: string } | { error: string; status: number }> {
  const [p, e] = await Promise.all([
    sb.from('proyectos').select('id, codigo, nombre, progreso, estado_id, estados:estado_id ( nombre )').eq('id', id).maybeSingle(),
    sb.from('estados').select('id').eq('nombre', estado).maybeSingle(),
  ])
  if (p.error || e.error) {
    console.error('[cancelar-proyecto]', p.error?.message ?? e.error?.message)
    return { error: 'No se pudo leer el pedido.', status: 500 }
  }
  if (!p.data) return { error: 'No se encontró el pedido.', status: 404 }
  if (!e.data) return { error: `No existe el estado "${estado}" en el sistema.`, status: 500 }
  return { fila: p.data as unknown as Fila, estadoId: String(e.data.id) }
}

/** Cambia el estado solo si sigue siendo el que se leyó (si otro lo cambió antes, no lo pisa) */
async function guardarEstado(sb: Supabase, fila: Fila, nuevo: string | null): Promise<{ error: string; status: number } | null> {
  let q = sb.from('proyectos').update({ estado_id: nuevo }).eq('id', fila.id)
  q = fila.estado_id ? q.eq('estado_id', fila.estado_id) : q.is('estado_id', null)
  const { data, error } = await q.select('id')
  if (error) {
    console.error('[cancelar-proyecto]', error.message)
    return { error: 'No se pudo guardar el cambio.', status: 500 }
  }
  return data?.length ? null : { error: 'El pedido cambió mientras tanto. Vuelve a intentarlo.', status: 409 }
}

export async function cancelarProyecto(sb: Supabase, id: string, sesion: Sesion): Promise<Resultado> {
  const r = await leer(sb, id, 'cancelado')
  if ('error' in r) return { ok: false, ...r }
  const { fila, estadoId } = r
  const codigo = fila.codigo || fila.nombre
  if (fila.estado_id === estadoId) return { ok: false, error: `${codigo} ya estaba dado de baja.`, status: 409 }
  if ((Number(fila.progreso) || 0) >= 100) return { ok: false, error: `${codigo} ya está terminado: no se puede dar de baja.`, status: 409 }

  const fallo = await guardarEstado(sb, fila, estadoId)
  if (fallo) return { ok: false, ...fallo }

  const avisos: string[] = []
  const errorHistorial = await registrarActividad({
    tipo: 'pedido_cancelado', usuarioId: sesion.id, usuarioNombre: sesion.nombre || sesion.correo || 'Usuario',
    referenciaId: fila.id, referenciaTipo: 'proyecto',
    detalle: { codigo, nombre: fila.nombre, rol: sesion.rol, estado_anterior_id: fila.estado_id, estado_anterior: relacion(fila.estados)?.nombre ?? null },
  })
  if (errorHistorial) avisos.push('No se pudo anotar en el Historial.')
  const aviso = await avisarRol(sb, 'admin', {
    mensaje: `${nombreCorto(sesion)} (${ETIQUETA_ROL[sesion.rol] ?? sesion.rol}) dio de baja ${codigo}`,
    tipo: 'pedido_cancelado', proyectoId: fila.id, remitenteId: sesion.id, url: '/admin/proyectos',
  })
  if (aviso.error) {
    console.error('[cancelar-proyecto] aviso:', aviso.error)
    avisos.push('No se pudo avisar a los administradores.')
  }
  return { ok: true, codigo, avisos }
}

export async function reactivarProyecto(sb: Supabase, id: string, sesion: Sesion): Promise<Resultado> {
  const r = await leer(sb, id, 'en_proceso')
  if ('error' in r) return { ok: false, ...r }
  const { fila } = r
  const codigo = fila.codigo || fila.nombre
  if (relacion(fila.estados)?.nombre !== 'cancelado') return { ok: false, error: `${codigo} no está dado de baja.`, status: 409 }

  // El estado que tenía al cancelarse (null = no tenía); sin registro en el Historial, en_proceso
  const { data: bajas, error } = await sb.from('activity_log').select('detalle')
    .eq('tipo', 'pedido_cancelado').eq('referencia_id', fila.id).order('created_at', { ascending: false }).limit(1)
  if (error) {
    console.error('[cancelar-proyecto]', error.message)
    return { ok: false, error: 'No se pudo leer el estado anterior del pedido.', status: 500 }
  }
  const detalle = bajas?.[0]?.detalle as { estado_anterior_id?: string | null } | undefined
  const anterior = detalle && 'estado_anterior_id' in detalle ? detalle.estado_anterior_id ?? null : r.estadoId

  const fallo = await guardarEstado(sb, fila, anterior)
  if (fallo) return { ok: false, ...fallo }
  const errorHistorial = await registrarActividad({
    tipo: 'pedido_reactivado', usuarioId: sesion.id, usuarioNombre: sesion.nombre || sesion.correo || 'Usuario',
    referenciaId: fila.id, referenciaTipo: 'proyecto', detalle: { codigo, nombre: fila.nombre },
  })
  return { ok: true, codigo, avisos: errorHistorial ? ['No se pudo anotar en el Historial.'] : [] }
}
