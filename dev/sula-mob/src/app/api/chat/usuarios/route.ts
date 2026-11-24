/**
 * /api/chat/usuarios — GET → { usuarios: [{ id, nombre, rol }] }
 * Personas con quien se puede chatear: activos de admin, compras, finanzas, almacén y madera,
 * sin la sesión. Sin correo. El operador no aparece.
 *
 * RUTA: src/app/api/chat/usuarios/route.ts
 */

import { NextResponse } from 'next/server'
import { respuestaError, sesionChat, supabaseChat, usuariosChat } from '@/lib/chat'

export async function GET() {
  try {
    const yo = await sesionChat()
    const usuarios = (await usuariosChat(supabaseChat())).filter(u => u.id !== yo.id)
    return NextResponse.json({ usuarios }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return respuestaError(e)
  }
}
