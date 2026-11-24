'use server'

/**
 * Acciones del panel del área de madera (/madera).
 *
 * sesionPanel() → nombre y rol de la sesión para la barra superior. Solo lee la cookie
 * `sula_session` (httpOnly, el navegador no la puede leer directo).
 *
 * RUTA: src/app/madera/actions.ts
 */

import { sesionVerificada } from '@/lib/sesion'

export interface SesionPanel {
  /** id de usuarios (MobiChat lo compara con la sesión del servidor) */
  id: string
  nombre: string
  correo: string
  rol: string
}

export async function sesionPanel(): Promise<SesionPanel | null> {
  // Sesión firmada + rol de la base (src/lib/sesion.ts)
  const s = await sesionVerificada()
  if (!s) return null
  try {
    const rol = s.rol
    if (rol !== 'madera' && rol !== 'admin') return null
    return {
      id: s.id,
      nombre: String(s.nombre || s.username || s.correo || (rol === 'admin' ? 'Administrador' : 'Área de Madera')),
      correo: String(s.correo ?? ''),
      rol,
    }
  } catch {
    return null
  }
}
