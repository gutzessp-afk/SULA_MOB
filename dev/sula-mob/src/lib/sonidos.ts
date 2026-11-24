/**
 * sonidos.ts
 * ──────────
 * Sonidos de Mobi (chat y avisos) hechos con Web Audio API: sin archivos de audio ni licencias.
 *   sonarMensaje()      → dos notas cortas que suben (880 → 1320 Hz, 90 ms c/u), volumen 0.25
 *   sonarMensaje(true)  → lo mismo, suave (0.08): mensaje en la conversación que tengo abierta
 *   sonarAviso()        → una nota más grave y larga (660 Hz, 200 ms): pago, almacén, retraso, calidad
 * Chrome no deja sonar hasta el primer clic o tecla: prepararSonidos() crea el AudioContext en ese
 * momento (una vez). Antes de eso, o si el navegador no tiene audio, simplemente no suena (sin errores).
 * Silencio: localStorage 'mobi_sonido:<id del usuario>' = '0' (botón 🔔/🔕 de Mobi). Por defecto, activado.
 * Para no encimar sonidos (globito y conversación abierta consultan por separado), dos sonidos del
 * mismo tipo con menos de 4 s de diferencia suenan una sola vez.
 *
 * Solo navegador.
 *
 * RUTA: src/lib/sonidos.ts
 */

const CLAVE = 'mobi_sonido'
const ESPERA_MS = 4000

let ctx: AudioContext | null = null
let preparado = false
const ultimo: Record<'mensaje' | 'aviso', number> = { mensaje: 0, aviso: 0 }

/** Crea el AudioContext con el primer clic o tecla (regla de los navegadores) */
export function prepararSonidos(): void {
  if (preparado || typeof window === 'undefined') return
  preparado = true
  const desbloquear = () => {
    window.removeEventListener('pointerdown', desbloquear)
    window.removeEventListener('keydown', desbloquear)
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      ctx ??= new Ctor()
      if (ctx.state === 'suspended') void ctx.resume().catch(() => { /* sigue bloqueado: no suena */ })
    } catch {
      ctx = null
    }
  }
  window.addEventListener('pointerdown', desbloquear)
  window.addEventListener('keydown', desbloquear)
}

/** El ajuste de sonido es por usuario (mobi_sonido:<id>): otro usuario en este navegador no hereda el del anterior */
let usuarioSonido: string | null = null
export function usarSonidoDe(usuarioId: string | null): void { usuarioSonido = usuarioId }
const clave = () => (usuarioSonido ? `${CLAVE}:${usuarioSonido}` : CLAVE)

export function sonidoActivo(): boolean {
  try { return localStorage.getItem(clave()) !== '0' } catch { return true }
}

export function guardarSonido(activo: boolean): void {
  try { localStorage.setItem(clave(), activo ? '1' : '0') } catch { /* sin almacenamiento: dura esta visita */ }
}

/** Una nota con entrada y salida suaves (sin chasquido) */
function nota(frecuencia: number, inicio: number, duracion: number, volumen: number) {
  if (!ctx) return
  const osc = ctx.createOscillator()
  const gan = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.value = frecuencia
  const t0 = ctx.currentTime + inicio
  gan.gain.setValueAtTime(0.0001, t0)
  gan.gain.exponentialRampToValueAtTime(volumen, t0 + 0.012)
  gan.gain.exponentialRampToValueAtTime(0.0001, t0 + duracion)
  osc.connect(gan).connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + duracion + 0.02)
}

function puedeSonar(tipo: 'mensaje' | 'aviso'): boolean {
  if (!ctx || ctx.state !== 'running' || !sonidoActivo()) return false
  const ahora = Date.now()
  if (ahora - ultimo[tipo] < ESPERA_MS) return false
  ultimo[tipo] = ahora
  return true
}

export function sonarMensaje(suave = false): void {
  try {
    if (!puedeSonar('mensaje')) return
    const v = suave ? 0.08 : 0.25
    nota(880, 0, 0.09, v)
    nota(1320, 0.1, 0.09, v)
  } catch { /* sin audio: no suena */ }
}

export function sonarAviso(): void {
  try {
    if (!puedeSonar('aviso')) return
    nota(660, 0, 0.2, 0.25)
  } catch { /* sin audio: no suena */ }
}
