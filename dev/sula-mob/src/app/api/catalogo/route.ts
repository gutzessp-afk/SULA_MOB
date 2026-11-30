/**
 * /api/catalogo/route.ts
 * ──────────────────────
 * Catálogo de planos (/admin/catalogo): los PDF de la carpeta PLANOS de Google Drive, leídos directo de Drive
 * (sin copiarlos), cada uno con su clave y, si ya se analizó, su despiece guardado (plantilla_despiece).
 * Con `desde` se entrega por páginas de 30; sin él, todos. Los filtros corren aquí.
 *
 *   GET ?q&cliente&estado=matriz|sin_analizar|explosion&carpeta&orden=recientes|clave|nombre&desde=0
 *       → { planos, total, numeros, clientes, correo }
 *   GET ?id=<id>      → { plano }
 *   GET ?arbol=1      → { carpetas: [{ id, nombre, ruta, padreId, planos }] }
 *   GET …&refrescar=1 → igual, volviendo a leer el Drive (si no, se usa la lista de hace < 5 min)
 *
 * Solo administradores.
 *
 * RUTA DEL ARCHIVO: src/app/api/catalogo/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { esAdmin, supabaseServidor } from '@/lib/admin-api'
import { clienteDe, filtrarPlanos, nombreCorto, PLANOS_POR_PAGINA, revDe, type EstadoPlano, type OrdenPlano, type PlanoCatalogo } from '@/lib/catalogo'
import { carpetasDrive, claveDeNombre, correoCuentaServicio, planosDrive } from '@/lib/google-drive'

export const maxDuration = 60
const SIN_CACHE = { headers: { 'Cache-Control': 'no-store' } }

/** Claves que son partida de algún pedido con explosión */
async function clavesConExplosion(sb: ReturnType<typeof supabaseServidor>): Promise<Set<string>> {
  const [exps, revs, partidas] = await Promise.all([
    sb.from('bom_explosiones').select('id, proyecto_id').not('proyecto_id', 'is', null),
    sb.from('bom_revisiones').select('explosion_id'),
    sb.from('partidas').select('proyecto_id, clave').limit(1000),
  ])
  const fallo = exps.error || revs.error || partidas.error
  if (fallo) throw new Error('No se pudieron leer las explosiones: ' + fallo.message)
  const conRev = new Set((revs.data ?? []).map(r => r.explosion_id))
  const proyectos = new Set((exps.data ?? []).filter(e => conRev.has(e.id)).map(e => e.proyecto_id))
  return new Set((partidas.data ?? []).filter(p => proyectos.has(p.proyecto_id)).map(p => claveDeNombre(String(p.clave ?? ''))).filter((c): c is string => !!c))
}

export async function GET(request: NextRequest) {
  if (!(await esAdmin())) return NextResponse.json({ error: 'Solo los administradores pueden ver el catálogo.' }, { status: 403 })
  const q = request.nextUrl.searchParams
  const refrescar = q.get('refrescar') === '1'

  try {
    if (q.get('arbol') === '1') {
      const carpetas = await carpetasDrive(refrescar)
      const archivos = await planosDrive()
      return NextResponse.json({
        carpetas: carpetas.map(c => ({ ...c, planos: archivos.filter(a => a.carpeta === c.ruta || a.carpeta.startsWith(`${c.ruta}/`)).length })),
      }, SIN_CACHE)
    }

    const sb = supabaseServidor()
    const [archivos, plantillasRes, conExplosion] = await Promise.all([
      planosDrive(refrescar),
      sb.from('plantilla_despiece').select('clave, descripcion, linea, created_at, updated_at').limit(1000),
      clavesConExplosion(sb),
    ])
    if (plantillasRes.error) throw new Error('No se pudieron leer los despieces guardados: ' + plantillasRes.error.message)
    const despieces = new Map((plantillasRes.data ?? []).map(p => [p.clave as string, p]))

    const todos: PlanoCatalogo[] = archivos.map(a => {
      const clave = claveDeNombre(a.nombre)
      const p = clave ? despieces.get(clave) : undefined
      return {
        id: a.id, nombre: a.nombre, carpeta: a.carpeta, cliente: clienteDe(a.carpeta), clave, corto: nombreCorto(a.nombre), rev: revDe(a.nombre),
        bytes: a.bytes, modificado: a.modificado,
        despiece: p ? { descripcion: p.descripcion as string | null, linea: p.linea as string | null, actualizado: (p.updated_at || p.created_at) as string } : null,
        conExplosion: !!clave && conExplosion.has(clave),
      }
    })

    const id = q.get('id')
    if (id) return NextResponse.json({ plano: todos.find(p => p.id === id) ?? null }, SIN_CACHE)

    const estado = q.get('estado') ?? '', orden = q.get('orden') ?? ''
    const lista = filtrarPlanos(todos, {
      q: (q.get('q') ?? '').slice(0, 120), cliente: q.get('cliente') ?? '', carpeta: q.get('carpeta') ?? '',
      estado: (['matriz', 'sin_analizar', 'explosion'].includes(estado) ? estado : '') as EstadoPlano | '',
      orden: (['clave', 'nombre'].includes(orden) ? orden : 'recientes') as OrdenPlano,
    })
    const desde = Math.max(0, Math.floor(Number(q.get('desde')) || 0))
    const porCliente = new Map<string, number>()
    for (const p of todos) if (p.cliente) porCliente.set(p.cliente, (porCliente.get(p.cliente) ?? 0) + 1)
    const conMatriz = todos.filter(p => p.despiece).length
    return NextResponse.json({
      // Sin `desde`: todos (la pantalla actual del Catálogo; la v2 pide por páginas)
      planos: q.has('desde') ? lista.slice(desde, desde + PLANOS_POR_PAGINA) : lista, total: lista.length,
      numeros: { planos: todos.length, conMatriz, sinAnalizar: todos.length - conMatriz, clientes: porCliente.size },
      clientes: [...porCliente].sort((a, b) => b[1] - a[1]).map(([nombre, total]) => ({ nombre, total })),
      correo: correoCuentaServicio(),
    }, SIN_CACHE)
  } catch (err) {
    console.error('[catalogo]', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'No se pudo leer el Drive.', correo: correoCuentaServicio() }, { status: 500 })
  }
}
