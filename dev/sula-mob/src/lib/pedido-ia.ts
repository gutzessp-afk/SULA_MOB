/**
 * pedido-ia.ts
 * ────────────
 * Respaldo con IA del lector de pedidos (/api/parse-pdf): SOLO se usa cuando los lectores de
 * plantilla (original, Watts, plantilla 3) no sacan número de pedido o ninguna partida con clave.
 *
 * Manda el TEXTO del PDF (el mismo de "Ver Texto PDF"; nunca el PDF ni planos) a Groq, con la misma
 * llave que Mobi (GROQ_API_KEY), y pide solo JSON. Lo que regresa se valida y NO se le cree a ciegas:
 *   · número de pedido solo dígitos (se rellena a 4: "5" → "0005")
 *   · fechas AAAA-MM-DD válidas (si no, quedan vacías)
 *   · cada partida: clave con forma SULA (^\d+(-\d+)+$) que aparezca TAL CUAL en el texto del PDF,
 *     cantidad > 0 y descripción no vacía. Una clave que no está en el texto se descarta: así la IA
 *     no puede inventar partidas.
 * Si Groq falla (sin llave, sin red, límite) o la respuesta no sirve, regresa { error } con el
 * motivo real; quien llama muestra "No se reconoció el formato del pedido". Nada de datos falsos.
 *
 * Confidencialidad: el texto del pedido (cliente, sucursal, claves, descripciones) va a Groq solo en
 * este caso (Gutz lo autorizó, docs/ESTADO.md).
 *
 * Solo servidor.
 *
 * RUTA: src/lib/pedido-ia.ts
 */

import Groq from 'groq-sdk'

/** Mismo modelo que Mobi (se cambia con GROQ_MOBI_MODEL o GROQ_PEDIDO_MODEL sin tocar código) */
const MODELO = process.env.GROQ_PEDIDO_MODEL || process.env.GROQ_MOBI_MODEL || 'openai/gpt-oss-120b'
export const MAX_TEXTO_IA = 15_000

export interface PartidaIA { cantidad: number; clave: string; unidad: string; descripcion: string }

export interface PedidoIA {
  numero_pedido: string
  fecha: string
  fecha_entrega: string
  elaborado_por: string
  referencia_sucursal: string
  cliente_final?: string
  partidas: PartidaIA[]
  /** Partidas que la IA regresó y se descartaron (clave que no está en el texto, cantidad inválida…) */
  descartadas: number
  /** El texto se recortó a MAX_TEXTO_IA */
  recortado: boolean
}

const RE_CLAVE = /^\d+(-\d+)+$/
const UNIDADES = ['Pieza', 'Juego', 'Metro', 'Kg', 'Litro', 'Servicio']

const PROMPT = `Eres un lector de pedidos de SULA generados con el sistema Click Balance.
El emisor es WATTS SUSTENTABLES (o GRUPO AVANT CIM en los pedidos viejos).
Del texto del pedido saca SOLO estos datos y responde SOLO un objeto JSON con esta forma exacta:
{"numero_pedido": string|null, "fecha": "YYYY-MM-DD"|null, "fecha_entrega": "YYYY-MM-DD"|null,
 "elaborado_por": string|null, "referencia_sucursal": string|null, "cliente_final": string|null,
 "partidas": [{"cantidad": number, "clave": string, "unidad": string, "descripcion": string}]}
Reglas:
- "numero_pedido": el número del pedido (solo dígitos).
- "elaborado_por": el NOMBRE de la persona que elaboró el pedido, NO la empresa.
- "referencia_sucursal": la referencia o sucursal del pedido.
- La dirección del emisor (por ejemplo "Camino Antigüo a Cocotitlan…", "Chalco…", "C.P. …") NO es la referencia ni el cliente.
- Ojo: en algunas plantillas el valor va en el renglón ANTERIOR a su etiqueta (por ejemplo "2026-11-23" y abajo "Fecha de Entrega:", o "MUESTRAS DUNKIN II" y abajo "Referencia / Sucursal:").
- La "clave" de cada partida son números separados con guiones, por ejemplo 2-1-0073-0006. Cópiala tal cual.
- "unidad": Pieza, Juego, Metro, Kg, Litro o Servicio.
- Ojo: a veces los campos de cada partida vienen PEGADOS, sin espacios, en este orden: unidad, cantidad, precio, importe (cada número con 2 decimales), clave y descripción.
  Ejemplo: "Pieza1.000.000.002-1-0073-0006FACADE SIN PANEL" = unidad "Pieza", cantidad 1, precio 0.00, importe 0.00, clave "2-1-0073-0006", descripción "FACADE SIN PANEL".
  La clave NO incluye la cantidad ni los precios.
- NO inventes nada: si un dato no está en el texto, pon null. Nunca rellenes con suposiciones.
- No incluyas precios ni importes.`

/** "2026-11-19" válido, o '' */
function fechaValida(v: unknown): string {
  const t = String(v ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return ''
  const d = new Date(`${t}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t ? t : ''
}

const textoLimpio = (v: unknown, max = 300) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/**
 * Valida la respuesta de la IA contra el texto del PDF. Exportada para probarla sin llamar a Groq
 * (prueba "IA que inventa").
 */
export function validarPedidoIA(datos: unknown, textoPdf: string): PedidoIA | { error: string } {
  if (!datos || typeof datos !== 'object') return { error: 'La IA no regresó un objeto JSON.' }
  const d = datos as Record<string, unknown>
  const numero = String(d.numero_pedido ?? '').trim()
  if (!/^\d{1,6}$/.test(numero)) return { error: `La IA no encontró un número de pedido válido (${numero || 'vacío'}).` }

  const lista = Array.isArray(d.partidas) ? d.partidas : []
  const partidas: PartidaIA[] = []
  let descartadas = 0
  for (const p of lista) {
    const o = (p ?? {}) as Record<string, unknown>
    // Si la clave viene con números pegados al inicio ("1.000.000.002-1-0073-0006"), se toma la clave SULA del final
    const claveDada = String(o.clave ?? '').trim()
    // y si termina en una clave de partida d-d-dddd-dddd ("002-1-0073-0006"), se usa esa
    const clave = claveDada.match(/(?:^|[^\d])?(\d-\d-\d{4}-\d{4})$/)?.[1] ?? claveDada
    const cantidad = Number(o.cantidad)
    const descripcion = textoLimpio(o.descripcion, 1000)
    // La clave tiene que estar tal cual en el texto: si no, la IA la inventó
    if (!RE_CLAVE.test(clave) || !textoPdf.includes(clave) || !Number.isFinite(cantidad) || cantidad <= 0 || !descripcion) {
      descartadas++
      continue
    }
    const unidadDada = textoLimpio(o.unidad, 30)
    const unidad = UNIDADES.find(u => u.toLowerCase() === unidadDada.toLowerCase()) ?? (unidadDada || 'Pieza')
    partidas.push({ cantidad: Math.round(cantidad * 1000) / 1000, clave, unidad, descripcion })
  }
  if (!partidas.length) return { error: `La IA no sacó ninguna partida válida (${descartadas} descartada(s): clave que no está en el texto, cantidad o descripción inválida).` }

  return {
    numero_pedido: numero.padStart(4, '0'),
    fecha: fechaValida(d.fecha),
    fecha_entrega: fechaValida(d.fecha_entrega),
    elaborado_por: textoLimpio(d.elaborado_por, 120),
    referencia_sucursal: textoLimpio(d.referencia_sucursal, 200),
    ...(textoLimpio(d.cliente_final, 200) ? { cliente_final: textoLimpio(d.cliente_final, 200) } : {}),
    partidas,
    descartadas,
    recortado: false,
  }
}

/** Lee el pedido con Groq. { error } con el motivo real si no se pudo */
export async function leerPedidoConIA(texto: string): Promise<PedidoIA | { error: string }> {
  if (!process.env.GROQ_API_KEY) return { error: 'Falta GROQ_API_KEY: no se puede usar el respaldo con IA.' }
  const recortado = texto.length > MAX_TEXTO_IA
  const enviar = recortado ? texto.slice(0, MAX_TEXTO_IA) : texto
  try {
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, timeout: 30_000, maxRetries: 1 })
    const r = await groq.chat.completions.create({
      model: MODELO,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: PROMPT },
        { role: 'user', content: `Texto del pedido:\n${enviar}` },
      ],
    })
    const contenido = r.choices[0]?.message?.content ?? ''
    let json: unknown
    try { json = JSON.parse(contenido) } catch { return { error: 'La IA no regresó JSON válido.' } }
    const v = validarPedidoIA(json, texto)
    if ('error' in v) return v
    return { ...v, recortado }
  } catch (e) {
    return { error: `Groq: ${e instanceof Error ? e.message : 'error desconocido'}` }
  }
}
