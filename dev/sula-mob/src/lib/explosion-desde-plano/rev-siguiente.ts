/**
 * rev-siguiente.ts — la siguiente revisión a partir de la actual + el plano
 * ─────────────────────────────────────────────────────────────────────────
 * Sin base de datos. Compara los renglones calculados del plano con las líneas de la revisión actual:
 *   · clave nueva → se agrega · la puso el plano y cambió → se actualiza · la puso el plano y ya no sale → se quita
 *   · clave del ingeniero: si los planos cubren TODAS las partidas manda el plano; si cubren solo algunas, la
 *     cantidad de la hoja es de todo el pedido y no se sabe cuánto es de estas partidas, así que se DEJA y se
 *     avisa; el admin decide por renglón: dejar · usar la del plano · sumar
 *   · las del ingeniero nunca se quitan (aviso), ni una del plano que ya tiene OC, pago o recepción
 * Lo que aportó el plano a cada clave se guarda por clave en encabezado.desde_plano.aplicado: así el mismo plano
 * otra vez no cambia nada y un plano nuevo solo mueve su parte (cantidad = actual − aporte anterior + aporte nuevo).
 *
 * RUTA: src/lib/explosion-desde-plano/rev-siguiente.ts
 */

import Decimal from 'decimal.js'

export type Decision = 'dejar' | 'plano' | 'sumar'
/** Lo que el plano aportó a una clave; `creada` = el renglón lo puso el plano (no el ingeniero) */
export type Aplicado = Record<string, { cantidad: string; creada: boolean }>

export interface LineaActual {
  id: string
  clave: string
  descripcion: string
  unidad: string
  cantidad: number | string
  oc?: string | null
  almacen?: boolean | null
  estado_pago?: string | null
  estado_almacen?: string | null
  cantidad_recibida?: number | string | null
}

export interface MaterialPlano {
  clave: string
  descripcion: string
  unidad: string
  clasificacion: string
  moneda: string
  costo: string
  cantidad: string
  /** Clave sugerida por parecido, sin confirmar */
  sugerida: boolean
}

export interface Cambio {
  clave: string
  descripcion: string
  unidad: string
  tipo: 'agregado' | 'cambio' | 'quitado' | 'decidir'
  /** Línea de la revisión actual (null = agregado) */
  lineaId: string | null
  antes: string | null
  despues: string | null
  /** Lo que calcula el plano */
  plano: string | null
  /** Solo si el admin puede decidir (clave del ingeniero) */
  decision: Decision | null
  nota: string
}

export interface Siguiente {
  cambios: Cambio[]
  avisos: string[]
  resumen: { agregados: number; cambiaron: number; quitados: number; avisos: number; porDecidir: number }
  sinCambios: boolean
  /** Para confirmar: cantidades nuevas por id de línea, líneas que se quitan y materiales que se agregan */
  cantidades: Record<string, string>
  quitar: string[]
  agregar: MaterialPlano[]
  aplicado: Aplicado
}

const llave = (clave: string) => clave.trim().toUpperCase()
const dec = (v: unknown) => new Decimal(String(v ?? 0) || 0)
const enCompras = (l: LineaActual) => !!String(l.oc ?? '').trim() || !!l.almacen || dec(l.cantidad_recibida).gt(0)
  || (!!l.estado_pago && l.estado_pago !== 'PENDIENTE DE PAGO') || (!!l.estado_almacen && l.estado_almacen !== 'PENDIENTE DE RECIBIR')

/** Varios renglones del plano con la misma clave y unidad se suman */
function porClave(materiales: MaterialPlano[]): Map<string, MaterialPlano> {
  const m = new Map<string, MaterialPlano>()
  for (const x of materiales) {
    const previo = m.get(llave(x.clave))
    m.set(llave(x.clave), previo ? { ...previo, cantidad: dec(previo.cantidad).plus(x.cantidad).toString(), sugerida: previo.sugerida || x.sugerida } : { ...x })
  }
  return m
}

export function armarSiguiente(d: {
  lineas: LineaActual[]
  materiales: MaterialPlano[]
  aplicado: Aplicado
  /** Los planos cubren todas las partidas del pedido */
  cubreTodo: boolean
  decisiones: Record<string, Decision>
}): Siguiente {
  const plano = porClave(d.materiales)
  const aplicado = new Map(Object.entries(d.aplicado).map(([k, v]) => [llave(k), v]))
  const deLinea = new Map<string, LineaActual[]>()
  for (const l of d.lineas) if (l.clave.trim()) deLinea.set(llave(l.clave), [...(deLinea.get(llave(l.clave)) ?? []), l])

  const cambios: Cambio[] = []
  const avisos: string[] = []
  const cantidades: Record<string, string> = {}
  const quitar: string[] = []
  const agregar: MaterialPlano[] = []
  const nuevoAplicado: Aplicado = {}
  const total = (ls: LineaActual[]) => ls.reduce((s, l) => s.plus(dec(l.cantidad)), new Decimal(0))

  /** Deja el total de la clave en `nuevo` moviendo solo su primera línea; false si no se puede */
  const poner = (ls: LineaActual[], nuevo: Decimal): boolean => {
    const primera = dec(ls[0].cantidad).plus(nuevo.minus(total(ls)))
    if (primera.lte(0)) return false
    cantidades[ls[0].id] = primera.toDecimalPlaces(4).toString()
    return true
  }
  const notaCompras = (ls: LineaActual[]) => {
    const oc = ls.map(l => String(l.oc ?? '').trim()).filter(Boolean).join(', ')
    return oc ? `Ya tiene OC ${oc}.` : ls.some(enCompras) ? 'Ya tiene pago o recepción.' : ''
  }

  for (const [k, m] of plano) {
    const ls = deLinea.get(k)
    const previo = aplicado.get(k)
    const T = dec(m.cantidad)
    if (!ls) {
      if (previo) {
        avisos.push(`${m.clave} ${m.descripcion}: el plano la pide (${T} ${m.unidad}), pero se quitó o se cambió a mano en la hoja. No se vuelve a agregar.`)
        nuevoAplicado[k] = previo
        continue
      }
      agregar.push(m)
      nuevoAplicado[k] = { cantidad: T.toString(), creada: true }
      cambios.push({ clave: m.clave, descripcion: m.descripcion, unidad: m.unidad, tipo: 'agregado', lineaId: null, antes: null, despues: T.toString(), plano: T.toString(), decision: null, nota: '' })
      continue
    }
    const A = total(ls), l = ls[0]
    const base = { clave: l.clave, descripcion: l.descripcion, unidad: l.unidad, lineaId: l.id, antes: A.toString(), plano: T.toString() }
    if (l.unidad.trim().toLowerCase() !== m.unidad.trim().toLowerCase()) {
      avisos.push(`${l.clave} ${l.descripcion}: en la hoja está en ${l.unidad} y el plano la calcula en ${m.unidad} (${T}). Se deja como está.`)
      if (previo) nuevoAplicado[k] = previo
      continue
    }
    if (previo) {
      const nuevo = A.minus(previo.cantidad).plus(T)
      if (nuevo.eq(A)) { nuevoAplicado[k] = previo; continue }
      if (!poner(ls, nuevo)) {
        avisos.push(`${l.clave} ${l.descripcion}: el plano pasó de ${previo.cantidad} a ${T}, pero la hoja dice ${A}. Se deja como está; revísala.`)
        nuevoAplicado[k] = previo
        continue
      }
      nuevoAplicado[k] = { cantidad: T.toString(), creada: previo.creada }
      cambios.push({ ...base, tipo: 'cambio', despues: nuevo.toString(), decision: null, nota: notaCompras(ls) })
      continue
    }
    if (A.eq(T)) continue
    const decision: Decision = d.decisiones[k] ?? (d.cubreTodo ? 'plano' : 'dejar')
    const nuevo = decision === 'plano' ? T : decision === 'sumar' ? A.plus(T) : A
    if (decision !== 'dejar' && poner(ls, nuevo)) {
      nuevoAplicado[k] = { cantidad: T.toString(), creada: false }
      cambios.push({ ...base, tipo: 'cambio', despues: nuevo.toString(), decision, nota: notaCompras(ls) })
    } else {
      const poco = !d.cubreTodo && T.gt(A) ? ' El plano pide más que todo lo de la hoja.' : ''
      cambios.push({ ...base, tipo: 'decidir', despues: A.toString(), decision: 'dejar', nota: `La puso el ingeniero: ${A}${d.cubreTodo ? '' : ' para todo el pedido'}; el plano calcula ${T}${d.cubreTodo ? '' : ' para estas partidas'}.${poco} ${notaCompras(ls)}`.trim() })
    }
  }

  // Lo que había aportado un plano y ya no sale
  for (const [k, previo] of aplicado) {
    if (plano.has(k)) continue
    const ls = deLinea.get(k)
    if (!ls) continue
    const A = total(ls), l = ls[0], resto = A.minus(previo.cantidad)
    if (!previo.creada) {
      avisos.push(`El plano ya no trae ${l.clave} ${l.descripcion}; la puso el ingeniero, revisa si se quita.`)
      nuevoAplicado[k] = previo
    } else if (ls.some(enCompras)) {
      avisos.push(`El plano ya no trae ${l.clave} ${l.descripcion}, pero no se quita: ${notaCompras(ls).toLowerCase()}`)
      nuevoAplicado[k] = previo
    } else if (resto.gt(0)) {
      poner(ls, resto)
      cambios.push({ clave: l.clave, descripcion: l.descripcion, unidad: l.unidad, tipo: 'cambio', lineaId: l.id, antes: A.toString(), despues: resto.toString(), plano: null, decision: null, nota: 'El plano ya no la pide; queda lo que se agregó a mano.' })
    } else {
      quitar.push(...ls.map(x => x.id))
      cambios.push({ clave: l.clave, descripcion: l.descripcion, unidad: l.unidad, tipo: 'quitado', lineaId: l.id, antes: A.toString(), despues: null, plano: null, decision: null, nota: '' })
    }
  }
  // Con todas las partidas cubiertas: lo del ingeniero que el plano no pide (empaque, consumibles…) se avisa
  if (d.cubreTodo) {
    for (const [k, ls] of deLinea) {
      if (!plano.has(k) && !aplicado.has(k)) avisos.push(`El plano no trae ${ls[0].clave} ${ls[0].descripcion}; la puso el ingeniero, revisa si se quita.`)
    }
  }

  const cuenta = (t: Cambio['tipo']) => cambios.filter(c => c.tipo === t).length
  const orden = { decidir: 0, agregado: 1, cambio: 2, quitado: 3 }
  cambios.sort((a, b) => orden[a.tipo] - orden[b.tipo] || a.clave.localeCompare(b.clave))
  return {
    cambios, avisos, cantidades, quitar, agregar, aplicado: nuevoAplicado,
    resumen: { agregados: cuenta('agregado'), cambiaron: cuenta('cambio'), quitados: cuenta('quitado'), avisos: avisos.length, porDecidir: cuenta('decidir') },
    sinCambios: !agregar.length && !quitar.length && !Object.keys(cantidades).length,
  }
}
