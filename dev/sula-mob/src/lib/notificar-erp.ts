/**
 * notificar-erp.ts
 * ────────────────
 * Avisos de la explosión entre perfiles (campana de /erp, src/components/erp/CampanaErp.tsx):
 *   · Finanzas pone una partida en PARCIALMENTE PAGADO / PAGADO → avisa a almacén
 *   · Almacén pone PARCIALMENTE RECIBIDO / RECIBIDO             → avisa a compras y finanzas
 *   · Un material queda DETENIDO POR CALIDAD (bom_calidad)       → avisa a compras y finanzas
 *   · Posible retraso por material sin pedir (retraso_material)  → avisa a finanzas y compras (cron diario)
 *   · Un pedido se da de baja (pedido_cancelado)               → avisa a los admin (src/lib/cancelar-proyecto.ts)
 * avisarRol() inserta una fila en `notificaciones` para cada usuario ACTIVO con ese rol y, después de
 * responder, manda push a los que tengan suscripción. Solo servidor.
 *
 * No lanza errores: devuelve { avisados, error } para que quien llama decida qué mostrar
 * (el cambio de estado ya quedó guardado; si el aviso falla se dice, no se oculta).
 *
 * Sin repetidos: si a un usuario ya le llegó el MISMO aviso (tipo, pedido y texto) en los últimos
 * 10 minutos, no se le vuelve a mandar. Pasa al regresar un estado y volver a ponerlo
 * (PAGADO → PENDIENTE → PAGADO) o cuando dos pantallas guardan el mismo cambio a la vez.
 *
 * RUTA: src/lib/notificar-erp.ts
 */

import { after } from 'next/server'
import { enviarPushUsuarios } from '@/lib/push'
import type { Supabase } from '@/lib/explosion-servidor'

export type RolAviso = 'almacen' | 'finanzas' | 'compras' | 'admin'

interface RoleData { nombre: string }

const VENTANA_REPETIDO_MS = 10 * 60_000

/** Ids de los usuarios activos con alguno de esos roles */
async function usuariosConRol(supabase: Supabase, roles: RolAviso[]): Promise<string[]> {
  const { data, error } = await supabase.from('usuarios').select('id, activo, roles ( nombre )')
  if (error) throw new Error(error.message)
  return (data ?? [])
    .filter(u => {
      const rel = u.roles as unknown as RoleData | RoleData[] | null
      const nombre = (Array.isArray(rel) ? rel[0]?.nombre : rel?.nombre)?.toLowerCase()
      return u.activo !== false && !!nombre && (roles as string[]).includes(nombre)
    })
    .map(u => String(u.id))
}

/**
 * Inserta el aviso para todos los usuarios activos de esos roles (+ push).
 * remitenteId solo se guarda si es un usuario de la tabla usuarios (las cuentas admin de Supabase Auth
 * pueden no tener fila).
 */
export async function avisarRol(
  supabase: Supabase,
  roles: RolAviso | RolAviso[],
  aviso: { mensaje: string; tipo: 'bom_pago' | 'bom_almacen' | 'bom_calidad' | 'retraso_material' | 'pedido_cancelado'; proyectoId: string | null; remitenteId: string | null; url: string },
): Promise<{ avisados: number; error?: string; repetido?: boolean }> {
  try {
    const lista = Array.isArray(roles) ? roles : [roles]
    const mensaje = aviso.mensaje.slice(0, 1000)
    const todos = (await usuariosConRol(supabase, lista)).filter(id => id !== aviso.remitenteId)
    if (!todos.length) return { avisados: 0 }

    // Quién ya recibió este mismo aviso hace poco (si la consulta falla, se avisa a todos: mejor repetido que perdido)
    let consulta = supabase
      .from('notificaciones')
      .select('destinatario_id')
      .eq('tipo', aviso.tipo)
      .eq('mensaje', mensaje)
      .gte('created_at', new Date(Date.now() - VENTANA_REPETIDO_MS).toISOString())
      .in('destinatario_id', todos)
    consulta = aviso.proyectoId ? consulta.eq('proyecto_id', aviso.proyectoId) : consulta.is('proyecto_id', null)
    const { data: recientes, error: errRecientes } = await consulta
    if (errRecientes) console.error('[avisarRol] no se pudo revisar avisos repetidos:', errRecientes.message)
    const yaAvisados = new Set((recientes ?? []).map(r => String(r.destinatario_id)))
    const destinatarios = todos.filter(id => !yaAvisados.has(id))
    if (!destinatarios.length) return { avisados: 0, repetido: true }

    let remitente: string | null = null
    if (aviso.remitenteId) {
      const { data } = await supabase.from('usuarios').select('id').eq('id', aviso.remitenteId).maybeSingle()
      remitente = data?.id ?? null
    }

    const { data: insertadas, error } = await supabase
      .from('notificaciones')
      .insert(destinatarios.map(id => ({
        remitente_id: remitente,
        destinatario_id: id,
        proyecto_id: aviso.proyectoId,
        tipo: aviso.tipo,
        mensaje,
        leida: false,
      })))
      .select('id')
    if (error) return { avisados: 0, error: error.message }
    if (!insertadas?.length) return { avisados: 0, error: 'la base de datos no guardó el aviso' }

    // Push después de responder: si falla, solo queda en consola
    after(() => enviarPushUsuarios(destinatarios, {
      titulo: aviso.tipo === 'bom_pago' ? '💳 Pago de material' : aviso.tipo === 'retraso_material' ? '⚠️ Posible retraso por material' : aviso.tipo === 'bom_calidad' ? '🛑 Detenido por calidad' : aviso.tipo === 'pedido_cancelado' ? '🗑 Pedido dado de baja' : '📦 Material recibido',
      cuerpo: aviso.mensaje,
      url: aviso.url,
      etiqueta: `${aviso.tipo}-${aviso.proyectoId ?? 'sin-alta'}`,
    }))
    return { avisados: insertadas.length }
  } catch (e) {
    return { avisados: 0, error: e instanceof Error ? e.message : 'error desconocido' }
  }
}
