'use client';

/**
 * ListaExplosiones.tsx
 * ────────────────────
 * Filtros por estatus, buscador y tarjetas de las explosiones de material. La usan el BOM del admin
 * (/admin/bom) y el del área de madera (/madera/bom, en naranja y con los pedidos SIN ALTA).
 *
 * RUTA: src/components/bom/ListaExplosiones.tsx
 */

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bomb, Zap, Search, Loader2, AlertCircle, ChevronRight, Clock, Calendar } from 'lucide-react';
import { BadgePrioridad } from '@/components/BadgePrioridad';
import type { TemaPanel } from '@/components/dashboard/paleta';
import { useDebounce } from '@/hooks/useDebounce';
import { motivosSinResolver } from '@/lib/bom-motivos';
import { ESTATUS_BOM, duracionLegible, estatusBom, segundosTrabajados } from '@/lib/bom-tiempo';

interface Proyecto { codigo: string; nombre: string; sucursal: string | null; prioridad: string }

export interface Explosion {
  id: string;
  proyecto_id: string;
  estado: 'pendiente' | 'en_proceso' | 'completado';
  fecha_inicio: string | null;
  fecha_termino: string | null;
  duracion_seg: number;
  acumulado_seg: number | null;
  tramo_inicio: string | null;
  usuario_nombre: string | null;
  created_at: string;
  /** Pedido que todavía no está en Proyectos (solo panel de madera): va en su propio filtro, no en Todos */
  sin_alta?: boolean;
  checklist: unknown;
  proyecto: Proyecto | null;
  total_partidas: number;
  detalles_count: { total: number; checked: number };
  /** Última revisión de la hoja de explosión (REV-00, REV-01…); null = todavía no hay */
  revision: { numero: number; estado: 'borrador' | 'cerrada'; lineas: number } | null;
}

const TARJETA = 'rounded-[20px] sm:rounded-[26px] border border-white/20 bg-white/[0.05] shadow-[0_32px_90px_-28px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-[1.7]';

const COLORES: Record<TemaPanel, { filtro: string; campo: string; tarjeta: string; cargando: string }> = {
  admin: { filtro: 'bg-blue-600/30 text-white border-blue-400/40', campo: 'focus:border-blue-500/50', tarjeta: 'hover:ring-blue-400/30 hover:border-blue-400/20', cargando: 'text-blue-400' },
  madera: { filtro: 'border-amber-500 bg-amber-600 text-white', campo: 'focus:border-amber-500/50', tarjeta: 'hover:ring-amber-400/30 hover:border-amber-400/20', cargando: 'text-amber-400' },
};

function fechaCorta(iso: string): string {
  const d = new Date(iso);
  const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  return `${d.getDate()} ${meses[d.getMonth()]} ${d.getFullYear()}`;
}

function fechaHora(iso: string): string {
  const d = new Date(iso);
  return `${fechaCorta(iso)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const estatusDe = (e: Explosion) => estatusBom(e);

function BadgeEstado({ estado }: { estado: keyof typeof ESTATUS_BOM }) {
  const c = ESTATUS_BOM[estado];
  return <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${c.css}`}>{c.txt}</span>;
}

export function ListaExplosiones({ explosiones, cargando, error, ligaHoja, tema = 'admin' }: {
  explosiones: Explosion[];
  cargando: boolean;
  error: string;
  ligaHoja: (id: string) => string;
  tema?: TemaPanel;
}) {
  const router = useRouter();
  const c = COLORES[tema];
  const Icono = tema === 'madera' ? Bomb : Zap;
  const [filtro, setFiltro] = useState('todos');
  const [busqueda, setBusqueda] = useState('');
  const buscDebounced = useDebounce(busqueda, 300);
  const conAlta = useMemo(() => explosiones.filter(e => !e.sin_alta), [explosiones]);
  const sinAlta = useMemo(() => explosiones.filter(e => e.sin_alta), [explosiones]);

  /* ── Filtrar ── */
  const filtradas = useMemo(() => {
    let lista = filtro === 'sin_alta' ? sinAlta : conAlta;
    if (filtro !== 'todos' && filtro !== 'sin_alta') lista = lista.filter(e => estatusDe(e) === filtro);
    const t = buscDebounced.trim().toLowerCase();
    if (t) {
      lista = lista.filter(e =>
        e.proyecto?.codigo?.toLowerCase().includes(t) ||
        e.proyecto?.nombre?.toLowerCase().includes(t) ||
        e.proyecto?.sucursal?.toLowerCase().includes(t)
      );
    }
    return lista;
  }, [conAlta, sinAlta, filtro, buscDebounced]);

  const conteo = useMemo(() => {
    const c = { bloqueado: 0, pendiente: 0, en_proceso: 0, pausado: 0, completado: 0 };
    for (const e of conAlta) c[estatusDe(e)]++;
    return c;
  }, [conAlta]);

  return (
    <>
      {/* ═══ FILTROS ═══ */}
      <div className="flex flex-wrap items-center gap-3">
        {[
          { key: 'todos', label: 'Todos', n: conAlta.length },
          { key: 'bloqueado', label: 'Bloqueados', n: conteo.bloqueado },
          { key: 'pendiente', label: 'Pendientes', n: conteo.pendiente },
          { key: 'en_proceso', label: 'En Proceso', n: conteo.en_proceso },
          { key: 'pausado', label: 'En Pausa', n: conteo.pausado },
          { key: 'completado', label: 'Completados', n: conteo.completado },
          ...(sinAlta.length ? [{ key: 'sin_alta', label: 'Sin alta', n: sinAlta.length }] : []),
        ].map(t => (
          <button
            key={t.key}
            type="button"
            onClick={() => setFiltro(t.key)}
            aria-pressed={filtro === t.key}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${filtro === t.key ? c.filtro : 'bg-white/[0.05] text-white/60 border-white/10 hover:bg-white/[0.1]'}`}
          >
            {t.label} ({t.n})
          </button>
        ))}
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
          <input
            type="text"
            placeholder="Buscar por código, nombre o sucursal..."
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            className={`w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white placeholder:text-white/30 focus:outline-none ${c.campo}`}
          />
        </div>
      </div>

      {/* ═══ LISTA ═══ */}
      {cargando ? (
        <div className="flex justify-center py-20"><Loader2 className={`w-8 h-8 animate-spin ${c.cargando}`} /></div>
      ) : error ? (
        <div className={`${TARJETA} p-6 flex items-center gap-3 text-red-400`}><AlertCircle className="w-5 h-5" /><span className="text-sm">{error}</span></div>
      ) : filtradas.length === 0 ? (
        <div className={`${TARJETA} p-8 text-center text-white/40`}>
          <Icono className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p className="text-sm">{explosiones.length === 0 ? (tema === 'madera' ? 'No hay pedidos activos para explosión de material.' : 'No hay pedidos activos para explosión de material. Crea un pedido en "Nueva Orden" para comenzar.') : 'No se encontraron resultados con ese filtro.'}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtradas.map(exp => (
            <button
              key={exp.id}
              type="button"
              onClick={() => router.push(ligaHoja(exp.id))}
              className={`${TARJETA} w-full text-left px-5 py-4 sm:px-6 sm:py-5 ${c.tarjeta} transition-all group`}
            >
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-3 flex-wrap">
                    <h3 className="text-base font-bold text-white">{exp.proyecto?.codigo || '—'}</h3>
                    <span className="text-sm text-white/50">·</span>
                    <span className="text-sm text-white/70 truncate">{exp.sin_alta ? 'Todavía no está en Proyectos' : exp.proyecto?.nombre || 'Sin nombre'}</span>
                    {exp.sin_alta ? <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold border bg-white/10 text-white/70 border-white/20">SIN ALTA</span> : <BadgeEstado estado={estatusDe(exp)} />}
                  </div>
                  <div className="flex items-center gap-4 mt-2 text-xs text-white/45 flex-wrap">
                    {exp.proyecto?.sucursal && <span>Sucursal: <span className="text-white/70">{exp.proyecto.sucursal}</span></span>}
                    {exp.proyecto?.prioridad && <BadgePrioridad prioridad={exp.proyecto.prioridad} />}
                    <span>Partidas: <span className="text-white/70">{exp.total_partidas}</span></span>
                    {exp.revision && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className={`px-1.5 py-0.5 rounded-md font-mono font-bold text-[10px] border ${exp.revision.estado === 'borrador' ? 'bg-sky-500/15 text-sky-300 border-sky-400/30' : 'bg-white/[0.06] text-white/75 border-white/15'}`}>
                          REV-{String(exp.revision.numero).padStart(2, '0')}{exp.revision.estado === 'borrador' ? ' · borrador' : ''}
                        </span>
                        <span>Materiales: <span className="text-white/70">{exp.revision.lineas}</span></span>
                      </span>
                    )}
                    <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{fechaCorta(exp.created_at)}</span>
                  </div>
                  {exp.fecha_inicio && (
                    <div className="flex items-center gap-x-4 gap-y-1 mt-1.5 text-xs text-white/45 flex-wrap">
                      <span className="flex items-center gap-1"><Clock className="w-3 h-3" />Inició: <span className="text-white/70">{fechaHora(exp.fecha_inicio)}</span></span>
                      {exp.estado === 'completado' && exp.fecha_termino && (
                        <span>Terminó: <span className="text-white/70">{fechaHora(exp.fecha_termino)}</span></span>
                      )}
                      <span>
                        {exp.estado === 'completado' ? 'Tardó' : 'Lleva'}:{' '}
                        <span className={exp.estado === 'completado' ? 'text-emerald-400 font-semibold' : 'text-white/70'}>{duracionLegible(segundosTrabajados(exp))}</span>
                      </span>
                    </div>
                  )}
                  {estatusDe(exp) === 'bloqueado' && (
                    <p className="mt-2 text-xs text-red-300/90 flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" />
                      <span>{motivosSinResolver(exp.checklist).map(m => m.texto).join(' · ')}</span>
                    </p>
                  )}
                </div>
                <ChevronRight className="w-5 h-5 text-white/30 group-hover:text-white/60 transition-colors shrink-0" />
              </div>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
