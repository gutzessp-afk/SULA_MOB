/**
 * GET /api/madera/avance → { areas, avances, productos, recientes } para la parte de abajo del Dashboard de
 * madera (panal de áreas y matriz proyecto × área): lo mismo que el admin lee de sus tablas, pero por el
 * servidor y solo con las columnas necesarias (nunca pin_hash). Solo lectura: admin y madera.
 *
 * RUTA: src/app/api/madera/avance/route.ts
 */

import { NextResponse } from 'next/server'
import { puedeVerProduccion, supabaseServidor } from '@/lib/admin-api'

export const dynamic = 'force-dynamic'

const POR_PAGINA = 1000

type Respuesta = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>

/** Todas las páginas (Supabase entrega máximo 1000 filas por petición) */
async function todas(pedir: (desde: number, hasta: number) => Respuesta): Promise<unknown[]> {
  const filas: unknown[] = []
  for (let i = 0; ; i += POR_PAGINA) {
    const { data, error } = await pedir(i, i + POR_PAGINA - 1)
    if (error) throw new Error(error.message)
    filas.push(...(data ?? []))
    if (!data || data.length < POR_PAGINA) return filas
  }
}

export async function GET() {
  if (!(await puedeVerProduccion())) return NextResponse.json({ error: 'No tienes acceso al avance de producción.' }, { status: 403 })
  const sb = supabaseServidor()
  const ayer = new Date(Date.now() - 86_400_000).toISOString()
  try {
    const [areas, avances, productos, recientes] = await Promise.all([
      todas((a, b) => sb.from('areas').select('id, nombre, activo, peso').order('orden', { ascending: true }).order('id').range(a, b)),
      todas((a, b) => sb.from('producto_area_avance').select('producto_id, area_id, porcentaje, completado, piezas_totales, piezas_completadas').order('id').range(a, b)),
      todas((a, b) => sb.from('proyecto_productos').select('id, proyecto_id').order('id').range(a, b)),
      todas((a, b) => sb.from('avances').select('area_id, created_at').gte('created_at', ayer).order('id').range(a, b)),
    ])
    return NextResponse.json({ areas, avances, productos, recientes }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[madera/avance]', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'No se pudo leer el avance de producción.' }, { status: 500 })
  }
}
