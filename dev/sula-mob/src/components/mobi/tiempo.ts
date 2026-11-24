/**
 * tiempo.ts — fechas cortas para Mobi (Mensajes y Avisos), en hora de México.
 *
 * RUTA: src/components/mobi/tiempo.ts
 */

const ZONA = 'America/Mexico_City';

/** "ahora", "hace 5 min", "hace 3 h", "ayer", "lun 23 nov" */
export function tiempoRelativo(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return etiquetaDia(iso).toLowerCase();
}

/** "10:42" */
export const horaCorta = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-MX', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false });

/** Día en México como AAAA-MM-DD */
export const diaMx = (iso: string | Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(typeof iso === 'string' ? new Date(iso) : iso);

/** Separador de día: "Hoy", "Ayer" o "lun 23 nov" */
export function etiquetaDia(iso: string): string {
  const dia = diaMx(iso);
  const hoy = diaMx(new Date());
  const ayer = diaMx(new Date(Date.now() - 86_400_000));
  if (dia === hoy) return 'Hoy';
  if (dia === ayer) return 'Ayer';
  return new Date(iso).toLocaleDateString('es-MX', { timeZone: ZONA, weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').replace(',', '');
}
