/**
 * GET /api/madera/proyectos/{id} → { productos, areas } para "Ver pedido" en solo lectura.
 * productos: partidas del pedido con su avance (sin precios) · areas: avance por área en su secuencia.
 * Solo admin y madera (los demás, 403). No hay POST, PATCH ni DELETE: madera no edita ni da de baja.
 *
 * RUTA: src/app/api/madera/proyectos/[id]/route.ts
 */

import { NextResponse } from 'next/server'
import { puedeVerProduccion, supabaseServidor } from '@/lib/admin-api'
import { resumirAvance, type AvanceFila } from '@/lib/resumen-produccion'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await puedeVerProduccion())) return NextResponse.json({ error: 'No tienes acceso a los proyectos.' }, { status: 403 })
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Pedido no válido.' }, { status: 400 })

  const supabase = supabaseServidor()
  const [productosRes, areasRes, avanceRes] = await Promise.all([
    supabase.from('proyecto_productos').select('id, nombre, cantidad, progreso').eq('proyecto_id', id).order('created_at'),
    supabase.from('areas').select('id, nombre').eq('activo', true).order('orden', { ascending: true }),
    supabase
      .from('producto_area_avance')
      .select('area_id, porcentaje, completado, piezas_completadas, piezas_totales, proyecto_productos!inner ( proyecto_id )')
      .eq('proyecto_productos.proyecto_id', id),
  ])
  const fallo = productosRes.error || areasRes.error || avanceRes.error
  if (fallo) {
    console.error('[madera/proyectos/id]', fallo.message)
    return NextResponse.json({ error: 'No se pudo leer el pedido.' }, { status: 500 })
  }

  const filas = (avanceRes.data ?? []) as unknown as AvanceFila[]
  const areas = (areasRes.data ?? []).flatMap(a => {
    const suyas = filas.filter(f => f.area_id === a.id)
    if (!suyas.length) return []
    const { pct, hechas, totales } = resumirAvance(suyas)
    // Topadas al total: a veces se capturan piezas de más
    return [{ nombre: a.nombre as string, pct, hechas: Math.min(hechas, totales), totales }]
  })
  return NextResponse.json({ productos: productosRes.data ?? [], areas }, { headers: { 'Cache-Control': 'no-store' } })
}
