'use client';

/**
 * EstadoPedidos.tsx
 * ─────────────────
 * Dona con los pedidos activos en 3 partes: A tiempo · En riesgo · Atrasado.
 * El centro dice el total activo; junto a la dona va cada parte con su número.
 * "En riesgo" = al ritmo que lleva terminaría después de su entrega (misma proyección que Mobi).
 * Recharts pesa bastante: el dashboard lo carga con next/dynamic.
 *
 * RUTA: src/components/dashboard/EstadoPedidos.tsx
 */

import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { useTema } from '@/components/TemaToggle';
import { paletaDe } from '@/components/dashboard/paleta';

export interface ConteoEstados {
  aTiempo: number;
  enRiesgo: number;
  atrasado: number;
}

export default function EstadoPedidos({ datos }: { datos: ConteoEstados }) {
  const p = paletaDe(useTema());
  const partes = [
    { nombre: 'A tiempo', valor: datos.aTiempo, color: p.aTiempo },
    { nombre: 'En riesgo', valor: datos.enRiesgo, color: p.enRiesgo },
    { nombre: 'Atrasado', valor: datos.atrasado, color: p.atrasado },
  ];
  const total = datos.aTiempo + datos.enRiesgo + datos.atrasado;

  return (
    <div className="flex items-center gap-4">
      <div className="relative h-[116px] w-[116px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={total ? partes : [{ nombre: 'Sin pedidos', valor: 1, color: p.vacio }]}
              dataKey="valor"
              nameKey="nombre"
              innerRadius={40}
              outerRadius={56}
              paddingAngle={total && partes.filter(x => x.valor).length > 1 ? 3 : 0}
              stroke="none"
              startAngle={90}
              endAngle={-270}
              isAnimationActive={false}
            >
              {(total ? partes : [{ color: p.vacio }]).map((x, i) => <Cell key={i} fill={x.color} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-2xl font-bold leading-none text-[var(--d-texto)]">{total}</span>
          <span className="mt-0.5 text-[10px] text-[var(--d-texto-3)]">activos</span>
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-2">
        {partes.map(x => (
          <li key={x.nombre} className="flex items-center gap-2 text-xs">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: x.color }} />
            <span className="flex-1 truncate text-[var(--d-texto-2)]">{x.nombre}</span>
            <span className="font-mono font-bold text-[var(--d-texto)] tabular-nums">{x.valor}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
