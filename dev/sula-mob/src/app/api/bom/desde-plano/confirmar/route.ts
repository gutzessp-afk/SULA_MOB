/**
 * POST /api/bom/desde-plano/confirmar — crea REV-00 en BORRADOR (fuente = 'plano'). Solo admin (los demás, 403).
 * Recalcula con la misma solicitud de /calcular: no confía en renglones del navegador y no crea nada si hay rojos.
 *   · explosión del pedido: la que hay (se inicia como al subir el Excel) o una nueva
 *   · FECHA DE PLANTA = hoy · renglones ámbar en encabezado.desde_plano.sugeridas (puntito en la hoja)
 *   · aprende los alias que eligió el admin · Historial bom_desde_plano
 * Después, el Excel del ingeniero entra como REV-01 (src/app/api/bom/revisiones/importar).
 *
 * RUTA: src/app/api/bom/desde-plano/confirmar/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { esAdmin, supabaseServidor } from '@/lib/admin-api'
import { explosionParaExcel, numeroDePedido } from '@/lib/explosion-pedido'
import { encabezadoInicial, errorJson } from '@/lib/explosion-servidor'
import { hoyMexico } from '@/lib/explosion-revisiones'
import { armarEntrada, ErrorPlano, guardarAlias, respuestaError, SolicitudZ } from '@/lib/explosion-desde-plano/servidor'
import { aliasNuevos, calcularVista } from '@/lib/explosion-desde-plano/vista-previa'
import { obtenerUsuarioDeSesion, registrarActividad } from '@/lib/registrar-actividad'

export async function POST(request: NextRequest) {
  if (!(await esAdmin())) return errorJson('Solo administradores.', 403)
  const s = SolicitudZ.safeParse(await request.json().catch(() => null))
  if (!s.success) return errorJson(`Datos no válidos: ${s.error.issues[0]?.path.join('.') || 'revisa la solicitud'}.`, 400)

  const sb = supabaseServidor()
  try {
    const { pedido, entrada } = await armarEntrada(sb, s.data)
    const vista = calcularVista(entrada)
    if (!vista.renglones.length) throw new ErrorPlano('No hay materiales que guardar.', 400)
    if (vista.resumen.rojos) throw new ErrorPlano(`Faltan ${vista.resumen.rojos} renglón(es) en rojo por resolver.`, 409)

    const usuario = await obtenerUsuarioDeSesion()
    const avisos: string[] = []
    const e = await explosionParaExcel(sb, numeroDePedido(pedido.codigo), usuario)
    if ('error' in e) throw new ErrorPlano(e.error, e.status)
    if (e.explosion.proyecto_id !== pedido.id) throw new ErrorPlano(`Hay otro pedido con el mismo número que ${pedido.codigo}: no se creó nada.`, 409)
    if (e.explosion.estado !== 'en_proceso') throw new ErrorPlano('La explosión está terminada: ábrela con "Editar" antes de generar desde plano.', 409)

    const hoy = hoyMexico()
    const filas = vista.renglones.map((r, i) => ({
      id: crypto.randomUUID(), explosion_id: e.explosion.id, origen_id: null, orden: i,
      clave: r.clave, descripcion: r.descripcion, unidad: r.unidad, clasificacion: r.clasificacion, moneda: r.moneda,
      costo: r.costo, cantidad: r.cantidad, fecha_planta: hoy,
    }))
    const sugeridas = Object.fromEntries(vista.renglones.flatMap((r, i) => (r.confianza === 'ambar' ? [[filas[i].id, r.clave]] : [])))
    const { data: revision, error } = await sb.from('bom_revisiones').insert({
      explosion_id: e.explosion.id, numero: 0, estado: 'borrador', origen: 'manual', fuente: 'plano', motivo: '',
      encabezado: { ...(await encabezadoInicial(sb, pedido.id, usuario.nombre)), desde_plano: { por: usuario.nombre, modo: s.data.modo, sugeridas } },
      creado_por: usuario.nombre,
    }).select('id').single()
    if (error?.code === '23505') throw new ErrorPlano('Este pedido acaba de recibir una revisión: recarga la página.', 409)
    if (error || !revision) throw new Error(error?.message ?? 'No se creó la revisión.')
    for (let i = 0; i < filas.length; i += 500) {
      const { error: errL } = await sb.from('bom_revision_lineas').insert(filas.slice(i, i + 500).map(f => ({ ...f, revision_id: revision.id })))
      if (errL) {
        const { error: errB } = await sb.from('bom_revisiones').delete().eq('id', revision.id)
        if (errB) console.error('[bom/desde-plano] no se pudo deshacer la revisión:', errB.message)
        throw new ErrorPlano(`No se pudieron guardar los materiales: ${errL.message}`, 500)
      }
    }

    const errAlias = await guardarAlias(sb, aliasNuevos(vista, entrada.elecciones, entrada.partidas, entrada.medidas), usuario.nombre)
    if (errAlias) avisos.push(`La REV-00 se creó, pero no se guardaron las claves aprendidas: ${errAlias}`)
    const errHist = await registrarActividad({
      tipo: 'bom_desde_plano', usuarioId: usuario.id, usuarioNombre: usuario.nombre, referenciaId: pedido.id, referenciaTipo: 'proyecto',
      detalle: {
        texto: `${usuario.nombre} generó REV-00 desde plano para ${pedido.codigo} (${filas.length} materiales)`,
        codigo: pedido.codigo, explosion_id: e.explosion.id, revision: 0, materiales: filas.length, modo: s.data.modo, sugeridas: Object.keys(sugeridas).length, sin_plano: vista.sinPlano.length,
      },
    })
    if (errHist) avisos.push(`La REV-00 se creó, pero no quedó en el Historial: ${errHist}`)
    return NextResponse.json({ explosion_id: e.explosion.id, materiales: filas.length, avisos })
  } catch (err) {
    return respuestaError(err, 'confirmar')
  }
}
