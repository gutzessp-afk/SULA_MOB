/** La siguiente REV desde un plano, con datos inventados. Correr: npm test */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { armarSiguiente, type Aplicado, type Decision, type LineaActual, type MaterialPlano } from '../src/lib/explosion-desde-plano/rev-siguiente'

const m = (clave: string, cantidad: string, unidad = 'Pieza'): MaterialPlano => ({ clave, descripcion: `MATERIAL ${clave}`, unidad, clasificacion: 'Acero', moneda: 'Peso Mexicano', costo: '1', cantidad, sugerida: false })
const l = (clave: string, cantidad: number, extra: Partial<LineaActual> = {}): LineaActual => ({ id: `id-${clave}`, clave, descripcion: `MATERIAL ${clave}`, unidad: 'Pieza', cantidad, ...extra })
const armar = (lineas: LineaActual[], materiales: MaterialPlano[], aplicado: Aplicado = {}, cubreTodo = false, decisiones: Record<string, Decision> = {}) => armarSiguiente({ lineas, materiales, aplicado, cubreTodo, decisiones })
const tipos = (r: ReturnType<typeof armar>) => Object.fromEntries(r.cambios.map(c => [c.clave, [c.tipo, c.antes, c.despues]]))

test('agrega, cambia y quita solo lo del plano', () => {
  const r = armar([l('A', 10), l('B', 4), l('ING', 7)], [m('A', '12'), m('N', '3')], { A: { cantidad: '10', creada: true }, B: { cantidad: '4', creada: true } })
  assert.deepEqual(tipos(r), { N: ['agregado', null, '3'], A: ['cambio', '10', '12'], B: ['quitado', '4', null] })
  assert.deepEqual(r.quitar, ['id-B'])
  assert.deepEqual(r.cantidades, { 'id-A': '12' })
  assert.deepEqual(r.resumen, { agregados: 1, cambiaron: 1, quitados: 1, avisos: 0, porDecidir: 0 })
})

test('el mismo plano otra vez no cambia nada (también tras decidir)', () => {
  for (const decision of ['plano', 'sumar', 'dejar'] as const) {
    const uno = armar([l('A', 100)], [m('A', '30'), m('N', '2')], {}, false, { A: decision })
    const lineas = [l('A', Number(uno.cantidades['id-A'] ?? 100)), l('N', 2)]
    const dos = armar(lineas, [m('A', '30'), m('N', '2')], uno.aplicado, false, { A: decision })
    assert.equal(dos.sinCambios, true, decision)
  }
})

test('clave del ingeniero: con planos de solo algunas partidas se deja y se pide decidir', () => {
  const r = armar([l('A', 100)], [m('A', '30')])
  assert.equal(r.sinCambios, true)
  assert.equal(r.cambios[0].tipo, 'decidir')
  assert.deepEqual(armar([l('A', 100)], [m('A', '30')], {}, false, { A: 'sumar' }).cantidades, { 'id-A': '130' })
  assert.deepEqual(armar([l('A', 100)], [m('A', '30')], {}, false, { A: 'plano' }).cantidades, { 'id-A': '30' })
  // Con todas las partidas cubiertas manda el plano
  assert.deepEqual(armar([l('A', 100)], [m('A', '30')], {}, true).cantidades, { 'id-A': '30' })
})

test('plano nuevo sobre una clave compartida mueve solo su parte', () => {
  // 100 del ingeniero + 30 del plano; el plano nuevo pide 40
  assert.deepEqual(armar([l('A', 130)], [m('A', '40')], { A: { cantidad: '30', creada: false } }).cantidades, { 'id-A': '140' })
})

test('lo del ingeniero nunca se quita: aviso', () => {
  const r = armar([l('A', 30), l('E', 5)], [m('N', '1')], { A: { cantidad: '30', creada: false } }, true)
  assert.deepEqual(r.quitar, [])
  assert.equal(r.avisos.length, 2)
})

test('una del plano con OC, pago o recepción no se quita', () => {
  for (const x of [{ oc: '5621' }, { estado_pago: 'PAGADO' }, { cantidad_recibida: 1 }, { almacen: true }]) {
    const r = armar([l('B', 4, x)], [m('N', '1')], { B: { cantidad: '4', creada: true } })
    assert.deepEqual(r.quitar, [])
    assert.equal(r.avisos.length, 1)
  }
})

test('quitada a mano: no se vuelve a agregar; unidad distinta: se deja; ajuste a mano se respeta', () => {
  const r = armar([], [m('A', '5')], { A: { cantidad: '5', creada: true } })
  assert.equal(r.sinCambios, true)
  assert.equal(r.avisos.length, 1)
  assert.equal(armar([l('A', 5, { unidad: 'Kilo' })], [m('A', '9')], {}, true).sinCambios, true)
  // Alguien subió 4 → 6 a mano y el plano ya no la pide: quedan 2
  assert.deepEqual(armar([l('B', 6)], [m('N', '1')], { B: { cantidad: '4', creada: true } }).cantidades, { 'id-B': '2' })
})

test('misma clave en dos renglones del plano se suma; en dos líneas de la hoja se mueve la primera', () => {
  assert.equal(armar([], [m('A', '1.5'), m('A', '2')]).agregar[0].cantidad, '3.5')
  const dos = [l('A', 10), { ...l('A', 5), id: 'otra' }]
  assert.deepEqual(armar(dos, [m('A', '18')], {}, true).cantidades, { 'id-A': '13' })
  // Si no alcanza con la primera, no se toca
  assert.equal(armar(dos, [m('A', '3')], {}, true).sinCambios, true)
})
