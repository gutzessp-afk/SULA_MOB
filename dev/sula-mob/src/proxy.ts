/**
 * proxy.ts
 * ────────
 * Quién entra a cada panel. La sesión es la cookie FIRMADA (src/lib/sesion-firma.ts) y el rol se lee
 * de la base (src/lib/sesion.ts, caché 60 s): cambiar la cookie a mano o pegar una del formato viejo
 * manda al login.
 *
 *   /admin/**     solo admin                                → los demás, a SU panel
 *   /erp/**       compras, finanzas, almacén (+ admin)      → los demás, a su panel
 *   /madera/**    madera (+ admin): dashboard, proyectos, compras, bom, subir → los demás, a su panel
 *   /operator/**  como estaba: todos menos madera y perfiles ERP (que van a su panel)
 * Las rutas /api/** no pasan por aquí (matcher): cada ruta revisa la sesión verificada y el rol dentro
 * de la ruta y responde 401/403 en JSON (src/lib/admin-api.ts, src/lib/chat.ts).
 *
 * RUTA: src/proxy.ts
 */

import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { COOKIE_SESION } from '@/lib/sesion-firma'
import { esAdmin, panelDe, ROLES_ERP_SESION, sesionDeValor } from '@/lib/sesion'

const ERP = ROLES_ERP_SESION as readonly string[]

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const sesion = await sesionDeValor(request.cookies.get(COOKIE_SESION)?.value)

  // Sin sesión válida (falta, alterada, vencida, formato viejo, usuario inactivo): al login y se borra la cookie
  if (!sesion) {
    const r = NextResponse.redirect(new URL('/login', request.url))
    if (request.cookies.has(COOKIE_SESION)) r.cookies.delete(COOKIE_SESION)
    return r
  }

  const rol = sesion.rol
  const aSuPanel = () => NextResponse.redirect(new URL(panelDe(rol), request.url))

  // /admin: solo admin
  if (pathname.startsWith('/admin')) return esAdmin(sesion) ? NextResponse.next() : aSuPanel()

  // Área de madera: solo su panel
  if (rol === 'madera') return pathname.startsWith('/madera') ? NextResponse.next() : aSuPanel()

  // Perfiles ERP: solo /erp
  if (ERP.includes(rol)) return pathname.startsWith('/erp') ? NextResponse.next() : aSuPanel()

  // /erp y /madera: además de su perfil, solo el admin (puede revisarlos)
  if ((pathname.startsWith('/erp') || pathname.startsWith('/madera')) && !esAdmin(sesion)) return aSuPanel()

  return NextResponse.next()
}

export const config = {
  matcher: ['/admin/:path*', '/operator/:path*', '/madera/:path*', '/erp/:path*'],
}
