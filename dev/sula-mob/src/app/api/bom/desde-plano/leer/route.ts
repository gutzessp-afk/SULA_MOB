/**
 * POST /api/bom/desde-plano/leer — multipart { proyecto_id, partida_id, plano (PDF), decision? }
 * Lee el plano de una partida con el flujo de Despiece (analizar-plano, sin cambios) y responde
 * { clave, origen: 'guardado' | 'ia', advertencias }. Si la clave ya tiene despiece y no se sabe si es el mismo PDF:
 * 409 { confirmar: 'leer' } y la página manda decision = 'guardado' | 'leer'.
 * Solo admin (los demás, 403). Límites y registro: src/lib/explosion-desde-plano/leer-plano.ts
 *
 * RUTA: src/app/api/bom/desde-plano/leer/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { esAdmin, supabaseServidor } from '@/lib/admin-api'
import { errorJson } from '@/lib/explosion-servidor'
import { ErrorConfirmarLectura, leerPlano } from '@/lib/explosion-desde-plano/leer-plano'
import { leerPedido, respuestaError } from '@/lib/explosion-desde-plano/servidor'
import { obtenerUsuarioDeSesion } from '@/lib/registrar-actividad'

// Un plano de ~20 hojas tarda alrededor de un minuto
export const maxDuration = 300

export async function POST(request: NextRequest) {
  if (!(await esAdmin())) return errorJson('Solo administradores.', 403)
  const form = await request.formData().catch(() => null)
  const proyecto = String(form?.get('proyecto_id') ?? ''), archivo = form?.get('plano')
  if (!/^[0-9a-f-]{36}$/i.test(proyecto)) return errorJson('Pedido no válido.', 400)
  if (!(archivo instanceof File)) return errorJson('Falta el PDF del plano.', 400)
  if (!archivo.name.toLowerCase().endsWith('.pdf')) return errorJson('El plano debe ser un PDF.', 400)
  try {
    const sb = supabaseServidor()
    const partida = (await leerPedido(sb, proyecto)).partidas.find(p => p.id === form?.get('partida_id'))
    if (!partida) return errorJson('La partida no es de este pedido.', 400)
    const usuario = await obtenerUsuarioDeSesion()
    const decision = form?.get('decision')
    const lectura = await leerPlano(sb, { archivo, decision: decision === 'leer' || decision === 'guardado' ? decision : null, clave: partida.clavePlano, descripcion: partida.descripcion, usuario, url: request.url, signal: request.signal })
    return NextResponse.json(lectura)
  } catch (e) {
    if (e instanceof ErrorConfirmarLectura) return NextResponse.json({ error: e.message, confirmar: 'leer' }, { status: 409 })
    return respuestaError(e, 'leer')
  }
}
