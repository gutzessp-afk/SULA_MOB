/**
 * /api/bom/recepciones/route.ts
 * ─────────────────────────────
 * Historial de entregas en almacén de un material de la explosión (tabla bom_recepciones,
 * sql/explosion_planta_recepcion_observaciones.sql).
 *
 *   GET ?explosion_id=UUID&linea_id=UUID → { recepciones: [{ fecha_hora, recibido_por, cantidad, total_despues,
 *        necesaria, capturado_por }] } de la más nueva a la más vieja (columnas de la tabla: recibio, usuario_nombre).
 *
 * Cada revisión nueva copia la línea (origen_id = la anterior), así que se junta el historial de la
 * línea y de todas sus versiones anteriores. Ver: todos los perfiles del BOM.
 *
 * RUTA: src/app/api/bom/recepciones/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { puedeVerBom, supabaseServidor } from '@/lib/admin-api'
import { errorJson } from '@/lib/explosion-servidor'

export async function GET(request: NextRequest) {
  if (!(await puedeVerBom())) return errorJson('Sin permiso.', 403)
  const explosionId = request.nextUrl.searchParams.get('explosion_id')
  const lineaId = request.nextUrl.searchParams.get('linea_id')
  if (!explosionId || !lineaId) return errorJson('Faltan explosion_id o linea_id.', 400)

  const supabase = supabaseServidor()
  const { data: lineas, error: errL } = await supabase.from('bom_revision_lineas').select('id, origen_id').eq('explosion_id', explosionId)
  if (errL) return errorJson(errL.message, 500)
  const origenDe = new Map((lineas ?? []).map(l => [String(l.id), l.origen_id as string | null]))
  if (!origenDe.has(lineaId)) return errorJson('Ese material ya no está en la explosión. Recarga la página.', 404)

  // La línea y sus versiones anteriores (con tope por si hubiera un ciclo)
  const ids: string[] = []
  for (let id: string | null = lineaId; id && ids.length < 200 && !ids.includes(id); id = origenDe.get(id) ?? null) ids.push(id)

  const [{ data, error }, { data: linea }] = await Promise.all([
    supabase
      .from('bom_recepciones')
      .select('id, fecha_hora, recibio, cantidad, total_despues, usuario_nombre')
      .eq('explosion_id', explosionId)
      .in('linea_id', ids)
      .order('fecha_hora', { ascending: false }),
    supabase.from('bom_revision_lineas').select('cantidad').eq('id', lineaId).maybeSingle(),
  ])
  if (error) return errorJson(error.message, 500)
  // "total X de Y": Y es la cantidad necesaria actual del material (la tabla no la guarda por entrega)
  const necesaria = linea?.cantidad != null ? Number(linea.cantidad) : null
  return NextResponse.json({
    recepciones: (data ?? []).map(r => ({
      id: r.id, fecha_hora: r.fecha_hora, recibido_por: r.recibio, cantidad: r.cantidad, total_despues: r.total_despues,
      necesaria, capturado_por: r.usuario_nombre,
    })),
  }, { headers: { 'Cache-Control': 'no-store' } })
}
