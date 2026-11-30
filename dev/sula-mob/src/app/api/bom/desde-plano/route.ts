/**
 * /api/bom/desde-plano — datos del asistente "Crear explosión desde plano". Solo GET, solo admin (los demás, 403).
 *   GET                    → { pedidos }   todos los activos, con la revisión que se crearía
 *   GET ?sugerir=clave     → { sugeridos } partidas de pedidos activos con esa clave
 *   GET ?proyecto_id=UUID  → { pedido, planos, parametros }   partidas y el despiece guardado de cada clave
 *   GET ?planos=texto      → { planos }    despieces guardados, por clave o nombre
 *   GET ?claves=texto      → { claves }    buscador de claves de Click Balance
 *
 * RUTA: src/app/api/bom/desde-plano/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { esAdmin, supabaseServidor } from '@/lib/admin-api'
import { estaCancelado } from '@/lib/entregas'
import { errorJson } from '@/lib/explosion-servidor'
import { buscarEnCatalogo } from '@/lib/explosion-desde-plano/claves'
import { clavesDeTexto, leerCatalogo, leerParametros, leerPedido, pedidosConClave, respuestaError } from '@/lib/explosion-desde-plano/servidor'

export const dynamic = 'force-dynamic'
const SIN_CACHE = { headers: { 'Cache-Control': 'no-store' } }

export async function GET(request: NextRequest) {
  if (!(await esAdmin())) return errorJson('Solo administradores.', 403)
  const sb = supabaseServidor()
  const q = request.nextUrl.searchParams
  try {
    const claves = q.get('claves')
    if (claves !== null) return NextResponse.json({ claves: buscarEnCatalogo(claves.slice(0, 100), await leerCatalogo(sb)) }, SIN_CACHE)

    const sugerir = q.get('sugerir')
    if (sugerir !== null) return NextResponse.json({ sugeridos: await pedidosConClave(sb, clavesDeTexto(sugerir.slice(0, 200))) }, SIN_CACHE)

    const texto = q.get('planos')
    if (texto !== null) {
      const t = texto.trim().slice(0, 80).replace(/[%,()\\"]/g, ' ').trim()
      let consulta = sb.from('plantilla_despiece').select('clave, descripcion').order('updated_at', { ascending: false }).limit(20)
      if (t) consulta = consulta.or(`clave.ilike.%${t}%,descripcion.ilike.%${t}%`)
      const { data, error } = await consulta
      if (error) throw new Error(error.message)
      return NextResponse.json({ planos: data ?? [] }, SIN_CACHE)
    }

    const id = q.get('proyecto_id')
    if (id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return errorJson('Pedido no válido.', 400)
      const [pedido, parametros] = await Promise.all([leerPedido(sb, id), leerParametros(sb)])
      const buscadas = [...new Set([...pedido.partidas.map(p => p.clavePlano), ...Object.values(pedido.memoria?.solicitud?.planos ?? {}).filter((c): c is string => !!c)])]
      const { data, error } = buscadas.length ? await sb.from('plantilla_despiece').select('clave, descripcion').in('clave', buscadas) : { data: [], error: null }
      if (error) throw new Error(error.message)
      const { ultima, memoria, explosionId: _e, ...datos } = pedido // eslint-disable-line @typescript-eslint/no-unused-vars
      return NextResponse.json({
        pedido: { ...datos, ultima: ultima ? { numero: ultima.numero, borrador: ultima.estado === 'borrador' } : null },
        // Con qué se generó la revisión actual, para seguir desde ahí
        previa: memoria?.solicitud ?? null,
        planos: data ?? [], parametros,
      }, SIN_CACHE)
    }

    const [{ data: proyectos, error }, { data: exps, error: e2 }, { data: revs, error: e3 }] = await Promise.all([
      sb.from('proyectos').select('id, codigo, nombre, referencia_sucursal, progreso, estados:estado_id ( nombre )').order('codigo', { ascending: false }),
      sb.from('bom_explosiones').select('id, proyecto_id, estado'),
      sb.from('bom_revisiones').select('explosion_id, numero'),
    ])
    const fallo = error || e2 || e3
    if (fallo) throw new Error(fallo.message)
    const numeroDe = new Map<string, number>()
    for (const r of revs ?? []) numeroDe.set(r.explosion_id, Math.max(numeroDe.get(r.explosion_id) ?? -1, r.numero))
    const expDe = new Map((exps ?? []).map(x => [x.proyecto_id, x]))
    const pedidos = (proyectos ?? []).filter(p => (Number(p.progreso) || 0) < 100 && !estaCancelado(p)).map(p => {
      const x = expDe.get(p.id)
      return { id: p.id, codigo: p.codigo, nombre: p.referencia_sucursal || p.nombre, actual: (x && numeroDe.get(x.id)) ?? null, terminada: x?.estado === 'completado' }
    })
    return NextResponse.json({ pedidos }, SIN_CACHE)
  } catch (e) {
    return respuestaError(e, 'datos')
  }
}
