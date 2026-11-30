'use client';

/**
 * useProcesos.ts — procesos y explosión de un pedido mientras el 👁 está abierto
 * GET /api/proyectos/{id}/procesos al abrir y cada 10 s; se pausa con la pestaña oculta y se detiene al
 * cerrar. Si falla, se queda el último dato con su hora. `transcurrido` = segundos desde ese dato.
 *
 * RUTA: src/components/proyectos/useProcesos.ts
 */

import { useEffect, useState } from 'react';
import type { RespuestaProcesos } from '@/app/api/proyectos/[id]/procesos/route';

export const CADA_MS = 10_000;

export interface EstadoProcesos {
  datos: RespuestaProcesos | null;
  /** Date.now() de la última respuesta buena */
  recibidoEn: number;
  error: string;
}

export function useProcesos(id: string): EstadoProcesos {
  const [estado, setEstado] = useState<EstadoProcesos>({ datos: null, recibidoEn: 0, error: '' });
  useEffect(() => {
    let enVuelo = false;
    const corte = new AbortController();
    const pedir = async () => {
      if (enVuelo || document.visibilityState !== 'visible') return;
      enVuelo = true;
      try {
        const r = await fetch(`/api/proyectos/${id}/procesos`, { cache: 'no-store', signal: corte.signal });
        const d = await r.json().catch(() => null);
        if (corte.signal.aborted) return;
        if (!r.ok || !d) throw new Error(d?.error || `Error ${r.status}`);
        setEstado({ datos: d as RespuestaProcesos, recibidoEn: Date.now(), error: '' });
      } catch (e) {
        if (!corte.signal.aborted) setEstado(s => ({ ...s, error: e instanceof Error ? e.message : 'Sin conexión' }));
      } finally {
        enVuelo = false;
      }
    };
    void pedir();
    const cada = setInterval(() => void pedir(), CADA_MS);
    const alVolver = () => void pedir();
    document.addEventListener('visibilitychange', alVolver);
    return () => { corte.abort(); clearInterval(cada); document.removeEventListener('visibilitychange', alVolver); };
  }, [id]);
  return estado;
}

/** Segundos desde `desde` que suben solos cada segundo (solo si hay algo corriendo) */
export function useTranscurrido(desde: number, corriendo: boolean): number {
  const [ahora, setAhora] = useState(desde);
  useEffect(() => {
    if (!corriendo) return;
    const cada = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(cada);
  }, [corriendo]);
  return corriendo ? Math.max(0, Math.floor((ahora - desde) / 1000)) : 0;
}
