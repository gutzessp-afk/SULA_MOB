/**
 * sesion-firma.ts
 * ───────────────
 * Firma de la cookie de sesión `sula_session` con HMAC-SHA256 (Web Crypto: funciona igual en el
 * proxy, en las rutas de la API y en las server actions). Sin dependencias de Next.
 *
 * Formato: la cookie sigue siendo JSON ({ id, rol, nombre, correo, username, dispositivo, exp, firma })
 * para que el código del operador, que la lee con JSON.parse y no se toca, siga funcionando.
 * `firma` cubre TODOS los demás campos (en orden fijo) y `exp` (vencimiento en ms). Si alguien cambia
 * una letra (por ejemplo rol → "admin"), la firma ya no cuadra y la sesión no vale. Las cookies del
 * formato viejo (sin firma) tampoco valen: hay que volver a iniciar sesión una vez.
 *
 * La llave es SESSION_SECRET (32+ caracteres; solo en .env.local y en Vercel). Sin ella no se crea
 * ni se acepta ninguna sesión (se falla cerrado, con el motivo en consola).
 *
 * RUTA: src/lib/sesion-firma.ts
 */

export const COOKIE_SESION = 'sula_session'

export interface DatosSesion {
  id: string
  rol: string
  nombre?: string
  correo?: string
  username?: string
  /** Operador: cada tableta abre sus áreas por separado */
  dispositivo?: string
}

export interface SesionFirmada extends DatosSesion {
  /** Vencimiento (ms desde 1970) */
  exp: number
}

let llaveCache: { secreto: string; llave: Promise<CryptoKey> } | null = null

function llave(): Promise<CryptoKey> | null {
  const secreto = process.env.SESSION_SECRET ?? ''
  if (secreto.length < 32) return null
  if (llaveCache?.secreto !== secreto) {
    llaveCache = { secreto, llave: crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) }
  }
  return llaveCache.llave
}

/** Texto que se firma: los campos en orden fijo (lo que no viene, vacío) */
const canonico = (s: SesionFirmada) =>
  JSON.stringify([s.id, s.rol, s.nombre ?? '', s.correo ?? '', s.username ?? '', s.dispositivo ?? '', s.exp])

async function hmac(texto: string): Promise<string | null> {
  const k = llave()
  if (!k) return null
  const firma = await crypto.subtle.sign('HMAC', await k, new TextEncoder().encode(texto))
  return Array.from(new Uint8Array(firma), b => b.toString(16).padStart(2, '0')).join('')
}

/** Comparación en tiempo constante (no depende de dónde difieren) */
function iguales(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let dif = 0
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return dif === 0
}

/** Valor de la cookie firmado. Lanza si falta SESSION_SECRET (el login lo muestra) */
export async function valorSesionFirmada(datos: DatosSesion, duracionMs: number): Promise<string> {
  const sesion: SesionFirmada = {
    id: datos.id, rol: datos.rol.toLowerCase(),
    ...(datos.nombre ? { nombre: datos.nombre } : {}),
    ...(datos.correo ? { correo: datos.correo } : {}),
    ...(datos.username ? { username: datos.username } : {}),
    ...(datos.dispositivo ? { dispositivo: datos.dispositivo } : {}),
    exp: Date.now() + duracionMs,
  }
  const firma = await hmac(canonico(sesion))
  if (!firma) throw new Error('Falta configurar SESSION_SECRET en el servidor (32 caracteres o más).')
  return JSON.stringify({ ...sesion, firma })
}

/** Lee y verifica el valor de la cookie: null si falta, está alterada, vencida o es del formato viejo */
export async function verificarValorSesion(valor: string | undefined | null): Promise<SesionFirmada | null> {
  if (!valor) return null
  let datos: Record<string, unknown> | null = null
  for (const texto of [valor, (() => { try { return decodeURIComponent(valor) } catch { return valor } })()]) {
    try {
      const d = JSON.parse(texto)
      if (d && typeof d === 'object') { datos = d; break }
    } catch { /* se intenta con la otra forma */ }
  }
  if (!datos || typeof datos.firma !== 'string' || typeof datos.id !== 'string' || typeof datos.rol !== 'string' || typeof datos.exp !== 'number') return null
  if (datos.exp < Date.now()) return null
  const s: SesionFirmada = {
    id: datos.id, rol: datos.rol, exp: datos.exp,
    ...(typeof datos.nombre === 'string' ? { nombre: datos.nombre } : {}),
    ...(typeof datos.correo === 'string' ? { correo: datos.correo } : {}),
    ...(typeof datos.username === 'string' ? { username: datos.username } : {}),
    ...(typeof datos.dispositivo === 'string' ? { dispositivo: datos.dispositivo } : {}),
  }
  const esperada = await hmac(canonico(s))
  if (!esperada) {
    console.error('[sesion] Falta SESSION_SECRET: no se acepta ninguna sesión.')
    return null
  }
  return iguales(esperada, datos.firma) ? s : null
}

/** minúsculas y sin acentos: "Almacén" → "almacen", "Admin" → "admin" */
export const normalizarRol = (rol: unknown) =>
  String(rol ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()
