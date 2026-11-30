'use client';

/**
 * QueAtenderHoy.tsx
 * ─────────────────
 * Tabla "Qué atender hoy": los pedidos activos en orden de urgencia (vencidos → en riesgo →
 * por fecha de entrega), con su entrega, avance (el % de Proyectos), dónde van (primera área
 * sin terminar, con su color) y qué los frena. Clic en el renglón → abre el proyecto.
 * Escritorio: tabla · Celular: una tarjeta compacta por pedido.
 * Los datos vienen de /api/dashboard/resumen (prioridades.atender).
 *
 * RUTA: src/components/dashboard/QueAtenderHoy.tsx
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ClipboardList, Clock, PackageOpen } from 'lucide-react';
import { estiloArea } from '@/components/AreaBadge';
import type { PedidoAtender } from '@/app/api/dashboard/resumen/route';
import type { TipoFreno } from '@/lib/resumen-produccion';

const ICONO_FRENO: Record<TipoFreno, typeof Clock> = {
  retraso: AlertTriangle,
  explosion: ClipboardList,
  material: PackageOpen,
  sin_avance: Clock,
};
const COLOR_FRENO: Record<TipoFreno, string> = {
  retraso: 'text-red-500',
  explosion: 'text-amber-500',
  material: 'text-sky-500',
  sin_avance: 'text-[var(--d-texto-3)]',
};

const ddmm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;

function Entrega({ p }: { p: PedidoAtender }) {
  if (!p.entrega) return <span className="text-[var(--d-texto-3)]">Sin fecha</span>;
  return (
    <span className="whitespace-nowrap">
      <span className="font-mono text-[var(--d-texto)]">{ddmm(p.entrega)}</span>{' '}
      {p.diasAtraso !== null
        ? <span className="font-semibold text-red-500">vencido hace {p.diasAtraso} d</span>
        : p.diasRestantes === 0
          ? <span className="font-semibold text-amber-500">hoy</span>
          : <span className={p.estado === 'riesgo' ? 'font-semibold text-amber-500' : 'text-[var(--d-texto-3)]'}>faltan {p.diasRestantes} d</span>}
    </span>
  );
}

function Avance({ p }: { p: PedidoAtender }) {
  const color = p.estado === 'vencido' ? 'bg-red-500' : p.estado === 'riesgo' ? 'bg-amber-500' : 'bg-[var(--d-avance,var(--d-acento))]';
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-full max-w-[96px] overflow-hidden rounded-full bg-[var(--d-suave)]">
        <span className={`block h-full rounded-full ${color}`} style={{ width: `${p.avance}%` }} />
      </span>
      <span className="w-9 text-right font-mono text-xs font-semibold text-[var(--d-texto)] tabular-nums">{p.avance}%</span>
    </span>
  );
}

function Area({ p }: { p: PedidoAtender }) {
  if (!p.area) return <span className="text-[var(--d-texto-3)]">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: estiloArea(p.area.nombre).hex }} />
      <span className="text-[var(--d-texto-2)]">{p.area.nombre}</span>
    </span>
  );
}

function Frena({ p }: { p: PedidoAtender }) {
  if (!p.frena) return <span className="text-[var(--d-texto-3)]">—</span>;
  const Icono = ICONO_FRENO[p.frena.tipo];
  return (
    <span className="flex min-w-0 items-start gap-1.5">
      <Icono className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${COLOR_FRENO[p.frena.tipo]}`} aria-hidden="true" />
      <span className="line-clamp-2 text-[var(--d-texto-2)]">{p.frena.texto}</span>
    </span>
  );
}

export function QueAtenderHoy({ pedidos, total, vacio, ligaPedido = id => `/admin/proyectos/${id}`, ligaTodos = '/admin/proyectos' }: {
  pedidos: PedidoAtender[];
  total: number;
  vacio: string;
  /** A dónde lleva cada pedido (madera: su explosión en /madera/bom) */
  ligaPedido?: (proyectoId: string) => string;
  ligaTodos?: string;
}) {
  const router = useRouter();

  if (!pedidos.length) return <p className="py-8 text-center text-sm text-[var(--d-texto-3)]">{vacio}</p>;

  return (
    <>
      {/* Celular: tarjetas compactas */}
      <ul className="divide-y divide-[var(--d-borde)] md:hidden">
        {pedidos.map(p => (
          <li key={p.proyectoId}>
            <Link href={ligaPedido(p.proyectoId)} className="block space-y-1.5 py-3 text-xs">
              <span className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate">
                  <span className="font-mono text-sm font-bold text-[var(--d-acento-texto)]">{p.codigo}</span>
                  {p.sucursal && <span className="ml-1.5 text-[var(--d-texto-3)]">{p.sucursal}</span>}
                </span>
                <Entrega p={p} />
              </span>
              <Avance p={p} />
              <span className="flex items-start justify-between gap-3">
                <Frena p={p} />
                <span className="shrink-0"><Area p={p} /></span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {/* md en adelante: tabla */}
      <div className="hidden md:block">
        <table className="w-full table-fixed text-left text-xs">
          <thead className="text-[10px] font-bold uppercase tracking-wider text-[var(--d-texto-3)]">
            <tr className="border-b border-[var(--d-borde)]">
              <th className="w-[22%] py-2 pr-3">Pedido</th>
              <th className="w-[19%] px-3 py-2">Entrega</th>
              <th className="w-[15%] px-3 py-2">Avance</th>
              <th className="w-[15%] px-3 py-2">Dónde va</th>
              <th className="py-2 pl-3">Qué lo frena</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--d-borde)]">
            {pedidos.map(p => (
              <tr key={p.proyectoId} onClick={() => router.push(ligaPedido(p.proyectoId))} className="cursor-pointer transition-colors hover:bg-[var(--d-suave)]">
                <td className="py-3 pr-3">
                  <Link href={ligaPedido(p.proyectoId)} onClick={e => e.stopPropagation()} className="font-mono text-[13px] font-bold text-[var(--d-acento-texto)] hover:underline">{p.codigo}</Link>
                  <span className="block truncate text-[var(--d-texto-3)]" title={p.sucursal}>{p.sucursal || '—'}</span>
                </td>
                <td className="px-3 py-3"><Entrega p={p} /></td>
                <td className="px-3 py-3"><Avance p={p} /></td>
                <td className="px-3 py-3"><Area p={p} /></td>
                <td className="py-3 pl-3"><Frena p={p} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {total > pedidos.length && (
        <p className="mt-2 text-center text-[11px] text-[var(--d-texto-3)]">
          Mostrando {pedidos.length} de {total} · <Link href={ligaTodos} className="font-semibold text-[var(--d-acento-texto)] hover:underline">ver todos</Link>
        </p>
      )}
    </>
  );
}
