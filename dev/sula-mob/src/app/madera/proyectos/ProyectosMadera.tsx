'use client';

/**
 * ProyectosMadera.tsx
 * ───────────────────
 * La lista de Proyectos del admin (src/components/proyectos/ListaProyectos.tsx) para el área de madera:
 * 💣 BOM, 👁 ver (solo lectura) y 🗑 dar de baja. Sin editar, fechas, nueva orden ni catálogo.
 * "Dar de baja" CANCELA (reversible, POST /api/proyectos/{id}/cancelar): no borra nada y un admin lo
 * reactiva. El borrado definitivo es solo del admin.
 * Los datos salen solo de la API y se actualizan cada 30 s.
 *
 * RUTA: src/app/madera/proyectos/ProyectosMadera.tsx
 */

import { useMemo, useState } from 'react';
import { AlertCircle, Loader2, Trash2 } from 'lucide-react';
import { TemaToggle } from '@/components/TemaToggle';
import { EnVivo } from '@/components/EnVivo';
import { useResumenBom } from '@/components/admin/EstadoBom';
import { ListaProyectos, type Proyecto } from '@/components/proyectos/ListaProyectos';
import { useDatos } from '@/lib/cache-datos';
import { cancelarPedido } from '@/lib/pedidos-cliente';
import { cargarProyectosMadera } from '../api';
import { useRefresco } from '../useRefresco';
import { VerPedido } from './VerPedido';

export function ProyectosMadera({ verInicial }: { verInicial: string | null }) {
  const { datos, cargando, error, actualizadoEn, recargar } = useDatos('madera:proyectos', () => cargarProyectosMadera<Proyecto>());
  useRefresco(recargar);
  const resumenBom = useResumenBom({ periodica: true });
  const [busqueda, setBusqueda] = useState('');
  const [pagina, setPagina] = useState(0);
  const [verId, setVerId] = useState(verInicial);

  const [baja, setBaja] = useState<Proyecto | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);

  const darDeBaja = async () => {
    if (!baja || cancelando) return;
    setCancelando(true);
    const r = await cancelarPedido(baja.id);
    setMensaje(r.ok
      ? { ok: true, texto: [`${baja.codigo} se dio de baja. Un administrador lo puede reactivar.`, ...r.avisos].join(' ') }
      : { ok: false, texto: `No se pudo dar de baja ${baja.codigo}: ${r.error}` });
    setBaja(null);
    setCancelando(false);
    await recargar();
  };

  // Igual que el admin: los pedidos al 100% están en Terminados
  const proyectos = useMemo(() => (datos ?? []).filter(p => (Number(p.progreso) || 0) < 100), [datos]);
  const viendo = verId ? datos?.find(p => p.id === verId) : undefined;

  return (
    <div data-perfil="madera" className="space-y-4 sm:space-y-6 max-w-7xl mx-auto px-2 sm:px-0 pb-8">
      <div className="relative z-30 rounded-[20px] sm:rounded-[26px] border border-white/20 bg-white/[0.05] px-4 py-5 sm:p-6 shadow-[0_32px_90px_-28px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-[1.7] flex justify-between items-center gap-4">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-2xl font-bold text-white tracking-wide leading-tight">
            Proyectos <span className="font-mono text-white/40">{proyectos.length}</span>
          </h1>
          <p className="text-[11px] sm:text-xs text-white/65 mt-1">Pedidos activos y su avance. Abre su explosión o consulta el pedido.</p>
          <EnVivo estado={error ? 'desconectado' : actualizadoEn ? 'en_vivo' : 'conectando'} className="mt-1.5" />
        </div>
        <TemaToggle />
      </div>

      {error && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-red-400/30 bg-red-500/10 text-red-300 text-sm" role="alert">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {mensaje && (
        <p role="status" className={`px-4 py-3 rounded-xl border text-sm ${mensaje.ok ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300' : 'border-red-400/30 bg-red-500/10 text-red-300'}`}>{mensaje.texto}</p>
      )}

      <ListaProyectos
        tema="madera"
        proyectos={proyectos}
        cargando={cargando}
        busqueda={busqueda}
        onBusqueda={setBusqueda}
        pagina={pagina}
        onPagina={setPagina}
        resumenBom={resumenBom}
        ligaBom={p => (resumenBom[p.id] ? `/madera/bom/${resumenBom[p.id].id}` : null)}
        acciones={{ ver: p => setVerId(p.id), baja: p => { setMensaje(null); setBaja(p); } }}
      />

      {viendo && <VerPedido key={viendo.id} pedido={viendo} onCerrar={() => setVerId(null)} />}

      {baja && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" role="alertdialog" aria-modal="true" aria-labelledby="baja-titulo" onKeyDown={e => { if (e.key === 'Escape' && !cancelando) setBaja(null); }}>
          <div className="w-full max-w-md rounded-[20px] border border-white/20 bg-[#0d1117] p-5 sm:p-6 shadow-2xl space-y-4">
            <h2 id="baja-titulo" className="text-base font-bold text-white">¿Dar de baja {[baja.codigo, baja.referencia_sucursal || baja.nombre].filter(Boolean).join(' · ')}?</h2>
            <p className="text-sm text-white/65">Dejará de aparecer en los pedidos activos. Un administrador lo puede reactivar.</p>
            <div className="flex justify-end gap-3">
              <button type="button" autoFocus disabled={cancelando} onClick={() => setBaja(null)} className="min-h-[44px] px-5 rounded-xl text-sm font-semibold text-white/60 hover:text-white hover:bg-white/10 disabled:opacity-50">Cancelar</button>
              <button type="button" disabled={cancelando} onClick={() => void darDeBaja()} className="min-h-[44px] px-5 rounded-xl bg-red-600 hover:bg-red-500 text-sm font-bold text-white inline-flex items-center gap-2 disabled:opacity-50">
                {cancelando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Dar de baja
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
