/**
 * Explosión desde plano: cálculo y claves, con despieces y catálogo INVENTADOS (sin planos de clientes).
 * Correr: npm test
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PARAMETROS_BASE, planCorte, textoPintura, type PartidaPlano } from '../src/lib/explosion-desde-plano/calculo'
import { normalizarMaterial, rasgosDe, type MaterialCatalogo } from '../src/lib/explosion-desde-plano/claves'
import { aliasNuevos, calcularVista, type EntradaVista } from '../src/lib/explosion-desde-plano/vista-previa'

const mat = (clave: string, descripcion: string, unidad: string, clasificacion: string, costo = '100'): MaterialCatalogo => ({ clave, descripcion, unidad, clasificacion, moneda: 'Peso Mexicano', costo })
const CATALOGO = [
  mat('T-18-1', 'TUBO C-18 1 X 1"', 'Pieza', 'Acero', '283.65'),
  mat('T-16-1', 'TUBO C-16 1" X 1"', 'Pieza', 'Acero'),
  mat('T-14-1', 'TUBO C-14 1" X 1"', 'Pieza', 'Acero'),
  mat('T-14-34', 'TUBO C-14 3/4" X 3/4"', 'Pieza', 'Acero'),
  mat('L-18', "LAMINA NEGRA C-18 4' X 8'", 'Pieza', 'Acero', '543'),
  mat('L-18-10', "LAMINA NEGRA C-18 4' X 10'", 'Pieza', 'Acero', '638.75'),
  mat('L-20', "LAMINA NEGRA C-20 4' X 8'", 'Pieza', 'Acero'),
  mat('LK-18', 'LAMINA NEGRA C-18 POR KILO', 'Kilo', 'Acero', '25'),
  mat('P-NM', 'PINTURA POLVO NEGRO MATE45', 'Kilo', 'Pintura', '94.82'),
  mat('M-18', 'MDF NATURAL 18MM 122 X 244 CM', 'Pieza', 'Madera'),
  mat('H-1', 'NIVELADOR DE PRUEBA 3/8"', 'Pieza', 'Herrajes', '0'),
]
interface C { descripcion: string; material: string; cantidad: number; largo_mm: number | null; ancho?: string; acabado?: string; notas?: string }
const bom = (componentes: C[], herrajes: object[] = [], sub = 1) => ({ subensambles: [{ nombre: 'CUERPO', cantidad: sub, componentes: componentes.map(c => ({ ancho: '', notas: '', acabado: '', ...c })) }], herrajes })
const partida = (b: unknown, cantidad = 1): PartidaPlano => ({ id: 'p1', clave: '9-9-0001-0001', descripcion: 'MUEBLE DE PRUEBA', cantidad, bom: b })
const entrada = (b: unknown, extra: Partial<EntradaVista> = {}, cantidad = 1): EntradaVista => ({
  partidas: [partida(b, cantidad)], catalogo: CATALOGO, alias: new Map(), parametros: PARAMETROS_BASE, modo: 'completa',
  mermas: { lamina: '0.10', inox: '0.25', tubo: '0.05', madera: '0.20' }, elecciones: {}, ediciones: {}, medidas: {}, agregados: [], ...extra,
})
const TUBO = bom([
  { descripcion: 'POSTE A', material: 'PTR 1" C.18', cantidad: 4, largo_mm: 1800 },
  { descripcion: 'TRAVESAÑO', material: 'PTR 1" C.18', cantidad: 6, largo_mm: 600 },
])
const LAMINA = bom([{ descripcion: 'PANEL', material: 'LAMINA CRS C.18', cantidad: 4, largo_mm: 1000, ancho: '500' }])

test('tubo, completa: 2 tramos de 6 m y el plan suma todas las piezas', () => {
  const [r] = calcularVista(entrada(TUBO)).renglones
  assert.equal(r.clave, 'T-18-1')
  assert.equal(r.cantidad, '2')
  assert.equal(r.unidad, 'Pieza')
  assert.ok(r.detalle.includes('10.8 m netos'))
  const piezas = r.plan!.plan.flatMap(t => t.cortes.map(c => [c.largoMm, c.piezas * t.veces] as const))
  const suma = (l: string) => piezas.filter(p => p[0] === l).reduce((s, p) => s + p[1], 0)
  assert.equal(suma('1800'), 4)
  assert.equal(suma('600'), 6)
})

test('tubo, consumido: 10.8 m + merma (metros sin clave; fracción de tramo si la clave se compra por tramo)', () => {
  const [r] = calcularVista(entrada(TUBO, { modo: 'consumido' })).renglones
  assert.ok(r.detalle.some(d => d.includes('11.34 m')))
  assert.equal(r.cantidad, '1.89')
  const [sin] = calcularVista(entrada(TUBO, { modo: 'consumido', catalogo: [] })).renglones
  assert.equal(sin.cantidad, '11.34')
  assert.equal(sin.unidad, 'Metro')
})

test('plan de corte: la sierra cuenta y el último corte se come el sobrante', () => {
  // 3 × 2000 = 6000 justos: faltan 2 cortes de 3 mm
  assert.equal(planCorte([{ largoMm: '2000', cantidad: '3', descripcion: 'A' }], '6000', '3').tramos, 2)
  // 3 × 1998 + 2 cortes = 6000 justos: caben
  assert.equal(planCorte([{ largoMm: '1998', cantidad: '3', descripcion: 'A' }], '6000', '3').tramos, 1)
  assert.equal(planCorte([{ largoMm: '6000', cantidad: '2', descripcion: 'A' }], '6000', '3').tramos, 2)
  assert.deepEqual(planCorte([{ largoMm: '6001', cantidad: '1', descripcion: 'A' }], '6000', '3').noCaben, ['A (6001 mm)'])
})

test('plan de corte: nunca pasa del tramo y no pierde piezas (muchas medidas con decimales)', () => {
  const piezas = Array.from({ length: 60 }, (_, i) => ({ largoMm: String(100.13 + i * 47.37), cantidad: String((i % 7) + 1), descripcion: `P${i}` }))
  const p = planCorte(piezas, '6000', '3')
  const total = p.plan.reduce((s, t) => s + t.veces * t.cortes.reduce((q, c) => q + c.piezas, 0), 0)
  assert.equal(total, piezas.reduce((s, x) => s + Number(x.cantidad), 0))
  for (const t of p.plan) {
    const n = t.cortes.reduce((s, c) => s + c.piezas, 0)
    assert.ok(t.cortes.reduce((s, c) => s + c.piezas * Number(c.largoMm), 0) + (n - 1) * 3 <= 6000.0001)
  }
})

test('lámina: 2 m² → 1 hoja; por kilo → 19.52 kg netos + 10 %', () => {
  const [r] = calcularVista(entrada(LAMINA)).renglones
  assert.equal(r.clave, 'L-18')
  assert.equal(r.cantidad, '1')
  const id = r.id
  const [k] = calcularVista(entrada(LAMINA, { elecciones: { [id]: { clave: 'LK-18' } } })).renglones
  assert.ok(k.detalle.some(d => d.includes('19.52 kg netos')))
  assert.equal(k.cantidad, '21.472')
  assert.equal(k.unidad, 'Kilo')
})

test('lámina: una pieza que no cabe en la hoja queda en rojo hasta capturar la cantidad', () => {
  const b = bom([{ descripcion: 'LARGA', material: 'LAMINA CRS C.18', cantidad: 1, largo_mm: 2800, ancho: '300' }])
  const v = calcularVista(entrada(b))
  assert.equal(v.renglones[0].confianza, 'rojo')
  assert.equal(calcularVista(entrada(b, { ediciones: { [v.renglones[0].id]: { cantidad: '1' } } })).renglones[0].confianza, 'ambar')
  // En la hoja de 4 x 10 sí cabe
  assert.equal(calcularVista(entrada(b, { elecciones: { [v.renglones[0].id]: { clave: 'L-18-10' } } })).renglones[0].cantidad, '1')
})

test('pintura: 10 m² → 2 kg; el tubo se pinta solo por fuera', () => {
  const b = bom([{ descripcion: 'PANEL', material: 'LAMINA CRS C.18', cantidad: 5, largo_mm: 1000, ancho: '1000', acabado: 'MT1 - PINTURA EN POLVO NEGRO MATE' }])
  const r = calcularVista(entrada(b)).renglones.find(x => x.familia === 'pintura')!
  assert.equal(r.clave, 'P-NM')
  assert.equal(r.cantidad, '2')
  // 1" cuadrado = 101.6 mm de perímetro × 10 m = 1.016 m² → 0.2032 kg
  const t = bom([{ descripcion: 'POSTE', material: 'PTR 1" C.18', cantidad: 5, largo_mm: 2000, acabado: 'NEGRO MATE' }])
  assert.equal(calcularVista(entrada(t)).renglones.find(x => x.familia === 'pintura')!.cantidad, '0.2032')
})

test('pintura: los acabados que no son pintura no suman', () => {
  for (const a of ['', 'LP-01 - LAMINADO PLASTICO GRIS', 'ACERO INOXIDABLE CEPILLADO', 'NATURAL']) assert.equal(textoPintura(a), null)
  assert.equal(textoPintura('TM1 - PINTURA ELECTROSTÁTICA NEGRO MATE'), 'PINTURA EN POLVO NEGRO MATE')
})

test('cantidad del pedido: 10 muebles multiplican todo por 10', () => {
  const b = bom([...LAMINA.subensambles[0].componentes, ...TUBO.subensambles[0].componentes], [{ descripcion: 'NIVELADOR DE PRUEBA 3/8"', sku: '', cantidad: 4 }])
  const c = (n: number) => Object.fromEntries(calcularVista(entrada(b, { modo: 'consumido' }, n)).renglones.map(r => [r.clave, Number(r.cantidad)]))
  const uno = c(1), diez = c(10)
  assert.equal(uno['H-1'], 4)
  for (const k of Object.keys(uno)) assert.ok(Math.abs(diez[k] - uno[k] * 10) < 0.001, k)
  // En completa el plan se hace con todo el pedido: 40 de 1800 y 60 de 600 = 108 m
  assert.equal(calcularVista(entrada(TUBO, {}, 10)).renglones[0].cantidad, String(planCorte([{ largoMm: '1800', cantidad: '40', descripcion: 'A' }, { largoMm: '600', cantidad: '60', descripcion: 'B' }], '6000', '3').tramos))
})

test('subensamble ×2 duplica sus piezas', () => {
  const b = bom([{ descripcion: 'PANEL', material: 'LAMINA CRS C.18', cantidad: 4, largo_mm: 1000, ancho: '500' }], [], 2)
  assert.ok(calcularVista(entrada(b)).renglones[0].detalle[0].startsWith('4 m² netos'))
})

test('claves: igual → verde, parecida → ámbar con 3 opciones, inventada → rojo', () => {
  const b = bom([
    { descripcion: 'A', material: 'MDF natural 18mm 122 x 244 cm', cantidad: 1, largo_mm: 500, ancho: '500' },
    { descripcion: 'B', material: 'PTR 1" C.18', cantidad: 1, largo_mm: 500 },
    { descripcion: 'C', material: 'MATERIAL QUE NO EXISTE XYZ', cantidad: 1, largo_mm: 500, ancho: '500' },
  ])
  const v = calcularVista(entrada(b))
  const de = (t: string) => v.renglones.find(r => r.textos.includes(t))!
  assert.equal(de('MDF natural 18mm 122 x 244 cm').confianza, 'verde')
  assert.equal(de('PTR 1" C.18').confianza, 'ambar')
  assert.equal(de('PTR 1" C.18').opciones.length, 3)
  assert.equal(de('MATERIAL QUE NO EXISTE XYZ').confianza, 'rojo')
  assert.equal(v.resumen.rojos, 1)
})

test('claves: no se sugiere otro calibre ni otra medida', () => {
  for (const m of ['PTR 1" C.11', 'PTR 2" C.18', 'LAMINA CRS C.14', 'LAMINA INOXIDABLE C.18', 'MDF 25 MM'])
    assert.equal(calcularVista(entrada(bom([{ descripcion: 'X', material: m, cantidad: 1, largo_mm: 300, ancho: '300' }]))).renglones[0].clave, '', m)
})

test('aprender: lo que el admin confirma queda como alias y la siguiente vez sale verde', () => {
  const v = calcularVista(entrada(TUBO))
  const id = v.renglones[0].id
  const elecciones = { [id]: { clave: 'T-18-1' } }
  const v2 = calcularVista(entrada(TUBO, { elecciones }))
  const nuevos = aliasNuevos(v2, elecciones, [partida(TUBO)], {})
  assert.deepEqual(nuevos, [{ texto: normalizarMaterial('PTR 1" C.18'), clave: 'T-18-1' }])
  // Otro pedido, escrito distinto pero equivalente
  const otro = bom([{ descripcion: 'Z', material: 'ptr 1" cal. 18', cantidad: 1, largo_mm: 100 }])
  assert.equal(calcularVista(entrada(otro, { alias: new Map(nuevos.map(a => [a.texto, a.clave])) })).renglones[0].confianza, 'verde')
  // Ámbar que se dejó sin tocar: no se aprende
  assert.deepEqual(aliasNuevos(v, {}, [partida(TUBO)], {}), [])
})

test('sin medida → rojo; al capturarla se calcula', () => {
  const b = bom([{ descripcion: 'TAPA', material: 'LAMINA CRS C.18', cantidad: 2, largo_mm: null }])
  const [r] = calcularVista(entrada(b)).renglones
  assert.equal(r.confianza, 'rojo')
  assert.deepEqual(r.piezas[0].falta, ['largo', 'ancho'])
  const [ok] = calcularVista(entrada(b, { medidas: { [r.piezas[0].id]: { largo: '100', ancho: '50' } } })).renglones
  assert.equal(ok.cantidad, '1')
})

test('datos no válidos del despiece: rojo, sin inventar', () => {
  const b = { subensambles: [{ nombre: 'X', cantidad: 1, componentes: [{ descripcion: 'ROTA', material: 'LAMINA CRS C.18', cantidad: 'dos', largo_mm: 100, ancho: '50' }] }], herrajes: [] }
  assert.equal(calcularVista(entrada(b)).renglones[0].confianza, 'rojo')
  assert.equal(calcularVista(entrada({ cualquier: 'cosa' })).resumen.rojos, 1)
  assert.equal(calcularVista(entrada(LAMINA, {}, 0)).resumen.rojos, 1)
})

test('suministrado por cliente no se incluye; sin plano se reporta', () => {
  const b = bom([{ descripcion: 'LOGO', material: 'ACRILICO 3 MM', cantidad: 1, largo_mm: 100, ancho: '100', notas: 'SUMINISTRADO POR CLIENTE' }, ...LAMINA.subensambles[0].componentes])
  const v = calcularVista(entrada(b))
  assert.equal(v.delCliente.length, 1)
  assert.equal(v.renglones.length, 1)
  const sin = calcularVista({ ...entrada(b), partidas: [partida(b), { ...partida(null), id: 'p2', clave: 'SIN' }] })
  assert.equal(sin.resumen.sinPlano, 1)
})

test('materiales distintos con la misma clave se suman antes de redondear', () => {
  const b = bom([
    { descripcion: 'A', material: 'LAMINA CRS C.18', cantidad: 4, largo_mm: 1000, ancho: '300' },
    { descripcion: 'B', material: 'LAM. DE ACERO CAL 18', cantidad: 4, largo_mm: 1000, ancho: '300' },
  ])
  const v = calcularVista(entrada(b))
  assert.equal(v.renglones.length, 1)
  assert.equal(v.renglones[0].cantidad, '1') // 2.4 m² × 1.1 = 2.64 m² < 2.98
})

test('quitar, editar y agregar', () => {
  const id = calcularVista(entrada(LAMINA)).renglones[0].id
  const v = calcularVista(entrada(LAMINA, { ediciones: { [id]: { quitar: true } }, agregados: [{ clave: 'H-1', descripcion: 'NIVELADOR', unidad: 'Pieza', clasificacion: 'Herrajes', costo: '2.5', cantidad: '4' }] }))
  assert.equal(v.quitados.length, 1)
  assert.deepEqual(v.renglones.map(r => [r.clave, r.cantidad, r.estimado]), [['H-1', '4', '10']])
  assert.equal(calcularVista(entrada(LAMINA, { ediciones: { [id]: { cantidad: '3.5' } } })).renglones[0].cantidad, '3.5')
  assert.equal(calcularVista(entrada(LAMINA, { ediciones: { [id]: { cantidad: '-1' } } })).renglones[0].cantidad, '1')
})

test('decimales exactos', () => {
  const [r] = calcularVista(entrada(bom([{ descripcion: 'X', material: 'PTR 1" C.18', cantidad: 3, largo_mm: 100.1 }]), { modo: 'consumido', catalogo: [], mermas: { lamina: '0', inox: '0', tubo: '0', madera: '0' } })).renglones
  assert.equal(r.cantidad, '0.3003')
})

test('lectura de medidas: fracciones, calibres y hojas como se escriben en los planos y en Click Balance', () => {
  const igual = (a: string, b: string) => {
    const x = rasgosDe(a), y = rasgosDe(b)
    assert.deepEqual([x.familia, x.tipo, x.calibre, x.dims], [y.familia, y.tipo, y.calibre, y.dims], `${a} = ${b}`)
  }
  igual('T-CUAD 1 1/4" C.14', 'TUBO C-14 1.1/4" X 1.1/4"')
  igual('T-RECT 2 3/4"X1" C.11', 'TUBO C-11 1" X 2-3/4"')
  igual('TUBO Ø2.5 PULG CAL 16', 'TUBO REDONDO C-16 Ø2-1/2"')
  assert.deepEqual(rasgosDe("LAMINA NEGRA C-18 4' X 10'").hojaM, [1.22, 3.05])
  assert.equal(rasgosDe('PLACA C-3/16" 122X244 CM').calibre, null)
  assert.equal(normalizarMaterial('Lámina  CRS  Cal. 18'), normalizarMaterial('LAMINA CRS C.18'))
})
