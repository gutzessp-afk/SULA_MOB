/**
 * servidor.ts — lo que la explosión desde plano lee de la base (solo servidor)
 * ─────────────────────────────────────────────────────────────────────────────
 * Parámetros (bom_parametros_explosion), alias (bom_alias_materiales), catálogo de claves (bom_revision_lineas)
 * y los despieces guardados (plantilla_despiece). Arma la entrada de calcularVista() con lo que eligió el admin:
 * el navegador nunca manda despieces, costos del catálogo ni renglones ya calculados.
 *
 * RUTA: src/lib/explosion-desde-plano/servidor.ts
 */

import { z } from 'zod'
import { estaCancelado } from '@/lib/entregas'
import type { Supabase } from '@/lib/explosion-servidor'
import { PARAMETROS_BASE, type Parametros, type PartidaPlano } from './calculo'
import { normalizarMaterial, type MaterialCatalogo } from './claves'
import type { EntradaVista } from './vista-previa'

/** Error con mensaje para la pantalla */
export class ErrorPlano extends Error {
  constructor(mensaje: string, readonly status: number) { super(mensaje) }
}

const Texto = (max: number) => z.string().max(max)
const Decimal = z.string().regex(/^(\d{1,9}(\.\d{0,6})?)?$/)
const MAX = 500
const registro = <T extends z.ZodType>(valor: T) => z.record(Texto(400), valor).refine(r => Object.keys(r).length <= MAX, 'Demasiados datos')

export const SolicitudZ = z.object({
  proyecto_id: z.uuid(),
  modo: z.enum(['completa', 'consumido']).default('completa'),
  /** Fracción (0.10 = 10 %); lo que no venga sale de los parámetros */
  mermas: z.object({ lamina: Decimal, inox: Decimal, tubo: Decimal, madera: Decimal }).partial().default({}),
  /** id de partida → clave del despiece guardado; null o ausente = "Sin plano" */
  planos: registro(Texto(120).nullable()).default({}),
  elecciones: registro(z.object({ clave: Texto(60), descripcion: Texto(300).optional(), unidad: Texto(40).optional(), clasificacion: Texto(60).optional(), costo: Decimal.optional() })).default({}),
  ediciones: registro(z.object({ cantidad: Decimal.optional(), unidad: Texto(40).optional(), quitar: z.boolean().optional() })).default({}),
  medidas: registro(z.object({ largo: Decimal.optional(), ancho: Decimal.optional(), cantidad: Decimal.optional() })).default({}),
  agregados: z.array(z.object({ clave: Texto(60), descripcion: Texto(300), unidad: Texto(40), clasificacion: Texto(60), costo: Decimal, cantidad: Decimal })).max(100).default([]),
})
export type Solicitud = z.infer<typeof SolicitudZ>

type Pagina = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
async function todas<T>(pedir: (desde: number, hasta: number) => Pagina): Promise<T[]> {
  const filas: T[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await pedir(i, i + 999)
    if (error) throw new Error(error.message)
    filas.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) return filas
  }
}

/** Límites: se pueden cambiar agregando la fila en bom_parametros_explosion */
export const LIMITES = { max_partidas: 50, ia_max_paginas: 60, ia_max_llamadas_dia: 30 }

export async function leerParametros(sb: Supabase): Promise<Parametros> {
  const { data, error } = await sb.from('bom_parametros_explosion').select('clave, valor')
  if (error) throw new Error(`parámetros: ${error.message}`)
  return { ...PARAMETROS_BASE, ...Object.fromEntries((data ?? []).map(p => [p.clave, String(p.valor)])) }
}
export const limite = (p: Parametros, clave: keyof typeof LIMITES) => {
  const n = Number(p[clave])
  // 0 = apagado (por ejemplo, ia_max_llamadas_dia = 0 no deja leer planos con IA)
  return p[clave] !== undefined && Number.isFinite(n) && n >= 0 ? Math.floor(n) : LIMITES[clave]
}

/** Claves que ya aparecieron en explosiones, con su última descripción y su último costo mayor que 0 */
export async function leerCatalogo(sb: Supabase): Promise<MaterialCatalogo[]> {
  const filas = await todas<{ clave: string; descripcion: string; unidad: string; clasificacion: string; moneda: string; costo: number | string }>((a, b) => sb
    .from('bom_revision_lineas').select('id, clave, descripcion, unidad, clasificacion, moneda, costo, created_at')
    .neq('clave', '').order('created_at', { ascending: false }).order('id').range(a, b))
  const porClave = new Map<string, MaterialCatalogo>()
  for (const f of filas) {
    const clave = String(f.clave).trim()
    if (!clave || !String(f.descripcion ?? '').trim()) continue
    const previo = porClave.get(clave)
    if (!previo) porClave.set(clave, { clave, descripcion: f.descripcion.trim(), unidad: f.unidad || 'Pieza', clasificacion: f.clasificacion || '', moneda: f.moneda || 'Peso Mexicano', costo: String(f.costo ?? 0) })
    else if (Number(previo.costo) === 0 && Number(f.costo) > 0) { previo.costo = String(f.costo); previo.moneda = f.moneda || previo.moneda }
  }
  return [...porClave.values()]
}

export async function leerAlias(sb: Supabase): Promise<Map<string, string>> {
  const filas = await todas<{ texto_normal: string; clave: string }>((a, b) => sb.from('bom_alias_materiales').select('id, texto_normal, clave').order('id').range(a, b))
  return new Map(filas.map(f => [f.texto_normal, f.clave]))
}

export interface PedidoPlano { id: string; codigo: string; nombre: string; partidas: { id: string; clave: string; descripcion: string; cantidad: number; clavePlano: string }[] }

const CLAVE_SULA = /\d-\d-\d{4}-\d{3,4}/
/**
 * Clave con la que se guarda el despiece de una partida. Las partidas sin clave SULA ("P1", "S/M") llevan el
 * pedido, para que el plano de un pedido no se confunda con el de otro.
 */
export const claveDePlano = (codigo: string, clave: string) => CLAVE_SULA.exec(clave)?.[0] ?? `${codigo} ${clave}`.trim()

export async function leerPedido(sb: Supabase, proyectoId: string): Promise<PedidoPlano> {
  const { data: p, error } = await sb.from('proyectos').select('id, codigo, nombre, progreso, estados:estado_id ( nombre )').eq('id', proyectoId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!p) throw new ErrorPlano('El pedido no existe.', 404)
  if (estaCancelado(p)) throw new ErrorPlano('El pedido está dado de baja.', 409)
  if ((Number(p.progreso) || 0) >= 100) throw new ErrorPlano('El pedido ya está terminado.', 409)
  const { data: exp, error: errE } = await sb.from('bom_explosiones').select('id').eq('proyecto_id', proyectoId).maybeSingle()
  if (errE) throw new Error(errE.message)
  if (exp) {
    const { count, error: errR } = await sb.from('bom_revisiones').select('id', { count: 'exact', head: true }).eq('explosion_id', exp.id)
    if (errR) throw new Error(errR.message)
    if (count) throw new ErrorPlano('Este pedido ya tiene explosión: solo se genera desde plano cuando no hay ninguna revisión.', 409)
  }
  const { data: partidas, error: errP } = await sb.from('partidas').select('id, clave, descripcion, cantidad').eq('proyecto_id', proyectoId).order('orden', { ascending: true })
  if (errP) throw new Error(errP.message)
  return {
    id: p.id, codigo: p.codigo, nombre: p.nombre,
    partidas: (partidas ?? []).map(x => ({ id: x.id, clave: x.clave ?? '', descripcion: x.descripcion ?? '', cantidad: Number(x.cantidad) || 0, clavePlano: claveDePlano(p.codigo, x.clave ?? '') })),
  }
}

/** Todo lo que necesita calcularVista(), leído de la base */
export async function armarEntrada(sb: Supabase, s: Solicitud): Promise<{ pedido: PedidoPlano; entrada: EntradaVista }> {
  const [pedido, parametros, catalogo, alias] = await Promise.all([leerPedido(sb, s.proyecto_id), leerParametros(sb), leerCatalogo(sb), leerAlias(sb)])
  const claves = [...new Set(pedido.partidas.map(p => s.planos[p.id]).filter((c): c is string => !!c))]
  if (!claves.length && !s.agregados.length) throw new ErrorPlano('Elige el plano de al menos una partida.', 400)
  const conPlano = pedido.partidas.filter(p => s.planos[p.id]).length
  if (conPlano > limite(parametros, 'max_partidas')) throw new ErrorPlano(`Máximo ${limite(parametros, 'max_partidas')} partidas con plano por cálculo.`, 400)
  const boms = new Map<string, unknown>()
  if (claves.length) {
    const { data, error } = await sb.from('plantilla_despiece').select('clave, bom').in('clave', claves)
    if (error) throw new Error(error.message)
    for (const f of data ?? []) boms.set(f.clave, f.bom)
  }
  const falta = claves.find(c => !boms.has(c))
  if (falta) throw new ErrorPlano(`Ya no existe el despiece de ${falta}: vuelve a elegir el plano.`, 409)
  const partidas: PartidaPlano[] = pedido.partidas.map(p => ({ id: p.id, clave: p.clave, descripcion: p.descripcion, cantidad: p.cantidad, bom: s.planos[p.id] ? boms.get(s.planos[p.id]!) : null }))
  const merma = (t: string | undefined, clave: string) => t || parametros[clave]
  return {
    pedido,
    entrada: {
      partidas, catalogo, alias, parametros, modo: s.modo,
      mermas: { lamina: merma(s.mermas.lamina, 'merma_lamina'), inox: merma(s.mermas.inox, 'merma_inox'), tubo: merma(s.mermas.tubo, 'merma_tubo'), madera: merma(s.mermas.madera, 'merma_madera') },
      elecciones: s.elecciones, ediciones: s.ediciones, medidas: s.medidas, agregados: s.agregados,
    },
  }
}

/** Guarda los alias; devuelve el error o null */
export async function guardarAlias(sb: Supabase, nuevos: { texto: string; clave: string }[], usuario: string): Promise<string | null> {
  for (const a of new Map(nuevos.map(n => [normalizarMaterial(n.texto), n.clave]))) {
    const { data: previo, error } = await sb.from('bom_alias_materiales').select('id, clave, veces').eq('texto_normal', a[0]).maybeSingle()
    if (error) return error.message
    const { error: errG } = previo
      ? await sb.from('bom_alias_materiales').update({ clave: a[1], veces: previo.clave === a[1] ? (Number(previo.veces) || 0) + 1 : 1, updated_at: new Date().toISOString() }).eq('id', previo.id)
      : await sb.from('bom_alias_materiales').insert({ texto_normal: a[0], clave: a[1], veces: 1, creado_por: usuario })
    if (errG) return errG.message
  }
  return null
}

/** Respuesta de error de las rutas: los nuestros con su mensaje; los demás, sin detalles de la base */
export function respuestaError(e: unknown, donde: string): Response {
  if (e instanceof ErrorPlano) return Response.json({ error: e.message }, { status: e.status })
  console.error(`[bom/desde-plano] ${donde}:`, e instanceof Error ? e.message : e)
  return Response.json({ error: 'No se pudo completar. Intenta de nuevo.' }, { status: 500 })
}
