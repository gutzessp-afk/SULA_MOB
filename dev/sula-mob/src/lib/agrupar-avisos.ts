/**
 * agrupar-avisos.ts
 * ─────────────────
 * Junta avisos repetidos: mismo pedido + mismo tipo con menos de 10 minutos entre el más nuevo del
 * grupo y cada uno de los demás = un solo renglón con contador. La usan el panel de avisos del
 * dashboard (PanelNotificaciones) y la pestaña Avisos de Mobi (src/components/mobi/MobiAvisos.tsx).
 * La lista debe venir del más nuevo al más viejo.
 *
 * RUTA: src/lib/agrupar-avisos.ts
 */

export const VENTANA_AGRUPAR_MS = 10 * 60_000

export interface GrupoAvisos<T> { clave: string; avisos: T[] }

/** claveDe → null = ese aviso no se agrupa con nadie */
export function agruparPorVentana<T extends { id: string }>(lista: T[], claveDe: (a: T) => string | null, fechaDe: (a: T) => string): GrupoAvisos<T>[] {
  const grupos: GrupoAvisos<T>[] = []
  const abierto = new Map<string, GrupoAvisos<T>>()
  for (const a of lista) {
    const clave = claveDe(a)
    const g = clave ? abierto.get(clave) : undefined
    if (g && clave && Date.parse(fechaDe(g.avisos[0])) - Date.parse(fechaDe(a)) <= VENTANA_AGRUPAR_MS) {
      g.avisos.push(a)
      continue
    }
    const nuevo = { clave: `${clave ?? 'solo'}|${a.id}`, avisos: [a] }
    grupos.push(nuevo)
    if (clave) abierto.set(clave, nuevo)
  }
  return grupos
}
