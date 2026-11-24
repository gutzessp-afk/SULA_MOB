/**
 * /api/chat/mensajes — chat de Mobi (src/lib/chat.ts)
 *   GET ?conversacion=&antes=&despues=  → { mensajes, vistoHasta, hayMas }
 *        sin antes/despues: los últimos 50 · antes=<id>: 50 más viejos · despues=<id>: lo nuevo (consulta cada 4 s)
 *        cada mensaje trae `mio` (calculado aquí con la sesión) y `remitente: { nombre, rol }`
 *        vistoHasta: en directas, fecha hasta la que leyó la otra persona ("Visto" si es ≥ mi mensaje)
 *   POST { conversacionId, texto, proyectoId?, usuarioPagina } → { mensaje, aviso? }
 *        usuarioPagina ≠ sesión (cambió de usuario en otra pestaña) → 409 y no se guarda.
 *   Todas las respuestas traen yo: { id, nombre, rol } (de la sesión del servidor).
 *        valida participante, largo (2,000) y límite (20 por minuto → 429). Crea/actualiza el aviso agrupado.
 * Si no participa: 403.
 *
 * RUTA: src/app/api/chat/mensajes/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { aMensaje, SELECT_MENSAJE, enviarMensaje, exigirParticipante, POR_PAGINA, respuestaError, sesionChat, supabaseChat, yoDe } from '@/lib/chat'

export const dynamic = 'force-dynamic'

const entero = (v: string | null) => (v && /^\d{1,18}$/.test(v) ? Number(v) : null)

export async function GET(request: NextRequest) {
  try {
    const yo = await sesionChat()
    const sb = supabaseChat()
    const p = request.nextUrl.searchParams
    const conversacion = p.get('conversacion') ?? ''
    await exigirParticipante(sb, conversacion, yo.id)
    const antes = entero(p.get('antes'))
    const despues = entero(p.get('despues'))

    let consulta = sb.from('chat_mensajes').select(SELECT_MENSAJE).eq('conversacion_id', conversacion)
    if (despues !== null) consulta = consulta.gt('id', despues).order('id', { ascending: true }).limit(200)
    else {
      if (antes !== null) consulta = consulta.lt('id', antes)
      consulta = consulta.order('id', { ascending: false }).limit(POR_PAGINA + 1)
    }
    const { data, error } = await consulta
    if (error) throw new Error(`chat_mensajes: ${error.message}`)
    let filas = (data ?? []) as Record<string, unknown>[]
    let hayMas = false
    if (despues === null) {
      hayMas = filas.length > POR_PAGINA
      filas = filas.slice(0, POR_PAGINA).reverse()
    }

    // "Visto": en las directas, lo que leyó la otra persona
    const { data: conv } = await sb.from('chat_conversaciones').select('tipo').eq('id', conversacion).maybeSingle()
    let vistoHasta: string | null = null
    if ((conv as { tipo?: string } | null)?.tipo === 'directa') {
      const { data: otro } = await sb.from('chat_participantes').select('ultimo_leido_at').eq('conversacion_id', conversacion).neq('usuario_id', yo.id).maybeSingle()
      vistoHasta = (otro as { ultimo_leido_at: string | null } | null)?.ultimo_leido_at ?? null
    }
    return NextResponse.json({ yo: yoDe(yo), mensajes: filas.map(m => aMensaje(m, yo.id)), vistoHasta, hayMas }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return respuestaError(e)
  }
}

export async function POST(request: NextRequest) {
  try {
    const yo = await sesionChat()
    const sb = supabaseChat()
    const body = await request.json().catch(() => null)
    // La pantalla manda con qué usuario se dibujó. Si la sesión cambió en otra pestaña, NO se guarda:
    // nunca sale un mensaje con el nombre de otra persona
    if (typeof body?.usuarioPagina !== 'string' || String(body.usuarioPagina) !== String(yo.id))
      return NextResponse.json({ error: 'La sesión cambió, recarga la página.', yo: yoDe(yo) }, { status: 409 })
    const conversacionId = typeof body?.conversacionId === 'string' ? body.conversacionId : ''
    await exigirParticipante(sb, conversacionId, yo.id)
    if (typeof body?.texto !== 'string') return NextResponse.json({ error: 'Escribe un mensaje.' }, { status: 400 })
    const proyectoId = typeof body?.proyectoId === 'string' && body.proyectoId ? body.proyectoId : null
    const r = await enviarMensaje(sb, { conversacionId, autor: yo, texto: body.texto, proyectoId })
    return NextResponse.json({ yo: yoDe(yo), mensaje: r.mensaje, ...(r.avisoError ? { aviso: `El mensaje se envió, pero no se pudo avisar: ${r.avisoError}` } : {}) })
  } catch (e) {
    return respuestaError(e)
  }
}
