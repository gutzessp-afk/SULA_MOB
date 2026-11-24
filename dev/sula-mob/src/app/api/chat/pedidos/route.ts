/**
 * /api/chat/pedidos — GET → { pedidos: [{ proyectoId, codigo, nombre, explosionId }] }
 * Para el botón "📎 Pedido" y para volver link un "PED-3492" escrito en el chat: cada pedido con su
 * explosión (si tiene). La página arma la liga según el perfil (/admin/bom, /erp/bom o /madera/bom).
 *
 * RUTA: src/app/api/chat/pedidos/route.ts
 */

import { NextResponse } from 'next/server'
import { supabaseServidor } from '@/lib/admin-api'
import { respuestaError, sesionChat } from '@/lib/chat'

export async function GET() {
  try {
    await sesionChat()
    const sb = supabaseServidor()
    const [{ data: proys, error }, { data: exps, error: errE }] = await Promise.all([
      sb.from('proyectos').select('id, codigo, nombre, referencia_sucursal, created_at').order('created_at', { ascending: false }).limit(500),
      sb.from('bom_explosiones').select('id, proyecto_id'),
    ])
    if (error) throw new Error(`proyectos: ${error.message}`)
    if (errE) throw new Error(`bom_explosiones: ${errE.message}`)
    const explosionDe = new Map((exps ?? []).map(e => [String(e.proyecto_id), String(e.id)]))
    return NextResponse.json({
      pedidos: (proys ?? []).filter(p => p.codigo).map(p => ({
        proyectoId: String(p.id), codigo: String(p.codigo), nombre: String(p.referencia_sucursal || p.nombre || ''), explosionId: explosionDe.get(String(p.id)) ?? null,
      })),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return respuestaError(e)
  }
}
