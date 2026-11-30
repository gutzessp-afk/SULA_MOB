'use client';

/**
 * ProyectosMadera.tsx
 * ───────────────────
 * La lista de Proyectos del admin (src/components/proyectos/ListaProyectos.tsx) para el área de madera:
 * solo ⚡ explosión y 👁 ver (solo lectura). Sin editar, fechas, nueva orden ni catálogo.
 * Sin "Dar de baja": hoy BORRA el pedido y todo lo suyo sin poder deshacerse
 * (src/lib/eliminar-proyecto.ts), así que no se habilita para madera (docs/ESTADO.md, Tarea M).
 * Los datos salen solo de la API y se actualizan cada 30 s.
 *
 * RUTA: src/app/madera/proyectos/ProyectosMadera.tsx
 */

import { useEffect, useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { TemaToggle } from '@/components/TemaToggle';
import { EnVivo } from '@/components/EnVivo';
import { useResumenBom } from '@/components/admin/EstadoBom';
import type { AreaProgreso } from '@/components/ProgresoAreas';
import { ListaProyectos, type Proyecto } from '@/components/proyectos/ListaProyectos';
import { VistaPedido, type ProductoDB } from '@/components/proyectos/VistaPedido';
import { useDatos } from '@/lib/cache-datos';
import { cargarProyectosMadera, pedirApi } from '../api';

interface Detalle { productos: ProductoDB[]; areas: AreaProgreso[] }

/** "Ver pedido": pide partidas y avance por área al abrirse */
function Ver({ pedido, onCerrar }: { pedido: Proyecto; onCerrar: () => void }) {
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let vigente = true;
    pedirApi<Detalle>(`/api/madera/proyectos/${pedido.id}`)
      .then(d => { if (vigente) setDetalle(d); })
      .catch(e => { if (vigente) setError(e instanceof Error ? e.message : 'No se pudo leer el pedido.'); });
    return () => { vigente = false; };
  }, [pedido.id]);
  return (
    <VistaPedido
      tema="madera"
      pedido={pedido}
      productos={detalle?.productos ?? []}
      areas={detalle?.areas}
      cargando={!detalle && !error}
      error={error}
      onCerrar={onCerrar}
    />
  );
}

export function ProyectosMadera({ verInicial }: { verInicial: string | null }) {
  const { datos, cargando, error, actualizadoEn, recargar } = useDatos('madera:proyectos', () => cargarProyectosMadera<Proyecto>());
  // useDatos hace la primera carga; aquí solo se mantiene al día con la pestaña a la vista
  useEffect(() => {
    const siVisible = () => { if (document.visibilityState === 'visible') void recargar(); };
    const cada = setInterval(siVisible, 30_000);
    document.addEventListener('visibilitychange', siVisible);
    return () => { clearInterval(cada); document.removeEventListener('visibilitychange', siVisible); };
  }, [recargar]);
  const resumenBom = useResumenBom({ periodica: true });
  const [busqueda, setBusqueda] = useState('');
  const [pagina, setPagina] = useState(0);
  const [verId, setVerId] = useState(verInicial);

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
        acciones={{ ver: p => setVerId(p.id) }}
      />

      {viendo && <Ver key={viendo.id} pedido={viendo} onCerrar={() => setVerId(null)} />}
    </div>
  );
}
