/**
 * bom-motivos.ts
 * ──────────────
 * Estatus de Explosión (/admin/bom/[id]): las causas por las que todavía no se puede explosionar. Se guardan en bom_explosiones.checklist como
 * { motivos: MotivoBloqueo[] } y la descripción libre en bom_explosiones.notas.
 *
 * Mientras haya un motivo sin resolver, la explosión no se puede iniciar.
 * Lo usan la página, /api/bom y /api/bom/exportar.
 *
 * RUTA: src/lib/bom-motivos.ts
 */

/**
 * Causas del catálogo (spec del 20-nov-2026), en este orden. Las explosiones con causas del catálogo
 * anterior (sin_plano, sin_acabados…) NO las pierden: se guardan y se muestran como "otros motivos"
 * con su texto original y siguen bloqueando mientras no estén resueltas (ver esDelCatalogo).
 */
export const MOTIVOS_PREDEFINIDOS = [
  { id: 'faltan_planos', texto: 'Faltan planos' },
  { id: 'faltan_acabados', texto: 'Faltan acabados de pintura y de madera' },
  { id: 'falta_electrico', texto: 'Falta material eléctrico' },
  { id: 'falta_superficie', texto: 'Falta superficie sólida' },
  { id: 'fichas_tecnicas', texto: 'Elaborando con fichas técnicas' },
  { id: 'falta_tapizado', texto: 'Falta tapizado' },
] as const

/** true si el id es una causa del catálogo actual (lo demás —escrito a mano o del catálogo viejo— es "otro motivo") */
export const esDelCatalogo = (id: string) => MOTIVOS_PREDEFINIDOS.some(m => m.id === id)

export interface MotivoBloqueo {
  /** id de MOTIVOS_PREDEFINIDOS, u 'otro-…' para un motivo escrito a mano */
  id: string
  texto: string
  detalle: string
  resuelto: boolean
  reportado_en: string
  reportado_por: string
  resuelto_en: string | null
  resuelto_por: string | null
}

/** Motivos guardados en el campo checklist (tolera filas viejas con {} o null) */
export function motivosDe(checklist: unknown): MotivoBloqueo[] {
  const lista = (checklist as { motivos?: unknown } | null)?.motivos
  return Array.isArray(lista) ? (lista as MotivoBloqueo[]) : []
}

export const motivosSinResolver = (checklist: unknown) => motivosDe(checklist).filter(m => !m.resuelto)
