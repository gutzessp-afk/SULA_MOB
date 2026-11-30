/**
 * DELETE /api/proyectos/{id} — borrado DEFINITIVO de un pedido con todo lo suyo
 * (src/lib/eliminar-proyecto.ts). Solo admin: los demás perfiles reciben 403.
 * La baja reversible (admin y madera) es POST /api/proyectos/{id}/cancelar.
 *
 * RUTA: src/app/api/proyectos/[id]/route.ts
 */

import { NextResponse } from 'next/server'
import { esAdmin, supabaseServidor } from '@/lib/admin-api'
import { eliminarProyecto } from '@/lib/eliminar-proyecto'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await esAdmin())) return NextResponse.json({ error: 'Solo un administrador puede borrar pedidos.' }, { status: 403 })
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Pedido no válido.' }, { status: 400 })
  const r = await eliminarProyecto(supabaseServidor(), id)
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: 500 })
}
