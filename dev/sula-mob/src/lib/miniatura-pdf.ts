/**
 * miniatura-pdf.ts — la primera página de un PDF como WebP chico (pdfjs-dist + @napi-rs/canvas). Solo servidor.
 *
 * RUTA: src/lib/miniatura-pdf.ts
 */

import { createRequire } from 'node:module'
import path from 'node:path'
import { createCanvas } from '@napi-rs/canvas'

const ANCHO = 400
const MAX_ALTO = 700
const LIMITE_MS = 25_000

export async function miniaturaPdf(bytes: ArrayBuffer): Promise<Buffer> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const base = path.dirname(createRequire(path.join(process.cwd(), 'package.json')).resolve('pdfjs-dist/package.json'))
  const tarea = pdfjs.getDocument({
    data: new Uint8Array(bytes), verbosity: 0,
    standardFontDataUrl: `${base}/standard_fonts/`, cMapUrl: `${base}/cmaps/`, cMapPacked: true, wasmUrl: `${base}/wasm/`,
  })
  const limite = setTimeout(() => void tarea.destroy(), LIMITE_MS)
  try {
    const pagina = await (await tarea.promise).getPage(1)
    const uno = pagina.getViewport({ scale: 1 })
    const viewport = pagina.getViewport({ scale: Math.min(ANCHO / uno.width, MAX_ALTO / uno.height) })
    const lienzo = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
    const ctx = lienzo.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, lienzo.width, lienzo.height)
    await pagina.render({ canvas: lienzo as unknown as HTMLCanvasElement, canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport }).promise
    return await lienzo.encode('webp', 80)
  } finally {
    clearTimeout(limite)
    await tarea.destroy()
  }
}
