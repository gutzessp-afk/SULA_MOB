/**
 * pedidos-cliente.ts
 * ──────────────────
 * Acciones sobre un pedido desde el navegador, siempre por la API (que revisa el rol):
 *   borrarPedido    DELETE /api/proyectos/{id}            (solo admin, definitivo)
 *   cancelarPedido  POST   /api/proyectos/{id}/cancelar   (admin y madera, reversible)
 *   reactivarPedido POST   /api/proyectos/{id}/reactivar  (solo admin)
 *
 * RUTA: src/lib/pedidos-cliente.ts
 */

type Resultado = { ok: true; avisos: string[] } | { ok: false; error: string }

async function accion(ruta: string, method: 'POST' | 'DELETE'): Promise<Resultado> {
  try {
    const r = await fetch(ruta, { method })
    const json = await r.json().catch(() => null)
    if (!r.ok) return { ok: false, error: json?.error || `Error ${r.status}` }
    return { ok: true, avisos: json?.avisos ?? [] }
  } catch {
    return { ok: false, error: 'No hay conexión con el servidor.' }
  }
}

export const borrarPedido = (id: string) => accion(`/api/proyectos/${id}`, 'DELETE')
export const cancelarPedido = (id: string) => accion(`/api/proyectos/${id}/cancelar`, 'POST')
export const reactivarPedido = (id: string) => accion(`/api/proyectos/${id}/reactivar`, 'POST')
