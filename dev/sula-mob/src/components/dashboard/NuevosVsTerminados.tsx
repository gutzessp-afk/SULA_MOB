'use client';

/**
 * NuevosVsTerminados.tsx
 * ──────────────────────
 * Barras agrupadas de las últimas 8 semanas: pedidos Nuevos (dados de alta) contra
 * Terminados (llegaron a 100 %). Responde si se saca más de lo que entra o se está juntando.
 * Tooltip: "Semana del 17 nov · 2 nuevos · 1 terminado". Azul (naranja en madera) = nuevo, verde = terminado.
 * Recharts pesa bastante: el dashboard lo carga con next/dynamic.
 *
 * RUTA: src/components/dashboard/NuevosVsTerminados.tsx
 */

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTema } from '@/components/TemaToggle';
import { paletaDe, type TemaPanel } from '@/components/dashboard/paleta';

export interface Semana {
  /** Lunes de la semana, AAAA-MM-DD */
  inicio: string;
  nuevos: number;
  terminados: number;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// Se arma a mano: new Date('2026-10-01') es medianoche UTC y en México se vería como el 30 de septiembre
const fechaCorta = (f: string) => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1] ?? ''}`;

function Globo({ active, payload }: { active?: boolean; payload?: { payload: Semana }[] }) {
  const s = payload?.[0]?.payload;
  if (!active || !s) return null;
  return (
    <div className="rounded-lg border border-[var(--d-borde)] bg-[var(--d-tarjeta-solida)] px-3 py-2 text-xs text-[var(--d-texto)] shadow-lg">
      <span className="font-semibold">Semana del {fechaCorta(s.inicio)}</span>
      <span className="text-[var(--d-texto-2)]"> · {s.nuevos} nuevo{s.nuevos === 1 ? '' : 's'} · {s.terminados} terminado{s.terminados === 1 ? '' : 's'}</span>
    </div>
  );
}

export default function NuevosVsTerminados({ datos, tema = 'admin' }: { datos: Semana[]; tema?: TemaPanel }) {
  const p = paletaDe(useTema(), tema);
  return (
    <ResponsiveContainer width="100%" height="100%" minHeight={180}>
      <BarChart data={datos} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barGap={3} barCategoryGap="24%">
        <CartesianGrid vertical={false} stroke={p.rejilla} />
        <XAxis dataKey="inicio" tickFormatter={fechaCorta} tick={{ fill: p.eje, fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={8} />
        <YAxis allowDecimals={false} tick={{ fill: p.eje, fontSize: 10 }} tickLine={false} axisLine={false} width={28} />
        <Tooltip content={<Globo />} cursor={{ fill: p.rejilla }} />
        <Bar dataKey="nuevos" name="Nuevos" fill={p.barra} radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive={false} />
        <Bar dataKey="terminados" name="Terminados" fill={p.aTiempo} radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
