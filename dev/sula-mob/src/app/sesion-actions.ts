'use server'

/**
 * sesion-actions.ts — id del usuario con el que se dibuja la página (sesión firmada, rol de la base).
 * El layout del admin se lo pasa a MobiChat como `usuarioPagina` para detectar si la sesión cambió
 * en otra pestaña. (/erp y /madera lo sacan de sus propias acciones de sesión.)
 *
 * RUTA: src/app/sesion-actions.ts
 */

import { sesionVerificada } from '@/lib/sesion'

export async function idSesionPagina(): Promise<string | null> {
  return (await sesionVerificada())?.id ?? null
}
