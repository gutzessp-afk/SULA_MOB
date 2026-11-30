/**
 * GET /api/proyectos/{id}/procesos → procesos del operador y explosión de UN pedido, ya calculados
 * (👁 "Ver" → "Procesos en vivo" y "Explosión de materiales"; se consulta cada 10 s).
 *
 * Solo LEE: avance por área, cronómetros y pausas del operador, avances, retrasos, incidencias y BOM.
 * Solo admin y madera (los demás, 403). Sin precios ni costos.
 *
 * RUTA: src/app/api/proyectos/[id]/procesos/route.ts
 */

import { NextResponse } from 'next/server'
import { puedeVerProduccion, supabaseServidor } from '@/lib/admin-api'
import { motivosSinResolver } from '@/lib/bom-motivos'
import { diasEntre, fechaEntrega, fechaHoy, estaCancelado } from '@/lib/entregas'
import { lineaConContenido, resumenEstados, resumenPedidos, type LineaRev } from '@/lib/explosion-revisiones'
import { calcularProcesos, type FilaAvanceArea, type FilaIncidencia, type FilaPausa, type FilaRegistro, type FilaRetraso, type FilaTrabajo, type ProcesosPedido } from '@/lib/procesos-pedido'
import type { TiemposExplosion } from '@/lib/bom-tiempo'

export const dynamic = 'force-dynamic'

export interface ExplosionPedido extends TiemposExplosion {
  id: string
  causas: string[]
  revision: { numero: number; estado: string; desdePlano: boolean } | null
  numeros: { materiales: number; pedidos: number; seCompran: number; pagados: number; recibidos: number; faltan: number; pagadoIncompleto: number } | null
}

export interface RespuestaProcesos {
  /** Hora del servidor al calcular */
  ahora: string
  progreso: number
  cancelado: boolean
  entrega: string | null
  diasAtraso: number | null
  procesos: ProcesosPedido
  explosion: ExplosionPedido | null
}

type Pagina = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>

/** Todas las páginas (Supabase entrega máximo 1000 filas por petición) */
async function todas<T>(pedir: (desde: number, hasta: number) => Pagina): Promise<T[]> {
  const filas: T[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await pedir(i, i + 999)
    if (error) throw new Error(error.message)
    filas.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) return filas
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await puedeVerProduccion())) return NextResponse.json({ error: 'Solo el administrador y el área de madera pueden ver los procesos.' }, { status: 403 })
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Pedido no válido.' }, { status: 400 })

  const sb = supabaseServidor()
  try {
    const { data: proyecto, error } = await sb.from('proyectos')
      .select('id, progreso, fecha_maxima, descripcion, fecha_real_fin, estados:estado_id ( nombre )').eq('id', id).maybeSingle()
    if (error) throw new Error(error.message)
    if (!proyecto) return NextResponse.json({ error: 'El pedido no existe.' }, { status: 404 })

    const [areas, productos, avance, trabajos, registros, retrasos, incidencias, explosion] = await Promise.all([
      todas<{ id: string; nombre: string }>((a, b) => sb.from('areas').select('id, nombre').eq('activo', true).order('orden', { ascending: true }).range(a, b)),
      todas<{ id: string; nombre: string }>((a, b) => sb.from('proyecto_productos').select('id, nombre').eq('proyecto_id', id).order('id').range(a, b)),
      todas<FilaAvanceArea>((a, b) => sb.from('producto_area_avance')
        .select('id, area_id, porcentaje, completado, piezas_completadas, piezas_totales, proyecto_productos!inner ( proyecto_id )')
        .eq('proyecto_productos.proyecto_id', id).order('id').range(a, b)),
      todas<FilaTrabajo>((a, b) => sb.from('trabajos_pieza')
        .select('id, area_id, operador_id, producto_id, pieza_id, inicio, fin, piezas_hechas, estado').eq('proyecto_id', id).order('id').range(a, b)),
      todas<FilaRegistro>((a, b) => sb.from('avances').select('id, area_id, operador_id, producto_id, piezas, created_at').eq('proyecto_id', id).order('id').range(a, b)),
      todas<FilaRetraso>((a, b) => sb.from('retrasos').select('id, area_id, operador_id, motivo, descripcion, created_at').eq('proyecto_id', id).order('id').range(a, b)),
      todas<FilaIncidencia>((a, b) => sb.from('incidencias').select('id, tipo, descripcion, resuelta, created_at').eq('proyecto_id', id).order('id').range(a, b)),
      leerExplosion(sb, id),
    ])

    // Pausas, nombres de operadores y de piezas, en bloques para no hacer una URL gigante
    const pausas: FilaPausa[] = []
    const ids = trabajos.map(t => t.id)
    for (let i = 0; i < ids.length; i += 100) {
      const bloque = ids.slice(i, i + 100)
      pausas.push(...await todas<FilaPausa>((a, b) => sb.from('pausas_pieza').select('id, trabajo_id, motivo, tipo, inicio, fin').in('trabajo_id', bloque).order('id').range(a, b)))
    }
    const idsOp = [...new Set([...trabajos, ...registros, ...retrasos].map(t => t.operador_id).filter((x): x is string => !!x))]
    const operadores: Record<string, string> = {}
    if (idsOp.length) {
      const { data, error: errOp } = await sb.from('usuarios').select('id, nombre, apellidos').in('id', idsOp)
      if (errOp) throw new Error(errOp.message)
      for (const u of data ?? []) operadores[u.id] = `${u.nombre ?? ''} ${u.apellidos ?? ''}`.trim() || 'Operador'
    }
    const nombres: Record<string, string> = Object.fromEntries(productos.map(p => [p.id, p.nombre]))
    const idsPieza = [...new Set(trabajos.map(t => t.pieza_id).filter((x): x is string => !!x))]
    for (let i = 0; i < idsPieza.length; i += 100) {
      const { data, error: errP } = await sb.from('piezas_proyecto').select('id, descripcion').in('id', idsPieza.slice(i, i + 100))
      if (errP) throw new Error(errP.message)
      for (const p of data ?? []) nombres[p.id] = p.descripcion
    }

    const ahora = Date.now()
    const progreso = Math.max(0, Math.min(100, Math.round(Number(proyecto.progreso) || 0)))
    const entrega = fechaEntrega(proyecto) || null
    const hoy = fechaHoy()
    const respuesta: RespuestaProcesos = {
      ahora: new Date(ahora).toISOString(),
      progreso,
      cancelado: estaCancelado(proyecto),
      entrega,
      diasAtraso: entrega && progreso < 100 && entrega < hoy ? diasEntre(entrega, hoy) : null,
      procesos: calcularProcesos({ progreso, fechaFin: proyecto.fecha_real_fin, areas, avance, trabajos, pausas, registros, retrasos, incidencias, operadores, productos: nombres }, ahora),
      explosion,
    }
    return NextResponse.json(respuesta, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[proyectos/procesos]', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'No se pudieron leer los procesos del pedido.' }, { status: 500 })
  }
}

async function leerExplosion(sb: ReturnType<typeof supabaseServidor>, proyectoId: string): Promise<ExplosionPedido | null> {
  const { data: e, error } = await sb.from('bom_explosiones')
    .select('id, estado, fecha_inicio, fecha_termino, duracion_seg, acumulado_seg, tramo_inicio, checklist').eq('proyecto_id', proyectoId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!e) return null
  const { data: rev, error: errRev } = await sb.from('bom_revisiones').select('id, numero, estado, fuente').eq('explosion_id', e.id).order('numero', { ascending: false }).limit(1).maybeSingle()
  if (errRev) throw new Error(errRev.message)

  let numeros: ExplosionPedido['numeros'] = null
  if (rev) {
    const lineas = (await todas<LineaRev>((a, b) => sb.from('bom_revision_lineas')
      .select('id, clave, descripcion, oc, almacen, se_compra, estado_pago, fecha_estado_pago, estado_almacen').eq('revision_id', rev.id).order('id').range(a, b))).filter(lineaConContenido)
    const p = resumenPedidos(lineas), s = resumenEstados(lineas)
    numeros = { materiales: lineas.length, pedidos: p.pedidos, seCompran: p.seCompran, pagados: s.pagadas, recibidos: s.recibidas, faltan: p.faltan, pagadoIncompleto: s.pagadoIncompleto }
  }
  // Del checklist solo viajan las causas sin resolver
  const { checklist, ...tiempos } = e
  return {
    ...tiempos, checklist: { motivos: motivosSinResolver(checklist) },
    causas: motivosSinResolver(checklist).map(m => [m.texto, m.detalle].filter(Boolean).join(': ')),
    revision: rev ? { numero: rev.numero, estado: rev.estado, desdePlano: rev.fuente === 'plano' } : null,
    numeros,
  }
}
