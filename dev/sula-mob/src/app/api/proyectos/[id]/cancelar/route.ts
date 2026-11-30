/**
 * POST /api/proyectos/{id}/cancelar — baja REVERSIBLE del pedido (estado cancelado): admin y madera
 * (src/lib/cancelar-proyecto.ts). Responde { ok, codigo, avisos }.
 *
 * RUTA: src/app/api/proyectos/[id]/cancelar/route.ts
 */

import { NextResponse } from 'next/server'
import { supabaseServidor } from '@/lib/admin-api'
import { cancelarProyecto } from '@/lib/cancelar-proyecto'
import { esAdmin, sesionVerificada } from '@/lib/sesion'

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const sesion = await sesionVerificada()
  if (!sesion || !(esAdmin(sesion) || sesion.rol === 'madera')) return NextResponse.json({ error: 'No puedes dar de baja pedidos.' }, { status: 403 })
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Pedido no válido.' }, { status: 400 })
  const r = await cancelarProyecto(supabaseServidor(), id, sesion)
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}
