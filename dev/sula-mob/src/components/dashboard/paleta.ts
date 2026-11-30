/**
 * paleta.ts
 * ─────────
 * Colores de las gráficas del dashboard según el tema (Negro, Azul, Blanco).
 * Son los mismos tonos en los tres, solo cambia el brillo: más claros sobre fondo
 * oscuro y más oscuros sobre blanco. Recharts necesita colores concretos, no variables CSS.
 * También el formato de números de los ejes ("1,200", "35.7k").
 *
 * RUTA: src/components/dashboard/paleta.ts
 */

import type { Tema } from '@/components/TemaToggle';

export interface Paleta {
  eje: string;
  rejilla: string;
  barra: string;
  barraSuave: string;
  promedio: string;
  aTiempo: string;
  enRiesgo: string;
  atrasado: string;
  vacio: string;
}

const PALETAS: Record<Tema, Paleta> = {
  negro: {
    eje: 'rgba(255,255,255,0.45)', rejilla: 'rgba(255,255,255,0.06)', barra: '#3b82f6', barraSuave: 'rgba(59,130,246,0.35)',
    promedio: 'rgba(255,255,255,0.55)', aTiempo: '#10b981', enRiesgo: '#f59e0b', atrasado: '#ef4444', vacio: 'rgba(255,255,255,0.08)',
  },
  azul: {
    eje: 'rgba(219,234,254,0.6)', rejilla: 'rgba(147,197,253,0.1)', barra: '#60a5fa', barraSuave: 'rgba(96,165,250,0.35)',
    promedio: 'rgba(255,255,255,0.7)', aTiempo: '#34d399', enRiesgo: '#fbbf24', atrasado: '#f87171', vacio: 'rgba(147,197,253,0.12)',
  },
  blanco: {
    eje: '#667085', rejilla: '#eaecf0', barra: '#1d4ed8', barraSuave: 'rgba(29,78,216,0.25)',
    promedio: '#344054', aTiempo: '#059669', enRiesgo: '#d97706', atrasado: '#dc2626', vacio: '#eaecf0',
  },
};

/** Área de madera: naranja en vez de azul. Los colores de estado (verde, ámbar, rojo) no cambian */
const BARRA_MADERA: Record<Tema, Pick<Paleta, 'barra' | 'barraSuave'>> = {
  negro: { barra: '#d97706', barraSuave: 'rgba(217,119,6,0.35)' },
  azul: { barra: '#e08a1e', barraSuave: 'rgba(224,138,30,0.35)' },
  blanco: { barra: '#b45309', barraSuave: 'rgba(180,83,9,0.25)' },
};

export type TemaPanel = 'admin' | 'madera';

export const paletaDe = (tema: Tema, panel: TemaPanel = 'admin'): Paleta => (panel === 'madera' ? { ...PALETAS[tema], ...BARRA_MADERA[tema] } : PALETAS[tema]);

/** Número de eje: hasta 9,999 con comas; de ahí en adelante "12.5k" / "120k" */
export function numeroEje(n: number): string {
  if (Math.abs(n) < 10_000) return n.toLocaleString('es-MX');
  const k = n / 1000;
  return `${k >= 100 ? Math.round(k) : Number(k.toFixed(1))}k`;
}

/** Ancho del eje Y para que quepa su número más largo (evita el "200" cortado de 1,200) */
export const anchoEje = (maximo: number) => Math.max(28, numeroEje(maximo).length * 7 + 10);
