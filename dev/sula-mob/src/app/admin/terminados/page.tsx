'use client';

/**
 * Terminados
 * ──────────
 * Pedidos que llegaron al 100%. Salen de la lista de Proyectos y quedan aquí, donde se puede
 * revisar todo el proceso que siguieron (línea de tiempo, áreas, incidencias y reporte)
 * y darlos de baja cuando ya no se necesiten.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Trash2, X, History, ExternalLink } from 'lucide-react';
import { cargarProyectos, useDatos } from '@/lib/cache-datos';
import { borrarPedido } from '@/lib/pedidos-cliente';
import { useRealtimeAvances } from '@/hooks/useRealtimeAvances';
import { ListaTerminados, type Proyecto } from '@/components/proyectos/ListaTerminados';
import TimelineProyecto from '@/components/TimelineProyecto';

export default function TerminadosPage() {
  // Misma consulta (y caché) que Proyectos y Dashboard
  const { datos, cargando, recargar } = useDatos('proyectos', () => cargarProyectos<Proyecto>());
  const enVivo = useRealtimeAvances(() => void recargar());
  const terminados = useMemo(() => (datos ?? []).filter(p => (Number(p.progreso) || 0) >= 100), [datos]);

  const [procesos, setProcesos] = useState<Proyecto | null>(null);
  const [borrando, setBorrando] = useState<string | null>(null);

  async function darDeBaja(p: Proyecto) {
    const ok = window.confirm(
      `¿Dar de baja "${p.nombre}" (${p.codigo})?\n\nSe borrarán también sus productos, partidas, avances, retrasos y notificaciones. Esta acción NO se puede deshacer.`
    );
    if (!ok) return;
    setBorrando(p.id);
    const r = await borrarPedido(p.id);
    await recargar();
    setBorrando(null);
    if (procesos?.id === p.id) setProcesos(null);
    if (r.ok) alert(`El pedido ${p.codigo} se dio de baja con todos sus registros.`);
    else alert('No se pudo dar de baja: ' + r.error);
  }

  const btnVer = 'max-sm:min-h-[44px] h-8 bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 text-xs px-3 rounded-xl inline-flex items-center justify-center gap-1.5 backdrop-blur-md transition-all';
  const btnBaja = 'max-sm:min-h-[44px] h-8 bg-red-500/20 hover:bg-red-500/35 text-red-200 border border-red-400/30 text-xs px-3 rounded-xl inline-flex items-center justify-center gap-1.5 backdrop-blur-md transition-all disabled:opacity-40';

  return (
    <div className="space-y-4 sm:space-y-6 max-w-7xl mx-auto px-2 sm:px-0 pb-8">
      <ListaTerminados
        terminados={terminados}
        cargando={cargando}
        enVivo={enVivo}
        frase="Pedidos al 100%. Revisa todo el proceso que siguieron o dalos de baja."
        acciones={p => (
          <>
            <button onClick={() => setProcesos(p)} className={`${btnVer} max-xl:flex-1`}><History className="w-3.5 h-3.5" /> Ver procesos</button>
            <button onClick={() => darDeBaja(p)} disabled={borrando === p.id} className={`${btnBaja} max-xl:flex-1`} aria-label={`Dar de baja ${p.codigo}`}><Trash2 className="w-3.5 h-3.5 text-red-400" /> Dar de baja</button>
          </>
        )}
      />

      {/* Todo el proceso del pedido: progreso por área, actividad, incidencias y reporte */}
      {procesos && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center overflow-y-auto p-2 sm:p-6" onClick={() => setProcesos(null)}>
          <div className="w-full max-w-5xl bg-[#0b1220]/95 border border-white/15 rounded-2xl p-4 sm:p-6 space-y-4 my-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-emerald-400 font-bold text-sm">{procesos.codigo}</p>
                <h2 className="text-white font-bold text-lg leading-tight">{procesos.nombre}</h2>
                {(procesos.referencia_sucursal || procesos.cliente) && <p className="text-white/50 text-xs mt-0.5">{procesos.referencia_sucursal || procesos.cliente}</p>}
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <Link href={`/admin/proyectos/${procesos.id}`} className={btnVer}><ExternalLink className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Abrir despiece</span></Link>
                <button onClick={() => darDeBaja(procesos)} disabled={borrando === procesos.id} className={btnBaja}><Trash2 className="w-3.5 h-3.5 text-red-400" /> <span className="hidden sm:inline">Dar de baja</span></button>
                <button onClick={() => setProcesos(null)} className="w-8 h-8 rounded-lg border border-white/15 bg-white/[0.05] text-white/70 hover:text-white inline-flex items-center justify-center" aria-label="Cerrar">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <TimelineProyecto proyectoId={procesos.id} />
          </div>
        </div>
      )}
    </div>
  );
}
