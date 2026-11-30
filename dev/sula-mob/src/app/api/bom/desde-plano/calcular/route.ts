/**
 * POST /api/bom/desde-plano/calcular — vista previa de la explosión. No guarda nada y no llama a la IA.
 * Solo admin (los demás, 403). Recibe SolicitudZ (pedido, planos por partida, modo, mermas y lo que eligió el admin).
 *
 * RUTA: src/app/api/bom/desde-plano/calcular/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { esAdmin, supabaseServidor } from '@/lib/admin-api'
import { errorJson } from '@/lib/explosion-servidor'
import { armarEntrada, respuestaError, SolicitudZ } from '@/lib/explosion-desde-plano/servidor'
import { calcularVista } from '@/lib/explosion-desde-plano/vista-previa'

export async function POST(request: NextRequest) {
  if (!(await esAdmin())) return errorJson('Solo administradores.', 403)
  const s = SolicitudZ.safeParse(await request.json().catch(() => null))
  if (!s.success) return errorJson(`Datos no válidos: ${s.error.issues[0]?.path.join('.') || 'revisa la solicitud'}.`, 400)
  try {
    const { entrada } = await armarEntrada(supabaseServidor(), s.data)
    return NextResponse.json({ vista: calcularVista(entrada), mermas: entrada.mermas }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return respuestaError(e, 'calcular')
  }
}
