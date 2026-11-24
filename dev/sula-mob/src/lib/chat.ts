/**
 * chat.ts
 * ───────
 * Chat entre perfiles dentro de Mobi (pestaña "Mensajes"): admin, compras, finanzas, almacén y madera.
 * Tablas (como están en Supabase):
 *   chat_conversaciones (id, tipo, nombre, clave, created_at, ultimo_mensaje_at)
 *   chat_participantes  (conversacion_id, usuario_id → usuarios, ultimo_leido_at, created_at)
 *   chat_mensajes       (id, conversacion_id, remitente_id → usuarios, es_sistema, texto, proyecto_id, created_at)
 * El nombre y el perfil de cada persona salen de usuarios (+ roles), no se copian al chat.
 * "Leído" es por fecha: mensajes con created_at > ultimo_leido_at (y que no son míos) = sin leer.
 * Solo pueden chatear usuarios con fila en usuarios (las llaves apuntan ahí).
 *
 * SEGURIDAD (el repo es público y la clave anon va en el navegador):
 *   · Las tablas del chat tienen RLS sin políticas: con la clave anon no se leen.
 *   · Todo pasa por /api/chat/* con la SERVICE ROLE KEY (supabaseChat). Si no está configurada,
 *     el chat responde 503 con el motivo; nunca cae a la clave anon.
 *   · Cada ruta valida la sesión (cookie sula_session), el rol y que el usuario sea participante.
 *
 * Avisos: al llegar un mensaje, cada participante (menos el autor) tiene UN aviso por conversación
 * mientras no la lea ("Israel: 3 mensajes nuevos"); el texto del mensaje NO va en el aviso (la tabla
 * notificaciones sí se lee con la clave anon). Push si tiene suscripción (src/lib/push.ts).
 *
 * Solo servidor.
 *
 * RUTA: src/lib/chat.ts
 */

import { sesionVerificada } from '@/lib/sesion'
import { normalizarRol } from '@/lib/sesion-firma'
import { after, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { enviarPushUsuarios } from '@/lib/push'

export const ROLES_CHAT = ['admin', 'compras', 'finanzas', 'almacen', 'madera'] as const
export type RolChat = (typeof ROLES_CHAT)[number]
export const esRolChat = (r: unknown): r is RolChat => (ROLES_CHAT as readonly unknown[]).includes(r)

export const MAX_TEXTO = 2000
export const POR_PAGINA = 50
const LIMITE_POR_MINUTO = 20
export const CLAVE_MATERIALES = 'materiales'

const crearCliente = (url: string, llave: string) => createClient(url, llave, { auth: { persistSession: false } })
export type SupabaseChat = ReturnType<typeof crearCliente>

export interface SesionChat { id: string; nombre: string; rol: RolChat }

export class ErrorChat extends Error {
  constructor(mensaje: string, public status: number) { super(mensaje) }
}

/** Quién es la sesión según el servidor: va en cada respuesta para que la pantalla detecte si cambió el usuario */
export const yoDe = (s: SesionChat) => ({ id: s.id, nombre: s.nombre, rol: s.rol })

/** Respuesta JSON de error a partir de cualquier excepción del chat */
export function respuestaError(e: unknown): NextResponse {
  if (e instanceof ErrorChat) return NextResponse.json({ error: e.message }, { status: e.status })
  const mensaje = e instanceof Error ? e.message : 'Error desconocido'
  console.error('[chat]', mensaje)
  return NextResponse.json({ error: mensaje }, { status: 500 })
}

/** Cliente con service role. Sin la llave no hay chat (las tablas tienen RLS sin políticas) */
export function supabaseChat(): SupabaseChat {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const llave = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !llave) throw new ErrorChat('El chat no está disponible: falta configurar SUPABASE_SERVICE_ROLE_KEY en el servidor.', 503)
  return crearCliente(url, llave)
}

/** Sesión firmada + rol de la base (src/lib/sesion.ts); 401 sin sesión, 403 si el rol no usa el chat (operador) */
export async function sesionChat(): Promise<SesionChat> {
  const s = await sesionVerificada()
  if (!s) throw new ErrorChat('Inicia sesión para usar los mensajes.', 401)
  const rol = normalizarRol(s.rol)
  if (!esRolChat(rol)) throw new ErrorChat('Tu perfil no usa los mensajes de Mobi.', 403)
  const nombre = String(s.nombre || s.username || String(s.correo ?? '').split('@')[0] || 'Usuario').slice(0, 80)
  return { id: s.id, nombre, rol }
}

/** El chat exige fila activa en usuarios (chat_participantes y chat_mensajes apuntan a usuarios.id) */
async function exigirUsuario(sb: SupabaseChat, yo: SesionChat) {
  const { data, error } = await sb.from('usuarios').select('id, activo').eq('id', yo.id).maybeSingle()
  if (error) throw new Error(`usuarios: ${error.message}`)
  if (!data || (data as { activo: boolean | null }).activo === false)
    throw new ErrorChat('Tu cuenta no tiene usuario activo en el sistema, así que no puede usar los mensajes. Pide que la den de alta en Usuarios.', 403)
}

const nombreCompleto = (u: { nombre?: string | null; apellidos?: string | null }) => `${u.nombre ?? ''} ${u.apellidos ?? ''}`.trim()

interface RoleData { nombre: string }
/** Rol normalizado (minúsculas, sin acentos): "Almacén" = "almacen" */
const rolDe = (rel: unknown) => {
  const r = rel as RoleData | RoleData[] | null
  return normalizarRol(Array.isArray(r) ? r[0]?.nombre : r?.nombre)
}

/** Cuentas de Supabase Auth (ids y correos), en caché 60 s. Lanza si no se puede leer: nunca se usa la lista sin filtrar */
let authCache: { hasta: number; ids: Set<string>; correos: Set<string> } | null = null
async function cuentasAuth(sb: SupabaseChat): Promise<{ ids: Set<string>; correos: Set<string> }> {
  if (authCache && authCache.hasta > Date.now()) return authCache
  const ids = new Set<string>()
  const correos = new Set<string>()
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) {
      console.error('[chat] listUsers:', error.message)
      throw new ErrorChat('No se pudo leer la lista de usuarios de Auth.', 502)
    }
    for (const u of data.users) {
      ids.add(u.id)
      if (u.email) correos.add(u.email.trim().toLowerCase())
    }
    if (data.users.length < 1000) break
  }
  authCache = { hasta: Date.now() + 60_000, ids, correos }
  return authCache
}

/**
 * Personas con quien se puede chatear: usuarios ACTIVOS de los 5 perfiles que además existen en
 * Supabase → Authentication (mismo id, o mismo correo en minúsculas). Sin correo en la respuesta.
 * El operador no entra (no está en ROLES_CHAT) aunque esté en Auth.
 */
export async function usuariosChat(sb: SupabaseChat): Promise<{ id: string; nombre: string; rol: RolChat }[]> {
  const [auth, { data, error }] = await Promise.all([
    cuentasAuth(sb),
    sb.from('usuarios').select('id, nombre, apellidos, correo, activo, roles ( nombre )'),
  ])
  if (error) throw new Error(`usuarios: ${error.message}`)
  return ((data ?? []) as { id: string; nombre: string | null; apellidos: string | null; correo: string | null; activo: boolean | null; roles: unknown }[])
    .filter(u => u.activo !== false && esRolChat(rolDe(u.roles)))
    .filter(u => auth.ids.has(String(u.id)) || auth.correos.has(String(u.correo ?? '').trim().toLowerCase()))
    .map(u => ({ id: String(u.id), nombre: nombreCompleto(u) || 'Sin nombre', rol: rolDe(u.roles) as RolChat }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/** El canal "Materiales" existe y tiene a todos los usuarios activos de los 5 perfiles + la sesión */
export async function asegurarCanalMateriales(sb: SupabaseChat, yo: SesionChat): Promise<string> {
  const leido = await sb.from('chat_conversaciones').select('id').eq('clave', CLAVE_MATERIALES).maybeSingle()
  if (leido.error) throw new Error(`chat_conversaciones: ${leido.error.message}`)
  let canal = leido.data
  if (!canal) {
    const ins = await sb.from('chat_conversaciones').insert({ tipo: 'canal', nombre: 'Materiales', clave: CLAVE_MATERIALES }).select('id').single()
    if (ins.error && ins.error.code !== '23505') throw new Error(`chat_conversaciones: ${ins.error.message}`)
    canal = ins.data ?? (await sb.from('chat_conversaciones').select('id').eq('clave', CLAVE_MATERIALES).single()).data
  }
  if (!canal) throw new Error('No se pudo crear el canal Materiales.')
  const canalId = String((canal as { id: string }).id)
  await exigirUsuario(sb, yo)
  const ids = new Set((await usuariosChat(sb)).map(u => u.id))
  ids.add(yo.id)
  const { error: errP } = await sb.from('chat_participantes').upsert(
    [...ids].map(usuario_id => ({ conversacion_id: canalId, usuario_id })),
    { onConflict: 'conversacion_id,usuario_id', ignoreDuplicates: true },
  )
  if (errP) throw new Error(`chat_participantes: ${errP.message}`)
  return canalId
}

/** 403 si no es participante; devuelve hasta cuándo leyó */
export async function exigirParticipante(sb: SupabaseChat, conversacionId: string, usuarioId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(conversacionId)) throw new ErrorChat('Conversación no válida.', 400)
  const { data, error } = await sb.from('chat_participantes').select('ultimo_leido_at').eq('conversacion_id', conversacionId).eq('usuario_id', usuarioId).maybeSingle()
  if (error) throw new Error(`chat_participantes: ${error.message}`)
  if (!data) throw new ErrorChat('No participas en esta conversación.', 403)
  return { ultimoLeidoAt: (data as { ultimo_leido_at: string | null }).ultimo_leido_at }
}

/** Abre la directa con otro usuario (o la crea). No crea duplicados: la clave es el par ordenado */
export async function abrirDirecta(sb: SupabaseChat, yo: SesionChat, otroId: string): Promise<string> {
  if (otroId === yo.id) throw new ErrorChat('No puedes escribirte a ti mismo.', 400)
  await exigirUsuario(sb, yo)
  const otro = (await usuariosChat(sb)).find(u => u.id === otroId)
  if (!otro) throw new ErrorChat('Esa persona no está disponible para mensajes (inactiva o sin perfil permitido).', 404)
  const clave = `directa:${[yo.id, otroId].sort().join(':')}`
  const buscar = async () => (await sb.from('chat_conversaciones').select('id').eq('clave', clave).maybeSingle()).data as { id: string } | null
  let conv = await buscar()
  if (!conv) {
    const ins = await sb.from('chat_conversaciones').insert({ tipo: 'directa', clave }).select('id').single()
    if (ins.error && ins.error.code !== '23505') throw new Error(`chat_conversaciones: ${ins.error.message}`)
    conv = (ins.data as { id: string } | null) ?? (await buscar())
  }
  if (!conv) throw new Error('No se pudo abrir la conversación.')
  const { error } = await sb.from('chat_participantes').upsert([
    { conversacion_id: conv.id, usuario_id: yo.id },
    { conversacion_id: conv.id, usuario_id: otro.id },
  ], { onConflict: 'conversacion_id,usuario_id', ignoreDuplicates: true })
  if (error) throw new Error(`chat_participantes: ${error.message}`)
  return conv.id
}

export interface MensajeChat {
  id: number; autorId: string | null; autorNombre: string; autorRol: string; sistema: boolean
  texto: string; proyectoId: string | null; createdAt: string
  /** Lo mandó la sesión: se calcula en el servidor (remitente_id === id de la sesión, como texto) */
  mio: boolean
  remitente: { nombre: string; rol: string } | null
}

/** Columnas de chat_mensajes + nombre y perfil del remitente (join a usuarios por remitente_id) */
export const SELECT_MENSAJE = 'id, conversacion_id, remitente_id, es_sistema, texto, proyecto_id, created_at, remitente:usuarios(nombre, apellidos, roles(nombre))'

export const aMensaje = (m: Record<string, unknown>, yoId: string): MensajeChat => {
  const r = (Array.isArray(m.remitente) ? m.remitente[0] : m.remitente) as { nombre?: string | null; apellidos?: string | null; roles?: unknown } | null
  const sistema = !!m.es_sistema
  const autorNombre = sistema ? 'SULA MOB' : (r ? nombreCompleto(r) : '') || 'Usuario'
  const autorRol = r ? rolDe(r.roles) : ''
  return {
    id: Number(m.id), autorId: (m.remitente_id as string | null) ?? null, autorNombre, autorRol,
    sistema, texto: String(m.texto ?? ''), proyectoId: (m.proyecto_id as string | null) ?? null, createdAt: String(m.created_at),
    mio: !sistema && m.remitente_id != null && String(m.remitente_id) === String(yoId),
    remitente: sistema ? null : { nombre: autorNombre, rol: autorRol },
  }
}

/**
 * Guarda un mensaje. autor = null → mensaje del sistema (sin avisos de chat: quien lo manda ya avisa).
 * Valida largo y el límite de 20 por minuto. Después crea/actualiza el aviso agrupado de cada participante.
 * Devuelve el mensaje guardado y, si algún aviso falló, el error (el mensaje sí quedó guardado).
 */
export async function enviarMensaje(sb: SupabaseChat, datos: { conversacionId: string; autor: SesionChat | null; texto: string; proyectoId?: string | null }): Promise<{ mensaje: MensajeChat; avisoError?: string }> {
  const texto = datos.texto.replace(/\r\n/g, '\n').trim()
  if (!texto) throw new ErrorChat('Escribe un mensaje.', 400)
  if (texto.length > (datos.autor ? MAX_TEXTO : 4000)) throw new ErrorChat(`El mensaje pasa de ${MAX_TEXTO} caracteres.`, 400)
  if (datos.proyectoId && !/^[0-9a-f-]{36}$/i.test(datos.proyectoId)) throw new ErrorChat('Pedido no válido.', 400)

  if (datos.autor) {
    const desde = new Date(Date.now() - 60_000).toISOString()
    const { count, error } = await sb.from('chat_mensajes').select('id', { count: 'exact', head: true }).eq('remitente_id', datos.autor.id).gte('created_at', desde)
    if (error) throw new Error(`chat_mensajes: ${error.message}`)
    if ((count ?? 0) >= LIMITE_POR_MINUTO) throw new ErrorChat('Vas muy rápido, espera un momento.', 429)
  }

  const { data, error } = await sb.from('chat_mensajes').insert({
    conversacion_id: datos.conversacionId,
    remitente_id: datos.autor?.id ?? null,
    es_sistema: !datos.autor,
    texto,
    proyecto_id: datos.proyectoId || null,
  }).select(SELECT_MENSAJE).single()
  if (error || !data) throw new Error(`No se guardó el mensaje: ${error?.message ?? 'la base de datos no lo devolvió'}`)
  const mensaje = aMensaje(data as Record<string, unknown>, datos.autor?.id ?? '')

  await sb.from('chat_conversaciones').update({ ultimo_mensaje_at: mensaje.createdAt }).eq('id', datos.conversacionId)
  // Quien escribe ya leyó hasta su propio mensaje
  if (datos.autor) await sb.from('chat_participantes').update({ ultimo_leido_at: mensaje.createdAt }).eq('conversacion_id', datos.conversacionId).eq('usuario_id', datos.autor.id)

  if (!datos.autor) return { mensaje }
  try {
    await avisarParticipantes(sb, datos.conversacionId, datos.autor)
    return { mensaje }
  } catch (e) {
    const avisoError = e instanceof Error ? e.message : 'error desconocido'
    console.error('[chat] el mensaje se guardó, pero el aviso falló:', avisoError)
    return { mensaje, avisoError }
  }
}

/** Un aviso por conversación mientras no se lea: se crea o se actualiza con cuántos mensajes van */
async function avisarParticipantes(sb: SupabaseChat, conversacionId: string, autor: SesionChat) {
  const [{ data: parts, error: errP }, { data: conv }] = await Promise.all([
    sb.from('chat_participantes').select('usuario_id, ultimo_leido_at').eq('conversacion_id', conversacionId).neq('usuario_id', autor.id),
    sb.from('chat_conversaciones').select('tipo, nombre').eq('id', conversacionId).maybeSingle(),
  ])
  if (errP) throw new Error(errP.message)
  const otros = (parts ?? []) as { usuario_id: string; ultimo_leido_at: string | null }[]
  if (!otros.length) return
  // Solo usuarios activos con fila en usuarios (notificaciones.destinatario_id apunta a usuarios)
  const lista = await usuariosChat(sb)
  const activos = new Set(lista.map(u => u.id))
  const destinatarios = otros.filter(p => activos.has(p.usuario_id))
  // El nombre del aviso es el de usuarios (el mismo que se ve en la burbuja), no el de la cookie
  const nombreAutor = lista.find(u => u.id === autor.id)?.nombre || autor.nombre
  const c = conv as { tipo?: string; nombre?: string } | null
  const canal = c?.tipo === 'canal' ? c.nombre ?? '' : ''
  const avisados: string[] = []
  for (const p of destinatarios) {
    let cuenta = sb.from('chat_mensajes').select('id', { count: 'exact', head: true })
      .eq('conversacion_id', conversacionId).eq('es_sistema', false).neq('remitente_id', p.usuario_id)
    if (p.ultimo_leido_at) cuenta = cuenta.gt('created_at', p.ultimo_leido_at)
    const { count } = await cuenta
    const n = Math.max(1, count ?? 1)
    const mensaje = `${canal ? `${canal} · ` : ''}${nombreAutor}: ${n} mensaje${n === 1 ? '' : 's'} nuevo${n === 1 ? '' : 's'}`
    const { data: previo, error: errPrevio } = await sb.from('notificaciones').select('id')
      .eq('destinatario_id', p.usuario_id).eq('tipo', 'chat').eq('conversacion_id', conversacionId).eq('leida', false).limit(1).maybeSingle()
    if (errPrevio) throw new Error(`notificaciones: ${errPrevio.message}`)
    const r = previo
      ? await sb.from('notificaciones').update({ mensaje, created_at: new Date().toISOString() }).eq('id', (previo as { id: string }).id)
      : await sb.from('notificaciones').insert({ destinatario_id: p.usuario_id, tipo: 'chat', mensaje, conversacion_id: conversacionId, leida: false, proyecto_id: null })
    if (r.error) throw new Error(`notificaciones: ${r.error.message}`)
    if (!previo) avisados.push(p.usuario_id)
  }
  // Push solo al crear el aviso (no en cada mensaje); si falla, queda en consola
  if (avisados.length) after(() => enviarPushUsuarios(avisados, { titulo: `💬 ${canal || nombreAutor}`, cuerpo: 'Tienes mensajes nuevos en Mobi', url: '/', etiqueta: `chat-${conversacionId}` }).catch(e => console.error('[chat] push:', e)))
}

/** Marca leída la conversación (hasta el último mensaje) y su aviso de chat */
export async function marcarLeida(sb: SupabaseChat, conversacionId: string, usuarioId: string) {
  const { data: ultimo } = await sb.from('chat_mensajes').select('created_at').eq('conversacion_id', conversacionId).order('id', { ascending: false }).limit(1).maybeSingle()
  // Hasta el último mensaje (si no hay, ahora); nunca hacia atrás
  const hasta = (ultimo as { created_at: string } | null)?.created_at ?? new Date().toISOString()
  const { error } = await sb.from('chat_participantes').update({ ultimo_leido_at: hasta }).eq('conversacion_id', conversacionId).eq('usuario_id', usuarioId).lt('ultimo_leido_at', hasta)
  if (error) throw new Error(`chat_participantes: ${error.message}`)
  const { error: errN } = await sb.from('notificaciones').update({ leida: true }).eq('destinatario_id', usuarioId).eq('tipo', 'chat').eq('conversacion_id', conversacionId).eq('leida', false)
  if (errN) throw new Error(`notificaciones: ${errN.message}`)
  return hasta
}

/** Mis conversaciones con último mensaje y no leídos (orden: último mensaje primero) */
export async function misConversaciones(sb: SupabaseChat, yo: SesionChat) {
  const { data: mias, error } = await sb.from('chat_participantes').select('conversacion_id, ultimo_leido_at').eq('usuario_id', yo.id)
  if (error) throw new Error(`chat_participantes: ${error.message}`)
  const filas = (mias ?? []) as { conversacion_id: string; ultimo_leido_at: string | null }[]
  if (!filas.length) return []
  const ids = filas.map(f => f.conversacion_id)
  const [{ data: convs, error: errC }, { data: todos, error: errT }] = await Promise.all([
    sb.from('chat_conversaciones').select('id, tipo, nombre, ultimo_mensaje_at, created_at').in('id', ids),
    // Nombre y perfil desde usuarios (chat_participantes no los guarda)
    sb.from('chat_participantes').select('conversacion_id, usuario_id, usuarios(nombre, apellidos, roles(nombre))').in('conversacion_id', ids),
  ])
  if (errC) throw new Error(`chat_conversaciones: ${errC.message}`)
  if (errT) throw new Error(`chat_participantes: ${errT.message}`)
  const leidoDe = new Map(filas.map(f => [f.conversacion_id, f.ultimo_leido_at]))
  const personas = ((todos ?? []) as { conversacion_id: string; usuario_id: string; usuarios: unknown }[]).map(p => {
    const u = (Array.isArray(p.usuarios) ? p.usuarios[0] : p.usuarios) as { nombre?: string | null; apellidos?: string | null; roles?: unknown } | null
    return { conversacion_id: p.conversacion_id, usuario_id: p.usuario_id, nombre: u ? nombreCompleto(u) || 'Sin nombre' : 'Sin nombre', rol: u ? rolDe(u.roles) : '' }
  })
  const lista = await Promise.all(((convs ?? []) as { id: string; tipo: string; nombre: string; ultimo_mensaje_at: string | null; created_at: string }[]).map(async c => {
    const [{ data: ultimo }, count] = await Promise.all([
      sb.from('chat_mensajes').select(SELECT_MENSAJE).eq('conversacion_id', c.id).order('id', { ascending: false }).limit(1).maybeSingle(),
      contarEn(sb, c.id, leidoDe.get(c.id) ?? null, yo.id),
    ])
    const otro = c.tipo === 'directa' ? personas.find(p => p.conversacion_id === c.id && p.usuario_id !== yo.id) : undefined
    return {
      id: c.id, tipo: c.tipo as 'directa' | 'canal',
      nombre: c.tipo === 'canal' ? c.nombre : otro?.nombre || 'Conversación',
      rol: otro?.rol ?? null,
      otroId: otro?.usuario_id ?? null,
      ultimo: ultimo ? aMensaje(ultimo as Record<string, unknown>, yo.id) : null,
      noLeidos: count,
      fecha: c.ultimo_mensaje_at ?? c.created_at,
    }
  }))
  return lista.sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha))
}

/** Mensajes sin leer (todas mis conversaciones) — para el globito */
export async function contarNoLeidos(sb: SupabaseChat, yo: SesionChat): Promise<number> {
  const { data, error } = await sb.from('chat_participantes').select('conversacion_id, ultimo_leido_at').eq('usuario_id', yo.id)
  if (error) throw new Error(`chat_participantes: ${error.message}`)
  const cuentas = await Promise.all(((data ?? []) as { conversacion_id: string; ultimo_leido_at: string | null }[])
    .map(p => contarEn(sb, p.conversacion_id, p.ultimo_leido_at, yo.id)))
  return cuentas.reduce((s, n) => s + n, 0)
}

/** Mensajes sin leer de una conversación: después de ultimo_leido_at y que no mandé yo (los del sistema sí cuentan) */
async function contarEn(sb: SupabaseChat, conversacionId: string, leidoAt: string | null, yoId: string): Promise<number> {
  let q = sb.from('chat_mensajes').select('id', { count: 'exact', head: true })
    .eq('conversacion_id', conversacionId).or(`remitente_id.is.null,remitente_id.neq.${yoId}`)
  if (leidoAt) q = q.gt('created_at', leidoAt)
  const { count, error } = await q
  if (error) throw new Error(`chat_mensajes: ${error.message}`)
  return count ?? 0
}

/** Mensaje del sistema en el canal "Materiales" (alerta diaria de material sin pedir) */
export async function mensajeSistemaMateriales(texto: string, proyectoId: string | null): Promise<void> {
  const sb = supabaseChat()
  const { data, error } = await sb.from('chat_conversaciones').select('id').eq('clave', CLAVE_MATERIALES).maybeSingle()
  if (error) throw new Error(`chat_conversaciones: ${error.message}`)
  if (!data) throw new Error('No existe el canal Materiales (corre sql/mobi_chat.sql).')
  await enviarMensaje(sb, { conversacionId: String((data as { id: string }).id), autor: null, texto, proyectoId })
}
