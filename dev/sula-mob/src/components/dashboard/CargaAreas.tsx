'use client';

/**
 * CargaAreas.tsx
 * ──────────────
 * "Carga por área": barras horizontales con las 5 áreas con más piezas pendientes
 * en los pedidos activos, de mayor a menor, cada una con el color de su área (estiloArea).
 * Son barras HTML (no Recharts): se leen mejor a 390 px y no cargan la librería.
 *
 * RUTA: src/components/dashboard/CargaAreas.tsx
 */

import { estiloArea } from '@/components/AreaBadge';

export function CargaAreas({ datos }: { datos: { area: string; pendientes: number }[] }) {
  const max = Math.max(1, ...datos.map(d => d.pendientes));
  return (
    <ul className="space-y-2.5">
      {datos.map(d => (
        <li key={d.area}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate text-[var(--d-texto-2)]">{d.area}</span>
            <span className="shrink-0 font-mono font-semibold text-[var(--d-texto)] tabular-nums">
              {d.pendientes.toLocaleString('es-MX')} <span className="font-sans text-[10px] font-normal text-[var(--d-texto-3)]">pzas</span>
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[var(--d-suave)]">
            <div className="sula-llenado-x h-full rounded-full" style={{ width: `${(d.pendientes / max) * 100}%`, backgroundColor: estiloArea(d.area).hex }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
