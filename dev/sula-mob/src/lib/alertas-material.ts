/**
 * alertas-material.ts
 * ───────────────────
 * "Posible retraso por falta de material": revisa los pedidos ACTIVOS con explosión y, si tienen
 * material que falta, avisa DENTRO del sistema (sin servicios de mensajería externos):
 *   1. campana / Avisos de Mobi de finanzas y compras (avisarRol, tipo 'retraso_material')
 *   2. mensaje del sistema en el canal "Materiales" del chat de Mobi (src/lib/chat.ts)
 * Lo usa el cron diario /api/cron/alertas-material (9:00 de México, vercel.json).
 *
 * Material que falta (revisión actual):
 *   · sin pedir = con clave o descripción, ORDEN DE COMPRA vacía y SE COMPRA ≠ NO (sinPedir)
 *   · DETENIDO POR CALIDAD, aunque tenga OC (no está disponible)
 *
 * Se alerta si falta material y se cumple cualquiera:
 *   · ya pasaron ALERTA_DIAS_PARA_PEDIR días (default 2) desde la fecha de planta más antigua de lo que falta
 *   · faltan ALERTA_DIAS_ANTES_ENTREGA días o menos para la entrega (default 10), o ya venció
 * Sin fecha de entrega solo aplica la regla de días en planta (y el mensaje lo dice).
 *
 * Una alerta por pedido y por día: alertas_material UNIQUE (proyecto_id, fecha, canal) con canal = 'app'.
 * Si una parte falló (campana o canal), la siguiente corrida del mismo día reintenta SOLO esa parte
 * (se revisa si ya hay aviso / mensaje de hoy) y el error real queda en alertas_material.error.
 *
 * Solo servidor.
 *
 * RUTA: src/lib/alertas-material.ts
 */

import { avisarRol } from '@/lib/notificar-erp'
import { mensajeSistemaMateriales, supabaseChat, CLAVE_MATERIALES } from '@/lib/chat'
import { estadoEntrega, fechaEntrega } from '@/lib/entregas'
import { relacion } from '@/lib/resumen-produccion'
import { detenidoPorCalidad, diasEntre, hoyMexico, lineaConContenido, sinPedir, type LineaRev } from '@/lib/explosion-revisiones'
import type { Supabase } from '@/lib/explosion-servidor'

/** Número entero ≥ 0 de una variable de entorno, o el valor por defecto */
function numeroEnv(nombre: string, porDefecto: number): number {
  const n = Number(process.env[nombre])
  return process.env[nombre] !== undefined && process.env[nombre] !== '' && Number.isInteger(n) && n >= 0 ? n : porDefecto
}

export function reglasAlerta() {
  return { diasParaPedir: numeroEnv('ALERTA_DIAS_PARA_PEDIR', 2), diasAntesEntrega: numeroEnv('ALERTA_DIAS_ANTES_ENTREGA', 10) }
}

const CANAL = 'app'

export interface EnvioCanal {
  ok: boolean
  /** Ya se había mandado hoy: no se repitió */
  yaEnviado?: boolean
  error?: string
  /** Campana: a cuántos usuarios llegó */
  avisados?: number
}

export interface ResultadoPedido {
  proyectoId: string
  explosionId: string
  codigo: string
  /** Materiales con clave o descripción en la revisión actual */
  total: number
  sinPedir: number
  detenidos: number
  /** Días desde la fecha de planta más antigua de lo que falta (null si no hay fecha de planta) */
  diasEnPlanta: number | null
  /** Días para la entrega (negativo = vencida); null sin fecha */
  diasParaEntrega: number | null
  alertar: boolean
  /** Por qué sí o por qué no */
  motivo: string
  mensaje?: string
  /** Ya se había avisado hoy: no se repitió nada */
  yaEnviado?: boolean
  campana?: EnvioCanal
  canal?: EnvioCanal
}

const ddmm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

type LineaAlerta = Pick<LineaRev, 'clave' | 'descripcion' | 'oc' | 'se_compra' | 'fecha_planta' | 'observacion'>

const ddmmaaaa = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`

/** "⚠ Posible retraso por falta de material — PED-3492 (M&E) · Entrega 05/12/2026 (en 8 días) · 6 materiales sin pedir: …" */
function armarMensaje(p: {
  codigo: string; sucursal: string; total: number; faltan: LineaAlerta[]; sinPedir: number; detenidos: number
  planta: string | null; diasEnPlanta: number | null; entrega: string; diasParaEntrega: number | null
}): string {
  const partes = [`⚠ Posible retraso por falta de material — ${p.codigo}${p.sucursal ? ` (${p.sucursal})` : ''}`]
  partes.push(!p.entrega || p.diasParaEntrega === null
    ? 'Sin fecha de entrega (solo se revisan los días en planta)'
    : p.diasParaEntrega < 0
      ? `Entrega ${ddmmaaaa(p.entrega)} (VENCIDA hace ${plural(-p.diasParaEntrega, 'día', 'días')})`
      : p.diasParaEntrega === 0 ? `Entrega ${ddmmaaaa(p.entrega)} (es hoy)` : `Entrega ${ddmmaaaa(p.entrega)} (en ${plural(p.diasParaEntrega, 'día', 'días')})`)
  const claves = p.faltan.map(l => l.clave || l.descripcion.slice(0, 30)).filter(Boolean)
  if (p.sinPedir) partes.push(`${plural(p.sinPedir, 'material sin pedir', 'materiales sin pedir')} (de ${p.total}): ${claves.slice(0, 3).join(', ')}${claves.length > 3 ? '…' : ''}`)
  if (p.detenidos) partes.push(plural(p.detenidos, 'detenido por calidad', 'detenidos por calidad'))
  if (p.planta && p.diasEnPlanta !== null) partes.push(`En planta desde ${ddmm(p.planta)} (hace ${plural(p.diasEnPlanta, 'día', 'días')})`)
  return partes.join(' · ')
}

/**
 * Aparta el canal de hoy para este pedido. 'nuevo' = hay que mandar · 'reintento' = se intentó y
 * falló · 'enviado' = ya se mandó hoy. Si la tabla no existe (falta el SQL) lanza el error real.
 */
/** Fila de alertas_material (columnas reales: proyecto_id, fecha, canal, destino, materiales, mensaje, enviado, error) */
async function apartar(supabase: Supabase, fila: { proyecto_id: string; fecha: string; mensaje: string; materiales: number; destino: string }): Promise<'nuevo' | 'reintento' | 'enviado'> {
  const base = { ...fila, canal: CANAL }
  const { error } = await supabase.from('alertas_material').insert({ ...base, enviado: false })
  if (!error) return 'nuevo'
  if (error.code !== '23505') throw new Error(`alertas_material: ${error.message}`)
  const { data, error: errLeer } = await supabase.from('alertas_material').select('enviado').eq('proyecto_id', base.proyecto_id).eq('fecha', base.fecha).eq('canal', base.canal).maybeSingle()
  if (errLeer) throw new Error(`alertas_material: ${errLeer.message}`)
  if (data?.enviado) return 'enviado'
  await supabase.from('alertas_material').update({ mensaje: base.mensaje, materiales: base.materiales }).eq('proyecto_id', base.proyecto_id).eq('fecha', base.fecha).eq('canal', base.canal)
  return 'reintento'
}

async function marcar(supabase: Supabase, proyectoId: string, fecha: string, enviado: boolean, error?: string) {
  const { error: err } = await supabase.from('alertas_material').update({ enviado, error: error ?? null }).eq('proyecto_id', proyectoId).eq('fecha', fecha).eq('canal', CANAL)
  if (err) console.error('[alertas-material] no se pudo guardar el resultado:', err.message)
}

/** Inicio del día de hoy en México como ISO (para buscar lo que ya se mandó hoy) */
const inicioDeHoyMx = (hoy: string) => new Date(`${hoy}T00:00:00-06:00`).toISOString()

/** ¿Ya hay aviso de campana de hoy para este pedido? (reintento: no se repite lo que sí salió) */
async function campanaDeHoy(supabase: Supabase, proyectoId: string, hoy: string): Promise<boolean> {
  const { count, error } = await supabase.from('notificaciones').select('id', { count: 'exact', head: true })
    .eq('tipo', 'retraso_material').eq('proyecto_id', proyectoId).gte('created_at', inicioDeHoyMx(hoy))
  if (error) throw new Error(`notificaciones: ${error.message}`)
  return (count ?? 0) > 0
}

/** ¿Ya hay mensaje del sistema de hoy en "Materiales" para este pedido? */
async function canalDeHoy(proyectoId: string, hoy: string): Promise<boolean> {
  const sb = supabaseChat()
  const { data: canal } = await sb.from('chat_conversaciones').select('id').eq('clave', CLAVE_MATERIALES).maybeSingle()
  if (!canal) return false
  const { count, error } = await sb.from('chat_mensajes').select('id', { count: 'exact', head: true })
    .eq('conversacion_id', (canal as { id: string }).id).eq('es_sistema', true).eq('proyecto_id', proyectoId).gte('created_at', inicioDeHoyMx(hoy))
  if (error) throw new Error(`chat_mensajes: ${error.message}`)
  return (count ?? 0) > 0
}

/**
 * Revisa los pedidos activos con explosión (o solo `proyectoId`, para pruebas) y manda las alertas que toquen.
 * `baseUrl` arma la liga del mensaje (APP_URL o el dominio de la petición).
 */
export async function revisarMaterialSinPedir(supabase: Supabase, opciones: { baseUrl: string; proyectoId?: string }): Promise<{ hoy: string; reglas: ReturnType<typeof reglasAlerta>; pedidos: ResultadoPedido[] }> {
  const hoy = hoyMexico()
  const reglas = reglasAlerta()
  const base = opciones.baseUrl.replace(/\/+$/, '')

  let consultaP = supabase.from('proyectos').select('id, codigo, nombre, cliente, referencia_sucursal, progreso, fecha_maxima, descripcion, estados:estado_id ( nombre )')
  if (opciones.proyectoId) consultaP = consultaP.eq('id', opciones.proyectoId)
  const { data: proys, error: errP } = await consultaP
  if (errP) throw new Error(`proyectos: ${errP.message}`)
  const activos = (proys ?? []).filter(p => {
    const progreso = Math.max(0, Math.min(100, Math.round(Number(p.progreso) || 0)))
    const e = estadoEntrega(progreso, fechaEntrega(p), relacion(p.estados as unknown as { nombre: string } | null)?.nombre || '', hoy)
    return e === 'en_proceso' || e === 'pendiente' || e === 'atrasado'
  })
  if (!activos.length) return { hoy, reglas, pedidos: [] }

  const { data: exps, error: errE } = await supabase.from('bom_explosiones').select('id, proyecto_id').in('proyecto_id', activos.map(p => p.id))
  if (errE) throw new Error(`bom_explosiones: ${errE.message}`)
  const explosionDe = new Map((exps ?? []).map(e => [String(e.proyecto_id), String(e.id)]))
  const { data: revs, error: errR } = (exps ?? []).length
    ? await supabase.from('bom_revisiones').select('id, explosion_id, numero').in('explosion_id', (exps ?? []).map(e => e.id))
    : { data: [], error: null }
  if (errR) throw new Error(`bom_revisiones: ${errR.message}`)
  const ultima = new Map<string, { id: string; numero: number }>()
  for (const r of revs ?? []) {
    const previa = ultima.get(r.explosion_id)
    if (!previa || r.numero > previa.numero) ultima.set(r.explosion_id, { id: r.id, numero: r.numero })
  }

  const pedidos: ResultadoPedido[] = []
  for (const p of activos) {
    const explosionId = explosionDe.get(p.id)
    const rev = explosionId ? ultima.get(explosionId) : undefined
    if (!explosionId || !rev) continue

    const { data: lins, error: errL } = await supabase
      .from('bom_revision_lineas')
      .select('clave, descripcion, oc, se_compra, fecha_planta, observacion, orden')
      .eq('revision_id', rev.id)
      .order('orden')
    if (errL) throw new Error(`bom_revision_lineas: ${errL.message}`)
    const lineas = (lins ?? []) as LineaAlerta[]
    const conContenido = lineas.filter(lineaConContenido)
    const sinOc = conContenido.filter(sinPedir)
    const detenidas = conContenido.filter(detenidoPorCalidad)
    const faltan = [...sinOc, ...detenidas.filter(l => !sinOc.includes(l))]

    const fechasPlanta = faltan.map(l => l.fecha_planta).filter((f): f is string => !!f).sort()
    const planta = fechasPlanta[0] ?? null
    const diasEnPlanta = planta ? diasEntre(planta, hoy) : null
    const entrega = fechaEntrega(p)
    const diasParaEntrega = entrega ? diasEntre(hoy, entrega) : null

    const porPlanta = diasEnPlanta !== null && diasEnPlanta >= reglas.diasParaPedir
    const porEntrega = diasParaEntrega !== null && diasParaEntrega <= reglas.diasAntesEntrega
    const alertar = faltan.length > 0 && (porPlanta || porEntrega)
    const motivo = !faltan.length
      ? 'Todo el material tiene orden de compra.'
      : alertar
        ? [porPlanta && `${diasEnPlanta} día(s) en planta sin OC (regla: ${reglas.diasParaPedir})`, porEntrega && (diasParaEntrega! < 0 ? 'la entrega ya venció' : `faltan ${diasParaEntrega} día(s) para la entrega (regla: ${reglas.diasAntesEntrega})`)].filter(Boolean).join(' · ')
        : `Falta material, pero todavía no toca alertar: ${diasEnPlanta === null ? 'sin fecha de planta' : `${diasEnPlanta} de ${reglas.diasParaPedir} día(s) en planta`} · ${diasParaEntrega === null ? 'sin fecha de entrega' : `faltan ${diasParaEntrega} día(s) para la entrega (alerta a ${reglas.diasAntesEntrega})`}.`

    const resultado: ResultadoPedido = {
      proyectoId: p.id, explosionId, codigo: p.codigo, total: conContenido.length, sinPedir: sinOc.length, detenidos: detenidas.length,
      diasEnPlanta, diasParaEntrega, alertar, motivo,
    }
    pedidos.push(resultado)
    if (!alertar) continue

    const mensaje = armarMensaje({
      codigo: p.codigo, sucursal: String(p.referencia_sucursal || p.cliente || p.nombre || '').trim(), total: conContenido.length, faltan,
      sinPedir: sinOc.length, detenidos: detenidas.length, planta, diasEnPlanta, entrega, diasParaEntrega,
    })
    resultado.mensaje = mensaje
    const fila = { proyecto_id: p.id, fecha: hoy, mensaje, materiales: faltan.length, destino: 'campana finanzas/compras + canal Materiales' }

    if ((await apartar(supabase, fila)) === 'enviado') { resultado.yaEnviado = true; continue }
    const errores: string[] = []

    /* ── 1. Campana / Avisos de finanzas y compras ── */
    try {
      if (await campanaDeHoy(supabase, p.id, hoy)) resultado.campana = { ok: true, yaEnviado: true }
      else {
        const r = await avisarRol(supabase, ['finanzas', 'compras'], { tipo: 'retraso_material', proyectoId: p.id, remitenteId: null, url: `/erp/bom/${explosionId}`, mensaje })
        resultado.campana = { ok: !r.error, error: r.error, avisados: r.avisados }
        if (r.error) errores.push(`campana: ${r.error}`)
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : 'error desconocido'
      resultado.campana = { ok: false, error: m }
      errores.push(`campana: ${m}`)
    }

    /* ── 2. Mensaje del sistema en el canal "Materiales" (se intenta aunque la campana falle) ── */
    try {
      if (await canalDeHoy(p.id, hoy)) resultado.canal = { ok: true, yaEnviado: true }
      else {
        // Liga neutral: cada perfil cae en su panel (/admin, /erp o /madera)
        await mensajeSistemaMateriales(`${mensaje} · Ver: ${base}/ir/bom/${p.id}`, p.id)
        resultado.canal = { ok: true }
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : 'error desconocido'
      resultado.canal = { ok: false, error: m }
      errores.push(`canal Materiales: ${m}`)
    }

    if (errores.length) console.error(`[alertas-material] ${p.codigo}:`, errores.join(' · '))
    await marcar(supabase, p.id, hoy, !errores.length, errores.length ? errores.join(' · ') : undefined)
  }
  return { hoy, reglas, pedidos }
}
