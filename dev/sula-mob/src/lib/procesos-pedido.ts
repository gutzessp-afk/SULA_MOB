/**
 * procesos-pedido.ts
 * ──────────────────
 * Procesos y tiempos de UN pedido (👁 "Ver" → Procesos en vivo): estado, piezas y tiempo de cada área, con
 * los cronómetros del operador. Es aritmética pura, sin base de datos: la ruta
 * /api/proyectos/[id]/procesos lee las tablas (solo lectura) y aquí se calcula.
 *
 * Reglas:
 *   · % de un área y "Va en" = las mismas del Dashboard (resumirAvance y areaActual).
 *   · Tiempo de un trabajo = de inicio a fin (o ahora) menos sus pausas. El tiempo de un área es la SUMA de
 *     sus cronómetros; el detenido del pedido es el tiempo SIN ningún reloj corriendo (si dos áreas trabajan
 *     a la vez, ese rato no cuenta dos veces).
 *   · Área con avances pero sin ningún cronómetro: del primer al último avance, marcada `aprox`.
 *   · Área no asignada: al crear el pedido se guarda al 100 % sin ningún registro. No va en la línea.
 *   · Terminada = todas sus partidas completas (un 99.6 % redondeado no cuenta).
 *   · Retraso abierto = sin avance en esa área después del reporte (la regla de "Qué atender hoy").
 *
 * RUTA: src/lib/procesos-pedido.ts
 */

import { areaActual, resumirAvance } from './resumen-produccion'

export type EstadoProceso = 'sin_iniciar' | 'en_curso' | 'en_pausa' | 'terminada'

export interface FilaAvanceArea {
  area_id: string
  porcentaje: number | null
  completado: boolean | null
  piezas_completadas: number | null
  piezas_totales: number | null
}
export interface FilaTrabajo {
  id: string
  area_id: string
  operador_id: string | null
  producto_id: string | null
  pieza_id: string | null
  inicio: string
  fin: string | null
  piezas_hechas: number | null
  estado: string
}
export interface FilaPausa { trabajo_id: string; motivo: string | null; tipo: string | null; inicio: string; fin: string | null }
export interface FilaRegistro { area_id: string | null; operador_id: string | null; producto_id: string | null; piezas: number | null; created_at: string }
export interface FilaRetraso { id: string; area_id: string | null; operador_id: string | null; motivo: string | null; descripcion: string | null; created_at: string }
export interface FilaIncidencia { id: string; tipo: string | null; descripcion: string | null; resuelta: boolean | null; created_at: string }

export interface DatosProcesos {
  progreso: number
  fechaFin: string | null
  /** Áreas activas en el orden de producción */
  areas: { id: string; nombre: string }[]
  avance: FilaAvanceArea[]
  trabajos: FilaTrabajo[]
  pausas: FilaPausa[]
  registros: FilaRegistro[]
  retrasos: FilaRetraso[]
  incidencias: FilaIncidencia[]
  /** id → nombre */
  operadores: Record<string, string>
  productos: Record<string, string>
}

export interface Movimiento { hora: string; texto: string }
export interface AvisoProceso { id: string; tipo: 'retraso' | 'incidencia'; motivo: string; hora: string; abierto: boolean }

export interface ProcesoArea {
  id: string
  nombre: string
  estado: EstadoProceso
  /** Tiene un retraso abierto */
  alerta: boolean
  pct: number
  hechas: number
  totales: number
  trabajadoSeg: number
  pausaSeg: number
  /** El tiempo sale de las horas de los avances: no hubo cronómetro */
  aprox: boolean
  /** Cronómetros corriendo ahora (el tiempo sube esto por segundo) */
  relojes: number
  /** El trabajo abierto más antiguo: cuándo inició y cuánto lleva (sin pausas) */
  enCurso: { inicio: string; seg: number } | null
  pausa: string | null
  operadores: string[]
  trabajandoAhora: string[]
  inicio: string | null
  termino: string | null
  movimientos: Movimiento[]
  avisos: AvisoProceso[]
}

export interface ProcesosPedido {
  vaEn: string | null
  areas: ProcesoArea[]
  /** Áreas por las que este pedido no pasa */
  sinPasar: string[]
  /** Incidencias que reportó el admin: la tabla no guarda el área */
  incidencias: AvisoProceso[]
  inicio: string | null
  fin: string | null
  totalSeg: number
  trabajadoSeg: number
  detenidoSeg: number
  aprox: boolean
  relojes: number
  masLenta: { nombre: string; seg: number; pct: number } | null
}

const ms = (iso: string) => new Date(iso).getTime()
type Tramo = [number, number]

/** Tramos trabajados de un cronómetro: de inicio a fin, quitando sus pausas */
function tramosDe(t: FilaTrabajo, pausas: FilaPausa[], ahora: number): Tramo[] {
  const fin = t.fin ? ms(t.fin) : ahora
  let tramos: Tramo[] = fin > ms(t.inicio) ? [[ms(t.inicio), fin]] : []
  for (const p of pausas) {
    const a = ms(p.inicio), b = p.fin ? ms(p.fin) : fin
    tramos = tramos.flatMap(([x, y]): Tramo[] => {
      if (b <= x || a >= y) return [[x, y]]
      return ([[x, Math.max(x, a)], [Math.min(y, b), y]] as Tramo[]).filter(([i, f]) => f > i)
    })
  }
  return tramos
}

const sumar = (tramos: Tramo[]) => tramos.reduce((s, [a, b]) => s + (b - a), 0) / 1000

/** Segundos cubiertos por al menos un tramo, dentro de [desde, hasta] */
function cubiertos(tramos: Tramo[], desde: number, hasta: number): number {
  let total = 0, hastaAqui = desde
  for (const [a, b] of [...tramos].sort((x, y) => x[0] - y[0])) {
    const ini = Math.max(a, hastaAqui), fin = Math.min(b, hasta)
    if (fin > ini) total += fin - ini
    hastaAqui = Math.max(hastaAqui, fin)
  }
  return total / 1000
}

const completa = (f: FilaAvanceArea) => (f.piezas_totales && f.piezas_totales > 0
  ? (f.piezas_completadas ?? 0) >= f.piezas_totales
  : !!f.completado || (f.porcentaje ?? 0) >= 100)

const unicos = (lista: string[]) => [...new Set(lista)]

export function calcularProcesos(d: DatosProcesos, ahora: number): ProcesosPedido {
  const areas: ProcesoArea[] = []
  const sinPasar: string[] = []
  const tramosPedido: Tramo[] = []
  const nombreOp = (id: string | null) => (id && d.operadores[id]) || 'Operador'
  const pausasDe = new Map<string, FilaPausa[]>()
  for (const p of d.pausas) pausasDe.set(p.trabajo_id, [...(pausasDe.get(p.trabajo_id) ?? []), p])

  for (const a of d.areas) {
    const filas = d.avance.filter(f => f.area_id === a.id)
    const trabajos = d.trabajos.filter(t => t.area_id === a.id).sort((x, y) => x.inicio.localeCompare(y.inicio))
    const registros = d.registros.filter(r => r.area_id === a.id).sort((x, y) => x.created_at.localeCompare(y.created_at))
    const retrasos = d.retrasos.filter(r => r.area_id === a.id)
    const hayRegistro = trabajos.length > 0 || registros.length > 0
    const { pct } = resumirAvance(filas)
    const terminada = filas.length > 0 && filas.every(completa)

    if (!filas.length && !hayRegistro) continue
    if (terminada && !hayRegistro && !retrasos.length) { sinPasar.push(a.nombre); continue }

    let hechas = 0, totales = 0
    for (const f of filas) {
      totales += f.piezas_totales ?? 0
      hechas += Math.min(f.piezas_completadas ?? 0, f.piezas_totales ?? 0)
    }

    const abiertos = trabajos.filter(t => t.estado === 'en_curso' && !t.fin)
    const pausaAbierta = (t: FilaTrabajo) => (pausasDe.get(t.id) ?? []).find(p => !p.fin)
    const corriendo = abiertos.filter(t => !pausaAbierta(t))
    // Un trabajo cerrado sin hora de fin no se puede medir: no se deja corriendo
    const medibles = trabajos.filter(t => t.fin || abiertos.includes(t))
    const tramos = medibles.flatMap(t => tramosDe(t, pausasDe.get(t.id) ?? [], ahora))
    const aprox = !trabajos.length && registros.length > 0
    if (aprox) {
      const x = ms(registros[0].created_at), y = ms(registros[registros.length - 1].created_at)
      if (y > x) tramos.push([x, y])
    }
    tramosPedido.push(...tramos)
    const pausaSeg = medibles.reduce((s, t) => s + (pausasDe.get(t.id) ?? []).reduce(
      (q, p) => q + Math.max(0, (p.fin ? ms(p.fin) : t.fin ? ms(t.fin) : ahora) - ms(p.inicio)) / 1000, 0), 0)

    const ultimoRegistro = registros[registros.length - 1]?.created_at ?? ''
    const avisos: AvisoProceso[] = retrasos.map(r => ({
      id: r.id, tipo: 'retraso' as const,
      motivo: [r.motivo || 'Retraso reportado', r.descripcion].filter(Boolean).join(' · '),
      hora: r.created_at, abierto: !(ultimoRegistro > r.created_at),
    })).sort((x, y) => y.hora.localeCompare(x.hora))

    const pieza = (t: { producto_id: string | null; pieza_id?: string | null }) => d.productos[t.pieza_id || t.producto_id || ''] || 'pieza'
    const movimientos: Movimiento[] = [
      ...trabajos.flatMap(t => [
        { hora: t.inicio, texto: `${nombreOp(t.operador_id)} inició ${pieza(t)}` },
        ...(t.fin ? [{ hora: t.fin, texto: `${nombreOp(t.operador_id)} terminó ${t.piezas_hechas ?? 0} pieza${t.piezas_hechas === 1 ? '' : 's'} de ${pieza(t)}` }] : []),
        ...(pausasDe.get(t.id) ?? []).flatMap(p => [
          { hora: p.inicio, texto: `Pausa${p.motivo ? `: ${p.motivo}` : ''} · ${pieza(t)}` },
          ...(p.fin ? [{ hora: p.fin, texto: `Reanudó ${pieza(t)}` }] : []),
        ]),
      ]),
      ...(aprox ? registros.map(r => ({ hora: r.created_at, texto: `${nombreOp(r.operador_id)} registró ${r.piezas ?? 0} pieza${r.piezas === 1 ? '' : 's'} de ${pieza(r)}` })) : []),
    ].sort((x, y) => y.hora.localeCompare(x.hora)).slice(0, 5)

    const masViejo = (corriendo.length ? corriendo : abiertos)[0]
    const actividad = [...trabajos.flatMap(t => [t.inicio, ...(t.fin ? [t.fin] : [])]), ...registros.map(r => r.created_at)].sort((x, y) => ms(x) - ms(y))
    const estado: EstadoProceso = corriendo.length ? 'en_curso'
      : abiertos.length ? 'en_pausa'
        : terminada ? 'terminada'
          : hayRegistro || hechas > 0 || pct > 0 ? 'en_pausa' : 'sin_iniciar'
    areas.push({
      id: a.id, nombre: a.nombre, estado, alerta: avisos.some(v => v.abierto),
      pct: terminada ? 100 : Math.min(99, pct), hechas, totales,
      trabajadoSeg: Math.round(sumar(tramos)), pausaSeg: Math.round(pausaSeg), aprox,
      relojes: corriendo.length,
      enCurso: masViejo ? { inicio: masViejo.inicio, seg: Math.round(sumar(tramosDe(masViejo, pausasDe.get(masViejo.id) ?? [], ahora))) } : null,
      pausa: corriendo.length || !abiertos.length ? null : pausaAbierta(abiertos[0])?.motivo || 'En pausa',
      operadores: unicos([...trabajos, ...registros].filter(t => t.operador_id).map(t => nombreOp(t.operador_id))),
      trabajandoAhora: unicos(corriendo.map(t => nombreOp(t.operador_id))),
      inicio: actividad[0] ?? null,
      termino: estado === 'terminada' ? actividad[actividad.length - 1] ?? null : null,
      movimientos, avisos,
    })
  }

  const todas = [...d.trabajos.flatMap(t => [t.inicio, ...(t.fin ? [t.fin] : [])]), ...d.registros.map(r => r.created_at)].sort((x, y) => ms(x) - ms(y))
  const inicio = todas[0] ?? null
  // Al 100 % sin fecha de término guardada: hasta su última actividad
  const fin = d.progreso >= 100 ? d.fechaFin ?? todas[todas.length - 1] ?? null : null
  const hasta = fin ? ms(fin) : ahora
  const totalSeg = inicio ? Math.max(0, Math.round((hasta - ms(inicio)) / 1000)) : 0
  const trabajadoSeg = areas.reduce((s, a) => s + a.trabajadoSeg, 0)
  const lenta = [...areas].sort((x, y) => y.trabajadoSeg - x.trabajadoSeg)[0]

  return {
    vaEn: areaActual(d.areas, d.avance)?.nombre ?? null,
    areas, sinPasar,
    incidencias: d.incidencias.map(i => ({
      id: i.id, tipo: 'incidencia' as const,
      motivo: [i.tipo, i.descripcion].filter(Boolean).join(': ') || 'Incidencia',
      hora: i.created_at, abierto: !i.resuelta,
    })).sort((x, y) => Number(y.abierto) - Number(x.abierto) || y.hora.localeCompare(x.hora)),
    inicio, fin, totalSeg, trabajadoSeg,
    detenidoSeg: inicio ? Math.max(0, totalSeg - Math.round(cubiertos(tramosPedido, ms(inicio), hasta))) : 0,
    aprox: areas.some(a => a.aprox),
    relojes: areas.reduce((s, a) => s + a.relojes, 0),
    masLenta: lenta && lenta.trabajadoSeg > 0 ? { nombre: lenta.nombre, seg: lenta.trabajadoSeg, pct: Math.round((lenta.trabajadoSeg / trabajadoSeg) * 100) } : null,
  }
}
