'use client';

/**
 * VistaPedido.tsx
 * ───────────────
 * "Ver pedido" (👁), en solo lectura, con tres pestañas: Resumen (datos, partidas y su avance), Procesos en
 * vivo (la que abre) y Explosión de materiales. La usan Proyectos del admin y del área de madera; madera
 * además ve el avance por área en Resumen.
 *
 * RUTA: src/components/proyectos/VistaPedido.tsx
 */

import { useState } from 'react';
import { FileText, ListFilter, Loader2, X } from 'lucide-react';
import { PortalPanel } from '@/components/PortalPanel';
import ProgresoAreas, { type AreaProgreso } from '@/components/ProgresoAreas';
import type { TemaPanel } from '@/components/dashboard/paleta';
import type { Proyecto } from '@/components/proyectos/ListaProyectos';
import { ExplosionResumen } from './ExplosionResumen';
import { ProcesosEnVivo } from './ProcesosEnVivo';
import { useProcesos } from './useProcesos';

export interface ProductoDB {
  id: string;
  nombre: string;
  cantidad: number;
  progreso: number;
}

const COLORES: Record<TemaPanel, { pastilla: string; titulo: string; icono: string }> = {
  admin: { pastilla: 'bg-blue-500/10 border-blue-400/30', titulo: 'text-blue-300', icono: 'text-blue-400' },
  madera: { pastilla: 'bg-orange-500/10 border-orange-400/30', titulo: 'text-orange-300', icono: 'text-orange-400' },
};

type Pestana = 'resumen' | 'procesos' | 'explosion';

export function VistaPedido({ pedido, productos, areas, cargando, error, onCerrar, tema = 'admin' }: {
  pedido: Proyecto;
  productos: ProductoDB[];
  areas?: AreaProgreso[];
  cargando: boolean;
  error?: string;
  onCerrar: () => void;
  tema?: TemaPanel;
}) {
  const c = COLORES[tema];
  const [pestana, setPestana] = useState<Pestana>('procesos');
  const procesos = useProcesos(pedido.id);
  const pestanas: { id: Pestana; texto: string }[] = [
    { id: 'resumen', texto: 'Resumen' },
    { id: 'procesos', texto: 'Procesos en vivo' },
    { id: 'explosion', texto: 'Explosión de materiales' },
  ];
  return (
    <PortalPanel perfil={tema === 'madera' ? 'madera' : undefined}>
    <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className={`relative w-full ${pestana === 'resumen' ? 'max-w-2xl' : 'max-w-4xl'} bg-[#0E131F] border border-white/20 rounded-[20px] sm:rounded-[30px] p-5 sm:p-8 space-y-5 shadow-2xl my-4 sm:my-8 max-h-[90vh] overflow-y-auto`}>
        {/* Botón cerrar */}
        <button
          onClick={onCerrar}
          className="max-sm:min-h-[44px] absolute top-5 right-5 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Encabezado tipo hoja */}
        <div className="text-center border-b border-white/10 pb-5">
          <div className={`inline-flex items-center gap-2 border ${c.pastilla} px-4 py-1.5 rounded-full mb-3`}>
            <FileText className={`w-4 h-4 ${c.icono}`} />
            <span className={`text-xs font-bold ${c.titulo} uppercase tracking-wider`}>Pedido</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white">{pedido.nombre}</h2>
          <p className={`text-sm font-mono ${c.icono} mt-1`}>{pedido.codigo}</p>
        </div>

        <div role="tablist" aria-label="Vistas del pedido" className="flex flex-wrap gap-1.5">
          {pestanas.map(t => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={pestana === t.id}
              onClick={() => setPestana(t.id)}
              className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition-all ${pestana === t.id ? `${c.pastilla} ${c.titulo}` : 'border-white/10 bg-white/[0.04] text-white/60 hover:bg-white/[0.08]'}`}
            >
              {t.texto}
              {t.id === 'procesos' && <span title={procesos.error ? 'Sin actualizar' : 'En vivo'} className={`h-2 w-2 rounded-full ${procesos.error ? 'bg-amber-400' : 'animate-pulse bg-emerald-400'}`} />}
            </button>
          ))}
        </div>

        {pestana === 'procesos' && <ProcesosEnVivo estado={procesos} />}
        {pestana === 'explosion' && <ExplosionResumen proyectoId={pedido.id} estado={procesos} tema={tema} />}

        {pestana === 'resumen' && (<>
        {/* Datos generales */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white/[0.04] border border-white/10 rounded-xl p-3.5">
            <p className="text-[10px] text-white/40 uppercase font-bold mb-1">Cliente</p>
            <p className="text-sm text-white font-semibold">{pedido.cliente || '—'}</p>
          </div>
          {/* La descripción ya trae "Ref: …" en los pedidos del PDF: aquí solo si no la trae */}
          {pedido.referencia_sucursal && !pedido.descripcion?.includes('Ref:') && (
            <div className="bg-white/[0.04] border border-white/10 rounded-xl p-3.5">
              <p className="text-[10px] text-white/40 uppercase font-bold mb-1">Sucursal</p>
              <p className="text-sm text-white font-semibold">{pedido.referencia_sucursal}</p>
            </div>
          )}
          <div className="bg-white/[0.04] border border-white/10 rounded-xl p-3.5">
            <p className="text-[10px] text-white/40 uppercase font-bold mb-1">Prioridad</p>
            <p className={`text-sm font-bold uppercase ${
              pedido.prioridad === 'urgente' ? 'text-red-400' :
              pedido.prioridad === 'alta' ? 'text-amber-400' :
              pedido.prioridad === 'media' ? 'text-sky-400' : 'text-white/60'
            }`}>{pedido.prioridad}</p>
          </div>
          <div className="bg-white/[0.04] border border-white/10 rounded-xl p-3.5">
            <p className="text-[10px] text-white/40 uppercase font-bold mb-1">Progreso Global</p>
            <div className="flex items-center gap-2">
              <div className="flex-1 h-2 bg-black/40 rounded-full overflow-hidden border border-white/10">
                <div className="h-full bg-gradient-to-r from-sky-500 via-indigo-400 to-emerald-400 transition-all" style={{ width: `${pedido.progreso}%` }} />
              </div>
              <span className="text-sm font-mono font-bold text-emerald-400">{pedido.progreso}%</span>
            </div>
          </div>
          {/* Parsear la descripcion que contiene fecha, entrega, ref, elaboró */}
          {pedido.descripcion && (() => {
            const campos = pedido.descripcion.split(' | ');
            return campos.map((campo, i) => {
              const [label, ...rest] = campo.split(': ');
              const valor = rest.join(': ');
              return (
                <div key={i} className="bg-white/[0.04] border border-white/10 rounded-xl p-3.5">
                  <p className="text-[10px] text-white/40 uppercase font-bold mb-1">{label}</p>
                  <p className="text-sm text-white font-semibold">{valor || '—'}</p>
                </div>
              );
            });
          })()}
        </div>

        {/* Avance por área (madera) */}
        {areas && areas.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white/60">Avance por área</h3>
            <ProgresoAreas areas={areas} />
          </div>
        )}

        {error && <p className="text-xs text-red-300 font-semibold bg-red-500/10 border border-red-500/25 rounded-xl px-4 py-3" role="alert">{error}</p>}

        {/* Lista de partidas/productos */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white/60 flex items-center gap-2">
            <ListFilter className={`w-4 h-4 ${c.icono}`} /> Partidas del Pedido
          </h3>

          {cargando ? (
            <div className="py-8 flex justify-center items-center gap-2 text-white/50">
              <Loader2 className={`w-5 h-5 animate-spin ${c.icono}`} /> Cargando partidas...
            </div>
          ) : error ? null : productos.length === 0 ? (
            <p className="text-sm text-white/40 text-center py-6">No se encontraron partidas para este pedido.</p>
          ) : (
            <div className="bg-white/[0.03] border border-white/10 rounded-xl overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/[0.06] text-white/50 uppercase text-[10px] font-bold tracking-wider">
                  <tr>
                    <th className="p-3 w-10 text-center">#</th>
                    <th className="p-3">Producto / Descripción</th>
                    <th className="p-3 text-center">Cant.</th>
                    <th className="p-3 text-center">Avance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {productos.map((prod, idx) => (
                    <tr key={prod.id} className="text-white/80">
                      <td className="p-3 text-center font-mono text-white/40 text-xs">{idx + 1}</td>
                      <td className="p-3 font-semibold text-white text-[13px]">{prod.nombre}</td>
                      <td className="p-3 text-center font-mono font-bold text-sky-300">{prod.cantidad}</td>
                      <td className="p-3 text-center">
                        <span className={`font-mono font-bold text-xs ${
                          prod.progreso >= 100 ? 'text-emerald-400' :
                          prod.progreso > 0 ? 'text-sky-400' : 'text-white/30'
                        }`}>{prod.progreso}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        </>)}

      </div>
    </div>
    </PortalPanel>
  );
}
