'use client';

/**
 * ListaProyectos.tsx
 * ──────────────────
 * Lista de pedidos con buscador, tabla (tarjetas en celular) y páginas. La usan Proyectos del admin
 * (/admin/proyectos) y del área de madera (/madera/proyectos). `acciones` dice qué botones se dibujan:
 * los que no vienen no existen en la pantalla. `ligaBom` null = el pedido todavía no tiene explosión.
 *
 * RUTA: src/components/proyectos/ListaProyectos.tsx
 */

import { useMemo } from 'react';
import Link from 'next/link';
import { Bomb, Calendar, CalendarClock, Eye, MapPin, Pencil, RotateCcw, Search, Trash2, Zap } from 'lucide-react';
import { EstadoBom, type ResumenBom } from '@/components/admin/EstadoBom';
import { BadgePrioridad } from '@/components/BadgePrioridad';
import { IndicadorPlan } from '@/components/PlanTiempos';
import type { TemaPanel } from '@/components/dashboard/paleta';
import { useDebounce } from '@/hooks/useDebounce';
import type { AvanceReal } from '@/hooks/useAvanceReal';
import { estadoEntrega, fechaEntrega as entregaDe, fechaLegible } from '@/lib/entregas';
import type { Planes } from '@/lib/plan-almacen';

const POR_PAGINA = 20;

export interface Proyecto {
  id: string;
  codigo: string;
  nombre: string;
  cliente?: string;
  /** Sucursal o destino del pedido (ej. "VENTO"): distingue los pedidos de un mismo cliente */
  referencia_sucursal?: string | null;
  descripcion?: string;
  prioridad: string;
  progreso: number;
  fecha_maxima?: string | null;
  estados?: { nombre: string } | { nombre: string }[] | null;
}

/** Barra de avance con su estado: gris sin iniciar, degradado en proceso, verde completado */
function BarraProgresoConEstado({ progreso, ancho = 'flex-1', estadoVisible = 'hidden sm:inline' }: { progreso: number; ancho?: string; estadoVisible?: string }) {
  const estado = progreso >= 100 ? 'COMPLETADO' : progreso > 0 ? 'EN PROCESO' : 'SIN INICIAR';
  const colorBadge = progreso >= 100
    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
    : progreso > 0
      ? 'bg-blue-500/15 text-blue-300 border-blue-400/30'
      : 'bg-white/10 text-white/40 border-white/15';
  return (
    <div className="flex items-center gap-2">
      <div className={`${ancho} h-2 bg-black/40 rounded-full overflow-hidden border border-white/10`}>
        <div
          className={`h-full transition-all duration-500 ${progreso >= 100 ? 'bg-emerald-400' : 'bg-gradient-to-r from-sky-500 via-indigo-400 to-emerald-400'}`}
          style={{ width: `${progreso}%` }}
        />
      </div>
      <span className={`font-mono text-xs font-bold w-10 text-right ${progreso >= 100 ? 'text-emerald-400' : progreso > 0 ? 'text-blue-400' : 'text-white/40'}`}>
        {progreso}%
      </span>
      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border whitespace-nowrap ${colorBadge} ${estadoVisible}`}>{estado}</span>
    </div>
  );
}

/** Fecha de entrega; en rojo con "ATRASADO" si ya pasó sin terminar */
function FechaEntrega({ p }: { p: { progreso: number; fecha_maxima?: string | null; descripcion?: string } }) {
  const entrega = entregaDe(p);
  if (!entrega) return null;
  const atrasado = estadoEntrega(Number(p.progreso) || 0, entrega) === 'atrasado';
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap text-[11px] ${atrasado ? 'text-red-400' : 'text-white/45'}`}>
      <Calendar className="w-3 h-3" />
      {fechaLegible(entrega)}
      {atrasado && <span className="font-bold ml-1">ATRASADO</span>}
    </span>
  );
}

/** Acceso a la planeación de tiempos; relleno y con punto cuando el proyecto ya tiene plan */
function BotonPlanear({ id, codigo, conPlan, tamano }: { id: string; codigo: string; conPlan: boolean; tamano: string }) {
  return (
    <Link
      href={`/admin/proyectos/${id}/tiempos`}
      title={conPlan ? 'Planear tiempos (tiene plan)' : 'Planear tiempos'}
      aria-label={`Planear tiempos de ${codigo}${conPlan ? ' (tiene plan)' : ''}`}
      className={`max-sm:min-h-[44px] ${tamano} relative border inline-flex items-center justify-center backdrop-blur-md transition-all ${
        conPlan
          ? 'bg-violet-500/35 hover:bg-violet-500/50 text-violet-100 border-violet-300/60'
          : 'bg-violet-500/10 hover:bg-violet-500/25 text-violet-300 border-violet-400/30'
      }`}
    >
      <CalendarClock className="w-4 h-4" />
      {conPlan && <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-violet-300 ring-2 ring-[#0E131F]" />}
    </Link>
  );
}

/** A la explosión (⚡ en el admin, 💣 en madera); sin explosión no es liga */
function BotonBom({ p, href, className, tema }: { p: Proyecto; href: string | null; className: string; tema: TemaPanel }) {
  const Icono = tema === 'madera' ? Bomb : Zap;
  if (!href) {
    return (
      <span className={`${className} opacity-35 cursor-not-allowed`} role="img" title="Este pedido todavía no tiene explosión" aria-label={`${p.codigo} todavía no tiene explosión`}>
        <Icono className="w-4 h-4" />
      </span>
    );
  }
  return (
    <Link href={href} className={className} title="Explosión de Material" aria-label={`Explosión de material de ${p.codigo}`}>
      <Icono className="w-4 h-4" />
    </Link>
  );
}

export function ListaProyectos({ proyectos, cargando, busqueda, onBusqueda, pagina, onPagina, resumenBom, planes, avancePlan, ligaBom, acciones, tema = 'admin' }: {
  proyectos: Proyecto[];
  cargando: boolean;
  busqueda: string;
  onBusqueda: (texto: string) => void;
  pagina: number;
  onPagina: (pagina: number) => void;
  resumenBom: Record<string, ResumenBom>;
  /** Plan de tiempos (solo admin) */
  planes?: Planes;
  avancePlan?: AvanceReal;
  ligaBom: (p: Proyecto) => string | null;
  acciones: {
    ver: (p: Proyecto) => void;
    editar?: (p: Proyecto) => void;
    planear?: boolean;
    baja?: (p: Proyecto) => void;
    /** Pedidos dados de baja (solo admin) */
    reactivar?: (p: Proyecto) => void;
  };
  tema?: TemaPanel;
}) {
  const colorCodigo = tema === 'madera' ? 'text-orange-400' : 'text-blue-400';
  const colorVer = tema === 'madera'
    ? 'bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 border-orange-400/30'
    : 'bg-blue-500/15 hover:bg-blue-500/30 text-blue-300 border-blue-400/30';

  // El filtro espera 300 ms sin teclear y solo se recalcula si cambian la lista o la búsqueda
  const searchDebounced = useDebounce(busqueda, 300);
  const filtrados = useMemo(() => {
    const term = searchDebounced.trim().toLowerCase();
    if (!term) return proyectos;
    return proyectos.filter(p =>
      p.nombre?.toLowerCase().includes(term) ||
      p.codigo?.toLowerCase().includes(term) ||
      p.cliente?.toLowerCase().includes(term) ||
      p.referencia_sucursal?.toLowerCase().includes(term)
    );
  }, [proyectos, searchDebounced]);
  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, totalPaginas - 1);
  const visibles = filtrados.slice(paginaActual * POR_PAGINA, (paginaActual + 1) * POR_PAGINA);

  return (
    <div className="relative overflow-hidden rounded-[20px] sm:rounded-[26px] border border-white/20 bg-white/[0.05] shadow-[0_32px_90px_-28px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-[1.7]">
      {/* Buscador */}
      <div className="px-4 py-3 sm:p-4 border-b border-white/10 flex items-center gap-3 bg-white/[0.03]">
        <Search className="w-4 h-4 text-white/50 flex-shrink-0" />
        <input
          type="text"
          placeholder="Buscar por código, sucursal, cliente o proyecto..."
          value={busqueda}
          onChange={e => { onBusqueda(e.target.value); onPagina(0); }}
          className="max-sm:text-base max-sm:min-h-[44px] bg-transparent text-sm text-white outline-none w-full placeholder:text-white/40"
        />
      </div>

      {/* ── VISTA MÓVIL: Tarjetas ── */}
      <div className="xl:hidden divide-y divide-white/10">
        {visibles.map(p => (
          <div key={p.id} className="p-4 space-y-3 active:bg-white/[0.04] transition-colors">
            {/* Fila superior: Código + Prioridad */}
            <div className="flex items-center justify-between">
              <span className={`font-mono font-bold text-sm ${colorCodigo}`}>{p.codigo}</span>
              <BadgePrioridad prioridad={p.prioridad} />
            </div>

            {/* Nombre del proyecto */}
            <p className="text-white font-semibold text-[15px] leading-snug">{p.nombre}</p>

            {/* Sucursal (o el cliente si no la tiene) y entrega */}
            {(p.referencia_sucursal || p.cliente || entregaDe(p)) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {(p.referencia_sucursal || p.cliente) && (
                  <p className="text-white/50 text-xs flex items-center gap-1.5" title={p.cliente ? `Cliente: ${p.cliente}` : undefined}>
                    <MapPin className="w-3 h-3" /> {p.referencia_sucursal || p.cliente}
                  </p>
                )}
                <FechaEntrega p={p} />
              </div>
            )}

            {/* Barra de progreso */}
            <BarraProgresoConEstado progreso={p.progreso} />
            <div className="flex items-center gap-2 text-xs text-white/45">BOM: <EstadoBom proyectoId={p.id} resumen={resumenBom[p.id]} href={ligaBom(p) ?? undefined} /></div>
            {planes?.[p.id] && <IndicadorPlan plan={planes[p.id]} avance={avancePlan?.[p.id]} entrega={entregaDe(p)} />}

            {/* Botones de acción */}
            <div className="flex gap-2 pt-1">
              <BotonBom tema={tema} p={p} href={ligaBom(p)} className="max-sm:min-h-[44px] w-10 h-10 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-400/30 rounded-xl inline-flex items-center justify-center backdrop-blur-md transition-all" />
              <button
                onClick={() => acciones.ver(p)}
                className={`max-sm:min-h-[44px] w-10 h-10 ${colorVer} border rounded-xl inline-flex items-center justify-center backdrop-blur-md transition-all`}
                title="Ver pedido"
              >
                <Eye className="w-4 h-4" />
              </button>
              {acciones.editar && (
                <button
                  onClick={() => acciones.editar?.(p)}
                  className="max-sm:min-h-[44px] w-10 h-10 bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 border border-amber-400/30 rounded-xl inline-flex items-center justify-center backdrop-blur-md transition-all"
                  title="Editar pedido"
                  aria-label={`Editar ${p.codigo}`}
                >
                  <Pencil className="w-4 h-4" />
                </button>
              )}
              {acciones.planear && <BotonPlanear id={p.id} codigo={p.codigo} conPlan={!!planes?.[p.id]} tamano="w-10 h-10 rounded-xl" />}
              {acciones.reactivar && (
                <button
                  onClick={() => acciones.reactivar?.(p)}
                  className="max-sm:min-h-[44px] flex-1 bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/30 text-xs px-3 py-2.5 rounded-xl inline-flex items-center justify-center gap-1.5 backdrop-blur-md transition-all"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reactivar
                </button>
              )}
              {acciones.baja && (
                <button
                  onClick={() => acciones.baja?.(p)}
                  className="max-sm:min-h-[44px] flex-1 bg-red-500/20 hover:bg-red-500/35 text-red-200 border border-red-400/30 text-xs px-3 py-2.5 rounded-xl inline-flex items-center justify-center gap-1.5 backdrop-blur-md transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5 text-red-400" /> Baja
                </button>
              )}
            </div>
          </div>
        ))}
        {filtrados.length === 0 && (
          <div className="p-8 text-center text-white/40 text-sm">{cargando ? 'Cargando pedidos...' : 'No se encontraron órdenes.'}</div>
        )}
      </div>

      {/* ── VISTA DESKTOP: Tabla ── */}
      <div className="hidden xl:block overflow-x-auto">
        <table className="w-full text-left text-sm text-white/80">
          <thead className="bg-white/[0.07] text-white/60 uppercase text-[11px] font-bold tracking-wider">
            <tr>
              <th className="px-2.5 py-3 min-[1600px]:px-3 whitespace-nowrap">Código</th>
              <th className="px-2.5 py-3 min-[1600px]:px-3 whitespace-nowrap">Proyecto</th>
              <th className="px-2.5 py-3 min-[1600px]:px-3 whitespace-nowrap">Sucursal</th>
              <th className="px-2.5 py-3 min-[1600px]:px-3 whitespace-nowrap">Prioridad</th>
              <th className="px-2.5 py-3 min-[1600px]:px-3 whitespace-nowrap">Entrega</th>
              <th className="px-2.5 py-3 min-[1600px]:px-3 whitespace-nowrap">Progreso Global</th>
              <th className="px-2.5 py-3 min-[1600px]:px-3 whitespace-nowrap">BOM</th>
              <th className="px-2.5 py-3 min-[1600px]:px-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {visibles.map(p => (
              <tr key={p.id} className="hover:bg-white/[0.06] transition-colors">
                <td className={`px-2.5 py-3 min-[1600px]:px-3 whitespace-nowrap font-mono font-bold ${colorCodigo}`}>{p.codigo}</td>
                <td className="px-2.5 py-3 min-[1600px]:px-3 whitespace-nowrap font-semibold text-white">{p.nombre}</td>
                <td className="px-2.5 py-3 min-[1600px]:px-3 text-white/60" title={[p.referencia_sucursal, p.cliente && `Cliente: ${p.cliente}`].filter(Boolean).join(' · ') || undefined}>
                  <span className="block max-w-[130px] truncate min-[1600px]:max-w-[240px]">{p.referencia_sucursal || p.cliente || '—'}</span>
                </td>
                <td className="px-2.5 py-3 min-[1600px]:px-3"><BadgePrioridad prioridad={p.prioridad} /></td>
                <td className="px-2.5 py-3 min-[1600px]:px-3">{entregaDe(p) ? <FechaEntrega p={p} /> : <span className="text-white/30">—</span>}</td>
                <td className="px-2.5 py-3 min-[1600px]:px-3">
                  <BarraProgresoConEstado progreso={p.progreso} ancho="w-20 min-[1600px]:w-28" estadoVisible="hidden min-[1600px]:inline" />
                  {planes?.[p.id] && <IndicadorPlan plan={planes[p.id]} avance={avancePlan?.[p.id]} entrega={entregaDe(p)} />}
                </td>
                <td className="px-2.5 py-3 min-[1600px]:px-3"><EstadoBom proyectoId={p.id} resumen={resumenBom[p.id]} href={ligaBom(p) ?? undefined} /></td>
                <td className="px-2.5 py-3 min-[1600px]:px-3 text-right">
                  <div className="flex justify-end items-center gap-1.5 whitespace-nowrap">
                    <BotonBom tema={tema} p={p} href={ligaBom(p)} className="max-sm:min-h-[44px] w-8 h-8 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-400/30 rounded-lg inline-flex items-center justify-center backdrop-blur-md transition-all" />
                    <button
                      onClick={() => acciones.ver(p)}
                      className={`max-sm:min-h-[44px] w-8 h-8 ${colorVer} border rounded-lg inline-flex items-center justify-center backdrop-blur-md transition-all`}
                      title="Ver pedido"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    {acciones.editar && (
                      <button
                        onClick={() => acciones.editar?.(p)}
                        className="max-sm:min-h-[44px] w-8 h-8 bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 border border-amber-400/30 rounded-lg inline-flex items-center justify-center backdrop-blur-md transition-all"
                        title="Editar pedido"
                        aria-label={`Editar ${p.codigo}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                    {acciones.planear && <BotonPlanear id={p.id} codigo={p.codigo} conPlan={!!planes?.[p.id]} tamano="w-8 h-8 rounded-lg" />}
                    {acciones.reactivar && (
                      <button
                        onClick={() => acciones.reactivar?.(p)}
                        aria-label={`Reactivar ${p.codigo}`}
                        className="max-sm:min-h-[44px] h-8 bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/30 text-xs px-3 rounded-xl inline-flex items-center gap-1.5 backdrop-blur-md transition-all"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Reactivar
                      </button>
                    )}
                    {acciones.baja && (
                      <button
                        onClick={() => acciones.baja?.(p)}
                        title="Dar de baja"
                        aria-label={`Dar de baja ${p.codigo}`}
                        className="max-sm:min-h-[44px] h-8 bg-red-500/20 hover:bg-red-500/35 text-red-200 border border-red-400/30 text-xs px-2.5 min-[1600px]:px-3 rounded-xl inline-flex items-center gap-1.5 backdrop-blur-md transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-400" /> <span className="hidden min-[1600px]:inline">Dar de Baja</span>
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {filtrados.length === 0 && (
              <tr>
                <td colSpan={8} className="p-8 text-center text-white/40 text-sm">{cargando ? 'Cargando pedidos...' : 'No se encontraron órdenes.'}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filtrados.length > POR_PAGINA && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-white/10">
          <span className="text-xs text-white/40">
            {paginaActual * POR_PAGINA + 1}–{Math.min((paginaActual + 1) * POR_PAGINA, filtrados.length)} de {filtrados.length}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={paginaActual === 0}
              onClick={() => onPagina(paginaActual - 1)}
              className="max-sm:min-h-[44px] text-xs text-white/60 hover:text-white px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.05] disabled:opacity-30"
            >
              ← Anterior
            </button>
            <button
              type="button"
              disabled={paginaActual >= totalPaginas - 1}
              onClick={() => onPagina(paginaActual + 1)}
              className="max-sm:min-h-[44px] text-xs text-white/60 hover:text-white px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.05] disabled:opacity-30"
            >
              Siguiente →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
