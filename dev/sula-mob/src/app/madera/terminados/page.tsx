'use client';

/**
 * Terminados del ÁREA DE MADERA — /madera/terminados
 * La misma lista de Terminados del admin en solo lectura: 👁 ver el pedido y 💣 su BOM.
 * Datos solo por la API (GET /api/madera/proyectos), cada 30 s.
 *
 * RUTA: src/app/madera/terminados/page.tsx
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Bomb, Eye } from 'lucide-react';
import { TemaToggle } from '@/components/TemaToggle';
import { useResumenBom } from '@/components/admin/EstadoBom';
import type { Proyecto } from '@/components/proyectos/ListaProyectos';
import { ListaTerminados } from '@/components/proyectos/ListaTerminados';
import { useDatos } from '@/lib/cache-datos';
import { cargarProyectosMadera } from '../api';
import { VerPedido } from '../proyectos/VerPedido';
import { useRefresco } from '../useRefresco';

const BOTON = 'max-sm:min-h-[44px] h-8 max-xl:flex-1 bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 border border-orange-400/30 text-xs px-3 rounded-xl inline-flex items-center justify-center gap-1.5 backdrop-blur-md transition-all';

export default function TerminadosMadera() {
  const { datos, cargando, error, actualizadoEn, recargar } = useDatos('madera:proyectos', () => cargarProyectosMadera<Proyecto>());
  useRefresco(recargar);
  const resumenBom = useResumenBom({ periodica: true });
  const terminados = useMemo(() => (datos ?? []).filter(p => (Number(p.progreso) || 0) >= 100), [datos]);
  const [verId, setVerId] = useState<string | null>(null);
  const viendo = verId ? terminados.find(p => p.id === verId) : undefined;

  return (
    <div data-perfil="madera" className="space-y-4 sm:space-y-6 max-w-7xl mx-auto px-2 sm:px-0 pb-8">
      <div className="relative z-30 flex justify-end"><TemaToggle /></div>
      {error && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-red-400/30 bg-red-500/10 text-red-300 text-sm" role="alert">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}
      <ListaTerminados
        terminados={terminados}
        cargando={cargando}
        enVivo={error ? 'desconectado' : actualizadoEn ? 'en_vivo' : 'conectando'}
        frase="Pedidos al 100%. Consulta cada pedido o su explosión de materiales."
        acciones={p => (
          <>
            <button type="button" onClick={() => setVerId(p.id)} className={BOTON}><Eye className="w-3.5 h-3.5" /> Ver</button>
            {resumenBom[p.id] && <Link href={`/madera/bom/${resumenBom[p.id].id}`} className={BOTON}><Bomb className="w-3.5 h-3.5" /> BOM</Link>}
          </>
        )}
      />
      {viendo && <VerPedido key={viendo.id} pedido={viendo} onCerrar={() => setVerId(null)} />}
    </div>
  );
}
