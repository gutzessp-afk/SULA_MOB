/**
 * claves.ts — encontrar la CLAVE de Click Balance de un material del plano
 * ────────────────────────────────────────────────────────────────────────
 * Orden: ① alias aprendido ② descripción igual a la de una explosión real (normalizada) → verde
 *        ③ parecido: misma familia, medidas y calibre → ámbar con las 3 mejores ④ nada → rojo.
 * El catálogo son las claves que ya aparecieron en explosiones (bom_revision_lineas).
 * Sin base de datos y sin IA.
 *
 * RUTA: src/lib/explosion-desde-plano/claves.ts
 */

export type Familia = 'tubo' | 'barra' | 'lamina' | 'tablero' | 'canto' | 'vidrio' | 'pintura' | 'herraje' | 'otro'

export interface MaterialCatalogo {
  clave: string
  descripcion: string
  unidad: string
  clasificacion: string
  moneda: string
  /** Último costo conocido, como texto decimal ('0' = no hay) */
  costo: string
}

export interface Rasgos {
  familia: Familia
  /** redondo · cuadrado · solera · angulo · desplegado · mdf · melamina… ('' = no se sabe) */
  tipo: string
  calibre: number | null
  /** Sección en pulgadas, de menor a mayor */
  dims: number[]
  espesorMm: number | null
  /** Vidrio o placa cortados a medida: [menor, mayor] en mm */
  corteMm: [number, number] | null
  inox: boolean
  aluminio: boolean
  /** Hoja en metros [ancho, largo] si la descripción la trae */
  hojaM: [number, number] | null
  /** Largo del tramo en metros si la descripción lo trae */
  tramoM: number | null
}

/** Mayúsculas, sin acentos ni dobles espacios; C.18 = C 18 = CAL 18 → C18; sin el código del plano ("LM1 - ") */
export function normalizarMaterial(texto: unknown): string {
  return String(texto ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/(\d),(?=\d)/g, '$1.').replace(/[“”″]|''/g, '"').replace(/×/g, 'X').replace(/[’‘´`]/g, "'")
    .replace(/^\s*[A-Z]{1,3}-?\d{1,2}\s+-\s+/, '')
    .replace(/\b(?:PULGADAS?|PULG|IN)\b\.?/g, '"').replace(/\s+"/g, '"')
    .replace(/\b(?:CALIBRE|CAL|C)\s*[.\-]?\s*(\d{1,2})(?![\d/.]\d|\d|\s*\/|\s*CM|\s*MM)"?/g, 'C$1 ')
    .replace(/[^A-Z0-9/."'Ø]+/g, ' ')
    .replace(/(^|\s)\.+(?=\s|$)/g, ' ').replace(/([A-Z])\.(?=\s|$|[A-Z])/g, '$1 ')
    .replace(/\s+/g, ' ').trim()
}

const NUM = String.raw`(?:\d+[ .]\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)`

/** '1 1/2' · '1.1/4' · '3/4' · '2.5' → pulgadas */
export function pulgadas(t: string): number {
  const mixto = /^(\d+)[ .](\d+)\/(\d+)$/.exec(t.trim())
  if (mixto) return Number(mixto[1]) + Number(mixto[2]) / Number(mixto[3])
  const fraccion = /^(\d+)\/(\d+)$/.exec(t.trim())
  if (fraccion) return Number(fraccion[1]) / Number(fraccion[2])
  return Number(t)
}

function familiaDe(t: string, clasificacion = ''): Familia {
  const c = clasificacion.toUpperCase()
  if (/^(CUBRE ?CANTO|CANTO|CHAPACINTA|CC )/.test(t)) return 'canto'
  if (c === 'HERRAJES' || c === 'ILUMINACION' || c === 'ILUMINACIÓN' || c === 'EMPAQUE') {
    if (/^ACRILICO/.test(t)) return 'tablero'
    if (/^(BARRA|ANGULO|SOLERA)\b/.test(t)) return 'barra'
    return 'herraje'
  }
  if (/^(PINTURA|ESMALTE|LACA)\b/.test(t)) return 'pintura'
  if (/\bACRILICO\b/.test(t)) return 'tablero'
  if (/\b(VIDRIO|ESPEJO|CRISTAL)\b/.test(t)) return 'vidrio'
  if (/\b(MDF|MELAMINA|TRIPLAY|FENOLICO|AGLOMERADO|MADERA|ACRILICO|TROVICEL|ESPUMADO|PANELART|POLICARBONATO)\b|\bLAMINADO\b|^LP\b|^PANEL\b|SUPERFICIE SOLIDA/.test(t)) return 'tablero'
  if (/^(LAM|LAMINA|PLACA)\b|\bLAMINA\b|\bDESPLEGAD/.test(t)) return 'lamina'
  if (/\b(ALAMBRON|MACIZO|BARRA|SOLERA|ANGULO|VARILLA)\b|^(ALUMINIO )?REDONDO\b|^B RED\b|^PERFIL DE ALUM|\bALUMINIO REDONDO\b/.test(t)) return 'barra'
  if (/^T (CUA|REC|RED)|^TUBO\b|\bPTR\b|^PERFIL\b/.test(t)) return /\bPVC\b|FLEXIBLE/.test(t) ? 'herraje' : 'tubo'
  return 'otro'
}

const TIPOS_TABLERO: [RegExp, string][] = [
  [/PANELART/, 'panelart'], [/HIDROFUGO/, 'hidrofugo'], [/MELAMINA|\bMEL\b|ROBLE MERIDA MDF/, 'melamina'], [/ENCHAPAD/, 'enchapado'],
  [/^(MADERA )?MDF/, 'mdf'], [/\bLAMINADO\b|^LP\b/, 'laminado'], [/FENOLICO/, 'fenolico'], [/TRIPLAY/, 'triplay'], [/ACRILICO/, 'acrilico'],
  [/TROVICEL|ESPUMADO/, 'pvc'], [/SUPERFICIE SOLIDA/, 'superficie'], [/PANEL RANURADO/, 'ranurado'], [/MACIZA/, 'maciza'], [/MDF/, 'mdf'],
]

/** Lo que se puede saber de un material por su texto */
export function rasgosDe(textoCrudo: string, clasificacion = ''): Rasgos {
  const t = normalizarMaterial(textoCrudo)
  const familia = familiaDe(t, clasificacion)
  const calibre = /(?:^|\s)C(\d{1,2})(?=\s|$)/.exec(t)
  // Sin el calibre, las hojas (122X244, 4' X 8') ni los largos en metros: lo que queda es la sección
  let resto = t.replace(/(?:^|\s)C\d{1,2}(?=\s|$)/g, ' ').replace(/\bA ?36\b/g, ' ')

  let hojaM: Rasgos['hojaM'] = null
  const pies = /(\d+)\s*'\s*X\s*(\d+)\s*'?/.exec(resto)
  const enCm = /\b(122|1\.22|1220)\s*(?:CM|M|MM)?\s*X\s*(244|2\.44|2440|305|3\.05)(?!\d)/.exec(resto)
  const alReves = /\b(2440)\s*X\s*(1220)\b/.exec(resto)
  const enMetros = (n: string) => (Number(n) > 1000 ? Number(n) / 1000 : Number(n) > 10 ? Number(n) / 100 : Number(n))
  if (pies) hojaM = [pies[1], pies[2]].map(n => (Number(n) === 4 ? 1.22 : Number(n) === 8 ? 2.44 : Number(n) === 10 ? 3.05 : Math.round(Number(n) * 30.48) / 100)).sort((a, b) => a - b) as [number, number]
  else if (enCm) hojaM = [enMetros(enCm[1]), enMetros(enCm[2])]
  else if (alReves) hojaM = [1.22, 2.44]
  for (const m of [pies, enCm, alReves]) if (m) resto = resto.replace(m[0], ' ')
  // "4 X 10" de una lámina sin la marca de pies
  const sinMarca = familia === 'lamina' ? /\b(4)\s*X\s*(8|10)\b/.exec(resto) : null
  if (sinMarca && !hojaM) { hojaM = [1.22, sinMarca[2] === '8' ? 2.44 : 3.05]; resto = resto.replace(sinMarca[0], ' ') }

  let tramoM: number | null = null
  const largo = familia === 'tubo' || familia === 'barra' || familia === 'canto' ? /(?:^|\s)(\d+(?:\.\d+)?)\s*(?:M|MTS?|METROS?)(?=\s|$)/.exec(resto) : null
  if (largo && Number(largo[1]) >= 1) { tramoM = Number(largo[1]); resto = resto.replace(largo[0], ' ') }

  const mm = /(\d+(?:\.\d+)?)\s*MM\b/.exec(resto)
  let espesorMm = mm ? Number(mm[1]) : null
  if (espesorMm === null && familia === 'tablero') {
    const suelto = [...resto.matchAll(/(?:^|\s)(\d{1,2})(?=\s|$)/g)].map(m => Number(m[1])).find(n => n >= 2 && n <= 45)
    espesorMm = suelto ?? null
  }

  let corteMm: Rasgos['corteMm'] = null
  if (familia === 'vidrio') {
    const c = /(\d{2,4}(?:\.\d+)?)\s*(?:MM)?\s*X\s*(\d{2,4}(?:\.\d+)?)/.exec(resto)
    if (c) corteMm = [Number(c[1]), Number(c[2])].sort((a, b) => a - b) as [number, number]
  }

  let dims: number[] = []
  if (familia === 'tubo' || familia === 'barra' || (familia === 'lamina' && !calibre)) {
    const m = new RegExp(`${NUM}\\s*(?:"|MM\\b)?(?:\\s*X\\s*${NUM}\\s*(?:"|MM\\b)?){0,2}`).exec(resto)
    if (m) {
      const enMm = /MM\b/.test(m[0])
      dims = m[0].split(/\s*X\s*/).map(x => pulgadas(x.replace(/"|MM/g, '').trim())).filter(n => Number.isFinite(n) && n > 0).map(n => (enMm ? n / 25.4 : n))
      dims.sort((a, b) => a - b)
    }
  }

  // Cubrecanto: ancho X espesor en mm ("22X1MM", "32MM X 2MM")
  if (familia === 'canto') {
    const m = /(\d+(?:\.\d+)?)\s*(?:MM)?\s*X\s*(\d+(?:\.\d+)?)/.exec(resto)
    if (m) dims = [Number(m[2]), Number(m[1])].sort((a, b) => a - b)
  }

  let tipo = ''
  if (familia === 'tubo') {
    tipo = /\bRED(ONDO)?\b|Ø/.test(t) ? 'redondo' : 'cuadrado'
    if (tipo === 'cuadrado' && dims.length === 1) dims = [dims[0], dims[0]]
  } else if (familia === 'barra') {
    tipo = /CUADRADA/.test(t) ? 'cuadrada' : /SOLERA/.test(t) ? 'solera' : /ANGULO/.test(t) ? 'angulo' : /ALAMBRON/.test(t) ? 'alambron' : /REDOND|MACIZO|BARRA|VARILLA|^B RED/.test(t) ? 'redondo' : 'perfil'
  } else if (familia === 'lamina') tipo = /DESPLEGAD/.test(t) ? 'desplegado' : 'lisa'
  else if (familia === 'vidrio') tipo = /ESPEJO/.test(t) ? 'espejo' : 'vidrio'
  else if (familia === 'tablero') tipo = TIPOS_TABLERO.find(([re]) => re.test(t))?.[1] ?? ''

  return {
    familia, tipo, calibre: calibre ? Number(calibre[1]) : null, dims, espesorMm, corteMm,
    inox: /\bINOX/.test(t), aluminio: /\bALUM/.test(t), hojaM, tramoM,
  }
}

/* ═══ Parecido ═══ */

const VACIAS = new Set(['DE', 'DEL', 'LA', 'EL', 'EN', 'CON', 'PARA', 'P', 'Y', 'A', 'X', 'CRS', 'ACERO', 'NEGRA', 'LAM', 'LAMINA', 'TUBO', 'PERFIL', 'POLVO', 'COLOR', 'PZA', 'CM', 'MM', 'M', '"'])
const IGUALES: Record<string, string> = { HEX: 'HEXAGONAL', CABEZA: 'CAB', REMACHABLE: 'REMACHE', PASACABLE: 'PASACABLES', GALVANIZADO: 'GALV', GALVANIZADA: 'GALV', PAVONADO: 'PAV', PAVONADA: 'PAV' }
const fichas = (t: string) => new Set(normalizarMaterial(t).replace(/["'Ø]/g, ' ').replace(/([A-Z])\/(?=[A-Z])/g, '$1 ').split(' ').filter(w => w && !VACIAS.has(w)).map(w => IGUALES[w] ?? w))

/** 0 a 1: cuánto de `a` aparece en `b`, castigando un poco lo que sobra */
export function parecido(a: string, b: string): number {
  const x = fichas(a), y = fichas(b)
  if (!x.size || !y.size) return 0
  const comunes = [...x].filter(w => y.has(w)).length
  return (comunes / x.size) * 0.75 + (comunes / new Set([...x, ...y]).size) * 0.25
}

const GENERICAS = new Set([...VACIAS, 'LAMINADO', 'PLASTICO', 'LP', 'MELAMINA', 'MDF', 'TRIPLAY', 'PANEL', 'PANELART', 'ACRILICO', 'CUBRECANTO', 'CUBRE', 'CANTO', 'CC', 'PVC', 'PINTURA', 'ELECTROSTATICA', 'CARA', 'CARAS', 'ESPESOR', 'ARAUCO', 'INDUSTRIAL', 'FORRO', 'ACABADO', 'SUPERFICIE', 'SOLIDA', 'MCA'])

/** 0 a 1: cuántas palabras de color o acabado de `a` trae `b` (NEGRA = NEGRO, HOLLY BERRY = HOLLYBERRY) */
export function mismoColor(a: string, b: string): number {
  const palabras = [...fichas(a)].filter(w => !GENERICAS.has(w) && !/\d/.test(w) && w.length > 2)
  if (!palabras.length) return 0
  const junto = normalizarMaterial(b).replace(/ /g, '')
  return palabras.filter(w => junto.includes(w.length > 4 ? w.slice(0, -1) : w)).length / palabras.length
}

const casi = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => Math.abs(n - b[i]) <= 0.03)
const mismoEspesor = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) < 0.05

/** Medidas en pulgadas de un herraje: 1/4, 1 1/2 y las enteras con comillas (X 1") */
const fracciones = (t: string) => [
  ...[...t.matchAll(/(?:(\d+)[ .])?(\d+)\/(\d+)/g)].map(m => Number(m[1] ?? 0) + Number(m[2]) / Number(m[3])),
  ...[...t.matchAll(/(?:^|[X\sØ])(\d+)"/g)].map(m => Number(m[1])),
]
const sinCabeza = (t: string) => /\bSIN CAB|\bS\/ ?CAB/.test(t)

/** Mismo artículo (primera palabra) y sus medidas en pulgadas: una tuerca de 3/8 no es la de 1/4 */
function herrajeCompatible(plano: string, cat: string): boolean {
  if (plano.split(' ')[0] !== cat.split(' ')[0] || sinCabeza(plano) !== sinCabeza(cat)) return false
  const enCat = fracciones(cat)
  return fracciones(plano).every(n => enCat.some(x => Math.abs(x - n) < 0.01)) && parecido(plano, cat) >= 0.6
}

/** Mismas medidas, calibre y tipo: se puede sugerir */
export function compatible(plano: Rasgos, cat: Rasgos, textoPlano: string, textoCat: string): boolean {
  if (plano.familia !== cat.familia || plano.inox !== cat.inox || plano.aluminio !== cat.aluminio) return false
  switch (plano.familia) {
    case 'tubo': return plano.calibre !== null && plano.calibre === cat.calibre && plano.tipo === cat.tipo && plano.dims.length > 0 && casi(plano.dims, cat.dims)
    case 'barra': return plano.tipo === cat.tipo && plano.dims.length > 0 && casi(plano.dims, cat.dims)
    case 'lamina': return plano.tipo === cat.tipo && (plano.tipo === 'desplegado' ? parecido(textoPlano, textoCat) >= 0.4
      : plano.calibre !== null ? plano.calibre === cat.calibre : plano.dims.length > 0 && cat.calibre === null && casi(plano.dims.slice(0, 1), cat.dims.slice(0, 1)))
    case 'tablero': {
      if (plano.tipo !== cat.tipo) return false
      const color = mismoColor(textoPlano, textoCat) >= 0.6
      // El laminado plástico se distingue por color, no por espesor; el MDF y el triplay, solo por espesor
      if (plano.tipo === 'laminado') return color
      return mismoEspesor(plano.espesorMm, cat.espesorMm) && (['mdf', 'hidrofugo', 'triplay'].includes(plano.tipo) || color)
    }
    case 'vidrio': return plano.tipo === cat.tipo && mismoEspesor(plano.espesorMm, cat.espesorMm)
      && (!cat.corteMm || (!!plano.corteMm && Math.abs(plano.corteMm[0] - cat.corteMm[0]) <= 1 && Math.abs(plano.corteMm[1] - cat.corteMm[1]) <= 1))
    case 'canto': return mismoColor(textoPlano, textoCat) >= 0.6 && casi(plano.dims, cat.dims)
    case 'pintura': return !/AEROSOL/.test(textoCat) && mismoColor(textoPlano, textoCat) >= 0.6
    case 'herraje': return herrajeCompatible(textoPlano, textoCat)
    default: return fichas(textoPlano).size > 1 && parecido(textoPlano, textoCat) >= 0.6
  }
}

export interface EntradaCatalogo { material: MaterialCatalogo; rasgos: Rasgos; normal: string }

export const prepararCatalogo = (materiales: MaterialCatalogo[]): EntradaCatalogo[] =>
  materiales.map(m => ({ material: m, rasgos: rasgosDe(m.descripcion, m.clasificacion), normal: normalizarMaterial(m.descripcion) }))

export type Confianza = 'verde' | 'ambar' | 'rojo'
export interface Coincidencia {
  confianza: Confianza
  motivo: 'alias' | 'exacta' | 'parecida' | 'ninguna'
  clave: string
  /** Hasta 3, la mejor primero. En rojo son solo ayudas: no coinciden en medida o calibre */
  opciones: MaterialCatalogo[]
}

export function buscarClave(texto: string, rasgos: Rasgos, catalogo: EntradaCatalogo[], alias: Map<string, string>): Coincidencia {
  const normal = normalizarMaterial(texto)
  const puntaje = (e: EntradaCatalogo) => {
    let s = parecido(normal, e.normal)
    if (rasgos.familia === 'tablero' || rasgos.familia === 'pintura' || rasgos.familia === 'canto') s += mismoColor(normal, e.normal) * 0.5
    if (e.rasgos.calibre !== null && e.rasgos.calibre === rasgos.calibre) s += 0.4
    if (rasgos.dims.length && casi(rasgos.dims, e.rasgos.dims)) s += 0.5
    if (mismoEspesor(rasgos.espesorMm, e.rasgos.espesorMm)) s += 0.3
    if (rasgos.tipo && rasgos.tipo === e.rasgos.tipo) s += 0.2
    if (rasgos.inox === e.rasgos.inox) s += 0.1
    // A igualdad, la hoja de 4x8 y la que ya tiene costo
    if (e.rasgos.familia === 'lamina' && e.rasgos.hojaM?.[1] === 2.44) s += 0.05
    if (Number(e.material.costo) > 0) s += 0.02
    return s
  }
  const deFamilia = catalogo.filter(e => e.rasgos.familia === rasgos.familia).map(e => ({ e, s: puntaje(e) })).sort((a, b) => b.s - a.s || a.e.material.clave.localeCompare(b.e.material.clave))
  const estrictas = deFamilia.filter(x => compatible(rasgos, x.e.rasgos, normal, x.e.normal))
  const relajadas = deFamilia.filter(x => !estrictas.includes(x) && x.s > 0.3)
  const opciones = (primera?: MaterialCatalogo) =>
    [...new Map([...(primera ? [primera] : []), ...estrictas.map(x => x.e.material), ...relajadas.map(x => x.e.material)].map(m => [m.clave, m])).values()].slice(0, 3)

  const porAlias = alias.get(normal)
  const conAlias = porAlias ? catalogo.find(e => e.material.clave === porAlias) : undefined
  if (conAlias) return { confianza: 'verde', motivo: 'alias', clave: conAlias.material.clave, opciones: opciones(conAlias.material) }
  const exacta = catalogo.find(e => e.normal === normal)
  if (exacta) return { confianza: 'verde', motivo: 'exacta', clave: exacta.material.clave, opciones: opciones(exacta.material) }
  if (estrictas.length) return { confianza: 'ambar', motivo: 'parecida', clave: estrictas[0].e.material.clave, opciones: opciones() }
  return { confianza: 'rojo', motivo: 'ninguna', clave: '', opciones: opciones() }
}

/** Buscador de claves del asistente: por clave o por palabras */
export function buscarEnCatalogo(q: string, catalogo: MaterialCatalogo[], max = 15): MaterialCatalogo[] {
  const t = normalizarMaterial(q)
  if (!t) return []
  const palabras = t.split(' ')
  return catalogo.filter(m => {
    const d = `${m.clave} ${normalizarMaterial(m.descripcion)}`
    return palabras.every(p => d.includes(p))
  }).slice(0, max)
}
