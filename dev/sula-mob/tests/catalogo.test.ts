/** Catálogo: nombre, REV y filtros, con datos inventados. Correr: npm test */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clienteDe, colorCliente, filtrarPlanos, nombreCorto, revDe, type PlanoCatalogo } from '../src/lib/catalogo'

const p = (id: string, carpeta: string, nombre: string, extra: Partial<PlanoCatalogo> = {}): PlanoCatalogo => ({
  id, nombre, carpeta, cliente: clienteDe(carpeta), clave: nombre.match(/\d+-\d+-\d+-\d+/)?.[0] ?? null, corto: nombreCorto(nombre), rev: revDe(nombre),
  bytes: 1, modificado: `2026-01-0${id}T00:00:00Z`, despiece: null, conExplosion: false, ...extra,
})
const LISTA = [
  p('1', 'SUBURBIA/DESPIECES', '2-2-0003-0022 TIRANTE PARA GONDOLA 610 mm PL REV-00.PDF'),
  p('2', 'SUBURBIA', '2-2-0003-0100 OTRO.pdf', { despiece: { descripcion: null, linea: null, actualizado: '' } }),
  p('3', 'KFC', '2-1-0037-0001 SILLA REV.2.pdf', { conExplosion: true }),
]
const F = { q: '', cliente: '', estado: '' as const, carpeta: '', orden: 'recientes' as const }
const ids = (f: Partial<Parameters<typeof filtrarPlanos>[1]>) => filtrarPlanos(LISTA, { ...F, ...f }).map(x => x.id).join('')

test('nombre corto y REV', () => {
  assert.equal(LISTA[0].corto, 'TIRANTE PARA GONDOLA 610 mm')
  assert.equal(LISTA[0].rev, 'REV-00')
  assert.equal(LISTA[2].rev, 'REV-02')
  assert.equal(revDe('REVISTERO 2.pdf'), null)
  assert.equal(nombreCorto('2-1-0037-0001.pdf'), '2-1-0037-0001')
})
test('búsqueda y filtros', () => {
  assert.equal(ids({ q: '2-2-0003' }), '21')
  assert.equal(ids({ q: '2 2 0003 0022' }), '1')
  assert.equal(ids({ cliente: 'SUBURBIA' }), '21')
  assert.equal(ids({ carpeta: 'SUBURBIA/DESPIECES' }), '1')
  assert.equal(ids({ estado: 'matriz' }), '2')
  assert.equal(ids({ estado: 'sin_analizar' }), '31')
  assert.equal(ids({ estado: 'explosion' }), '3')
  assert.equal(ids({ orden: 'clave' }), '312')
})
test('el color de un cliente es fijo', () => assert.equal(colorCliente('KFC'), colorCliente('KFC')))
