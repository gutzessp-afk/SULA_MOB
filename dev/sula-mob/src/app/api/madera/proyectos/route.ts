/**
 * GET /api/madera/proyectos → { proyectos } del más nuevo al más viejo, para el Dashboard y la lista de
 * Proyectos del área de madera. Solo lectura: admin y madera (los demás, 403). Solo las columnas que se ven.
 *
 * RUTA: src/app/api/madera/proyectos/route.ts
 */

import { NextResponse } from 'next/server'
import { puedeVerProduccion, supabaseServidor } from '@/lib/admin-api'

export const dynamic = 'force-dynamic'

export async function GET() {
  if (!(await puedeVerProduccion())) return NextResponse.json({ error: 'No tienes acceso a los proyectos.' }, { status: 403 })
  const { data, error } = await supabaseServidor()
    .from('proyectos')
    .select('id, codigo, nombre, cliente, referencia_sucursal, descripcion, prioridad, progreso, fecha_maxima, created_at')
    .order('created_at', { ascending: false })
  if (error) {
    console.error('[madera/proyectos]', error.message)
    return NextResponse.json({ error: 'No se pudieron leer los proyectos.' }, { status: 500 })
  }
  return NextResponse.json({ proyectos: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}
