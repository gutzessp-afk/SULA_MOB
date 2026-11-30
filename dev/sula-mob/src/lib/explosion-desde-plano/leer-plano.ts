/**
 * leer-plano.ts — leer el PDF de un plano para la explosión (solo servidor)
 * ──────────────────────────────────────────────────────────────────────────
 * /api/analizar-plano ya lee con Claude (ANTHROPIC_API_KEY; modelo: ANTHROPIC_PLANO_MODEL o el de esa ruta) y
 * guarda el despiece por clave. Aquí SOLO se llama, sin cambiarla, y se agrega:
 *   · si la clave ya tiene despiece, se regresa ese y no se llama a la IA
 *   · máximo de páginas y de lecturas por día (parámetros ia_max_paginas e ia_max_llamadas_dia)
 *   · cada lectura queda en activity_log (bom_plano_ia): clave, páginas, quién y costo ESTIMADO
 * El PDF no se guarda ni se escribe en logs.
 *
 * RUTA: src/lib/explosion-desde-plano/leer-plano.ts
 */

import { NextRequest } from 'next/server'
import { PDFDocument } from 'pdf-lib'
import { POST as analizarPlano } from '@/app/api/analizar-plano/route'
import { fechaHoy } from '@/lib/entregas'
import type { Supabase } from '@/lib/explosion-servidor'
import { ErrorPlano, leerParametros, limite } from './servidor'

const MAX_BYTES = 4.4 * 1024 * 1024
export const TIPO_LECTURA = 'bom_plano_ia'

// Dólares por millón de tokens, solo para el estimado. analizar-plano no regresa los tokens reales.
const PRECIOS: [RegExp, number, number][] = [[/opus-5-5/, 4, 20], [/sonnet-5/, 2, 10], [/haiku-5-5/, 0.1, 0.5]]
const TOKENS_POR_PAGINA = 3000
const TOKENS_INSTRUCCIONES = 6000

function estimar(paginas: number, caracteresBom: number) {
  const modelo = process.env.ANTHROPIC_PLANO_MODEL || 'claude-sonnet-5-5'
  const precio = PRECIOS.find(([re]) => re.test(modelo))
  const entrada = paginas * TOKENS_POR_PAGINA + TOKENS_INSTRUCCIONES, salida = Math.round(caracteresBom / 3)
  return { modelo, tokens_entrada_aprox: entrada, tokens_salida_aprox: salida, costo_usd_aprox: precio ? Math.round(((entrada * precio[1] + salida * precio[2]) / 1e6) * 10000) / 10000 : null }
}

export interface Lectura { clave: string; origen: 'guardado' | 'ia'; advertencias: string[] }

export async function leerPlano(sb: Supabase, d: { archivo: File; clave: string; descripcion: string; usuario: { id: string; nombre: string }; url: string; signal: AbortSignal }): Promise<Lectura> {
  const { data: guardado, error } = await sb.from('plantilla_despiece').select('clave').eq('clave', d.clave).maybeSingle()
  if (error) throw new Error(error.message)
  if (guardado) return { clave: d.clave, origen: 'guardado', advertencias: ['Esta clave ya tiene despiece: se usó el guardado, sin leer el PDF. Si el plano cambió, actualízalo en Despiece.'] }

  if (d.archivo.size > MAX_BYTES) throw new ErrorPlano('El PDF pesa más de 4.4 MB; redúcelo o divídelo.', 413)
  let paginas: number
  try {
    paginas = (await PDFDocument.load(await d.archivo.arrayBuffer(), { ignoreEncryption: true })).getPageCount()
  } catch {
    throw new ErrorPlano('El archivo no es un PDF válido.', 400)
  }
  const parametros = await leerParametros(sb)
  const maxPaginas = limite(parametros, 'ia_max_paginas'), maxDia = limite(parametros, 'ia_max_llamadas_dia')
  if (paginas > maxPaginas) throw new ErrorPlano(`El plano tiene ${paginas} páginas; el máximo es ${maxPaginas}.`, 400)

  const { count, error: errC } = await sb.from('activity_log').select('id', { count: 'exact', head: true }).eq('tipo', TIPO_LECTURA).gte('created_at', `${fechaHoy()}T00:00:00-06:00`)
  if (errC) throw new Error(errC.message)
  if ((count ?? 0) >= maxDia) throw new ErrorPlano(`Ya se leyeron ${maxDia} planos con IA hoy (límite diario).`, 429)

  // Se registra ANTES de llamar: si no se puede registrar, no se gasta
  const base = { clave: d.clave, archivo: d.archivo.name.slice(0, 120), paginas, resultado: 'iniciada' }
  const { data: fila, error: errI } = await sb.from('activity_log')
    .insert({ tipo: TIPO_LECTURA, usuario_id: d.usuario.id || null, usuario_nombre: d.usuario.nombre, referencia_tipo: 'plano', detalle: base }).select('id').single()
  if (errI) throw new ErrorPlano(`No se pudo registrar la lectura, así que no se llamó a la IA: ${errI.message}`, 500)
  const cerrar = async (detalle: Record<string, unknown>) => {
    const { error: errU } = await sb.from('activity_log').update({ detalle: { ...base, ...detalle } }).eq('id', fila.id)
    if (errU) console.error('[leer-plano] no se pudo completar el registro:', errU.message)
  }

  const form = new FormData()
  form.set('plano', d.archivo)
  form.set('clave', d.clave)
  form.set('descripcion', d.descripcion)
  let r: { source?: string; bom?: unknown; advertencias?: string[]; error?: string } = {}
  let estado = 500
  try {
    const respuesta = await analizarPlano(new NextRequest(d.url, { method: 'POST', body: form, signal: d.signal }))
    estado = respuesta.status
    r = await respuesta.json()
  } catch (e) {
    await cerrar({ resultado: 'error', error: e instanceof Error ? e.message.slice(0, 200) : 'error' })
    throw e
  }
  if (estado >= 400 || !r.bom) {
    await cerrar({ resultado: 'error', error: String(r.error ?? estado).slice(0, 200) })
    throw new ErrorPlano(r.error || 'No se pudo leer el plano.', estado >= 400 ? estado : 500)
  }
  await cerrar({ resultado: r.source ?? 'ok', ...estimar(paginas, JSON.stringify(r.bom).length) })
  return { clave: d.clave, origen: r.source === 'cache' ? 'guardado' : 'ia', advertencias: r.advertencias ?? [] }
}
