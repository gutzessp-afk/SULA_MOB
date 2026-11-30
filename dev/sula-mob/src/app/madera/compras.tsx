'use client';

/**
 * compras.tsx — números de compras de las explosiones (BOM de madera y panel /erp)
 * ──────────────────────────────────────────────────────────────────────────────
 *   useExplosionesCompras()  carga GET /api/bom (pedidos activos con el avance de compras de su
 *                            última revisión) y recarga con Supabase Realtime.
 *   avanceDe(exp, soloMadera) números de compra/almacén: todos los materiales o solo "Madera".
 *   <SelectorAlcance/>        "Solo madera / Todos los materiales".
 *   Cada pedido trae también `ordenes` (cuántas OC, total y pagado) para "pagado / por pagar".
 *
 * RUTA: src/app/madera/compras.tsx
 */

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useRecargaAgrupada } from '@/hooks/useRecargaAgrupada';

/* ═══ Tipos (lo que devuelve GET /api/bom) ═══ */

export interface Compras { total: number; comprados: number; almacen: number; sin_oc: number }

export interface ExplosionCompras {
  id: string;
  proyecto_id: string;
  estado: 'pendiente' | 'en_proceso' | 'completado';
  fecha_inicio: string | null;
  fecha_termino: string | null;
  duracion_seg: number;
  acumulado_seg: number | null;
  tramo_inicio: string | null;
  checklist: unknown;
  created_at: string;
  proyecto: { codigo: string; nombre: string; sucursal: string | null; prioridad: string; progreso: number } | null;
  /** Última revisión de la hoja; null = todavía no hay explosión capturada */
  revision: { numero: number; estado: 'borrador' | 'cerrada'; lineas: number; compras?: Compras; madera?: Compras; todas?: Compras; lineas_todas?: number } | null;
  /** Órdenes de compra subidas: cuántas, total (de los PDF) y pagado */
  ordenes?: { cantidad: number; total: number; pagado: number };
}

export const dinero = (n: number) => n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const TARJETA = 'rounded-[20px] sm:rounded-[26px] border border-white/20 bg-white/[0.05] shadow-[0_32px_90px_-28px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-[1.7]';

const VACIO: Compras = { total: 0, comprados: 0, almacen: 0, sin_oc: 0 };

/** Números de compras de un pedido: todos los materiales (`todas` en la sesión de madera) o solo Madera */
export function avanceDe(e: ExplosionCompras, soloMadera: boolean): Compras {
  if (!e.revision) return VACIO;
  return (soloMadera ? e.revision.madera : e.revision.todas ?? e.revision.compras) ?? VACIO;
}

export const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

/* ═══ Datos ═══ */

export function useExplosionesCompras() {
  const [explosiones, setExplosiones] = useState<ExplosionCompras[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    try {
      const res = await fetch('/api/bom', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const d = await res.json();
      setExplosiones(d.explosiones ?? []);
      setError('');
    } catch {
      setError('No se pudieron cargar los pedidos.');
    } finally {
      setCargando(false);
    }
  }, []);

  // Cada OC, casilla o fecha que capture alguien genera un cambio: se agrupan en una sola recarga
  const recargar = useRecargaAgrupada(cargar, 600);
  useEffect(() => {
    const ch = supabase
      .channel('madera-compras')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bom_explosiones' }, recargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bom_revisiones' }, recargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bom_revision_lineas' }, recargar)
      .subscribe(status => { if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR') recargar(); });
    const primera = setTimeout(() => void cargar(), 0);
    return () => { clearTimeout(primera); void supabase.removeChannel(ch); };
  }, [cargar, recargar]);

  return { explosiones, cargando, error };
}

/* ═══ Componentes ═══ */

export function SelectorAlcance({ soloMadera, onCambio }: { soloMadera: boolean; onCambio: (v: boolean) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.04] p-0.5 text-[12px] font-semibold" role="group" aria-label="Qué materiales contar">
      {[true, false].map(v => (
        <button key={String(v)} type="button" onClick={() => onCambio(v)} aria-pressed={soloMadera === v}
          className={`px-3 py-1.5 rounded-lg transition-all ${soloMadera === v ? 'bg-amber-600 text-white' : 'text-white/55 hover:text-white'}`}>
          {v ? 'Solo madera' : 'Todos los materiales'}
        </button>
      ))}
    </div>
  );
}
