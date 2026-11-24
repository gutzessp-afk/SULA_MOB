'use client';

/**
 * StatCards.tsx
 * ─────────────
 * Tarjetas limpias del dashboard: título, número grande y una línea que explica de dónde
 * sale. Sin mini gráficas. Con valor null (la consulta falló) dice "No disponible", nunca un
 * número inventado. Si la tarjeta tiene `onClick` es un botón (por ejemplo, filtra la tabla
 * "Qué atender hoy") y `activa` la marca como elegida.
 *   Celular: 2 × 2 · lg: todas en fila (4 o 3 columnas según cuántas sean).
 * Los colores salen de las variables del tema (--d-*, src/app/tema.css).
 *
 * RUTA: src/components/dashboard/StatCards.tsx
 */

import type { ReactNode } from 'react';
import { useCountUp } from '@/hooks/useCountUp';

export type TonoTarjeta = 'neutro' | 'rojo' | 'ambar' | 'verde';

export interface StatCard {
  id: string;
  titulo: string;
  valor: number | null;
  sufijo?: string;
  /** Línea de explicación: de dónde sale el número */
  linea?: ReactNode;
  /** Color de la línea (solo con significado: rojo vencido, ámbar riesgo, verde a tiempo) */
  tono?: TonoTarjeta;
  /** Texto en lugar del número cuando no hay datos para el indicador */
  sinDatos?: string;
}

const COLOR_TONO: Record<TonoTarjeta, string> = {
  neutro: 'text-[var(--d-texto-3)]',
  rojo: 'text-red-500 font-semibold',
  ambar: 'text-amber-500 font-semibold',
  verde: 'text-emerald-500 font-semibold',
};

function Numero({ valor, sufijo = '' }: { valor: number; sufijo?: string }) {
  const entero = Number.isInteger(valor);
  const { valor: mostrado } = useCountUp(entero ? valor : Math.round(valor * 10), 700, true);
  // "%" va pegado y del mismo tamaño; unidades como " d" van chicas para que el número mande
  return (
    <>
      {(entero ? mostrado : mostrado / 10).toLocaleString('es-MX')}
      {!sufijo ? null : sufijo.trim() === '%' ? sufijo : <span className="ml-1 font-sans text-xl font-semibold text-[var(--d-texto-2)]">{sufijo.trim()}</span>}
    </>
  );
}

export function StatCards({ cards, cargando, activa, onClick }: {
  cards: StatCard[];
  cargando: boolean;
  activa?: string | null;
  onClick?: (id: string) => void;
}) {
  const columnas = cards.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4';
  return (
    <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${columnas}`}>
      {cards.map(c => {
        const contenido = (
          <>
            <p className="text-[13px] font-semibold text-[var(--d-texto-2)]">{c.titulo}</p>
            <p className="mt-2 font-mono text-4xl font-bold leading-none text-[var(--d-texto)] tabular-nums">
              {cargando
                ? <span className="inline-block h-9 w-14 animate-pulse rounded-md bg-[var(--d-suave)] align-middle" />
                : c.valor === null
                  ? <span className="font-sans text-base font-semibold text-[var(--d-texto-3)]">{c.sinDatos ?? 'No disponible'}</span>
                  : <Numero valor={c.valor} sufijo={c.sufijo} />}
            </p>
            <p className={`mt-2 text-xs leading-snug ${COLOR_TONO[c.tono ?? 'neutro']}`}>
              {cargando ? <span className="inline-block h-3 w-28 animate-pulse rounded bg-[var(--d-suave)]" /> : c.linea}
            </p>
          </>
        );
        const base = 'tarjeta-d flex min-w-0 flex-col rounded-2xl p-4 text-left sm:p-5';
        if (!onClick) return <div key={c.id} className={base}>{contenido}</div>;
        const elegida = activa === c.id;
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => onClick(c.id)}
            aria-pressed={elegida}
            className={`${base} transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 ${elegida ? 'ring-2 ring-[var(--d-acento)]' : ''}`}
          >
            {contenido}
          </button>
        );
      })}
    </div>
  );
}
