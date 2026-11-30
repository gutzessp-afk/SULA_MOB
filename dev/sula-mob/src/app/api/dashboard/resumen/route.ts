/**
 * /api/dashboard/resumen
 * ──────────────────────
 * Datos de la parte de arriba del dashboard (admin y madera), calculados en el servidor para no
 * hacer muchas consultas desde el navegador. Solo GET (lectura): admin y madera; los demás, 403.
 * En `errores`, a madera solo le llega el nombre de la parte (el mensaje de la base, solo al admin).
 *
 * GET → {
 *   prioridades: { activos, nuevosSemana, terminadosSemana, vencidos { total, peor }, enRiesgo,
 *                  entregas7d { total, proxima }, atender[] }        (todos los activos, ya ordenados)
 *   entregas:    { aTiempo { si, evaluados, sinDatos }, atrasoPromedio { dias, tarde, mayor },
 *                  terminadosMes, terminadosMesPasado, totalTerminados }
 *   semanas:     [{ inicio, nuevos, terminados }]                     (8 semanas, de lunes a domingo)
 *   dondeEsta:   [{ area, pedidos }]                                  (pedidos activos por área actual)
 *   errores:     ['parte: mensaje']
 * }
 * Cada bloque es null si su consulta falló (la tarjeta dice "No disponible"); nunca se inventa un número.
 *
 * Reglas (src/lib/resumen-produccion.ts, compartidas con Mobi):
 *   · Avance = proyectos.progreso, el mismo % de Proyectos.
 *   · En riesgo = al ritmo que lleva terminaría después de su entrega (la misma proyección que Mobi).
 *   · Dónde va = la primera área de la secuencia (orden de Áreas) que no ha terminado.
 *   · Qué lo frena = ① retraso reportado abierto (sin avance en esa área después del reporte)
 *     ② causas sin resolver del Estatus de Explosión ③ partidas por recibir de su explosión
 *     ④ sin avance en 3 días o más.
 *   · Entrega: fecha_maxima o "Entrega: AAAA-MM-DD" de la descripción. Término: fecha_real_fin
 *     (la que guarda revisarFinalizacion al llegar a 100 %). Fechas en hora de México.
 *
 * RUTA: src/app/api/dashboard/resumen/route.ts
 */

import { NextResponse } from 'next/server'
import { esAdmin, puedeVerProduccion, supabaseServidor } from '@/lib/admin-api'
import { estadoEntrega, fechaEntrega, fechaHoy, ZONA_HORARIA } from '@/lib/entregas'
import { motivosSinResolver } from '@/lib/bom-motivos'
import { estadoAlmacenDe, pagadoIncompleto, type LineaRev } from '@/lib/explosion-revisiones'
import {
  areaActual, diasEntreFechas, enRiesgo, frenoDe, indicadoresEntrega, lunesDe, proyectarTermino, relacion,
  resumirAvance, sumarDias, type AvanceFila, type Freno,
} from '@/lib/resumen-produccion'

export const dynamic = 'force-dynamic'

const POR_PAGINA = 1000
const SEMANAS = 8

interface FilaProyecto {
  id: string
  codigo: string
  nombre: string | null
  cliente: string | null
  referencia_sucursal: string | null
  progreso: number | null
  fecha_maxima: string | null
  descripcion: string | null
  created_at: string
  fecha_real_fin: string | null
  estados: { nombre: string } | { nombre: string }[] | null
}

export interface PedidoAtender {
  proyectoId: string
  codigo: string
  sucursal: string
  entrega: string | null
  diasAtraso: number | null
  diasRestantes: number | null
  avance: number
  area: { nombre: string } | null
  frena: Freno | null
  estado: 'vencido' | 'riesgo' | 'ok'
}

export interface ResumenDashboard {
  prioridades: {
    activos: number
    nuevosSemana: number
    terminadosSemana: number
    vencidos: { total: number; peor: { codigo: string; dias: number } | null }
    /** null si no se pudo calcular la proyección (falló el avance por área) */
    enRiesgo: number | null
    entregas7d: { total: number; proxima: { codigo: string; fecha: string } | null }
    atender: PedidoAtender[]
  } | null
  entregas: {
    aTiempo: { si: number; evaluados: number; sinDatos: number }
    atrasoPromedio: { dias: number | null; tarde: number; mayor: number | null }
    terminadosMes: number
    terminadosMesPasado: number
    totalTerminados: number
  } | null
  semanas: { inicio: string; nuevos: number; terminados: number }[] | null
  dondeEsta: { area: string; pedidos: number }[] | null
  errores: string[]
}

// Una fecha sola ("2026-10-30", columna date) se usa tal cual: convertirla a México la movería al día anterior
const diaMexico = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : new Date(iso).toLocaleDateString('en-CA', { timeZone: ZONA_HORARIA })

type Respuesta = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>

/** Todas las páginas de una consulta (Supabase entrega máximo 1000 filas por petición) */
async function todas<T>(pedir: (desde: number, hasta: number) => Respuesta): Promise<T[]> {
  const filas: T[] = []
  for (let i = 0; ; i += POR_PAGINA) {
    const { data, error } = await pedir(i, i + POR_PAGINA - 1)
    if (error) throw new Error(error.message)
    filas.push(...((data ?? []) as T[]))
    if (!data || data.length < POR_PAGINA) return filas
  }
}

/** Corre una parte; si falla, la anota en `errores` (y en consola) y devuelve null */
async function parte<T>(nombre: string, errores: string[], fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn()
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : String(e)
    console.error(`[dashboard/resumen] ${nombre}:`, mensaje)
    errores.push(`${nombre}: ${mensaje}`)
    return null
  }
}

export async function GET() {
  if (!(await puedeVerProduccion())) return NextResponse.json({ error: 'Solo el administrador y el área de madera pueden ver el resumen.' }, { status: 403 })
  const admin = await esAdmin()

  const supabase = supabaseServidor()
  const hoy = fechaHoy()
  const errores: string[] = []

  const [proyectosRes, areasRes] = await Promise.all([
    supabase.from('proyectos').select('id, codigo, nombre, cliente, referencia_sucursal, progreso, fecha_maxima, descripcion, created_at, fecha_real_fin, estados:estado_id ( nombre )'),
    supabase.from('areas').select('id, nombre').eq('activo', true).order('orden', { ascending: true }),
  ])
  if (proyectosRes.error) {
    console.error('[dashboard/resumen] proyectos:', proyectosRes.error.message)
    errores.push(`proyectos: ${proyectosRes.error.message}`)
    return NextResponse.json({ prioridades: null, entregas: null, semanas: null, dondeEsta: null, errores: admin ? errores : errores.map(e => e.split(':')[0]) } satisfies ResumenDashboard)
  }

  const proyectos = ((proyectosRes.data ?? []) as unknown as FilaProyecto[]).map(p => {
    const entrega = fechaEntrega(p)
    const progreso = Math.max(0, Math.min(100, Math.round(Number(p.progreso) || 0)))
    return {
      id: p.id,
      codigo: p.codigo,
      sucursal: p.referencia_sucursal || p.cliente || p.nombre || '',
      entrega,
      progreso,
      estado: estadoEntrega(progreso, entrega, relacion(p.estados)?.nombre || '', hoy),
      creado: diaMexico(p.created_at),
      termino: p.fecha_real_fin ? diaMexico(p.fecha_real_fin) : null,
    }
  })
  const activos = proyectos.filter(p => p.estado === 'en_proceso' || p.estado === 'pendiente' || p.estado === 'atrasado')
  const ids = activos.map(p => p.id)
  const terminados = proyectos.filter(p => p.estado === 'completado')

  /* ── Indicadores de entrega y semanas: solo necesitan los proyectos ── */
  const mes = hoy.slice(0, 7)
  const mesPasado = sumarDias(`${mes}-01`, -1).slice(0, 7)
  const entregas: ResumenDashboard['entregas'] = {
    ...indicadoresEntrega(terminados.map(p => ({ entrega: p.entrega, termino: p.termino }))),
    terminadosMes: terminados.filter(p => p.termino?.startsWith(mes)).length,
    terminadosMesPasado: terminados.filter(p => p.termino?.startsWith(mesPasado)).length,
    totalTerminados: terminados.length,
  }
  const estaSemana = lunesDe(hoy)
  const semanas = Array.from({ length: SEMANAS }, (_, i) => {
    const inicio = sumarDias(estaSemana, (i - SEMANAS + 1) * 7)
    const fin = sumarDias(inicio, 6)
    return {
      inicio,
      nuevos: proyectos.filter(p => p.estado !== 'cancelado' && p.creado >= inicio && p.creado <= fin).length,
      terminados: terminados.filter(p => p.termino && p.termino >= inicio && p.termino <= fin).length,
    }
  })

  /* ── Detalle de los activos: avance por área, avances, retrasos y explosión (cada parte puede fallar sola) ── */
  const vacio = <T,>(): Promise<T[]> => Promise.resolve([])
  const [avancesArea, registros, retrasos, explosion] = await Promise.all([
    parte('avance por área', errores, () => ids.length ? todas<AvanceFila & { id: string }>((a, b) => supabase
      .from('producto_area_avance')
      .select('id, area_id, porcentaje, completado, piezas_completadas, piezas_totales, proyecto_productos!inner ( proyecto_id )')
      .in('proyecto_productos.proyecto_id', ids)
      .order('id')
      .range(a, b)) : vacio<AvanceFila>()),
    parte('avances', errores, () => ids.length ? todas<{ proyecto_id: string; area_id: string | null; created_at: string }>((a, b) => supabase
      .from('avances')
      .select('id, proyecto_id, area_id, created_at')
      .in('proyecto_id', ids)
      .order('id')
      .range(a, b)) : vacio<{ proyecto_id: string; area_id: string | null; created_at: string }>()),
    parte('retrasos', errores, async () => {
      if (!ids.length) return []
      const { data, error } = await supabase.from('retrasos').select('proyecto_id, area_id, motivo, created_at, areas ( nombre )').in('proyecto_id', ids).order('created_at', { ascending: false })
      if (error) throw new Error(error.message)
      return (data ?? []) as unknown as { proyecto_id: string; area_id: string | null; motivo: string | null; created_at: string; areas: { nombre: string } | { nombre: string }[] | null }[]
    }),
    parte('explosión', errores, async () => {
      const porProyecto = new Map<string, { causas: string[]; porRecibir: number; pagadoIncompleto: number }>()
      if (!ids.length) return porProyecto
      const { data: exps, error } = await supabase.from('bom_explosiones').select('id, proyecto_id, checklist').in('proyecto_id', ids)
      if (error) throw new Error(error.message)
      const proyectoDe = new Map((exps ?? []).map(e => [String(e.id), String(e.proyecto_id)]))
      for (const e of exps ?? []) {
        const g = porProyecto.get(String(e.proyecto_id)) ?? { causas: [], porRecibir: 0, pagadoIncompleto: 0 }
        g.causas.push(...motivosSinResolver(e.checklist).map(m => m.texto))
        porProyecto.set(String(e.proyecto_id), g)
      }
      if (!proyectoDe.size) return porProyecto
      const { data: revs, error: errRev } = await supabase.from('bom_revisiones').select('id, explosion_id, numero').in('explosion_id', [...proyectoDe.keys()])
      if (errRev) throw new Error(errRev.message)
      // Solo la última revisión de cada explosión
      const ultima = new Map<string, { id: string; numero: number }>()
      for (const r of revs ?? []) {
        const previa = ultima.get(String(r.explosion_id))
        if (!previa || r.numero > previa.numero) ultima.set(String(r.explosion_id), { id: String(r.id), numero: r.numero })
      }
      const explosionDeRevision = new Map([...ultima].map(([exp, r]) => [r.id, exp]))
      if (!explosionDeRevision.size) return porProyecto
      const lineas = await todas<Pick<LineaRev, 'clave' | 'descripcion' | 'estado_pago' | 'fecha_estado_pago' | 'estado_almacen' | 'almacen'> & { revision_id: string; se_compra: boolean | null }>((a, b) => supabase
        .from('bom_revision_lineas')
        .select('id, revision_id, clave, descripcion, se_compra, estado_pago, fecha_estado_pago, estado_almacen, almacen')
        .in('revision_id', [...explosionDeRevision.keys()])
        .order('id')
        .range(a, b))
      for (const l of lineas) {
        if (!String(l.clave ?? '').trim() && !String(l.descripcion ?? '').trim()) continue
        if (l.se_compra === false) continue
        const proyecto = proyectoDe.get(explosionDeRevision.get(l.revision_id) ?? '')
        const g = proyecto ? porProyecto.get(proyecto) : undefined
        if (!g) continue
        if (estadoAlmacenDe(l) !== 'RECIBIDO') g.porRecibir++
        if (pagadoIncompleto(l, hoy)) g.pagadoIncompleto++
      }
      return porProyecto
    }),
  ])

  const areas = areasRes.error ? null : (areasRes.data ?? []).map(a => ({ id: String(a.id), nombre: String(a.nombre) }))
  if (areasRes.error) {
    console.error('[dashboard/resumen] áreas:', areasRes.error.message)
    errores.push(`áreas: ${areasRes.error.message}`)
  }

  const filasDe = new Map<string, AvanceFila[]>()
  for (const f of avancesArea ?? []) {
    const id = relacion(f.proyecto_productos)?.proyecto_id
    if (id) filasDe.set(id, [...(filasDe.get(id) ?? []), f])
  }
  // Primer y último avance de cada pedido, y último avance por pedido + área
  const primero = new Map<string, string>()
  const ultimo = new Map<string, string>()
  const ultimoArea = new Map<string, string>()
  for (const r of registros ?? []) {
    if (!primero.has(r.proyecto_id) || r.created_at < primero.get(r.proyecto_id)!) primero.set(r.proyecto_id, r.created_at)
    if (!ultimo.has(r.proyecto_id) || r.created_at > ultimo.get(r.proyecto_id)!) ultimo.set(r.proyecto_id, r.created_at)
    const k = `${r.proyecto_id}|${r.area_id}`
    if (!ultimoArea.has(k) || r.created_at > ultimoArea.get(k)!) ultimoArea.set(k, r.created_at)
  }

  const atender: PedidoAtender[] = activos.map(p => {
    const filas = filasDe.get(p.id) ?? []
    const { hechas, totales } = resumirAvance(filas)
    const vencido = p.estado === 'atrasado'
    const riesgo = !vencido && avancesArea !== null && enRiesgo(proyectarTermino(p.entrega, hechas, totales, primero.get(p.id), hoy))
    const area = areas && avancesArea ? areaActual(areas, filas) : null
    // Retraso abierto: el más reciente cuya área no ha registrado avance después del reporte
    const retraso = registros === null ? null : (retrasos ?? []).find(r => r.proyecto_id === p.id && !((ultimoArea.get(`${p.id}|${r.area_id}`) ?? '') > r.created_at))
    const exp = explosion?.get(p.id)
    return {
      proyectoId: p.id,
      codigo: p.codigo,
      sucursal: p.sucursal,
      entrega: p.entrega || null,
      diasAtraso: vencido ? diasEntreFechas(p.entrega, hoy) : null,
      diasRestantes: p.entrega && !vencido ? diasEntreFechas(hoy, p.entrega) : null,
      avance: p.progreso,
      area: area ? { nombre: area.nombre } : null,
      frena: frenoDe({
        retraso: retraso ? { motivo: retraso.motivo || 'Retraso reportado', area: relacion(retraso.areas)?.nombre || '' } : null,
        causasExplosion: exp?.causas ?? [],
        porRecibir: exp?.porRecibir ?? 0,
        pagadoIncompleto: exp?.pagadoIncompleto ?? 0,
        // Si no se pudieron leer los avances no se dice "sin avance"
        ultimoAvance: registros === null ? hoy : (ultimo.get(p.id) ? diaMexico(ultimo.get(p.id)!) : null),
        hoy,
      }),
      estado: vencido ? 'vencido' : riesgo ? 'riesgo' : 'ok',
    }
  })
  // Vencidos (más días primero) → en riesgo (entrega más cercana) → los demás por entrega; sin fecha al final
  const rango = { vencido: 0, riesgo: 1, ok: 2 }
  atender.sort((a, b) => rango[a.estado] - rango[b.estado]
    || (b.diasAtraso ?? 0) - (a.diasAtraso ?? 0)
    || (a.entrega ?? '9999').localeCompare(b.entrega ?? '9999'))

  const vencidos = atender.filter(p => p.estado === 'vencido')
  const enSemana = atender.filter(p => p.diasRestantes !== null && p.diasRestantes >= 0 && p.diasRestantes <= 6)
    .sort((a, b) => a.diasRestantes! - b.diasRestantes!)
  const hace7 = sumarDias(hoy, -6)

  let dondeEsta: ResumenDashboard['dondeEsta'] = null
  if (areas && avancesArea) {
    const cuenta = new Map<string, number>()
    for (const p of atender) if (p.area) cuenta.set(p.area.nombre, (cuenta.get(p.area.nombre) ?? 0) + 1)
    // En el orden de la secuencia de áreas
    dondeEsta = areas.filter(a => cuenta.has(a.nombre)).map(a => ({ area: a.nombre, pedidos: cuenta.get(a.nombre)! }))
  }

  return NextResponse.json({
    prioridades: {
      activos: activos.length,
      nuevosSemana: proyectos.filter(p => p.estado !== 'cancelado' && p.creado >= hace7).length,
      terminadosSemana: terminados.filter(p => p.termino && p.termino >= hace7 && p.termino <= hoy).length,
      vencidos: { total: vencidos.length, peor: vencidos[0] ? { codigo: vencidos[0].codigo, dias: vencidos[0].diasAtraso ?? 0 } : null },
      enRiesgo: avancesArea === null ? null : atender.filter(p => p.estado === 'riesgo').length,
      entregas7d: { total: enSemana.length, proxima: enSemana[0] ? { codigo: enSemana[0].codigo, fecha: enSemana[0].entrega! } : null },
      atender,
    },
    entregas,
    semanas,
    dondeEsta,
    errores: admin ? errores : errores.map(e => e.split(':')[0]),
  } satisfies ResumenDashboard)
}
