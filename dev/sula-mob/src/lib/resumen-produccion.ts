/**
 * resumen-produccion.ts
 * ─────────────────────
 * Cálculos de producción que comparten Mobi (/api/mobi) y el dashboard del admin
 * (/api/dashboard/resumen), para que los dos digan lo mismo:
 *   · resumirAvance(): avance de un grupo de filas de producto_area_avance
 *   · proyectarTermino() / textoProyeccion(): cuándo terminaría un proyecto al ritmo que lleva
 *   · cargaPorArea(): piezas pendientes de cada área en los proyectos activos
 * Es aritmética pura (sin base de datos). Sirve en servidor y en cliente.
 *
 * RUTA: src/lib/resumen-produccion.ts
 */

export const MS_DIA = 86_400_000
// Con menos días de historial que estos, el ritmo todavía no es representativo
export const DIAS_HISTORIAL_CONFIABLE = 3

export interface AvanceFila {
  area_id: string
  porcentaje: number | null
  completado: boolean | null
  piezas_completadas: number | null
  piezas_totales: number | null
  proyecto_productos: { proyecto_id: string } | { proyecto_id: string }[] | null
}

/** Supabase entrega las relaciones como objeto o como arreglo según el esquema */
export function relacion<T>(valor: T | T[] | null | undefined): T | null {
  return Array.isArray(valor) ? valor[0] ?? null : valor ?? null
}

/** "2026-10-13" + 5 días → "2026-10-18" */
export function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(fecha) + dias * MS_DIA).toISOString().slice(0, 10)
}

/** Avance de un grupo de filas, igual que el dashboard: promedio del porcentaje de cada producto */
export function resumirAvance(filas: Omit<AvanceFila, 'proyecto_productos' | 'area_id'>[]) {
  let hechas = 0
  let totales = 0
  let sumaPcts = 0
  for (const f of filas) {
    if (f.piezas_totales && f.piezas_totales > 0) {
      totales += f.piezas_totales
      hechas += f.piezas_completadas || 0
      sumaPcts += Math.min(100, Math.round(((f.piezas_completadas || 0) / f.piezas_totales) * 100))
    } else {
      sumaPcts += f.porcentaje || (f.completado ? 100 : 0)
    }
  }
  return { pct: filas.length ? Math.round(sumaPcts / filas.length) : 0, hechas, totales }
}

export type Proyeccion =
  | { tipo: 'sin_piezas' }
  | { tipo: 'terminado' }
  | { tipo: 'sin_avances' }
  | {
      tipo: 'estimada'
      /** Piezas por día sumando todas las áreas */
      ritmo: number
      /** Días desde el primer avance */
      dias: number
      /** Días que faltan al ritmo actual */
      faltan: number
      /** Fecha estimada de término "AAAA-MM-DD" */
      termina: string
      /** Días después de la entrega (negativo o 0 = a tiempo); null sin fecha de entrega */
      tarde: number | null
    }

/**
 * Proyección de término de un proyecto al ritmo que lleva: piezas hechas entre los días
 * transcurridos desde su primer avance. Es aritmética, no IA: Mobi solo la lee y la explica.
 */
export function proyectarTermino(entrega: string, hechas: number, totales: number, primerAvance: string | undefined, hoy: string): Proyeccion {
  if (!totales) return { tipo: 'sin_piezas' }
  if (hechas >= totales) return { tipo: 'terminado' }
  if (!hechas || !primerAvance) return { tipo: 'sin_avances' }

  const dias = Math.max(1, Math.ceil((Date.now() - Date.parse(primerAvance)) / MS_DIA))
  const ritmo = hechas / dias
  const faltan = Math.ceil((totales - hechas) / ritmo)
  const termina = sumarDias(hoy, faltan)
  const tarde = entrega ? Math.round((Date.parse(termina) - Date.parse(entrega)) / MS_DIA) : null
  return { tipo: 'estimada', ritmo, dias, faltan, termina, tarde }
}

/** "En riesgo": la fecha proyectada cae después de la de entrega */
export const enRiesgo = (p: Proyeccion) => p.tipo === 'estimada' && p.tarde !== null && p.tarde > 0

/** La línea PROYECCIÓN que lee Mobi ('' si el proyecto no tiene piezas) */
export function textoProyeccion(p: Proyeccion, entrega: string): string {
  if (p.tipo === 'sin_piezas') return ''
  if (p.tipo === 'terminado') return 'PROYECCIÓN: todas las piezas registradas están terminadas'
  if (p.tipo === 'sin_avances') return 'PROYECCIÓN: sin avances registrados, todavía no se puede estimar cuándo termina'

  let veredicto = 'no tiene fecha de entrega para comparar'
  if (entrega && p.tarde !== null) {
    veredicto = p.tarde > 0 ? `${p.tarde} día(s) DESPUÉS de la entrega (${entrega})` : `a tiempo para la entrega (${entrega})`
  }
  const confianza = p.dias < DIAS_HISTORIAL_CONFIABLE ? ` — estimación poco confiable: solo hay ${p.dias} día(s) de historial` : ''
  return `PROYECCIÓN: a su ritmo actual (${p.ritmo.toFixed(1)} pzas/día sumando todas las áreas, ${p.dias} día(s) trabajando) terminaría el ${p.termina}, en ${p.faltan} día(s): ${veredicto}${confianza}`
}

/** Carga por área: piezas pendientes en los proyectos activos, de más a menos */
export function cargaPorArea(areas: { id: string; nombre: string }[], avances: AvanceFila[], idsActivos: Set<string>) {
  return areas
    .map((a) => {
      const filas = avances.filter(
        (f) => f.area_id === a.id && idsActivos.has(relacion(f.proyecto_productos)?.proyecto_id || '')
      )
      const { pct, hechas, totales } = resumirAvance(filas)
      return { nombre: a.nombre, pct, hechas, totales, pendientes: totales - hechas }
    })
    .sort((a, b) => b.pendientes - a.pendientes || a.pct - b.pct)
}

/* ═══ Dashboard del admin: área actual, qué frena un pedido e indicadores de entrega ═══ */

/** Días entre dos fechas "AAAA-MM-DD" (positivo si `hasta` es posterior) */
export const diasEntreFechas = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / MS_DIA)

/**
 * "Dónde va" un pedido: la primera área de la secuencia (orden de Áreas) que tiene trabajo
 * del pedido y no ha terminado. null si no tiene avance por área o ya terminó todas.
 */
export function areaActual<A extends { id: string; nombre: string }>(areasEnOrden: A[], filas: Pick<AvanceFila, 'area_id' | 'porcentaje' | 'completado' | 'piezas_completadas' | 'piezas_totales'>[]): A | null {
  for (const a of areasEnOrden) {
    const deArea = filas.filter((f) => f.area_id === a.id)
    if (deArea.length && resumirAvance(deArea).pct < 100) return a
  }
  return null
}

export type TipoFreno = 'retraso' | 'explosion' | 'material' | 'sin_avance'
export interface Freno { tipo: TipoFreno; texto: string }

// Sin registrar avance en estos días (o más) se considera detenido
export const DIAS_SIN_AVANCE = 3

/**
 * Lo más importante que frena un pedido, en este orden:
 *   ① retraso reportado abierto ② causas del Estatus de Explosión sin resolver
 *   ③ material por recibir en su explosión ④ sin avance en N días. null si no hay nada.
 */
export function frenoDe(d: {
  retraso: { motivo: string; area: string } | null
  causasExplosion: string[]
  porRecibir: number
  pagadoIncompleto: number
  ultimoAvance: string | null
  hoy: string
}): Freno | null {
  if (d.retraso) return { tipo: 'retraso', texto: `${d.retraso.motivo}${d.retraso.area ? ` · ${d.retraso.area}` : ''}` }
  if (d.causasExplosion.length) {
    const extra = d.causasExplosion.length > 1 ? ` (+${d.causasExplosion.length - 1})` : ''
    return { tipo: 'explosion', texto: `${d.causasExplosion[0]}${extra}` }
  }
  if (d.porRecibir > 0) {
    const incompleto = d.pagadoIncompleto ? ` · ${d.pagadoIncompleto} pagado incompleto` : ''
    return { tipo: 'material', texto: `${d.porRecibir} partida${d.porRecibir === 1 ? '' : 's'} por recibir${incompleto}` }
  }
  if (!d.ultimoAvance) return { tipo: 'sin_avance', texto: 'Sin avances registrados' }
  const dias = diasEntreFechas(d.ultimoAvance, d.hoy)
  if (dias >= DIAS_SIN_AVANCE) return { tipo: 'sin_avance', texto: `Sin avance en ${dias} días` }
  return null
}

/**
 * Indicadores de entrega de los pedidos terminados. Solo cuentan los que tienen fecha de
 * entrega y fecha de término; los demás se reportan como "sin datos".
 */
export function indicadoresEntrega(terminados: { entrega: string; termino: string | null }[]) {
  const evaluables = terminados.filter((p): p is { entrega: string; termino: string } => !!p.entrega && !!p.termino)
  const atrasos = evaluables.map((p) => diasEntreFechas(p.entrega, p.termino)).filter((d) => d > 0)
  return {
    aTiempo: { si: evaluables.length - atrasos.length, evaluados: evaluables.length, sinDatos: terminados.length - evaluables.length },
    atrasoPromedio: {
      dias: atrasos.length ? Math.round((atrasos.reduce((s, d) => s + d, 0) / atrasos.length) * 10) / 10 : null,
      tarde: atrasos.length,
      mayor: atrasos.length ? Math.max(...atrasos) : null,
    },
  }
}

/** Lunes (AAAA-MM-DD) de la semana de una fecha */
export function lunesDe(fecha: string): string {
  const dia = new Date(`${fecha}T12:00:00Z`).getUTCDay()
  return sumarDias(fecha, -((dia + 6) % 7))
}
