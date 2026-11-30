'use client';

/**
 * ListaTerminados.tsx
 * ───────────────────
 * Encabezado y lista de los pedidos al 100% con buscador. La usan Terminados del admin y del área de
 * madera; `acciones` dibuja los botones de cada pedido (madera: solo lectura).
 *
 * RUTA: src/components/proyectos/ListaTerminados.tsx
 */

import { useMemo, useState, type ReactNode } from 'react';
import { Search, MapPin, CircleCheckBig } from 'lucide-react';
import { useDebounce } from '@/hooks/useDebounce';
import type { EstadoRealtime } from '@/hooks/useRealtimeAvances';
import { BadgePrioridad } from '@/components/BadgePrioridad';
import { EnVivo } from '@/components/EnVivo';
import { fechaEntrega as entregaDe, fechaLegible } from '@/lib/entregas';

export interface Proyecto {
  id: string;
  codigo: string;
  nombre: string;
  cliente?: string;
  referencia_sucursal?: string | null;
  descripcion?: string;
  prioridad: string;
  progreso: number;
  fecha_maxima?: string | null;
  updated_at?: string | null;
}

const PANEL = 'relative overflow-hidden rounded-[20px] sm:rounded-[26px] border border-white/20 bg-white/[0.05] shadow-[0_32px_90px_-28px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-[1.7]';

export function ListaTerminados({ terminados, cargando, enVivo, frase, acciones }: {
  terminados: Proyecto[];
  cargando: boolean;
  enVivo: EstadoRealtime;
  frase: string;
  acciones: (p: Proyecto) => ReactNode;
}) {
  const [search, setSearch] = useState('');
  const busqueda = useDebounce(search, 300);
  const filtrados = useMemo(() => {
    const t = busqueda.trim().toLowerCase();
    if (!t) return terminados;
    return terminados.filter(p =>
      p.nombre?.toLowerCase().includes(t) ||
      p.codigo?.toLowerCase().includes(t) ||
      p.cliente?.toLowerCase().includes(t) ||
      p.referencia_sucursal?.toLowerCase().includes(t)
    );
  }, [terminados, busqueda]);

  return (
    <>
      <div className={`${PANEL} px-4 py-5 sm:p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4`}>
        <div className="min-w-0">
          <h1 className="text-lg sm:text-2xl font-bold text-white tracking-wide leading-tight flex items-center gap-2">
            <CircleCheckBig className="w-6 h-6 text-emerald-400" /> Terminados
          </h1>
          <p className="text-[11px] sm:text-xs text-white/65 mt-1">{frase}</p>
          <EnVivo estado={enVivo} className="mt-1.5" />
        </div>
        <span className="px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-semibold">
          {terminados.length} terminado{terminados.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className={PANEL}>
        <div className="px-4 py-3 sm:p-4 border-b border-white/10 flex items-center gap-3 bg-white/[0.03]">
          <Search className="w-4 h-4 text-white/50 flex-shrink-0" />
          <input
            type="text"
            placeholder="Buscar por código, sucursal, cliente o proyecto..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="max-sm:text-base max-sm:min-h-[44px] bg-transparent text-sm text-white outline-none w-full placeholder:text-white/40"
          />
        </div>

        {/* Celular: tarjetas */}
        <div className="xl:hidden divide-y divide-white/10">
          {filtrados.map(p => (
            <div key={p.id} className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-emerald-400 font-bold text-sm">{p.codigo}</span>
                <BadgePrioridad prioridad={p.prioridad} />
              </div>
              <p className="text-white font-semibold text-[15px] leading-snug">{p.nombre}</p>
              {(p.referencia_sucursal || p.cliente) && (
                <p className="text-white/50 text-xs flex items-center gap-1.5"><MapPin className="w-3 h-3" /> {p.referencia_sucursal || p.cliente}</p>
              )}
              <div className="flex gap-2 pt-1">{acciones(p)}</div>
            </div>
          ))}
        </div>

        {/* Escritorio: tabla */}
        <div className="hidden xl:block overflow-x-auto">
          <table className="w-full text-left text-sm text-white/80">
            <thead className="bg-white/[0.07] text-white/60 uppercase text-[11px] font-bold tracking-wider">
              <tr>
                <th className="px-3 py-3">Código</th>
                <th className="px-3 py-3">Proyecto</th>
                <th className="px-3 py-3">Sucursal</th>
                <th className="px-3 py-3">Prioridad</th>
                <th className="px-3 py-3">Entrega</th>
                <th className="px-3 py-3">Estado</th>
                <th className="px-3 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filtrados.map(p => {
                const entrega = entregaDe(p);
                return (
                  <tr key={p.id} className="hover:bg-white/[0.06] transition-colors">
                    <td className="px-3 py-3 whitespace-nowrap font-mono text-emerald-400 font-bold">{p.codigo}</td>
                    <td className="px-3 py-3 whitespace-nowrap font-semibold text-white">{p.nombre}</td>
                    <td className="px-3 py-3 text-white/60"><span className="block max-w-[260px] truncate">{p.referencia_sucursal || p.cliente || '—'}</span></td>
                    <td className="px-3 py-3"><BadgePrioridad prioridad={p.prioridad} /></td>
                    <td className="px-3 py-3 text-xs text-white/50 whitespace-nowrap">{entrega ? fechaLegible(entrega) : '—'}</td>
                    <td className="px-3 py-3">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-emerald-500/15 text-emerald-300 border-emerald-400/30">100% · TERMINADO</span>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="flex justify-end gap-1.5 whitespace-nowrap">{acciones(p)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filtrados.length === 0 && (
          <div className="p-8 text-center text-white/40 text-sm">
            {cargando ? 'Cargando pedidos...' : search ? 'No se encontraron pedidos terminados.' : 'Aún no hay pedidos al 100%.'}
          </div>
        )}
      </div>
    </>
  );
}
