/**
 * /api/chat/no-leidos — GET → { mensajes, avisos } para el globito de Mobi (consulta cada 30 s).
 *   mensajes: mensajes sin leer en mis conversaciones
 *   avisos:   notificaciones sin leer de la campana (sin contar las de chat, que ya van en "mensajes")
 * Si el chat no está configurado (falta la service role), mensajes = null y se dice en `errorMensajes`;
 * los avisos se siguen contando.
 *
 * RUTA: src/app/api/chat/no-leidos/route.ts
 */

import { NextResponse } from 'next/server'
import { supabaseServidor } from '@/lib/admin-api'
import { contarNoLeidos, ErrorChat, respuestaError, sesionChat, supabaseChat, yoDe } from '@/lib/chat'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const yo = await sesionChat()
    let mensajes: number | null = null
    let errorMensajes: string | undefined
    try {
      mensajes = await contarNoLeidos(supabaseChat(), yo)
    } catch (e) {
      errorMensajes = e instanceof Error ? e.message : 'No se pudieron contar los mensajes.'
      if (!(e instanceof ErrorChat)) console.error('[chat no-leidos]', errorMensajes)
    }
    // Nombre con el que escribe la sesión ("Tú: …" en el encabezado de la conversación)
    const { data: fila } = await supabaseServidor().from('usuarios').select('nombre, apellidos').eq('id', yo.id).maybeSingle()
    const yoNombre = fila ? `${fila.nombre ?? ''} ${fila.apellidos ?? ''}`.trim() || yo.nombre : yo.nombre
    const { count, error } = await supabaseServidor().from('notificaciones').select('id', { count: 'exact', head: true })
      .eq('destinatario_id', yo.id).or('leida.eq.false,leida.is.null').or('tipo.is.null,tipo.neq.chat')
    if (error) throw new Error(`notificaciones: ${error.message}`)
    return NextResponse.json({ yo: { ...yoDe(yo), nombre: yoNombre }, yoId: yo.id, yoNombre, mensajes, avisos: count ?? 0, ...(errorMensajes ? { errorMensajes } : {}) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return respuestaError(e)
  }
}
