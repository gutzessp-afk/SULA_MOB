'use client';

/**
 * DondeEstaTrabajo.tsx
 * ────────────────────
 * Cuántos pedidos activos están en cada área ahora mismo (la primera área de la secuencia
 * que no han terminado). Una barra apilada a todo lo ancho con el color de cada área y,
 * debajo, cada área como botón ("Pintura 2"): al tocarla filtra la tabla "Qué atender hoy".
 * Los pedidos sin avance por área se cuentan aparte para que la suma cuadre con los activos.
 *
 * RUTA: src/components/dashboard/DondeEstaTrabajo.tsx
 */

import { estiloArea } from '@/components/AreaBadge';

export function DondeEstaTrabajo({ datos, sinArea, elegida, onElegir }: {
  datos: { area: string; pedidos: number }[];
  /** Pedidos activos sin avance por área registrado */
  sinArea: number;
  elegida: string | null;
  onElegir: (area: string | null) => void;
}) {
  const total = datos.reduce((s, d) => s + d.pedidos, 0) + sinArea;
  if (!total) return <p className="py-4 text-center text-xs text-[var(--d-texto-3)]">No hay pedidos activos</p>;

  return (
    <div className="space-y-3">
      <div className="flex h-3 overflow-hidden rounded-full bg-[var(--d-suave)]" role="img" aria-label={datos.map(d => `${d.area} ${d.pedidos}`).join(', ')}>
        {datos.map(d => (
          <span
            key={d.area}
            className={`h-full transition-opacity ${elegida && elegida !== d.area ? 'opacity-30' : ''}`}
            style={{ width: `${(d.pedidos / total) * 100}%`, backgroundColor: estiloArea(d.area).hex }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-1.5">
        {datos.map(d => {
          const activa = elegida === d.area;
          return (
            <li key={d.area}>
              <button
                type="button"
                onClick={() => onElegir(activa ? null : d.area)}
                aria-pressed={activa}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${activa ? 'border-[var(--d-acento)] bg-[var(--d-suave)] text-[var(--d-texto)]' : 'border-[var(--d-borde)] text-[var(--d-texto-2)] hover:bg-[var(--d-suave)]'}`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: estiloArea(d.area).hex }} />
                {d.area} <span className="font-mono font-bold text-[var(--d-texto)]">{d.pedidos}</span>
              </button>
            </li>
          );
        })}
        {sinArea > 0 && (
          <li className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-[var(--d-texto-3)]">Sin avance por área <span className="font-mono font-bold">{sinArea}</span></li>
        )}
      </ul>
    </div>
  );
}
