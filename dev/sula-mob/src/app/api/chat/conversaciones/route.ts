/**
 * /api/chat/conversaciones — chat de Mobi (src/lib/chat.ts)
 *   GET                    → { conversaciones } mías, con último mensaje y no leídos (asegura el canal Materiales)
 *   POST { usuarioId }     → { conversacionId } abre la directa con esa persona (o la crea, sin duplicados)
 * Solo admin, compras, finanzas, almacén y madera (operador: 403).
 *
 * RUTA: src/app/api/chat/conversaciones/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { abrirDirecta, asegurarCanalMateriales, misConversaciones, respuestaError, sesionChat, supabaseChat, yoDe } from '@/lib/chat'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const yo = await sesionChat()
    const sb = supabaseChat()
    await asegurarCanalMateriales(sb, yo)
    return NextResponse.json({ yo: yoDe(yo), conversaciones: await misConversaciones(sb, yo) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return respuestaError(e)
  }
}

export async function POST(request: NextRequest) {
  try {
    const yo = await sesionChat()
    const body = await request.json().catch(() => null)
    const usuarioId = typeof body?.usuarioId === 'string' ? body.usuarioId : ''
    if (!/^[0-9a-f-]{36}$/i.test(usuarioId)) return NextResponse.json({ error: 'Elige a la persona.' }, { status: 400 })
    return NextResponse.json({ yo: yoDe(yo), conversacionId: await abrirDirecta(supabaseChat(), yo, usuarioId) })
  } catch (e) {
    return respuestaError(e)
  }
}
