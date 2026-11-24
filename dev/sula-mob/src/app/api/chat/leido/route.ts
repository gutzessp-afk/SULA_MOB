/**
 * /api/chat/leido — POST { conversacionId } → { ultimoLeido }
 * Marca leída la conversación para la sesión y deja leído su aviso de chat (campana y Avisos).
 *
 * RUTA: src/app/api/chat/leido/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { exigirParticipante, marcarLeida, respuestaError, sesionChat, supabaseChat } from '@/lib/chat'

export async function POST(request: NextRequest) {
  try {
    const yo = await sesionChat()
    const sb = supabaseChat()
    const body = await request.json().catch(() => null)
    const conversacionId = typeof body?.conversacionId === 'string' ? body.conversacionId : ''
    await exigirParticipante(sb, conversacionId, yo.id)
    return NextResponse.json({ ultimoLeido: await marcarLeida(sb, conversacionId, yo.id) })
  } catch (e) {
    return respuestaError(e)
  }
}
