/** Procesos en vivo: estados y tiempos por área, con datos inventados. Correr: npm test */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calcularProcesos, type DatosProcesos } from '../src/lib/procesos-pedido'

const T = (hhmm: string) => `2026-11-30T${hhmm}:00.000Z`
const AHORA = Date.parse(T('12:00'))
const base = (extra: Partial<DatosProcesos> = {}): DatosProcesos => ({
  progreso: 40, fechaFin: null,
  areas: [{ id: 'a', nombre: 'Corte' }, { id: 'b', nombre: 'Soldadura' }, { id: 'c', nombre: 'Pintura' }, { id: 'd', nombre: 'Troquel' }],
  avance: [
    { area_id: 'a', porcentaje: 100, completado: true, piezas_completadas: 10, piezas_totales: 10 },
    { area_id: 'b', porcentaje: 30, completado: false, piezas_completadas: 3, piezas_totales: 10 },
    { area_id: 'c', porcentaje: 0, completado: false, piezas_completadas: 0, piezas_totales: 10 },
    { area_id: 'd', porcentaje: 100, completado: true, piezas_completadas: 10, piezas_totales: 10 },
  ],
  trabajos: [
    { id: 't1', area_id: 'a', operador_id: 'o', producto_id: 'p', pieza_id: null, inicio: T('08:00'), fin: T('09:00'), piezas_hechas: 10, estado: 'finalizado' },
    { id: 't2', area_id: 'b', operador_id: 'o', producto_id: 'p', pieza_id: null, inicio: T('11:00'), fin: null, piezas_hechas: null, estado: 'en_curso' },
  ],
  pausas: [], registros: [{ area_id: 'a', operador_id: 'o', producto_id: 'p', piezas: 10, created_at: T('09:00') }],
  retrasos: [], incidencias: [], operadores: { o: 'Kevin' }, productos: { p: 'POSTE A' }, ...extra,
})
const area = (d: DatosProcesos, n: string) => calcularProcesos(d, AHORA).areas.find(a => a.nombre === n)!

test('estados, "va en" y el área por la que no pasa', () => {
  const r = calcularProcesos(base(), AHORA)
  assert.deepEqual(r.areas.map(a => [a.nombre, a.estado]), [['Corte', 'terminada'], ['Soldadura', 'en_curso'], ['Pintura', 'sin_iniciar']])
  assert.deepEqual(r.sinPasar, ['Troquel'])
  assert.equal(r.vaEn, 'Soldadura')
})

test('tiempos: 1 h + 1 h en curso; total 4 h, detenido 2 h', () => {
  const r = calcularProcesos(base(), AHORA)
  assert.equal(r.totalSeg, 4 * 3600)
  assert.equal(r.trabajadoSeg, 2 * 3600)
  assert.equal(r.detenidoSeg, 2 * 3600)
  assert.equal(r.relojes, 1)
})

test('las pausas se restan y una pausa abierta detiene el reloj', () => {
  const cerrada = base({ pausas: [{ trabajo_id: 't2', motivo: 'Comida', tipo: 'x', inicio: T('11:10'), fin: T('11:40') }] })
  assert.equal(area(cerrada, 'Soldadura').trabajadoSeg, 1800)
  assert.equal(area(cerrada, 'Soldadura').pausaSeg, 1800)
  const abierta = base({ pausas: [{ trabajo_id: 't2', motivo: 'Comida', tipo: 'x', inicio: T('11:10'), fin: null }] })
  const s = area(abierta, 'Soldadura')
  assert.deepEqual([s.estado, s.relojes, s.trabajadoSeg, s.pausa], ['en_pausa', 0, 600, 'Comida'])
})

test('dos relojes a la vez: se suman en el área, pero el detenido no los cuenta doble', () => {
  const d = base()
  d.trabajos.push({ ...d.trabajos[1], id: 't3' })
  const r = calcularProcesos(d, AHORA)
  assert.equal(r.areas[1].trabajadoSeg, 7200)
  assert.equal(r.detenidoSeg, 2 * 3600)
})

test('sin cronómetros: del primer al último avance, marcado aprox.', () => {
  const d = base({ registros: [T('08:00'), T('10:00')].map(h => ({ area_id: 'c', operador_id: 'o', producto_id: 'p', piezas: 1, created_at: h })) })
  const c = area(d, 'Pintura')
  assert.deepEqual([c.aprox, c.trabajadoSeg, c.estado], [true, 7200, 'en_pausa'])
})

test('retraso abierto marca su área; si ya avanzó después, no', () => {
  const r = { id: 'r', area_id: 'a', operador_id: 'o', motivo: 'Falta material', descripcion: null }
  assert.equal(area(base({ retrasos: [{ ...r, created_at: T('10:00') }] }), 'Corte').alerta, true)
  assert.equal(area(base({ retrasos: [{ ...r, created_at: T('08:30') }] }), 'Corte').alerta, false)
})

test('199 de 200 no es terminada aunque el porcentaje redondee a 100', () => {
  const d = base()
  d.avance[0] = { area_id: 'a', porcentaje: 100, completado: false, piezas_completadas: 199, piezas_totales: 200 }
  assert.deepEqual([area(d, 'Corte').estado, area(d, 'Corte').pct], ['en_pausa', 99])
})
