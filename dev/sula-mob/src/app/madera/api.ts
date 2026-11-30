/**
 * api.ts — lecturas del panel de madera (Dashboard y Proyectos)
 * ──────────────────────────────────────────────────────────────
 * Todo pasa por la API (que revisa el rol); estas pantallas no leen tablas con la llave pública.
 *
 * RUTA: src/app/madera/api.ts
 */

export async function pedirApi<T>(ruta: string): Promise<T> {
  const r = await fetch(ruta, { cache: 'no-store' });
  const json = await r.json().catch(() => null);
  if (!r.ok || !json) throw new Error(json?.error || `Error ${r.status} al cargar los datos.`);
  return json as T;
}

export const cargarProyectosMadera = async <T,>() => (await pedirApi<{ proyectos: T[] }>('/api/madera/proyectos')).proyectos;
