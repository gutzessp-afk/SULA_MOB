'use client';

/**
 * IndicadoresEntrega.tsx
 * ──────────────────────
 * 3 indicadores de los pedidos terminados, cada uno con "x de y evaluados":
 *   · Entregados a tiempo: término ≤ fecha de entrega
 *   · Atraso promedio: días promedio, solo de los que se atrasaron
 *   · Terminados este mes, contra el mes pasado
 * Los pedidos sin fecha de entrega o sin fecha de término no cuentan en el porcentaje y se
 * dice cuántos son. Sin evaluados: "Sin datos para este indicador", nunca un 0 % inventado.
 *
 * RUTA: src/components/dashboard/IndicadoresEntrega.tsx
 */

import { StatCards, type StatCard } from '@/components/dashboard/StatCards';
import type { ResumenDashboard } from '@/app/api/dashboard/resumen/route';

const SIN_DATOS = 'Sin datos para este indicador';

export function IndicadoresEntrega({ datos, cargando }: { datos: ResumenDashboard['entregas'] | undefined; cargando: boolean }) {
  const e = datos;
  const sinDatos = e?.aTiempo.sinDatos ? ` · ${e.aTiempo.sinDatos} sin datos para este indicador` : '';
  const pct = e && e.aTiempo.evaluados ? Math.round((e.aTiempo.si / e.aTiempo.evaluados) * 100) : null;

  const cards: StatCard[] = [
    {
      id: 'a-tiempo', titulo: 'Entregados a tiempo', sufijo: '%',
      valor: e ? pct : null,
      sinDatos: e ? SIN_DATOS : undefined,
      linea: e && e.aTiempo.evaluados ? `${e.aTiempo.si} de ${e.aTiempo.evaluados} evaluados · terminados en la fecha o antes${sinDatos}` : e ? `${e.totalTerminados} terminados sin fecha de entrega o de término` : '',
      tono: pct === null ? 'neutro' : pct >= 80 ? 'verde' : 'neutro',
    },
    {
      id: 'atraso', titulo: 'Atraso promedio', sufijo: ' d',
      valor: e ? e.atrasoPromedio.dias : null,
      sinDatos: e ? (e.aTiempo.evaluados ? 'Ninguno se atrasó' : SIN_DATOS) : undefined,
      linea: e && e.atrasoPromedio.tarde ? `De ${e.atrasoPromedio.tarde} pedido${e.atrasoPromedio.tarde === 1 ? '' : 's'} tarde · el mayor: ${e.atrasoPromedio.mayor} días` : e && e.aTiempo.evaluados ? `${e.aTiempo.evaluados} evaluados, todos a tiempo` : '',
    },
    {
      id: 'mes', titulo: 'Terminados este mes',
      valor: e ? e.terminadosMes : null,
      linea: e ? `vs ${e.terminadosMesPasado} el mes pasado` : '',
      tono: e && e.terminadosMes > e.terminadosMesPasado ? 'verde' : 'neutro',
    },
  ];

  return (
    <div className="space-y-2">
      <StatCards cards={cards} cargando={cargando} />
      {e && (
        <p className="text-[11px] text-[var(--d-texto-3)]">
          Historial completo · {e.totalTerminados} pedido{e.totalTerminados === 1 ? '' : 's'} terminado{e.totalTerminados === 1 ? '' : 's'}. Cada porcentaje usa los pedidos con datos para ese indicador.
        </p>
      )}
    </div>
  );
}
