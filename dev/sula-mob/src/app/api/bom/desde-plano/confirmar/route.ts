/**
 * POST /api/bom/desde-plano/confirmar — crea una revisión en BORRADOR (fuente = 'plano'). Solo admin (los demás, 403).
 * Recalcula con la misma solicitud de /calcular: no confía en renglones del navegador y no crea nada si hay rojos.
 *   · sin revisiones → REV-00 (la explosión se crea o se inicia, como al subir el Excel)
 *   · con REV-xx     → la siguiente: copia sus líneas (OC, pago, almacén, observaciones y FECHA DE PLANTA siguen) y
 *     aplica lo que cambió (src/lib/explosion-desde-plano/rev-siguiente.ts). Si no cambia nada → 409, no se crea.
 *     Si REV-xx era un borrador, se cierra.
 *   · materiales nuevos: FECHA DE PLANTA = hoy · ámbar en encabezado.desde_plano.sugeridas (puntito en la hoja)
 *   · aprende los alias que eligió el admin · Historial bom_desde_plano
 * El Excel del ingeniero entra después como la siguiente (src/app/api/bom/revisiones/importar).
 *
 * RUTA: src/app/api/bom/desde-plano/confirmar/route.ts
 */

import Decimal from 'decimal.js'
import { NextRequest, NextResponse } from 'next/server'
import { esAdmin, supabaseServidor } from '@/lib/admin-api'
import { explosionParaExcel, numeroDePedido } from '@/lib/explosion-pedido'
import { COLUMNAS_COPIA, encabezadoInicial, errorJson, type Supabase } from '@/lib/explosion-servidor'
import { etiquetaRev, hoyMexico } from '@/lib/explosion-revisiones'
import { armarEntrada, calcularSiguiente, ErrorPlano, guardarAlias, memoriaDe, respuestaError, SolicitudZ } from '@/lib/explosion-desde-plano/servidor'
import type { Aplicado, MaterialPlano } from '@/lib/explosion-desde-plano/rev-siguiente'
import { aliasNuevos, calcularVista } from '@/lib/explosion-desde-plano/vista-previa'
import { obtenerUsuarioDeSesion, registrarActividad } from '@/lib/registrar-actividad'

type Fila = Record<string, unknown> & { id: string; clave: string }

/** Inserta la revisión con sus líneas; si las líneas fallan, la revisión no se queda */
async function crear(sb: Supabase, revision: Record<string, unknown>, filas: Fila[]): Promise<string> {
  const { data, error } = await sb.from('bom_revisiones').insert({ estado: 'borrador', origen: 'manual', fuente: 'plano', motivo: '', ...revision }).select('id').single()
  if (error?.code === '23505') throw new ErrorPlano('Este pedido acaba de recibir una revisión: vuelve a abrir el asistente.', 409)
  if (error || !data) throw new Error(error?.message ?? 'No se creó la revisión.')
  for (let i = 0; i < filas.length; i += 500) {
    const { error: errL } = await sb.from('bom_revision_lineas').insert(filas.slice(i, i + 500).map(f => ({ ...f, revision_id: data.id })))
    if (errL) {
      const { error: errB } = await sb.from('bom_revisiones').delete().eq('id', data.id)
      if (errB) console.error('[bom/desde-plano] no se pudo deshacer la revisión:', errB.message)
      throw new ErrorPlano(`No se pudieron guardar los materiales: ${errL.message}`, 500)
    }
  }
  return data.id
}

export async function POST(request: NextRequest) {
  if (!(await esAdmin())) return errorJson('Solo administradores.', 403)
  const s = SolicitudZ.safeParse(await request.json().catch(() => null))
  if (!s.success) return errorJson(`Datos no válidos: ${s.error.issues[0]?.path.join('.') || 'revisa la solicitud'}.`, 400)

  const sb = supabaseServidor()
  try {
    const { pedido, entrada } = await armarEntrada(sb, s.data)
    const vista = calcularVista(entrada)
    if (vista.resumen.rojos) throw new ErrorPlano(`Faltan ${vista.resumen.rojos} renglón(es) en rojo por resolver.`, 409)
    if (!pedido.ultima && !vista.renglones.length) throw new ErrorPlano('No hay materiales que guardar.', 400)
    if ((s.data.base_revision ?? null) !== (pedido.ultima?.id ?? null)) throw new ErrorPlano('La explosión cambió mientras revisabas: vuelve a abrir el asistente.', 409)
    const sig = await calcularSiguiente(sb, pedido, vista, s.data)
    if (sig?.siguiente.sinCambios) throw new ErrorPlano(`El plano no cambia nada respecto a ${etiquetaRev(pedido.ultima!.numero)}.`, 409)

    const usuario = await obtenerUsuarioDeSesion()
    const avisos: string[] = []
    const e = await explosionParaExcel(sb, numeroDePedido(pedido.codigo), usuario)
    if ('error' in e) throw new ErrorPlano(e.error, e.status)
    if (e.explosion.proyecto_id !== pedido.id) throw new ErrorPlano(`Hay otro pedido con el mismo número que ${pedido.codigo}: no se creó nada.`, 409)
    if (e.explosion.estado !== 'en_proceso') throw new ErrorPlano('La explosión está terminada: ábrela con "Editar" antes de generar desde plano.', 409)

    const hoy = hoyMexico()
    const sugeridas: Record<string, string> = {}
    const nueva = (m: MaterialPlano, orden: number): Fila => {
      const id = crypto.randomUUID()
      if (m.sugerida) sugeridas[id] = m.clave
      return { id, explosion_id: e.explosion.id, origen_id: null, orden, clave: m.clave, descripcion: m.descripcion, unidad: m.unidad, clasificacion: m.clasificacion, moneda: m.moneda, costo: m.costo, cantidad: m.cantidad, fecha_planta: hoy }
    }

    let numero = 0, detalle = '', filas: Fila[]
    if (!sig || !pedido.ultima) {
      filas = vista.renglones.map((r, i) => nueva({ ...r, cantidad: r.cantidad!, sugerida: r.confianza === 'ambar' }, i))
      const aplicado: Aplicado = {}
      for (const r of vista.renglones) {
        const k = r.clave.trim().toUpperCase()
        aplicado[k] = { cantidad: new Decimal(aplicado[k]?.cantidad ?? 0).plus(r.cantidad!).toString(), creada: true }
      }
      detalle = `${filas.length} materiales`
      await crear(sb, {
        explosion_id: e.explosion.id, numero: 0, creado_por: usuario.nombre,
        encabezado: { ...(await encabezadoInicial(sb, pedido.id, usuario.nombre)), desde_plano: memoriaDe(s.data, vista, usuario.nombre, sugeridas, aplicado) },
      }, filas)
    } else {
      const { ultima } = pedido
      const { siguiente } = sig
      numero = ultima.numero + 1
      const { data: copia, error } = await sb.from('bom_revision_lineas').select(COLUMNAS_COPIA).eq('revision_id', ultima.id).order('orden')
      if (error) throw new Error(error.message)
      const previas = pedido.memoria?.sugeridas ?? {}
      const quitar = new Set(siguiente.quitar)
      filas = ((copia ?? []) as unknown as Fila[]).filter(l => !quitar.has(l.id) && (String(l.clave ?? '').trim() || String(l.descripcion ?? '').trim())).map(l => {
        const id = crypto.randomUUID()
        if (previas[l.id] === l.clave) sugeridas[id] = l.clave
        return { ...l, id, origen_id: l.id, explosion_id: e.explosion.id, ...(siguiente.cantidades[l.id] ? { cantidad: siguiente.cantidades[l.id] } : {}) }
      })
      const desde = filas.reduce((n, l) => Math.max(n, Number(l.orden) || 0), -1) + 1
      filas.push(...siguiente.agregar.map((m, i) => nueva(m, desde + i)))
      const r = siguiente.resumen
      detalle = `${r.agregados} + · ${r.cambiaron} ~ · ${r.quitados} −`

      // La actual queda cerrada antes de abrir la siguiente
      if (ultima.estado === 'borrador') {
        if (!sig.lineas.length) throw new ErrorPlano(`${etiquetaRev(ultima.numero)} (borrador) no tiene materiales: descártala en la hoja y vuelve a intentar.`, 409)
        const { data: cerrada, error: errC } = await sb.from('bom_revisiones').update({ estado: 'cerrada', cerrada_en: new Date().toISOString(), cerrada_por: usuario.nombre }).eq('id', ultima.id).eq('estado', 'borrador').select('id')
        if (errC || !cerrada?.length) throw new ErrorPlano(`No se pudo cerrar ${etiquetaRev(ultima.numero)}: ${errC?.message ?? 'ya no es borrador'}.`, 409)
      }
      try {
        const { desde_plano: _d, ...encabezado } = ultima.encabezado // eslint-disable-line @typescript-eslint/no-unused-vars
        await crear(sb, {
          explosion_id: e.explosion.id, numero, creado_por: usuario.nombre,
          encabezado: { ...encabezado, fecha: hoy, usuario: usuario.nombre, desde_plano: memoriaDe(s.data, vista, usuario.nombre, sugeridas, siguiente.aplicado) },
        }, filas)
      } catch (err) {
        if (ultima.estado === 'borrador') {
          const { error: errA } = await sb.from('bom_revisiones').update({ estado: 'borrador', cerrada_en: null, cerrada_por: null }).eq('id', ultima.id)
          if (errA) console.error('[bom/desde-plano] no se pudo reabrir el borrador:', errA.message)
        }
        throw err
      }
      // Los renglones vacíos no se quedan en una revisión cerrada
      if (ultima.estado === 'borrador') {
        const { error: errV } = await sb.from('bom_revision_lineas').delete().eq('revision_id', ultima.id).eq('clave', '').eq('descripcion', '')
        if (errV) console.error('[bom/desde-plano] renglones vacíos:', errV.message)
      }
    }

    const rev = etiquetaRev(numero)
    const errAlias = await guardarAlias(sb, aliasNuevos(vista, entrada.elecciones, entrada.partidas, entrada.medidas), usuario.nombre)
    if (errAlias) avisos.push(`${rev} se creó, pero no se guardaron las claves aprendidas: ${errAlias}`)
    const errHist = await registrarActividad({
      tipo: 'bom_desde_plano', usuarioId: usuario.id, usuarioNombre: usuario.nombre, referenciaId: pedido.id, referenciaTipo: 'proyecto',
      detalle: {
        texto: `${usuario.nombre} generó ${rev} desde plano para ${pedido.codigo} (${detalle})`,
        codigo: pedido.codigo, explosion_id: e.explosion.id, revision: numero, materiales: filas.length, modo: s.data.modo, sugeridas: Object.keys(sugeridas).length, sin_plano: vista.sinPlano.length,
      },
    })
    if (errHist) avisos.push(`${rev} se creó, pero no quedó en el Historial: ${errHist}`)
    return NextResponse.json({ explosion_id: e.explosion.id, revision: numero, materiales: filas.length, detalle, avisos })
  } catch (err) {
    return respuestaError(err, 'confirmar')
  }
}
