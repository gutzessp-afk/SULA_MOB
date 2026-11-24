/**
 * sesion.ts
 * ─────────
 * Sesión del servidor: la cookie firmada (src/lib/sesion-firma.ts) + el rol REAL leído de la base.
 *
 *   sesionVerificada()  → { id, rol, nombre, … } o null. El rol NO se toma de la cookie: con el id
 *                         firmado se lee de usuarios + roles (caché de 60 s por usuario). Usuario
 *                         borrado o inactivo = sin sesión. Si su rol cambió, vale el de la base.
 *   esAdmin(sesion)     → la única regla de "es admin": rol 'admin' en la base (hoy Gibrán y Oskar).
 *   panelDe(rol)        → la página de inicio de cada perfil (su panel).
 *
 * Solo servidor (usa next/headers en sesionVerificada; rolEnBase sirve también en el proxy).
 *
 * RUTA: src/lib/sesion.ts
 */

import { cookies } from 'next/headers'
import { createClient } from '@supabase/supabase-js'
import { COOKIE_SESION, normalizarRol, verificarValorSesion, type SesionFirmada } from './sesion-firma'

export interface Sesion extends SesionFirmada {
  /** Rol normalizado, leído de la base */
  rol: string
}

const CACHE_MS = 60_000
const cache = new Map<string, { hasta: number; fila: { rol: string; activo: boolean; nombre: string } | null }>()

function cliente() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
    { auth: { persistSession: false } },
  )
}

/** Rol y estado del usuario en la base (caché 60 s). null = no existe en usuarios */
export async function rolEnBase(id: string): Promise<{ rol: string; activo: boolean; nombre: string } | null> {
  const ahora = Date.now()
  const c = cache.get(id)
  if (c && c.hasta > ahora) return c.fila
  const { data, error } = await cliente().from('usuarios').select('nombre, apellidos, activo, roles ( nombre )').eq('id', id).maybeSingle()
  if (error) {
    // Sin poder confirmar el rol no se da acceso (se falla cerrado); no se guarda en caché
    console.error('[sesion] no se pudo leer el rol:', error.message)
    return null
  }
  const rel = data?.roles as unknown as { nombre: string } | { nombre: string }[] | null
  const fila = data
    ? { rol: normalizarRol(Array.isArray(rel) ? rel[0]?.nombre : rel?.nombre), activo: data.activo !== false, nombre: `${data.nombre ?? ''} ${data.apellidos ?? ''}`.trim() }
    : null
  cache.set(id, { hasta: ahora + CACHE_MS, fila })
  return fila
}

/** Cookie firmada + rol de la base. null = sin sesión válida (al login) */
export async function sesionDeValor(valor: string | undefined | null): Promise<Sesion | null> {
  const firmada = await verificarValorSesion(valor)
  if (!firmada || !/^[0-9a-f-]{36}$/i.test(firmada.id)) return null
  const fila = await rolEnBase(firmada.id)
  if (!fila || !fila.activo || !fila.rol) return null
  return { ...firmada, rol: fila.rol, nombre: fila.nombre || firmada.nombre }
}

/** Sesión de la petición actual (rutas de la API, server actions, componentes de servidor) */
export async function sesionVerificada(): Promise<Sesion | null> {
  try {
    return await sesionDeValor((await cookies()).get(COOKIE_SESION)?.value)
  } catch {
    return null
  }
}

/** La única regla de admin: rol 'admin' en la base */
export const esAdmin = (s: Pick<Sesion, 'rol'> | null | undefined): boolean => normalizarRol(s?.rol) === 'admin'

export const ROLES_ERP_SESION = ['compras', 'finanzas', 'almacen'] as const

/** Panel de cada perfil */
export function panelDe(rol: string | null | undefined): string {
  const r = normalizarRol(rol)
  if (r === 'admin') return '/admin/dashboard'
  if (r === 'madera') return '/madera'
  if ((ROLES_ERP_SESION as readonly string[]).includes(r)) return '/erp'
  return '/operator'
}
