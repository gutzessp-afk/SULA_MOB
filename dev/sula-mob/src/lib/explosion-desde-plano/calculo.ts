/**
 * calculo.ts — despiece de los planos → materiales del pedido
 * ───────────────────────────────────────────────────────────
 * Código normal, sin IA y sin base de datos. Números exactos con decimal.js (nunca float suelto); salen como texto.
 *   extraerPiezas()  piezas × subensamble × partida, agrupadas por material (y la pintura por color)
 *   planCorte()      tramos de tubo, "primero el más largo", contando el corte de sierra
 *   cantidadDe()     cuánto se compra de un material según la unidad de su clave y el modo
 * El despiece da la cantidad de cada subensamble por UN producto (la misma cuenta que la Matriz de Corte).
 *
 * RUTA: src/lib/explosion-desde-plano/calculo.ts
 */

import Decimal from 'decimal.js'
import { z } from 'zod'
import { normalizarMaterial, rasgosDe, type Familia, type Rasgos } from './claves'

export type Modo = 'completa' | 'consumido'
export type Mermas = { lamina: string; inox: string; tubo: string; madera: string }

/** bom_parametros_explosion; estos valores solo se usan si falta la fila */
export const PARAMETROS_BASE: Record<string, string> = {
  tramo_m: '6', corte_sierra_mm: '3', hoja_ancho_m: '1.22', hoja_largo_m: '2.44',
  merma_lamina: '0.10', merma_inox: '0.25', merma_tubo: '0.05', merma_madera: '0.20',
  pintura_m2_por_kg: '5', densidad_acero: '7.85',
  cal_11: '24.41', cal_12: '21.36', cal_13: '18.30', cal_14: '15.26', cal_16: '12.20',
  cal_18: '9.76', cal_20: '7.32', cal_22: '6.10', cal_24: '4.88', cal_26: '3.66',
}
export type Parametros = Record<string, string>

/* ═══ Validación del despiece (zod): lo que no pasa queda en rojo, no se inventa ═══ */

const PiezaZ = z.object({
  descripcion: z.string().trim().min(1),
  material: z.string().trim().min(1),
  cantidad: z.number().finite().nonnegative(),
  largo_mm: z.number().finite().positive().nullable(),
  ancho: z.string(),
  espesor_mm: z.number().finite().positive().nullish().catch(null),
  notas: z.string().catch(''),
  acabado: z.string().nullish().catch(null),
  tipo_material: z.string().nullish().catch(null),
})
const HerrajeZ = z.object({ descripcion: z.string().trim().min(1), sku: z.string().catch(''), cantidad: z.number().finite().nonnegative() })
const SubZ = z.object({ nombre: z.string().catch('SUBENSAMBLE'), cantidad: z.number().int().positive().catch(1), componentes: z.array(z.unknown()).catch([]) })
const BomZ = z.object({ subensambles: z.array(SubZ).catch([]), herrajes: z.array(z.unknown()).catch([]), acabado: z.string().nullish().catch(null) })

export interface PartidaPlano {
  id: string
  clave: string
  descripcion: string
  cantidad: number
  /** null = "Sin plano": no suma materiales */
  bom: unknown
}

/** Dato capturado a mano para una pieza que no lo traía */
export type Medidas = Record<string, { largo?: string; ancho?: string; cantidad?: string }>

export interface PiezaGrupo {
  id: string
  descripcion: string
  partida: string
  /** Piezas en todo el pedido */
  cantidad: string
  largoMm: string | null
  anchoMm: string | null
  falta: ('largo' | 'ancho' | 'cantidad')[]
}

export interface GrupoMaterial {
  id: string
  texto: string
  familia: Familia
  rasgos: Rasgos
  piezas: PiezaGrupo[]
  avisos: string[]
  /** El material del plano trae varios materiales en un texto: no puede quedar en verde solo */
  compuesto: boolean
  /** Piezas que no pasaron la validación */
  invalidas: string[]
}

const num = (t: string | null | undefined): Decimal | null => {
  if (t === null || t === undefined || !/^\s*\d+(\.\d+)?\s*$/.test(t)) return null
  const d = new Decimal(t.trim())
  return d.gt(0) ? d : null
}

/** "531.5", "531.5 mm" → mm. Un perfil ('1 1/4"') no es un ancho en mm */
const anchoEnMm = (t: string) => num(t.replace(/\s*mm\s*$/i, ''))

const DEL_CLIENTE = /\b(SUMINISTRAD\w*|PROPORCIONAD\w*|PROVIST\w*|ENTREGAD\w*)\b[^|]{0,20}\bCLIENTE\b|\bPOR (EL )?CLIENTE\b|\bMATERIAL (DEL )?CLIENTE\b/
const SIN_PINTURA = /LAMINAD|^LP\b|NATURAL|CEPILLAD|SATINAD|CROMAD|GALVANIZ|ANODIZ|INOX|MELAMIN|SIN (PINTURA|ACABADO)/
const COLOR_BASURA = /\b(PINTURA|PINT|EN POLVO|POLVO|ELECTROSTATICA|ELECT|ELEC|POWDER COAT|COLOR|S M A|SMA|S\.M\.A)\b\.?/g

/** Solo el color del acabado: "MT1 - PINTURA EN POLVO NEGRO MATE" → "PINTURA EN POLVO NEGRO MATE" */
export function textoPintura(acabado: string): string | null {
  const t = normalizarMaterial(acabado)
  if (!t) return null
  if (SIN_PINTURA.test(t) && !/PINTURA|PINT\b/.test(t)) return null
  const color = t.replace(/\./g, ' ').replace(COLOR_BASURA, ' ').replace(/^\d+\s+(?=[A-Z])/, '').replace(/\s+/g, ' ').trim()
  return color ? `PINTURA EN POLVO ${color}` : null
}

const PI = Decimal.acos(-1)
const PULGADA = new Decimal('25.4')

/** m² que se pintan de una pieza (tubo: solo por fuera; lámina: 2 caras). null = no se puede saber */
function areaPintada(familia: Familia, r: Rasgos, largo: Decimal | null, ancho: Decimal | null): Decimal | null {
  if (!largo) return null
  if (familia === 'lamina') return ancho ? largo.mul(ancho).mul(2).div(1e6) : null
  if (familia !== 'tubo' && familia !== 'barra') return null
  const lados = r.dims.map(d => new Decimal(d).mul(PULGADA))
  if (!lados.length) return null
  const redondo = r.tipo === 'redondo' || r.tipo === 'alambron'
  const perimetro = redondo ? lados[lados.length - 1].mul(PI) : lados[0].plus(lados[1] ?? lados[0]).mul(2)
  return perimetro.mul(largo).div(1e6)
}

export interface Extraccion {
  grupos: GrupoMaterial[]
  /** Lo marcado "suministrado por cliente": no se incluye */
  delCliente: string[]
  sinPlano: { clave: string; descripcion: string }[]
}

export function extraerPiezas(partidas: PartidaPlano[], medidas: Medidas = {}): Extraccion {
  const grupos = new Map<string, GrupoMaterial>()
  const delCliente: string[] = []
  const sinPlano: Extraccion['sinPlano'] = []
  const grupo = (texto: string, rasgos: Rasgos, sufijo = ''): GrupoMaterial => {
    const id = `${rasgos.familia}|${normalizarMaterial(texto)}${sufijo}`
    const g = grupos.get(id) ?? { id, texto: texto.trim(), familia: rasgos.familia, rasgos, piezas: [], avisos: [], compuesto: false, invalidas: [] }
    grupos.set(id, g)
    return g
  }

  for (const p of partidas) {
    if (p.bom === null || p.bom === undefined) { sinPlano.push({ clave: p.clave, descripcion: p.descripcion }); continue }
    const bom = BomZ.safeParse(p.bom)
    const muebles = new Decimal(Number.isFinite(p.cantidad) && p.cantidad > 0 ? p.cantidad : 0)
    const etiqueta = p.clave || p.descripcion
    if (!bom.success || (!bom.data.subensambles.length && !bom.data.herrajes.length)) {
      grupo(`PLANO DE ${etiqueta}`, rasgosDe('')).invalidas.push('El despiece de este plano no se puede leer o está vacío.')
      continue
    }
    const nombres = new Set(bom.data.subensambles.map(s => normalizarMaterial(s.nombre)))

    bom.data.subensambles.forEach((sub, i) => sub.componentes.forEach((crudo, j) => {
      const id = `${p.id}:${i}:${j}`
      const c = PiezaZ.safeParse(crudo)
      if (!c.success) {
        const nombre = String((crudo as { descripcion?: unknown } | null)?.descripcion ?? 'PIEZA SIN NOMBRE')
        const material = String((crudo as { material?: unknown } | null)?.material ?? '').trim() || `SIN MATERIAL (${nombre})`
        grupo(material, rasgosDe(material)).invalidas.push(`${nombre} (${etiqueta}): ${c.error.issues.map(x => String(x.path[0] ?? 'dato')).join(', ')} no válido.`)
        return
      }
      const pieza = c.data
      // Filas que son un subensamble completo (igual que en la Matriz de Corte)
      if (normalizarMaterial(pieza.material) === 'VARIOS' || (pieza.largo_mm === null && nombres.has(normalizarMaterial(pieza.descripcion)))) return
      if (DEL_CLIENTE.test(normalizarMaterial(`${pieza.material} | ${pieza.notas} | ${pieza.descripcion}`))) {
        delCliente.push(`${pieza.descripcion} · ${pieza.material} (${etiqueta})`)
        return
      }

      const r = rasgosDe(pieza.material)
      // La sección puede venir en el ancho ("2 3/4\"x1\"") y el espesor en su propio campo
      if ((r.familia === 'tubo' || r.familia === 'barra') && !r.dims.length && pieza.ancho) {
        const conAncho = rasgosDe(`${pieza.material} ${pieza.ancho}`)
        if (conAncho.familia === r.familia) r.dims = conAncho.dims
      }
      if ((r.familia === 'tablero' || r.familia === 'vidrio') && r.espesorMm === null) r.espesorMm = pieza.espesor_mm ?? null

      const mano = medidas[id] ?? {}
      const largo = num(mano.largo) ?? (pieza.largo_mm !== null ? new Decimal(pieza.largo_mm) : null)
      const necesitaAncho = ['lamina', 'tablero', 'vidrio'].includes(r.familia)
      const ancho = num(mano.ancho) ?? anchoEnMm(pieza.ancho)
      const porMueble = num(mano.cantidad) ?? (pieza.cantidad > 0 ? new Decimal(pieza.cantidad) : null)
      const falta: PiezaGrupo['falta'] = []
      if (!largo && r.familia !== 'otro') falta.push('largo')
      if (necesitaAncho && !ancho) falta.push('ancho')
      if (!porMueble) falta.push('cantidad')
      const total = (porMueble ?? new Decimal(0)).mul(sub.cantidad).mul(muebles)

      let sufijo = ''
      if (r.familia === 'vidrio' && largo && ancho) {
        r.corteMm = [largo.toNumber(), ancho.toNumber()].sort((a, b) => a - b) as [number, number]
        sufijo = `|${r.corteMm[0]}x${r.corteMm[1]}`
      }
      const g = grupo(sufijo ? `${pieza.material} ${r.corteMm!.join(' X ')} MM` : pieza.material, r, sufijo)
      const t = normalizarMaterial(pieza.material)
      if (r.familia === 'tablero' && /\b(MDF|TRIPLAY|MADERA)\b/.test(t) && /FORRO|LAMINADO|\bLP\b|CUBRECANTO|CUBRE CANTO|TAPIZ/.test(t) && !g.compuesto) {
        g.compuesto = true
        g.avisos.push('El plano trae varios materiales en un solo texto: aquí solo se calcula el tablero; agrega a mano laminado, cubrecanto o tapiz.')
      }
      g.piezas.push({ id, descripcion: `${pieza.descripcion}${sub.cantidad > 1 ? ` (${sub.nombre} ×${sub.cantidad})` : ''}`, partida: etiqueta, cantidad: total.toString(), largoMm: largo?.toString() ?? null, anchoMm: ancho?.toString() ?? null, falta })

      // Pintura: piezas de acero con acabado de pintura
      if (['tubo', 'barra', 'lamina'].includes(r.familia) && !r.inox && !r.aluminio) {
        const color = textoPintura(pieza.acabado ?? bom.data.acabado ?? '')
        if (color) {
          const m2 = areaPintada(r.familia, r, largo, ancho)
          const gp = grupo(color, rasgosDe(color))
          gp.piezas.push({
            id, descripcion: pieza.descripcion, partida: etiqueta, cantidad: total.toString(),
            // Para pintura el "largo" es el área pintada de una pieza en m²
            largoMm: m2?.toString() ?? null, anchoMm: null, falta: m2 && porMueble ? [] : [...new Set([...falta, ...(m2 ? [] : ['largo' as const])])],
          })
        }
      }
    }))

    bom.data.herrajes.forEach((crudo, k) => {
      const id = `${p.id}:h:${k}`
      const h = HerrajeZ.safeParse(crudo)
      if (!h.success) {
        const nombre = String((crudo as { descripcion?: unknown } | null)?.descripcion ?? '').trim() || 'HERRAJE SIN NOMBRE'
        grupo(nombre, rasgosDe(nombre, 'Herrajes')).invalidas.push(`${nombre} (${etiqueta}): dato no válido.`)
        return
      }
      if (DEL_CLIENTE.test(normalizarMaterial(h.data.descripcion))) { delCliente.push(`${h.data.descripcion} (${etiqueta})`); return }
      const cuantos = num(medidas[id]?.cantidad) ?? (h.data.cantidad > 0 ? new Decimal(h.data.cantidad) : null)
      grupo([h.data.descripcion, h.data.sku && !h.data.descripcion.includes(h.data.sku) ? h.data.sku : ''].filter(Boolean).join(' '), { ...rasgosDe(h.data.descripcion, 'Herrajes'), familia: 'herraje' })
        .piezas.push({ id, descripcion: h.data.descripcion, partida: etiqueta, cantidad: (cuantos ?? new Decimal(0)).mul(muebles).toString(), largoMm: null, anchoMm: null, falta: cuantos ? [] : ['cantidad'] })
    })
  }
  return { grupos: [...grupos.values()], delCliente, sinPlano }
}

/* ═══ Plan de corte ═══ */

export interface TramoPlan { veces: number; cortes: { largoMm: string; piezas: number; descripcion: string }[]; sobraMm: string }
export interface PlanCorte { tramos: number; plan: TramoPlan[]; noCaben: string[] }

/**
 * "Primero el más largo": cada pieza va al primer tramo donde cabe. Cada corte gasta `sierraMm`; si lo que
 * sobra es menos que la sierra, el último corte se lo come. Se trabaja en micras enteras (exacto).
 */
export function planCorte(piezas: { largoMm: string; cantidad: string; descripcion: string }[], tramoMm: string, sierraMm: string): PlanCorte {
  const um = (t: string) => new Decimal(t).mul(1000).round().toNumber()
  const sierra = um(sierraMm), capacidad = um(tramoMm) + sierra
  const porLargo = new Map<number, { largoMm: string; cantidad: number; descripcion: string }>()
  const noCaben: string[] = []
  for (const p of piezas) {
    const largo = um(p.largoMm), n = Math.ceil(Number(p.cantidad))
    if (n <= 0) continue
    if (largo + sierra > capacidad) { noCaben.push(`${p.descripcion} (${p.largoMm} mm)`); continue }
    const previa = porLargo.get(largo)
    if (previa) { previa.cantidad += n; if (!previa.descripcion.includes(p.descripcion)) previa.descripcion += `, ${p.descripcion}` }
    else porLargo.set(largo, { largoMm: new Decimal(p.largoMm).toString(), cantidad: n, descripcion: p.descripcion })
  }
  const tramos: { libre: number; cortes: TramoPlan['cortes'] }[] = []
  for (const [largo, p] of [...porLargo].sort((a, b) => b[0] - a[0])) {
    const gasto = largo + sierra
    let faltan = p.cantidad
    const poner = (t: (typeof tramos)[number]) => {
      const k = Math.min(faltan, Math.floor(t.libre / gasto))
      if (k <= 0) return
      t.libre -= k * gasto
      t.cortes.push({ largoMm: p.largoMm, piezas: k, descripcion: p.descripcion })
      faltan -= k
    }
    for (const t of tramos) { if (!faltan) break; poner(t) }
    while (faltan) { const t = { libre: capacidad, cortes: [] }; tramos.push(t); poner(t) }
  }
  // Tramos iguales se juntan ("3 tramos: …")
  const plan = new Map<string, TramoPlan>()
  for (const t of tramos) {
    const llave = t.cortes.map(c => `${c.piezas}x${c.largoMm}`).join('+')
    const previo = plan.get(llave)
    if (previo) previo.veces++
    else plan.set(llave, { veces: 1, cortes: t.cortes, sobraMm: new Decimal(Math.max(0, t.libre - sierra)).div(1000).toString() })
  }
  return { tramos: tramos.length, plan: [...plan.values()], noCaben }
}

/* ═══ Cuánto se compra ═══ */

export type UnidadBase = 'pieza' | 'metro' | 'm2' | 'kilo' | 'litro' | 'pietabla'
export function unidadBase(unidad: string): UnidadBase {
  const u = unidad.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()
  if (/^(kilo|kg|kilogramo)/.test(u)) return 'kilo'
  if (/^(m2|m²|metro cuadrado)/.test(u)) return 'm2'
  if (/^(metro|mt|m)s?$/.test(u)) return 'metro'
  if (/^(litro|lt|l)s?$/.test(u)) return 'litro'
  if (/^(pie tabla|pt)/.test(u)) return 'pietabla'
  return 'pieza'
}

export interface Cantidad {
  /** Texto decimal; null = no se puede calcular (renglón rojo hasta capturarla) */
  cantidad: string | null
  unidad: string
  detalle: string[]
  plan: PlanCorte | null
  problemas: string[]
}

const fijo = (d: Decimal) => d.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toString()
const bonito = (d: Decimal) => d.toDecimalPlaces(d.gt(0) && d.lt('0.001') ? 6 : 3, Decimal.ROUND_HALF_UP).toString()

export function cantidadDe(
  g: { familia: Familia; rasgos: Rasgos; piezas: PiezaGrupo[] },
  destino: { unidad: string; rasgos: Rasgos } | null,
  modo: Modo, mermas: Mermas, parametros: Parametros,
): Cantidad {
  const par = (k: string) => new Decimal(parametros[k] ?? PARAMETROS_BASE[k] ?? 0)
  const u = destino ? unidadBase(destino.unidad) : null
  const r = destino?.rasgos
  const problemas: string[] = [], detalle: string[] = []
  const salida = (cantidad: Decimal | null, unidad: string, plan: PlanCorte | null = null): Cantidad =>
    ({ cantidad: cantidad && problemas.length === 0 ? fijo(cantidad) : null, unidad: destino?.unidad || unidad, detalle, plan, problemas })
  const sinConversion = () => {
    problemas.push(`No se puede pasar este material a "${destino?.unidad}": captura la cantidad.`)
    return salida(null, '')
  }
  const faltan = g.piezas.filter(p => p.falta.length)
  if (faltan.length) problemas.push(`${faltan.length} pieza${faltan.length === 1 ? '' : 's'} sin ${[...new Set(faltan.flatMap(p => p.falta))].join(' / ')} en el plano.`)
  const buenas = g.piezas.filter(p => !p.falta.length)
  const total = (f: (p: PiezaGrupo) => Decimal) => buenas.reduce((s, p) => s.plus(f(p)), new Decimal(0))
  const piezas = total(p => new Decimal(p.cantidad))
  const kgPorM2 = (): Decimal | null => {
    const cal = r?.calibre ?? g.rasgos.calibre
    const tabla = cal !== null && cal !== undefined ? parametros[`cal_${cal}`] ?? PARAMETROS_BASE[`cal_${cal}`] : undefined
    if (tabla) return new Decimal(tabla)
    // Placa: espesor en mm × densidad (kg/dm³) = kg/m²
    const mm = g.rasgos.espesorMm ?? (g.familia === 'lamina' && g.rasgos.dims.length ? g.rasgos.dims[0] * 25.4 : null)
    return mm ? new Decimal(mm).mul(par('densidad_acero')) : null
  }

  if (g.familia === 'tubo' || g.familia === 'barra' || g.familia === 'canto') {
    const netos = total(p => new Decimal(p.largoMm!).mul(p.cantidad)).div(1000)
    const merma = new Decimal(g.familia === 'canto' ? 0 : mermas.tubo)
    const conMerma = netos.mul(merma.plus(1))
    detalle.push(`${bonito(netos)} m netos`)
    if (g.familia === 'canto') {
      if (u === null || u === 'metro') return salida(conMerma, 'Metro')
      return sinConversion()
    }
    const tramo = new Decimal(r?.tramoM ?? par('tramo_m'))
    const kgPorMetro = (): Decimal | null => {
      const kg = kgPorM2()
      const lados = g.rasgos.dims.map(d => new Decimal(d).mul(PULGADA).div(1000))
      if (!kg || !lados.length || g.familia !== 'tubo') return null
      return (g.rasgos.tipo === 'redondo' ? lados[lados.length - 1].mul(PI) : lados[0].plus(lados[1] ?? lados[0]).mul(2)).mul(kg)
    }
    if (modo === 'consumido') {
      detalle.push(`+ ${bonito(merma.mul(100))} % de merma = ${bonito(conMerma)} m`)
      if (u === null || u === 'metro') return salida(conMerma, 'Metro')
      if (u === 'pieza') { detalle.push(`= ${bonito(conMerma.div(tramo))} tramos de ${tramo} m`); return salida(conMerma.div(tramo), 'Pieza') }
      const kg = u === 'kilo' ? kgPorMetro() : null
      return kg ? salida(conMerma.mul(kg), 'Kilo') : sinConversion()
    }
    const plan = planCorte(buenas.map(p => ({ largoMm: p.largoMm!, cantidad: p.cantidad, descripcion: p.descripcion })), tramo.mul(1000).toString(), par('corte_sierra_mm').toString())
    if (plan.noCaben.length) problemas.push(`No cabe en un tramo de ${tramo} m: ${plan.noCaben.slice(0, 3).join(', ')}${plan.noCaben.length > 3 ? '…' : ''}.`)
    detalle.push(`${plan.tramos} tramo${plan.tramos === 1 ? '' : 's'} de ${tramo} m (sierra ${par('corte_sierra_mm')} mm)`)
    if (u === null || u === 'pieza') return salida(new Decimal(plan.tramos), 'Pieza', plan)
    if (u === 'metro') return salida(tramo.mul(plan.tramos), 'Metro', plan)
    const kg = u === 'kilo' ? kgPorMetro() : null
    return kg ? salida(tramo.mul(plan.tramos).mul(kg), 'Kilo', plan) : { ...sinConversion(), plan }
  }

  if (g.familia === 'lamina' || g.familia === 'tablero') {
    const m2 = total(p => new Decimal(p.largoMm!).mul(p.anchoMm!).mul(p.cantidad)).div(1e6)
    const merma = new Decimal(g.familia === 'tablero' ? mermas.madera : g.rasgos.inox ? mermas.inox : mermas.lamina)
    const conMerma = m2.mul(merma.plus(1))
    detalle.push(`${bonito(m2)} m² netos + ${bonito(merma.mul(100))} % de merma = ${bonito(conMerma)} m²`)
    if (u === 'kilo') {
      const kg = kgPorM2()
      if (!kg || g.familia !== 'lamina') return sinConversion()
      detalle.push(`× ${bonito(kg)} kg/m² = ${bonito(m2.mul(kg))} kg netos`)
      return salida(conMerma.mul(kg), 'Kilo')
    }
    if (u === 'm2') return salida(conMerma, 'm²')
    if (u === 'pietabla') {
      const esp = r?.espesorMm ?? g.rasgos.espesorMm
      return esp ? salida(conMerma.div(new Decimal('0.09290304')).mul(new Decimal(esp).div(PULGADA)), 'Pie tabla') : sinConversion()
    }
    if (u !== null && u !== 'pieza') return sinConversion()
    if (u === null && modo === 'consumido') return salida(conMerma, 'm²')
    const [a, l] = r?.hojaM ?? [par('hoja_ancho_m'), par('hoja_largo_m')]
    const ancho = new Decimal(a), largo = new Decimal(l)
    const grandes = buenas.filter(p => {
      const [menor, mayor] = [new Decimal(p.largoMm!), new Decimal(p.anchoMm!)].sort((x, y) => x.cmp(y))
      return menor.gt(ancho.mul(1000)) || mayor.gt(largo.mul(1000))
    })
    if (grandes.length) problemas.push(`No cabe en una hoja de ${ancho} × ${largo} m: ${grandes.slice(0, 3).map(p => `${p.descripcion} (${p.largoMm} × ${p.anchoMm})`).join(', ')}${grandes.length > 3 ? '…' : ''}.`)
    const hojas = conMerma.div(ancho.mul(largo))
    detalle.push(modo === 'completa' ? `${hojas.ceil()} hoja${hojas.ceil().eq(1) ? '' : 's'} de ${ancho} × ${largo} m (por área)` : `= ${bonito(hojas)} hojas de ${ancho} × ${largo} m`)
    return salida(modo === 'completa' ? hojas.ceil() : hojas, 'Pieza')
  }

  if (g.familia === 'pintura') {
    const m2 = total(p => new Decimal(p.largoMm!).mul(p.cantidad))
    detalle.push(`${bonito(m2)} m² pintables ÷ ${par('pintura_m2_por_kg')} m²/kg`)
    if (u !== null && u !== 'kilo') return sinConversion()
    return salida(m2.div(par('pintura_m2_por_kg')), 'Kilo')
  }

  if (g.familia === 'vidrio') {
    const m2 = total(p => new Decimal(p.largoMm!).mul(p.anchoMm!).mul(p.cantidad)).div(1e6)
    detalle.push(`${piezas} pieza${piezas.eq(1) ? '' : 's'} · ${bonito(m2)} m²`)
    if (u === null || u === 'm2') return salida(m2, 'm²')
    return u === 'pieza' ? salida(piezas, 'Pieza') : sinConversion()
  }

  detalle.push(`${piezas} pieza${piezas.eq(1) ? '' : 's'}`)
  if (u === null || u === 'pieza') return salida(piezas, 'Pieza')
  return sinConversion()
}
