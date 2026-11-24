/**
 * /api/almacen/receptores/route.ts
 * ────────────────────────────────
 * Nombres de quién recibe el material en almacén (Pidio, Kevin, Oscar…), tabla almacen_receptores
 * (sql/explosion_planta_recepcion_observaciones.sql). Se eligen al registrar una llegada en la hoja
 * de explosión y se administran en Usuarios → "Recepción almacén".
 *
 *   GET                         → { receptores } (todos los perfiles del BOM; ?activos=1 solo activos)
 *   POST  { nombre }            → agrega (solo admin)
 *   PATCH { id, nombre?, activo?, orden? } → corrige, desactiva o reordena (solo admin)
 *
 * No se borran: se desactivan, para que el historial siga diciendo quién recibió.
 *
 * RUTA: src/app/api/almacen/receptores/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { esAdmin, puedeVerBom, supabaseServidor } from '@/lib/admin-api'
import { errorJson } from '@/lib/explosion-servidor'

const limpiar = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)

export async function GET(request: NextRequest) {
  if (!(await puedeVerBom()) && !(await esAdmin())) return errorJson('Sin permiso.', 403)
  let consulta = supabaseServidor().from('almacen_receptores').select('id, nombre, activo, orden').order('orden').order('nombre')
  if (request.nextUrl.searchParams.get('activos') === '1') consulta = consulta.eq('activo', true)
  const { data, error } = await consulta
  if (error) return errorJson(error.message, 500)
  return NextResponse.json({ receptores: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  if (!(await esAdmin())) return errorJson('Solo administradores.', 403)
  const body = await request.json().catch(() => null)
  const nombre = limpiar(body?.nombre)
  if (!nombre) return errorJson('Escribe el nombre.', 400)
  const supabase = supabaseServidor()
  const { data: ultimo } = await supabase.from('almacen_receptores').select('orden').order('orden', { ascending: false }).limit(1).maybeSingle()
  const { data, error } = await supabase.from('almacen_receptores').insert({ nombre, orden: (Number(ultimo?.orden) || 0) + 1 }).select().single()
  if (error) return errorJson(error.code === '23505' ? `"${nombre}" ya está en la lista.` : error.message, error.code === '23505' ? 409 : 500)
  return NextResponse.json({ receptor: data })
}

export async function PATCH(request: NextRequest) {
  if (!(await esAdmin())) return errorJson('Solo administradores.', 403)
  const body = await request.json().catch(() => null)
  if (typeof body?.id !== 'string') return errorJson('Falta id.', 400)
  const cambios: { nombre?: string; activo?: boolean; orden?: number } = {}
  if (body.nombre !== undefined) {
    const nombre = limpiar(body.nombre)
    if (!nombre) return errorJson('El nombre no puede quedar vacío.', 400)
    cambios.nombre = nombre
  }
  if (typeof body.activo === 'boolean') cambios.activo = body.activo
  if (body.orden !== undefined) {
    const n = Number(body.orden)
    if (!Number.isInteger(n) || n < 0 || n > 10000) return errorJson('Orden no válido.', 400)
    cambios.orden = n
  }
  if (!Object.keys(cambios).length) return errorJson('No hay cambios.', 400)
  const { data, error } = await supabaseServidor().from('almacen_receptores').update(cambios).eq('id', body.id).select()
  if (error) return errorJson(error.code === '23505' ? 'Ese nombre ya está en la lista.' : error.message, error.code === '23505' ? 409 : 500)
  if (!data?.length) return errorJson('No se guardó (ya no existe o la base de datos no lo permitió).', 404)
  return NextResponse.json({ receptor: data[0] })
}
