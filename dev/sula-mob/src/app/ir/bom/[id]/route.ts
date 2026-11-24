/**
 * /ir/bom/[id] — liga neutral a la explosión de un pedido, para el chat, Avisos, campanas y el aviso
 * automático de material sin pedir. Nadie arma ligas /admin/... para otros perfiles: esta ruta lee la
 * sesión (firmada, rol de la base) y manda a cada quien a SU panel:
 *   admin → /admin/bom/{explosión} · compras, finanzas, almacén → /erp/bom/{explosión} · madera → /madera/bom/{explosión}
 *   sin sesión → /login · sin acceso (operador, o el pedido no tiene explosión) → su panel con ?aviso=sin-acceso
 * [id] puede ser el id del proyecto (pedido) o el de su explosión (ligas viejas /admin/bom/<explosión>).
 *
 * RUTA: src/app/ir/bom/[id]/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { supabaseServidor } from '@/lib/admin-api'
import { esAdmin, panelDe, ROLES_ERP_SESION, sesionVerificada } from '@/lib/sesion'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const sesion = await sesionVerificada()
  if (!sesion) return NextResponse.redirect(new URL('/login', request.url))

  const rol = sesion.rol
  const base = esAdmin(sesion) ? '/admin' : (ROLES_ERP_SESION as readonly string[]).includes(rol) ? '/erp' : rol === 'madera' ? '/madera' : null
  const sinAcceso = () => NextResponse.redirect(new URL(`${panelDe(rol)}?aviso=sin-acceso`, request.url))
  if (!base || !/^[0-9a-f-]{36}$/i.test(id)) return sinAcceso()

  // ¿Es una explosión, o un proyecto con explosión?
  const sb = supabaseServidor()
  const { data: porId } = await sb.from('bom_explosiones').select('id').eq('id', id).maybeSingle()
  const explosionId = porId?.id ?? (await sb.from('bom_explosiones').select('id').eq('proyecto_id', id).limit(1).maybeSingle()).data?.id
  if (!explosionId) return sinAcceso()
  return NextResponse.redirect(new URL(`${base}/bom/${explosionId}`, request.url))
}
