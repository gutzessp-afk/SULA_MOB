/**
 * vista-previa.ts — la tabla del paso 4: materiales con clave, cantidad, costo y color de confianza
 * ──────────────────────────────────────────────────────────────────────────────────────────────
 * La usan igual /calcular (no guarda) y /confirmar (recalcula con lo mismo antes de guardar): el navegador no
 * manda renglones ya hechos, solo lo que el admin eligió. Sin base de datos.
 *   verde = clave segura (alias, descripción igual o elegida por el admin) · ámbar = sugerida por parecido
 *   rojo  = sin clave, o le falta una medida o cantidad
 *
 * RUTA: src/lib/explosion-desde-plano/vista-previa.ts
 */

import Decimal from 'decimal.js'
import { buscarClave, normalizarMaterial, prepararCatalogo, rasgosDe, type Confianza, type Familia, type MaterialCatalogo } from './claves'
import { cantidadDe, extraerPiezas, type GrupoMaterial, type Medidas, type Mermas, type Modo, type Parametros, type PartidaPlano, type PiezaGrupo, type PlanCorte } from './calculo'

export interface Eleccion { clave: string; descripcion?: string; unidad?: string; clasificacion?: string; costo?: string }
export interface Edicion { cantidad?: string; unidad?: string; quitar?: boolean }
export interface Agregado { clave: string; descripcion: string; unidad: string; clasificacion: string; costo: string; cantidad: string }

export interface EntradaVista {
  partidas: PartidaPlano[]
  catalogo: MaterialCatalogo[]
  alias: Map<string, string>
  parametros: Parametros
  modo: Modo
  mermas: Mermas
  /** id del grupo → clave con la que quedó en la revisión anterior (para que el mismo plano dé lo mismo) */
  previas?: Record<string, string>
  /** id del grupo (material del plano) → clave que eligió el admin */
  elecciones: Record<string, Eleccion>
  /** id del renglón → cantidad o unidad a mano, o quitado */
  ediciones: Record<string, Edicion>
  medidas: Medidas
  agregados: Agregado[]
}

export interface RenglonVista {
  id: string
  grupos: string[]
  /** Como lo dice el plano */
  textos: string[]
  familia: Familia
  confianza: Confianza
  motivo: 'alias' | 'exacta' | 'parecida' | 'ninguna' | 'elegida' | 'agregada'
  clave: string
  descripcion: string
  unidad: string
  clasificacion: string
  moneda: string
  costo: string
  cantidad: string | null
  cantidadCalculada: string | null
  editada: boolean
  estimado: string
  opciones: MaterialCatalogo[]
  problemas: string[]
  avisos: string[]
  detalle: string[]
  plan: PlanCorte | null
  piezas: PiezaGrupo[]
}

export interface VistaPrevia {
  renglones: RenglonVista[]
  quitados: { id: string; texto: string }[]
  delCliente: string[]
  sinPlano: { clave: string; descripcion: string }[]
  resumen: { materiales: number; verdes: number; ambar: number; rojos: number; sinPlano: number; sinCosto: number; total: string }
}

const CLASIFICACION: Record<Familia, string> = {
  tubo: 'Acero', barra: 'Acero', lamina: 'Acero', tablero: 'Madera', canto: 'Madera', vidrio: 'Accesorios', pintura: 'Pintura', herraje: 'Herrajes', otro: 'Herrajes',
}
const ORDEN: Familia[] = ['lamina', 'tubo', 'barra', 'pintura', 'tablero', 'canto', 'vidrio', 'herraje', 'otro']
export const esDecimal = (t: unknown): t is string => typeof t === 'string' && /^\d{1,9}(\.\d{1,6})?$/.test(t.trim())
const positivo = (t: string | undefined) => (esDecimal(t) && new Decimal(t).gt(0) ? new Decimal(t).toString() : null)

export function calcularVista(e: EntradaVista): VistaPrevia {
  const { grupos, delCliente, sinPlano } = extraerPiezas(e.partidas, e.medidas)
  const catalogo = prepararCatalogo(e.catalogo)
  const porClave = new Map(e.catalogo.map(m => [m.clave, m]))

  // Clave de cada material del plano; los que caen en la misma clave se suman en un renglón
  const armados = new Map<string, { grupos: GrupoMaterial[]; confianza: Confianza; motivo: RenglonVista['motivo']; material: MaterialCatalogo | null; opciones: MaterialCatalogo[] }>()
  for (const g of grupos) {
    const b = buscarClave(g.texto, g.rasgos, catalogo, e.alias)
    const elegida = e.elecciones[g.id]
    let material = b.clave ? porClave.get(b.clave) ?? null : null
    let confianza = b.confianza
    let motivo: RenglonVista['motivo'] = b.motivo
    const previa = e.previas?.[g.id] ? porClave.get(e.previas[g.id]) : undefined
    if (previa && (b.motivo === 'parecida' || b.motivo === 'ninguna')) { material = previa; confianza = 'ambar'; motivo = 'parecida' }
    if (elegida?.clave.trim()) {
      const clave = elegida.clave.trim()
      material = porClave.get(clave) ?? {
        clave, descripcion: elegida.descripcion?.trim() || g.texto, unidad: elegida.unidad?.trim() || cantidadDe(g, null, e.modo, e.mermas, e.parametros).unidad,
        clasificacion: elegida.clasificacion?.trim() || CLASIFICACION[g.familia], moneda: 'Peso Mexicano', costo: esDecimal(elegida.costo) ? elegida.costo : '0',
      }
      confianza = 'verde'
      motivo = 'elegida'
    } else if (g.compuesto && confianza === 'verde') confianza = 'ambar'
    const llave = material ? `${g.familia}|${material.clave}` : g.id
    const previo = armados.get(llave)
    if (!previo) { armados.set(llave, { grupos: [g], confianza, motivo, material, opciones: b.opciones }); continue }
    previo.grupos.push(g)
    // El renglón vale lo que su material menos seguro
    if (previo.confianza === 'verde' && confianza !== 'verde') { previo.confianza = confianza; previo.motivo = motivo }
    previo.opciones = [...new Map([...previo.opciones, ...b.opciones].map(m => [m.clave, m])).values()].slice(0, 3)
  }

  const quitados: VistaPrevia['quitados'] = []
  const renglones: RenglonVista[] = []
  for (const a of armados.values()) {
    const primero = a.grupos[0]
    const id = a.grupos.map(g => g.id).sort()[0]
    const textos = [...new Set(a.grupos.map(g => g.texto))]
    const edicion = e.ediciones[id] ?? {}
    if (edicion.quitar) { quitados.push({ id, texto: a.material?.descripcion ?? textos[0] }); continue }
    const piezas = a.grupos.flatMap(g => g.piezas)
    const unidadEditada = edicion.unidad?.trim()
    const destino = a.material ? { unidad: unidadEditada || a.material.unidad, rasgos: rasgosDe(a.material.descripcion, a.material.clasificacion) } : unidadEditada ? { unidad: unidadEditada, rasgos: primero.rasgos } : null
    const c = cantidadDe({ familia: primero.familia, rasgos: primero.rasgos, piezas }, destino, e.modo, e.mermas, e.parametros)
    const problemas = [...c.problemas, ...a.grupos.flatMap(g => g.invalidas)]
    const aMano = positivo(edicion.cantidad)
    const calculada = problemas.length || !c.cantidad || new Decimal(c.cantidad).lte(0) ? null : c.cantidad
    if (!calculada && !problemas.length) problemas.push('La cantidad salió en cero: revisa la cantidad de la partida o captúrala.')
    const cantidad = aMano ?? calculada
    const costo = a.material?.costo ?? '0'
    renglones.push({
      id, grupos: a.grupos.map(g => g.id), textos, familia: primero.familia,
      confianza: !a.material || !cantidad ? 'rojo' : a.confianza,
      motivo: a.motivo,
      clave: a.material?.clave ?? '', descripcion: a.material?.descripcion ?? textos[0],
      unidad: unidadEditada || a.material?.unidad || c.unidad, clasificacion: a.material?.clasificacion || CLASIFICACION[primero.familia],
      moneda: a.material?.moneda || 'Peso Mexicano', costo,
      cantidad, cantidadCalculada: calculada, editada: !!aMano,
      estimado: cantidad ? new Decimal(costo).mul(cantidad).toDecimalPlaces(2).toString() : '0',
      opciones: a.opciones, problemas: a.material ? problemas : ['Sin clave de Click Balance: elígela.', ...problemas],
      avisos: [...a.grupos.flatMap(g => g.avisos), ...(aMano && c.problemas.length ? ['Cantidad capturada a mano.'] : [])],
      detalle: c.detalle, plan: c.plan, piezas,
    })
  }
  renglones.sort((x, y) => ORDEN.indexOf(x.familia) - ORDEN.indexOf(y.familia) || x.clave.localeCompare(y.clave))
  e.agregados.forEach((m, i) => {
    const cat = porClave.get(m.clave.trim())
    const cantidad = positivo(m.cantidad), costo = esDecimal(m.costo) ? m.costo : cat?.costo ?? '0'
    const problemas = [!m.clave.trim() && 'Sin clave.', !m.descripcion.trim() && 'Sin descripción.', !cantidad && 'Sin cantidad.'].filter((x): x is string => !!x)
    renglones.push({
      id: `agregado:${i}`, grupos: [], textos: [], familia: 'otro', confianza: problemas.length ? 'rojo' : 'verde', motivo: 'agregada',
      clave: m.clave.trim(), descripcion: m.descripcion.trim(), unidad: m.unidad.trim() || 'Pieza', clasificacion: m.clasificacion.trim(), moneda: cat?.moneda || 'Peso Mexicano', costo,
      cantidad, cantidadCalculada: null, editada: true, estimado: cantidad ? new Decimal(costo).mul(cantidad).toDecimalPlaces(2).toString() : '0',
      opciones: [], problemas, avisos: [], detalle: ['Agregado a mano'], plan: null, piezas: [],
    })
  })

  const cuenta = (c: Confianza) => renglones.filter(r => r.confianza === c).length
  return {
    renglones, quitados, delCliente, sinPlano,
    resumen: {
      materiales: renglones.length, verdes: cuenta('verde'), ambar: cuenta('ambar'), rojos: cuenta('rojo'), sinPlano: sinPlano.length,
      sinCosto: renglones.filter(r => Number(r.costo) === 0).length,
      total: renglones.reduce((s, r) => s.plus(r.estimado), new Decimal(0)).toFixed(2),
    },
  }
}

/** Lo que se aprende al confirmar: materiales del plano cuya clave eligió, cambió o confirmó el admin */
export function aliasNuevos(vista: VistaPrevia, elecciones: Record<string, Eleccion>, partidas: PartidaPlano[], medidas: Medidas): { texto: string; clave: string }[] {
  const textoDe = new Map(extraerPiezas(partidas, medidas).grupos.map(g => [g.id, normalizarMaterial(g.texto)]))
  const vivos = new Map(vista.renglones.flatMap(r => r.grupos.map(g => [g, r.clave] as const)))
  return Object.entries(elecciones).flatMap(([id, el]) => {
    const texto = textoDe.get(id), clave = vivos.get(id)
    return texto && clave && clave === el.clave.trim() ? [{ texto, clave }] : []
  })
}
