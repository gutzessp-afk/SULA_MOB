/**
 * catalogo.ts — lo que el Catálogo saca del nombre y la carpeta de un plano, y sus filtros (sin base de datos)
 *
 * RUTA: src/lib/catalogo.ts
 */

export type EstadoPlano = 'matriz' | 'sin_analizar' | 'explosion'
export type OrdenPlano = 'recientes' | 'clave' | 'nombre'
export const PLANOS_POR_PAGINA = 30

export interface PlanoCatalogo {
  id: string
  nombre: string
  /** Carpeta dentro de PLANOS, ej. "VENTO" o "KFC/SILLAS" */
  carpeta: string
  /** Primera carpeta de la ruta ('' = en la raíz) */
  cliente: string
  clave: string | null
  /** Nombre sin clave, REV ni extensión */
  corto: string
  /** "REV-01" si viene en el nombre */
  rev: string | null
  bytes: number
  modificado: string
  /** Despiece guardado de esa clave (null = todavía no se analiza) */
  despiece: { descripcion: string | null; linea: string | null; actualizado: string } | null
  /** Su clave es partida de un pedido con explosión */
  conExplosion: boolean
}

export const clienteDe = (carpeta: string) => carpeta.split('/')[0] ?? ''

export function revDe(nombre: string): string | null {
  const m = /\bREV[\s._-]*(\d{1,2})(?!\d)/i.exec(nombre)
  return m ? `REV-${m[1].padStart(2, '0')}` : null
}

export function nombreCorto(nombre: string): string {
  const t = nombre.replace(/\.pdf$/i, '').replace(/\d+-\d+-\d+-\d+/, ' ').replace(/\bREV[\s._-]*\d{1,2}(?!\d)/i, ' ').replace(/\s+PL(?=\s|$)/g, ' ')
    .replace(/_/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–.]+|[\s\-–.]+$/g, '').trim()
  return t || nombre.replace(/\.pdf$/i, '')
}

/** Sin espacios, guiones, acentos ni mayúsculas: "2-1-0072 0003" y "2-1-0072-0003" encuentran lo mismo */
export const normalBusqueda = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s_-]+/g, '')

export interface FiltroCatalogo { q: string; cliente: string; estado: EstadoPlano | ''; carpeta: string; orden: OrdenPlano }

export function filtrarPlanos(planos: PlanoCatalogo[], f: FiltroCatalogo): PlanoCatalogo[] {
  const t = normalBusqueda(f.q)
  const lista = planos.filter(p =>
    (!f.cliente || p.cliente === f.cliente)
    && (!f.carpeta || p.carpeta === f.carpeta || p.carpeta.startsWith(`${f.carpeta}/`))
    && (f.estado === '' || (f.estado === 'matriz' ? !!p.despiece : f.estado === 'sin_analizar' ? !p.despiece : p.conExplosion))
    && (!t || [p.clave, p.nombre, p.carpeta, p.despiece?.descripcion].some(x => x && normalBusqueda(x).includes(t))))
  const es = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true })
  return lista.sort((a, b) => {
    // Primero el de la clave exacta
    if (t) { const d = Number(normalBusqueda(b.clave ?? '') === t) - Number(normalBusqueda(a.clave ?? '') === t); if (d) return d }
    if (f.orden === 'clave') return Number(!a.clave) - Number(!b.clave) || es(a.clave ?? '', b.clave ?? '') || es(a.nombre, b.nombre)
    if (f.orden === 'nombre') return es(a.corto, b.corto)
    return b.modificado.localeCompare(a.modificado)
  })
}

const COLORES = ['#1d4ed8', '#b45309', '#047857', '#be123c', '#7c3aed', '#0e7490', '#a21caf', '#4d7c0f', '#c2410c', '#334155']
/** Color fijo por cliente (texto blanco encima) */
export function colorCliente(cliente: string): string {
  let n = 0
  for (const c of cliente) n = (n * 31 + c.charCodeAt(0)) >>> 0
  return COLORES[n % COLORES.length]
}

export const inicialesDe = (t: string) => t.split(/[\s&]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'PL'
