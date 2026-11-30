/**
 * /api/parse-pdf/route.ts
 * ───────────────────────
 * API Route que recibe un PDF de pedido SULA por FormData,
 * extrae su texto con pdf-parse v1 (compatible con Vercel serverless),
 * y devuelve los datos estructurados como JSON.
 *
 * RUTA DEL ARCHIVO: src/app/api/parse-pdf/route.ts
 *
 * Lectores, en orden; se queda con el primero que "funcione" (número de pedido + al menos 1 partida
 * con clave) y lo dice en `metodo`:
 *   1. plantilla-original  (GRUPO AVANT CIM, la de siempre)          ┐ parseText(), sin cambios
 *   2. plantilla-watts     (emisor WATTS SUSTENTABLES, nov-2026)     ┘
 *   3. plantilla-3         (partidas con los campos separados por espacios) → leerPlantilla3()
 *   4. ia                  respaldo con Groq (src/lib/pedido-ia.ts): solo si 1–3 no sirven; manda
 *                          el TEXTO del PDF, valida todo y descarta claves que no estén en el texto.
 *                          La pantalla muestra "Plantilla nueva leída con IA. Revisa…".
 * Si ninguno funciona se responde como siempre: lo que sacó el lector 1–2 (si trae número o cliente)
 * o "No se reconoció el formato del pedido". Solo admin (los dos lugares que suben pedidos son del admin).
 *
 * ¿Por qué pdf-parse v1 y no pdfjs-dist directo?
 * pdfjs-dist v5 necesita un "worker" (.mjs separado) que
 * Vercel serverless no puede resolver. pdf-parse v1.1.1
 * trae su propio pdf.js integrado que funciona sin worker.
 * Es la librería más usada para extraer texto de PDFs en
 * Node.js — lleva años funcionando en serverless sin problemas.
 */

import { NextRequest, NextResponse } from 'next/server'
import { esAdmin } from '@/lib/admin-api'
import { leerPedidoConIA } from '@/lib/pedido-ia'

/* ═══════════════════════════════════════
   POLYFILLS — DOMMatrix, Path2D e ImageData
   no existen en Node.js serverless. pdf-parse v2
   (pdfjs-dist) los usa al cargarse aunque solo
   extraigamos texto, así que bastan clases vacías.
   Deben definirse ANTES del require('pdf-parse').
   ═══════════════════════════════════════ */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const g = globalThis as any
if (typeof g.DOMMatrix === 'undefined') g.DOMMatrix = class DOMMatrix {}
if (typeof g.Path2D === 'undefined') g.Path2D = class Path2D {}
if (typeof g.ImageData === 'undefined') g.ImageData = class ImageData {}

/* ═══════════════════════════════════════
   TIPOS (los mismos que en parse-pedido.ts)
   ═══════════════════════════════════════ */

interface Partida {
  cantidad: number
  clave: string
  unidad: string
  descripcion: string
}

interface PedidoData {
  numero_pedido: string
  cliente: string
  fecha: string
  fecha_entrega: string
  referencia_sucursal: string
  elaborado_por: string
  partidas: Partida[]
  /** Plantilla nueva (emisor WATTS SUSTENTABLES): nota que viene bajo "Elaborado por:" */
  observaciones?: string
  /** Plantilla nueva: el cliente final (renglón debajo del número, ej. "MANGO MNG") */
  cliente_final?: string
  /** Qué lector lo leyó (la pantalla avisa cuando es 'ia') */
  metodo?: 'plantilla-original' | 'plantilla-watts' | 'plantilla-3' | 'ia'
  /** Avisos para la persona que revisa (texto recortado para la IA, partidas descartadas…) */
  avisos?: string[]
  _raw_text?: string
}

/* ═══════════════════════════════════════
   EXTRAER TEXTO DEL PDF con pdf-parse v1
   (sin worker — compatible con Vercel serverless)

   pdf-parse v1.1.1 trae su propio pdf.js integrado.
   No necesita workers ni configuración especial.

   Si la versión instalada es pdf-parse v2 (exporta la
   clase PDFParse en vez de una función) se usa su API;
   el texto sale con tabs y marcas "-- 1 of 2 --", que
   parseText() también entiende.
   ═══════════════════════════════════════ */

async function extractTextFromPdf(pdfBytes: Uint8Array): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdfParse = require('pdf-parse')

  // pdf-parse v2
  if (typeof pdfParse !== 'function' && typeof pdfParse.PDFParse === 'function') {
    const parser = new pdfParse.PDFParse({ data: pdfBytes })
    try {
      const data = await parser.getText()
      return data.text
    } finally {
      await parser.destroy()
    }
  }

  // pdf-parse v1 espera un Buffer, no un Uint8Array
  const data = await pdfParse(Buffer.from(pdfBytes))
  return data.text
}

/* ═══════════════════════════════════════
   UTILIDADES DE PARSEO
   (exactamente la misma lógica de siempre)
   ═══════════════════════════════════════ */

/* ═══════════════════════════════════════
   PLANTILLA NUEVA DE CLICK BALANCE (emisor WATTS SUSTENTABLES, nov-2026)
   ───────────────────────────────────────
   Diferencias contra la plantilla anterior (GRUPO AVANT CIM):
     · El número de pedido es corto ("2") y va solo en el primer renglón.
     · Debajo del número va el cliente final con su dirección ("MANGO MNG .").
     · "Elaborado por:" trae: nota/observaciones → emisor (WATTS SUSTENTABLES) → nombre de quien
       elaboró → importe con letra ("CERO PESOS…").
     · Fecha de entrega y Referencia van ANTES de su etiqueta:
         "2026-11-20\nFecha de Entrega:"   "MUESTRAS MANGO…\nReferencia / Sucursal:"
     · En cada partida la descripción va pegada después de la clave:
         "Pieza1.000.000.002-1-0063-0001NM_BIOMBO 2.0 …"   (la plantilla anterior la ponía abajo)
   Se detecta por la fecha de entrega antes de su etiqueta Y porque el emisor ya no es GRUPO AVANT CIM
   (con pdf-parse muchos pedidos de la plantilla anterior también traen la fecha antes de la
   etiqueta). Si no se detecta, no se toca nada: la plantilla anterior se lee exactamente igual.
   ═══════════════════════════════════════ */

const RE_FORMATO_WATTS = /\d{4}-\d{2}-\d{2}[ \t]*\n\s*Fecha\s+de\s+Entrega:?/i
/** Emisor de la plantilla anterior */
const RE_EMISOR_ANTERIOR = /GRUPO\s+AVANT/i
/**
 * Emisor WATTS SUSTENTABLES en el bloque "Elaborado por:" (a pocos renglones). Hace falta porque el
 * CLIENTE FINAL puede ser GRUPO AVANT CIM (Ped_5: "5 / GRUPO AVANT CIM / …"): buscar GRUPO AVANT en todo
 * el texto lo confundía con la plantilla anterior y no se leía el número corto ni el encabezado.
 */
const RE_EMISOR_WATTS = /Elaborado\s+por:?[^\n]*\n(?:[^\n]*\n){0,6}?\s*WATTS\s+SUSTENTABLES/i

/** Plantilla Watts: fecha de entrega antes de su etiqueta y emisor WATTS (o sin GRUPO AVANT en ningún lado) */
const esFormatoWatts = (raw: string) => RE_FORMATO_WATTS.test(raw) && (RE_EMISOR_WATTS.test(raw) || !RE_EMISOR_ANTERIOR.test(raw))

/** Renglones de la dirección del emisor (se repiten en el encabezado y no son descripción) */
const RE_DIRECCION_EMISOR = /Camino\s+Antig|Cocotitlan|Cobarrubias|C\.\s*P\.\s*\d{5}|Edo\.\s*de\s+M[eé]xico/i

function leerEncabezadoWatts(raw: string, result: PedidoData): void {
  const lineas = raw.split('\n').map(l => l.trim()).filter(Boolean)

  // Número: el primer renglón, solo dígitos. Se rellena a 4 ("2" → "0002") como en la explosión de SULA
  if (/^\d{1,6}$/.test(lineas[0] ?? '')) result.numero_pedido = lineas[0].padStart(4, '0')

  // Cliente final: el renglón de abajo del número
  if (lineas[1] && !/^\d{4}-\d{2}-\d{2}/.test(lineas[1])) result.cliente_final = lineas[1].replace(/\s*\.\s*$/, '').trim()

  const fecha = raw.match(/(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}/)
  if (fecha) result.fecha = fecha[1]

  const entrega = raw.match(/(\d{4}-\d{2}-\d{2})[ \t]*\n\s*Fecha\s+de\s+Entrega:?/i)
  if (entrega) result.fecha_entrega = entrega[1]

  const ref = raw.match(/\n([^\n]+)\n\s*Referencia\s*\/?\s*Sucursal:?/i)
  if (ref && ref[1].trim()) result.referencia_sucursal = ref[1].trim()

  // Bloque "Elaborado por:" → [nota…] [EMISOR] [nombre] [IMPORTE CON LETRA]
  const iElab = lineas.findIndex(l => /^Elaborado\s+por:?$/i.test(l))
  if (iElab >= 0) {
    const iLetra = lineas.findIndex((l, i) => i > iElab && /\b(PESOS|D[OÓ]LARES|M\.N\.|USD)\b/i.test(l))
    if (iLetra > iElab + 1) {
      result.elaborado_por = lineas[iLetra - 1]
      const emisor = iLetra - 2 > iElab ? lineas[iLetra - 2] : ''
      // El emisor es el cliente con el que SULA registra el pedido (WATTS SUSTENTABLES)
      if (emisor) result.cliente = emisor
      const nota = lineas.slice(iElab + 1, Math.max(iElab + 1, iLetra - 2)).join(' ').replace(/\s+/g, ' ').trim()
      if (nota) result.observaciones = nota
    }
  }
}

function parseText(raw: string): PedidoData {
  const result: PedidoData = {
    numero_pedido: '',
    cliente: '',
    fecha: '',
    fecha_entrega: '',
    referencia_sucursal: '',
    elaborado_por: '',
    partidas: [],
    _raw_text: raw,
  }

  // ── Número de pedido ──
  const pedidoMatch = raw.match(/^(\d{4,6})\s/m)
  if (pedidoMatch) result.numero_pedido = pedidoMatch[1]
  if (!result.numero_pedido) {
    const p2 = raw.match(/(?:No\.?\s*)?Pedido:?\s*(\d{4,6})/i)
    if (p2) result.numero_pedido = p2[1]
  }

  // ── Cliente ──
  const clienteMatch = raw.match(/^\d{4,6}\n(.+)/m)
  if (clienteMatch) result.cliente = clienteMatch[1].trim()
  if (!result.cliente) {
    const c2 = raw.match(/Cliente:?\s*\n?\s*([A-ZÁÉÍÓÚÑ][^\n]{2,})/i)
    if (c2) result.cliente = c2[1].trim()
  }
  // Fallback pdf-parse v1: número de pedido y cliente en líneas separadas al inicio
  if (!result.cliente && result.numero_pedido) {
    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean)
    const pedidoIdx = lines.findIndex(l => l.startsWith(result.numero_pedido))
    if (pedidoIdx >= 0 && pedidoIdx + 1 < lines.length) {
      const candidate = lines[pedidoIdx + 1]
      // El cliente es texto (no fecha, no número puro, no keyword)
      if (
        candidate.length > 2 &&
        !/^\d{4}-\d{2}/.test(candidate) &&
        !/^[\d,.]+$/.test(candidate) &&
        !/^(Pieza|Juego|Metro|Kg|Litro|Servicio|Subtotal|IVA|Total|Fecha|Elaborado|Referencia|Pedido|Moneda|Condici)/i.test(candidate)
      ) {
        result.cliente = candidate
      }
    }
  }

  // ── Fecha ──
  const fechaMatch = raw.match(/(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}/)
  if (fechaMatch) result.fecha = fechaMatch[1]
  if (!result.fecha) {
    const f2 = raw.match(/(\d{4}-\d{2}-\d{2})/)
    if (f2) result.fecha = f2[1]
  }
  if (!result.fecha) {
    const f3 = raw.match(/Fecha:?\s*\n?\s*(\d{2}\/\d{2}\/\d{4})/i)
    if (f3) result.fecha = f3[1]
  }

  // ── Fecha de entrega ──
  const entregaMatch = raw.match(/Fecha\s+de\s+Entrega:?\s*\n?\s*(\d{4}-\d{2}-\d{2})/i)
  if (entregaMatch) result.fecha_entrega = entregaMatch[1]
  if (!result.fecha_entrega) {
    const e2 = raw.match(/Fecha\s+de\s+Entrega:?\s*\n?\s*(\d{2}\/\d{2}\/\d{4})/i)
    if (e2) result.fecha_entrega = e2[1]
  }
  if (!result.fecha_entrega) {
    const e3 = raw.match(/Entrega:?\s*\n?\s*(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})/i)
    if (e3) result.fecha_entrega = e3[1]
  }
  if (!result.fecha_entrega && result.fecha) {
    const allDates = raw.match(/\d{4}-\d{2}-\d{2}/g)
    if (allDates && allDates.length >= 2) {
      const secondDate = allDates.find(d => d !== result.fecha)
      if (secondDate) result.fecha_entrega = secondDate
    }
  }

  // ── Referencia / Sucursal ──
  const refMatch = raw.match(/Fecha\s+de\s+Entrega:?\s*\n([^\n]+)\nReferencia/i)
  if (refMatch) {
    result.referencia_sucursal = refMatch[1].trim()
  }
  if (!result.referencia_sucursal) {
    const fbRef = raw.match(/\n([A-ZÁÉÍÓÚÑ&][A-ZÁÉÍÓÚÑ&\s]*)\nReferencia\s*\/?\s*Sucursal:?/i)
    if (fbRef) result.referencia_sucursal = fbRef[1].trim()
  }
  if (!result.referencia_sucursal) {
    const r3 = raw.match(/Referencia\s*\/?\s*Sucursal:?\s*\n?\s*([^\n]+)/i)
    if (r3 && !/Fecha|Elaborado|Pedido|Subtotal/i.test(r3[1])) {
      result.referencia_sucursal = r3[1].trim()
    }
  }
  if (!result.referencia_sucursal) {
    const r4 = raw.match(/Referencia:?\s*\n?\s*([A-ZÁÉÍÓÚÑ&][^\n]{1,})/i)
    if (r4 && !/Fecha|Elaborado|Pedido|Subtotal/i.test(r4[1])) {
      result.referencia_sucursal = r4[1].trim()
    }
  }

  // ── Elaborado por ──
  const elabMatch = raw.match(/Elaborado\s+por:?\s*\n\s*\*?\s*\n\s*(?:GRUPO\s+AVANT\s+CIM\s*\n\s*)?([^\n]+)/i)
  if (elabMatch) result.elaborado_por = elabMatch[1].trim()
  // Sin la línea intermedia ("*" o vacía): "Elaborado por:\nGRUPO AVANT CIM\nNombre"
  if (!result.elaborado_por) {
    const el1b = raw.match(/Elaborado\s+por:?[ \t]*\n\s*GRUPO\s+AVANT\s+CIM[ \t]*\n\s*([^\n]+)/i)
    if (el1b) result.elaborado_por = el1b[1].trim()
  }
  if (!result.elaborado_por) {
    const el2 = raw.match(/Elaborado\s+por:?\s+([A-ZÁÉÍÓÚÑa-záéíóúñ][^\n]{2,})/i)
    if (el2) result.elaborado_por = el2[1].trim()
  }
  if (!result.elaborado_por) {
    const el3 = raw.match(/Elaborado\s+por:?\s*\n(?:[^\n]*\n){0,4}?\s*([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){1,4})/i)
    if (el3) result.elaborado_por = el3[1].trim()
  }

  // ── Formato "hoja de producción" (PDF generado por la app, sin precios) ──
  // Las 3 etiquetas vienen juntas y los valores debajo, en este orden:
  //   Elaborado por:\nFecha de Entrega:\nReferencia / Sucursal:\n
  //   <elaborado>\n<pedido>\n<cliente>\n<fecha>\n<fecha entrega>\n<referencia>
  // Los regex de arriba asumen "etiqueta → valor", así que aquí se
  // reasignan los campos por posición.
  const hojaMatch = raw.match(/Elaborado\s+por:?[ \t]*\n\s*Fecha\s+de\s+Entrega:?[ \t]*\n\s*Referencia\s*\/?\s*Sucursal:?[ \t]*\n([\s\S]*?)(?=\n\s*[\d,]+\.\d{2}\s*\d[\d-]*-[\d-]+|\n\s*--\s*\d+\s+of\s+\d+\s*--|\n\s*GRUPO\s+AVANT\s+CIM\s*\n\s*Elaborado|$)/i)
  if (hojaMatch) {
    const hojaFechas = hojaMatch[1].match(/\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}/g) || []
    const hojaCampos = hojaMatch[1]
      .replace(/\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}(?::\d{2})?)?|\d{2}\/\d{2}\/\d{4}/g, '\n')
      .split(/[\n\t]/)
      .map(c => c.trim())
      .filter(Boolean)
    const numIdx = hojaCampos.findIndex(c => /^\d{4,6}$/.test(c))
    const antes = numIdx >= 0 ? hojaCampos.slice(0, numIdx) : []
    const despues = hojaCampos.slice(numIdx + 1)

    if (numIdx >= 0) result.numero_pedido = hojaCampos[numIdx]
    // Versiones anteriores de la hoja ponían el pedido antes de "elaborado"
    if (antes.length === 0 && despues.length >= 3) antes.push(despues.shift() as string)
    result.elaborado_por = antes[0] || ''
    result.cliente = despues[0] || ''
    result.referencia_sucursal = despues[1] || ''
    result.fecha = hojaFechas[0] || ''
    result.fecha_entrega = hojaFechas[1] || ''
  }

  // ── Plantilla nueva (emisor WATTS SUSTENTABLES): reemplaza los campos del encabezado ──
  const formatoWatts = esFormatoWatts(raw)
  if (formatoWatts) leerEncabezadoWatts(raw, result)

  // ── Partidas (tabla de items) ──
  const cleanedRaw = raw
    .replace(/--\s*\d+\s+of\s+\d+\s*--/g, '\n@@PAGE_BREAK@@\n')

  const lines = cleanedRaw.split('\n')
  const mergedLines: string[] = []
  let inPageHeader = false

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue

    if (trimmed === '@@PAGE_BREAK@@') {
      inPageHeader = true
      continue
    }

    if (/^(Pieza|Juego|Metro|Kg|Litro|Servicio)\t/i.test(trimmed)) {
      inPageHeader = false
      mergedLines.push(trimmed)
    } else if (/^[\d,]+\.\d{2}\s/.test(trimmed) && /\b(Pieza|Juego|Metro|Kg|Litro|Servicio)\b/i.test(trimmed) && /\d[\d-]+-[\d-]+/.test(trimmed)) {
      inPageHeader = false
      mergedLines.push(trimmed)
    } else if (inPageHeader) {
      // El encabezado repetido termina en "Referencia / Sucursal:"; lo que
      // sigue es la continuación de la descripción cortada por el salto de página
      if (/^Referencia\s*\/?\s*Sucursal:?$/i.test(trimmed)) inPageHeader = false
      continue
    } else if (
      mergedLines.length > 0 &&
      /^[A-ZÁÉÍÓÚÑ0-9]/.test(trimmed) &&
      !/^\d{4}$/.test(trimmed) &&
      !/^[\d,]+\.\d{2}\s/.test(trimmed) &&
      !/^(WATTS|Dolores|Ciudad|GRUPO|NOVENTA|Elaborado|Fecha|Referencia|Subtotal|IVA|Total|Descuento|Pedido|Moneda|Condici)/i.test(trimmed) &&
      !/^\d{4}-\d{2}-\d{2}/.test(trimmed) &&
      !/^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+$/.test(trimmed) &&
      !/^VENTO$|^SUCURSAL$/i.test(trimmed) &&
      !/^\*$/.test(trimmed)
    ) {
      mergedLines[mergedLines.length - 1] += ' ' + trimmed
    }
  }

  const partidaRegex1 = /^(Pieza|Juego|Metro|Kg|Litro|Servicio)\t([\d,]+(?:\.\d+)?)\s+[\d,]+\.\d{2}\s+[\d,]+\.\d{2}\t([\d][\d-]+-[\d-]+)\s+(.+)/i
  const partidaRegex2 = /^([\d,]+(?:\.\d+)?)\s+([\d][\d-]+-[\d-]+)\s+(Pieza|Juego|Metro|Kg|Litro|Servicio)\s+(.+?)\s+[\d,]+\.\d{2}\s+[\d,]+\.\d{2}$/i

  for (const line of mergedLines) {
    const m1 = line.match(partidaRegex1)
    if (m1) {
      result.partidas.push({
        cantidad: Math.round(parseFloat(m1[2].replace(/,/g, ''))),
        clave: m1[3],
        unidad: m1[1],
        descripcion: m1[4].replace(/\s+/g, ' ').trim(),
      })
      continue
    }
    const m2 = line.match(partidaRegex2)
    if (m2) {
      result.partidas.push({
        cantidad: Math.round(parseFloat(m2[1].replace(/,/g, ''))),
        clave: m2[2],
        unidad: m2[3],
        descripcion: m2[4].replace(/\s+/g, ' ').trim(),
      })
    }
  }

  // ── Fallback: formato pdf-parse v1 (todo concatenado sin espacios) ──
  // Ejemplo: "Pieza10,050.003.2532,662.502-1-0009-0005"
  // Cada número tiene exactamente 2 decimales (.XX), así los separamos.
  // La descripción viene en la(s) línea(s) siguientes.
  if (result.partidas.length === 0) {
    // Plantilla anterior: la clave termina el renglón y la descripción va abajo.
    // Plantilla nueva: la descripción va pegada después de la clave (grupo 6).
    // La clave de SULA es d-d-dddd-dddd; se prueba primero así para no comerse una descripción
    // que empiece con número.
    const partidaRegex3 = /^(Pieza|Juego|Metro|Kg|Litro|Servicio)([\d,]+\.\d{2})([\d,]+\.\d{2})([\d,]+\.\d{2})(\d-\d-\d{4}-\d{4}|[\d][\d-]+-[\d-]+?)(?=$|[^\d-])(.*)$/i
    const rawLines = raw.split('\n')
    let idx = 0
    let afterPageHeader = false

    while (idx < rawLines.length) {
      const line = rawLines[idx].trim()
      const m3 = line.match(partidaRegex3)

      if (m3) {
        afterPageHeader = false
        // Recolectar descripción: lo pegado a la clave (plantilla nueva) + las líneas siguientes
        const descParts: string[] = m3[6]?.trim() ? [m3[6].trim()] : []
        idx++
        while (idx < rawLines.length) {
          const nextLine = rawLines[idx].trim()
          // Parar si es otra partida, línea vacía importante, o fin de sección
          if (
            !nextLine ||
            partidaRegex3.test(nextLine) ||
            /^(Subtotal|IVA|Total|Descuento|Moneda|Condici|Elaborado|Fecha|Referencia|Pedido)/i.test(nextLine) ||
            // Plantilla nueva: al cambiar de página se repite el encabezado, que empieza con el número
            // de pedido solo o con una fecha
            (formatoWatts && (/^\d{1,6}$/.test(nextLine) || /^\d{4}-\d{2}-\d{2}/.test(nextLine)))
          ) break
          if (formatoWatts && RE_DIRECCION_EMISOR.test(nextLine)) { idx++; continue }
          descParts.push(nextLine)
          idx++
        }

        result.partidas.push({
          cantidad: Math.round(parseFloat(m3[2].replace(/,/g, ''))),
          clave: m3[5],
          unidad: m3[1],
          descripcion: descParts.join(' ').replace(/\s+/g, ' ').trim(),
        })
      } else {
        // Descripción cortada por salto de página: continúa después del
        // encabezado repetido (que termina en "Referencia / Sucursal:")
        if (afterPageHeader && line && result.partidas.length > 0 && !(formatoWatts && RE_DIRECCION_EMISOR.test(line))) {
          const last = result.partidas[result.partidas.length - 1]
          last.descripcion = `${last.descripcion} ${line}`.replace(/\s+/g, ' ').trim()
        }
        if (/^Referencia\s*\/?\s*Sucursal:?$/i.test(line)) afterPageHeader = true
        idx++
      }
    }
  }

  // ── Fallback: hoja de producción (sin precios) ──
  // pdf-parse v1: "3.002-1-0072-0001Pieza" y la descripción en las líneas siguientes
  // pdf-parse v2: "3.00\t2-1-0072-0001\tPieza\tDESCRIPCIÓN..."
  // La cantidad siempre tiene 2 decimales (.XX), así se separa de la clave.
  if (result.partidas.length === 0) {
    const partidaRegex4 = /^([\d,]+\.\d{2})\s*(\d[\d-]*-[\d-]+)\s*(Pieza|Juego|Metro|Kg|Litro|Servicio)\s*(.*)$/i
    const rawLines = raw.split('\n')
    let idx = 0

    while (idx < rawLines.length) {
      const m4 = rawLines[idx].trim().match(partidaRegex4)

      if (m4) {
        const descParts: string[] = m4[4] ? [m4[4]] : []
        idx++
        while (idx < rawLines.length) {
          const nextLine = rawLines[idx].trim()
          if (
            !nextLine ||
            partidaRegex4.test(nextLine) ||
            /^--\s*\d+\s+of\s+\d+\s*--$/.test(nextLine) ||
            /^(GRUPO\s+AVANT|Subtotal|IVA|Total|Descuento|Moneda|Condici|Elaborado|Fecha|Referencia|Pedido)/i.test(nextLine)
          ) break
          descParts.push(nextLine)
          idx++
        }

        result.partidas.push({
          cantidad: Math.round(parseFloat(m4[1].replace(/,/g, ''))),
          clave: m4[2],
          unidad: m4[3],
          descripcion: descParts.join(' ').replace(/\s+/g, ' ').trim(),
        })
      } else {
        idx++
      }
    }
  }

  return result
}

/* ═══════════════════════════════════════
   PLANTILLA 3 — partidas con los campos separados por espacios
   ───────────────────────────────────────
   Mismo encabezado que la plantilla Watts (número corto en el primer renglón, se rellena a 4), pero
   cada partida viene con espacios entre los campos, en cualquiera de estos dos órdenes:
     "Pieza 1.00 0.00 0.00 2-1-0073-0006 FACADE SIN PANEL"   (unidad, cantidad, precio, importe, clave, descripción)
     "1.00 Pieza 2-1-0073-0006 FACADE SIN PANEL 0.00 0.00"   (cantidad, unidad, clave, descripción[, precio, importe])
   La descripción puede seguir en los renglones de abajo. Solo se usa si los lectores 1–2 no
   funcionaron, así que no cambia nada de lo que ya se leía.
   ═══════════════════════════════════════ */

const UNIDAD = '(Pieza|Juego|Metro|Kg|Litro|Servicio)'
const CLAVE = '(\\d+(?:-\\d+){2,})'
const RE_P3_A = new RegExp(`^${UNIDAD}\\s+([\\d,]+(?:\\.\\d+)?)\\s+[\\d,]+\\.\\d{2}\\s+[\\d,]+\\.\\d{2}\\s+${CLAVE}\\s+(.+)$`, 'i')
const RE_P3_B = new RegExp(`^([\\d,]+(?:\\.\\d+)?)\\s+${UNIDAD}\\s+${CLAVE}\\s+(.+?)(?:\\s+[\\d,]+\\.\\d{2}){0,2}$`, 'i')
const RE_FIN_PARTIDAS = /^(Subtotal|IVA|Total|Descuento|Moneda|Condici|Elaborado|Fecha|Referencia|Pedido|--\s*\d+\s+of)/i

function leerPlantilla3(raw: string, base: PedidoData): PedidoData {
  const r: PedidoData = { ...base, partidas: [] }
  const lineas = raw.split('\n').map(l => l.replace(/\t/g, ' ').trim())
  const primera = lineas.find(Boolean) ?? ''
  if (/^\d{1,6}$/.test(primera)) r.numero_pedido = primera.padStart(4, '0')
  else if (/^\d{1,6}$/.test(r.numero_pedido)) r.numero_pedido = r.numero_pedido.padStart(4, '0')

  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i]
    const a = l.match(RE_P3_A)
    const b = a ? null : l.match(RE_P3_B)
    if (!a && !b) continue
    const unidad = a ? a[1] : b![2]
    const cantidad = Math.round(parseFloat((a ? a[2] : b![1]).replace(/,/g, '')))
    const clave = a ? a[3] : b![3]
    const partes = [(a ? a[4] : b![4]).trim()]
    // La descripción sigue abajo hasta otra partida o el final de la tabla
    while (i + 1 < lineas.length) {
      const sig = lineas[i + 1]
      if (!sig || RE_P3_A.test(sig) || RE_P3_B.test(sig) || RE_FIN_PARTIDAS.test(sig) || RE_DIRECCION_EMISOR.test(sig) || /^\d{1,6}$/.test(sig) || /^\d{4}-\d{2}-\d{2}/.test(sig)) break
      partes.push(sig)
      i++
    }
    if (cantidad > 0) r.partidas.push({ cantidad, clave, unidad, descripcion: partes.join(' ').replace(/\s+/g, ' ').trim() })
  }
  if (!r.cliente) r.cliente = 'WATTS SUSTENTABLES'
  return r
}

/** Un lector "funcionó" si sacó número de pedido y al menos una partida con clave */
const funciono = (p: PedidoData) => !!p.numero_pedido && p.partidas.some(x => !!x.clave)

/* ═══════════════════════════════════════
   HANDLER POST
   ═══════════════════════════════════════ */

export async function POST(request: NextRequest) {
  // Solo admin: lo usan Proyectos ("Cargar Pedido PDF") y el arrastre del Dashboard; además el respaldo
  // con IA gasta cuota de Groq
  if (!(await esAdmin())) return NextResponse.json({ error: 'Solo administradores.' }, { status: 403 })
  try {
    const formData = await request.formData()
    const file = formData.get('pdf')

    if (!file || !(file instanceof Blob)) {
      return NextResponse.json(
        { error: 'No se recibió un archivo PDF.' },
        { status: 400 }
      )
    }

    const arrayBuffer = await file.arrayBuffer()
    const pdfBytes = new Uint8Array(arrayBuffer)

    const text = await extractTextFromPdf(pdfBytes)

    if (!text || text.trim().length < 20) {
      return NextResponse.json(
        { error: 'No se pudo extraer texto del PDF. Verifica que no sea una imagen escaneada.' },
        { status: 422 }
      )
    }

    // 1 y 2: plantilla original y plantilla Watts (el mismo lector de siempre)
    const pedido = parseText(text)
    const formatoWatts = esFormatoWatts(text)
    if (funciono(pedido)) return NextResponse.json({ ...pedido, metodo: formatoWatts ? 'plantilla-watts' : 'plantilla-original' })

    // 3: plantilla con las partidas separadas por espacios
    const p3 = leerPlantilla3(text, pedido)
    if (funciono(p3)) return NextResponse.json({ ...p3, metodo: 'plantilla-3' })

    // 4: respaldo con IA (solo el texto; todo se valida y nada se crea sin que la persona confirme)
    const ia = await leerPedidoConIA(text)
    if (!('error' in ia)) {
      const avisos: string[] = []
      if (ia.recortado) avisos.push('El texto del pedido era muy largo: la IA solo leyó el inicio. Revisa que estén todas las partidas.')
      if (ia.descartadas) avisos.push(`Se descartaron ${ia.descartadas} partida(s) que la IA regresó con una clave que no está en el PDF o con datos inválidos.`)
      const leido: PedidoData = {
        numero_pedido: ia.numero_pedido,
        cliente: pedido.cliente && formatoWatts ? pedido.cliente : 'WATTS SUSTENTABLES',
        fecha: ia.fecha,
        fecha_entrega: ia.fecha_entrega,
        referencia_sucursal: ia.referencia_sucursal,
        elaborado_por: ia.elaborado_por,
        partidas: ia.partidas,
        ...(ia.cliente_final ? { cliente_final: ia.cliente_final } : {}),
        metodo: 'ia',
        ...(avisos.length ? { avisos } : {}),
        _raw_text: text,
      }
      return NextResponse.json(leido)
    }
    console.error('[parse-pdf] ningún lector funcionó y el respaldo con IA falló:', ia.error)

    // Como siempre: lo que sacó el lector de siempre, si trae número o cliente (aunque sin partidas)
    if (!pedido.numero_pedido && !pedido.cliente) {
      return NextResponse.json(
        { error: 'No se reconoció el formato del pedido. Sube un PDF de pedido SULA válido.' },
        { status: 422 }
      )
    }

    return NextResponse.json({ ...pedido, metodo: formatoWatts ? 'plantilla-watts' : 'plantilla-original' })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('Error parseando PDF:', msg, err)
    return NextResponse.json(
      { error: `Error al procesar el PDF: ${msg}` },
      { status: 500 }
    )
  }
}