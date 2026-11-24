'use client';

/**
 * RitmoProduccion.tsx
 * ───────────────────
 * "Ritmo de producción": barras con las piezas terminadas cada día (no acumuladas)
 * y una línea punteada con el promedio del periodo. Tooltip: "Mié 19 nov · 312 piezas · 4 áreas".
 * El eje Y tiene ancho para su número más largo y formato "1,200" / "35.7k".
 * Recharts pesa bastante: el dashboard lo carga con next/dynamic.
 *
 * RUTA: src/components/dashboard/RitmoProduccion.tsx
 */

import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTema } from '@/components/TemaToggle';
import { anchoEje, numeroEje, paletaDe } from '@/components/dashboard/paleta';

export interface DiaRitmo {
  /** AAAA-MM-DD en hora de México */
  fecha: string;
  piezas: number;
  areas: number;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
// Se arma a mano: new Date('2026-10-01') es medianoche UTC y en México se vería como el 30 de septiembre
const fechaCorta = (f: string) => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1] ?? ''}`;
const diaSemana = (f: string) => DIAS[new Date(`${f}T12:00:00Z`).getUTCDay()];

function Globo({ active, payload }: { active?: boolean; payload?: { payload: DiaRitmo }[] }) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  return (
    <div className="rounded-lg border border-[var(--d-borde)] bg-[var(--d-tarjeta-solida)] px-3 py-2 text-xs text-[var(--d-texto)] shadow-lg">
      <span className="font-semibold">{diaSemana(d.fecha)} {fechaCorta(d.fecha)}</span>
      <span className="text-[var(--d-texto-2)]"> · {d.piezas.toLocaleString('es-MX')} pieza{d.piezas === 1 ? '' : 's'} · {d.areas} área{d.areas === 1 ? '' : 's'}</span>
    </div>
  );
}

export default function RitmoProduccion({ datos }: { datos: DiaRitmo[] }) {
  const p = paletaDe(useTema());
  const total = datos.reduce((s, d) => s + d.piezas, 0);
  const promedio = datos.length ? Math.round(total / datos.length) : 0;
  const maximo = Math.max(0, ...datos.map(d => d.piezas));

  return (
    <ResponsiveContainer width="100%" height="100%" minHeight={200}>
      <BarChart data={datos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={p.rejilla} />
        <XAxis dataKey="fecha" tickFormatter={fechaCorta} tick={{ fill: p.eje, fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={18} />
        <YAxis allowDecimals={false} tickFormatter={numeroEje} tick={{ fill: p.eje, fontSize: 10 }} tickLine={false} axisLine={false} width={anchoEje(maximo)} />
        <Tooltip content={<Globo />} cursor={{ fill: p.rejilla }} />
        <Bar dataKey="piezas" fill={p.barra} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        {promedio > 0 && (
          <ReferenceLine
            y={promedio}
            stroke={p.promedio}
            strokeDasharray="4 4"
            ifOverflow="extendDomain"
            label={{ value: `Promedio ${numeroEje(promedio)}`, position: 'insideTopRight', fill: p.eje, fontSize: 10 }}
          />
        )}
      </BarChart>
    </ResponsiveContainer>
  );
}
