/**
 * /api/cron/alertas-material/route.ts
 * ───────────────────────────────────
 * "Posible retraso por falta de material" (src/lib/alertas-material.ts): revisión diaria de todos los
 * pedidos activos. La llama Vercel Cron (vercel.json, 15:00 UTC = 9:00 en México) con
 * Authorization: Bearer ${CRON_SECRET}. Sin él (o sin CRON_SECRET configurado), 401.
 * Avisa solo dentro del sistema: campana / Avisos de finanzas y compras + mensaje en el canal
 * "Materiales" de Mobi. Para probar a mano:
 *   curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/alertas-material
 *
 * Responde { hoy, reglas, pedidos: [{ codigo, sinPedir, detenidos, alertar, motivo, campana, canal }] }
 * con el error real de cada parte.
 *
 * RUTA: src/app/api/cron/alertas-material/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { supabaseServidor } from '@/lib/admin-api'
import { revisarMaterialSinPedir } from '@/lib/alertas-material'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function autorizadoCron(request: NextRequest): boolean {
  const secreto = process.env.CRON_SECRET
  if (!secreto) return false
  const esperado = Buffer.from(`Bearer ${secreto}`)
  const recibido = Buffer.from(request.headers.get('authorization') ?? '')
  return esperado.length === recibido.length && timingSafeEqual(esperado, recibido)
}

export async function GET(request: NextRequest) {
  if (!autorizadoCron(request)) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  try {
    const r = await revisarMaterialSinPedir(supabaseServidor(), { baseUrl: process.env.APP_URL || request.nextUrl.origin })
    const alertas = r.pedidos.filter(p => p.alertar)
    const estado = (p: (typeof alertas)[number]) =>
      p.yaEnviado ? 'ya avisado hoy' : `campana ${p.campana?.ok ? 'ok' : `error ${p.campana?.error}`} · canal ${p.canal?.ok ? 'ok' : `error ${p.canal?.error}`}`
    console.log(`[cron alertas-material] ${r.hoy}: ${r.pedidos.length} pedido(s) revisado(s), ${alertas.length} con alerta${alertas.length ? ` (${alertas.map(p => `${p.codigo}: ${estado(p)}`).join(' | ')})` : ''}`)
    return NextResponse.json(r)
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : 'Error desconocido'
    console.error('[cron alertas-material]', mensaje)
    return NextResponse.json({ error: mensaje }, { status: 500 })
  }
}
