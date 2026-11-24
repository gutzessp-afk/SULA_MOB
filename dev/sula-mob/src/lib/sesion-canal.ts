/**
 * sesion-canal.ts
 * ───────────────
 * Aviso entre pestañas del mismo navegador cuando se inicia o se cierra sesión (la cookie es una sola
 * para todas las pestañas): BroadcastChannel('sula-sesion'). Las pestañas que se dibujaron con otro
 * usuario muestran "Cambiaste de usuario en otra pestaña" (src/components/MobiChat.tsx).
 * También: claves de localStorage de Mobi por usuario (mobi_<nombre>:<id>) y borrarlas al salir.
 * Todo con try/catch: si el navegador no soporta algo, no truena.
 *
 * Solo navegador.
 *
 * RUTA: src/lib/sesion-canal.ts
 */

export type MensajeSesion =
  | { tipo: 'cambio'; id: string; nombre?: string; rol?: string }
  | { tipo: 'cierre' }

const CANAL = 'sula-sesion'

export function avisarSesion(m: MensajeSesion): void {
  try {
    const c = new BroadcastChannel(CANAL)
    c.postMessage(m)
    c.close()
  } catch { /* navegador sin BroadcastChannel: las otras pestañas lo notan en su siguiente consulta */ }
}

export function escucharSesion(cb: (m: MensajeSesion) => void): () => void {
  try {
    const c = new BroadcastChannel(CANAL)
    c.onmessage = e => { if (e.data && typeof e.data === 'object') cb(e.data as MensajeSesion) }
    return () => c.close()
  } catch {
    return () => {}
  }
}

/** Clave de localStorage de Mobi para un usuario: mobi_sonido:<id> */
export const claveMobi = (nombre: string, usuarioId: string | null | undefined) => `mobi_${nombre}${usuarioId ? `:${usuarioId}` : ''}`

/** Al cerrar sesión: borra las claves mobi_* de ese usuario (y las viejas sin id) */
export function borrarMobiDe(usuarioId: string | null | undefined): void {
  try {
    const borrar: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith('mobi_') && (!k.includes(':') || (usuarioId && k.endsWith(`:${usuarioId}`)) || (usuarioId && k.includes(`:${usuarioId}:`)))) borrar.push(k)
    }
    for (const k of borrar) localStorage.removeItem(k)
  } catch { /* sin almacenamiento */ }
}
