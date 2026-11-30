/**
 * POST /api/bom/desde-plano/identificar — multipart { plano (PDF) } → { oc, claves, sugeridos }
 * ¿Qué es este PDF? Sin IA y sin guardar nada: primero se ve si es una orden de compra (leerOrdenCompra); si no,
 * se buscan claves SULA en el nombre y en el texto, y los pedidos activos que las traen. Solo admin (los demás, 403).
 *
 * RUTA: src/app/api/bom/desde-plano/identificar/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { esAdmin, supabaseServidor } from '@/lib/admin-api'
import { leerOrdenCompra, textoDePdf } from '@/lib/explosion-oc'
import { errorJson } from '@/lib/explosion-servidor'
import { clavesDeTexto, pedidosConClave, respuestaError } from '@/lib/explosion-desde-plano/servidor'

const MAX_BYTES = 4.4 * 1024 * 1024

export async function POST(request: NextRequest) {
  if (!(await esAdmin())) return errorJson('Solo administradores.', 403)
  const archivo = (await request.formData().catch(() => null))?.get('plano')
  if (!(archivo instanceof File)) return errorJson('Falta el PDF.', 400)
  if (!archivo.name.toLowerCase().endsWith('.pdf')) return errorJson('El archivo debe ser un PDF.', 400)
  if (archivo.size > MAX_BYTES) return errorJson('El PDF pesa más de 4.4 MB; redúcelo o divídelo.', 413)
  try {
    const bytes = new Uint8Array(await archivo.arrayBuffer())
    // Un plano puede no traer texto (dibujo): no es un error
    const texto = await textoDePdf(bytes).catch(() => '')
    let oc: { folio: string } | null = null
    try {
      oc = { folio: leerOrdenCompra(texto, archivo.name).folio }
    } catch {
      // No es una orden de compra
    }
    const claves = oc ? [] : [...new Set([...clavesDeTexto(archivo.name), ...clavesDeTexto(texto).slice(0, 10)])]
    return NextResponse.json({ oc, claves, sugeridos: await pedidosConClave(supabaseServidor(), claves) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return respuestaError(e, 'identificar')
  }
}
