/**
 * registrar-actividad.ts
 * ──────────────────────
 * Registra eventos en la tabla activity_log (página Historial, /admin/despiece/historial):
 * entradas y salidas, pedidos creados y completados, planos analizados o actualizados.
 * Solo en el servidor.
 *
 * Nunca interrumpe a quien lo llama: si el registro falla, se anota en consola y se devuelve el error (null = ok).
 *
 * RUTA: src/lib/registrar-actividad.ts
 */

import { sesionVerificada } from '@/lib/sesion'
import { supabaseServidor } from '@/lib/admin-api'

export const TIPOS_ACTIVIDAD = [
  'login', 'logout', 'pedido_creado', 'pedido_completado', 'pedido_cancelado', 'pedido_reactivado',
  'plano_analizado', 'plano_actualizado', 'despiece_generado',
  'bom_iniciado', 'bom_completado',
  // Explosión desde plano: REV-00 generada y cada lectura de plano con IA (src/lib/explosion-desde-plano)
  'bom_desde_plano', 'bom_plano_ia',
  // Estados de FINANZAS y ALMACÉN de una partida de la explosión (src/app/api/bom/revisiones/compras)
  'bom_estado_pago', 'bom_estado_almacen', 'bom_observacion',
] as const

export type TipoActividad = (typeof TIPOS_ACTIVIDAD)[number]

export interface RegistroActividad {
  tipo: TipoActividad
  usuarioId?: string
  usuarioNombre?: string
  referenciaId?: string
  referenciaTipo?: 'proyecto' | 'plano'
  detalle?: Record<string, unknown>
}

export async function registrarActividad(registro: RegistroActividad): Promise<string | null> {
  try {
    const { error } = await supabaseServidor().from('activity_log').insert({
      tipo: registro.tipo,
      usuario_id: registro.usuarioId || null,
      usuario_nombre: registro.usuarioNombre || 'Sistema',
      referencia_id: registro.referenciaId || null,
      referencia_tipo: registro.referenciaTipo || null,
      detalle: registro.detalle || {},
    })
    if (error) console.error('[registrarActividad]', registro.tipo, error.message)
    return error?.message ?? null
  } catch (err) {
    console.error('[registrarActividad]', registro.tipo, err)
    return err instanceof Error ? err.message : 'error desconocido'
  }
}

/** Usuario de la cookie de sesión. Los admins de Supabase Auth no traen nombre: se usa su correo */
export async function obtenerUsuarioDeSesion(): Promise<{ id: string; nombre: string }> {
  // Sesión firmada y verificada (src/lib/sesion.ts); sin sesión válida no hay id
  const s = await sesionVerificada()
  if (!s) return { id: '', nombre: 'Desconocido' }
  return { id: s.id, nombre: s.nombre || s.username || String(s.correo ?? '').split('@')[0] || 'Admin' }
}
