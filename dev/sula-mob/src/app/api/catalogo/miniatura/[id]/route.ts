/**
 * GET /api/catalogo/miniatura/{id}?v=<ms de modificado> → redirige a la URL firmada de la miniatura (WebP)
 * ───────────────────────────────────────────────────────────────────────────────────────────────
 * Se genera UNA vez por versión del PDF (página 1) y se guarda en un bucket PRIVADO de Supabase Storage: los planos
 * son confidenciales, así que nunca se usa un bucket público. Si falla → 404 y la tarjeta se queda con sus iniciales.
 * Solo PDF que están en la carpeta PLANOS. Solo administradores.
 *
 * RUTA DEL ARCHIVO: src/app/api/catalogo/miniatura/[id]/route.ts
 */

import { NextRequest, NextResponse } from 'next/server'
import { esAdmin, supabaseServidor } from '@/lib/admin-api'
import { descargarPDF, planoDrive } from '@/lib/google-drive'
import { miniaturaPdf } from '@/lib/miniatura-pdf'

export const maxDuration = 60

const BUCKET = 'planos-miniaturas'
const FIRMA_SEG = 3600
const MAX_BYTES = 15 * 1024 * 1024
/** PDF que se dibujan a la vez en este proceso */
const A_LA_VEZ = 2

let activos = 0
const cola: (() => void)[] = []
async function turno<T>(fn: () => Promise<T>): Promise<T> {
  if (activos >= A_LA_VEZ) await new Promise<void>(r => cola.push(r))
  activos++
  try {
    return await fn()
  } finally {
    activos--
    cola.shift()?.()
  }
}

let bucketListo: Promise<void> | null = null
/** El bucket existe y es privado; si no existe se crea privado */
function asegurarBucket(sb: ReturnType<typeof supabaseServidor>): Promise<void> {
  bucketListo ??= (async () => {
    const { data } = await sb.storage.getBucket(BUCKET)
    if (data?.public) throw new Error(`El bucket ${BUCKET} es público: no se guardan planos ahí. Hazlo privado.`)
    if (!data) {
      const { error } = await sb.storage.createBucket(BUCKET, { public: false, allowedMimeTypes: ['image/webp'], fileSizeLimit: '1MB' })
      if (error && !/exist/i.test(error.message)) throw new Error(error.message)
    }
  })().catch(e => { bucketListo = null; throw e })
  return bucketListo
}

const noHay = (motivo: string, status = 404) => NextResponse.json({ error: motivo }, { status, headers: { 'Cache-Control': 'private, max-age=300' } })
/** La redirección se guarda menos de lo que dura la firma */
const ir = (url: string) => new NextResponse(null, { status: 307, headers: { Location: url, 'Cache-Control': `private, max-age=${FIRMA_SEG / 2}` } })

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await esAdmin())) return NextResponse.json({ error: 'Solo administradores.' }, { status: 403 })
  const { id } = await params
  if (!/^[\w-]{10,120}$/.test(id)) return noHay('Plano no válido.', 400)
  const sb = supabaseServidor()
  const almacen = sb.storage.from(BUCKET)
  const firmar = async (ruta: string) => (await almacen.createSignedUrl(ruta, FIRMA_SEG)).data?.signedUrl ?? null

  try {
    await asegurarBucket(sb)
    // Ya existe: sin tocar Drive
    const v = request.nextUrl.searchParams.get('v') ?? ''
    if (/^\d{10,14}$/.test(v)) {
      const lista = await firmar(`${id}/${v}.webp`)
      if (lista) return ir(lista)
    }
    const plano = await planoDrive(id)
    if (!plano) return noHay('Ese plano no está en la carpeta PLANOS.')
    if (plano.bytes > MAX_BYTES) return noHay('El PDF es muy pesado para la miniatura.')
    const ruta = `${id}/${Date.parse(plano.modificado)}.webp`
    const imagen = await turno(async () => miniaturaPdf(await descargarPDF(id)))
    const { error } = await almacen.upload(ruta, imagen, { contentType: 'image/webp', upsert: true, cacheControl: '31536000' })
    if (error) throw new Error(`No se pudo guardar la miniatura: ${error.message}`)
    const url = await firmar(ruta)
    return url ? ir(url) : noHay('No se pudo firmar la miniatura.')
  } catch (err) {
    console.error('[miniatura]', id, err instanceof Error ? err.message : err)
    return noHay('No se pudo generar la miniatura.')
  }
}
