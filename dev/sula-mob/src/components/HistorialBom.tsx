'use client';

/**
 * HistorialBom.tsx — pestaña "BOM" del Historial: explosiones iniciadas, terminadas y generadas desde plano,
 * y las lecturas de planos con IA. Datos de /api/historial (activity_log), de 50 en 50.
 *
 * RUTA: src/components/HistorialBom.tsx
 */

import { useState } from 'react';
import { Bomb, Loader2 } from 'lucide-react';
import type { RegistroHistorial } from '@/app/api/historial/route';
import { useDatos } from '@/lib/cache-datos';
import { ZONA_HORARIA } from '@/lib/entregas';

const TIPOS = 'bom_desde_plano,bom_plano_ia,bom_iniciado,bom_completado';
const cuando = (iso: string) => new Date(iso).toLocaleString('es-MX', { timeZone: ZONA_HORARIA, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

function textoDe(r: RegistroHistorial, pedidos: Record<string, string>): string {
  const d = (r.detalle ?? {}) as Record<string, unknown>;
  const quien = r.usuario_nombre || 'Sistema', pedido = (r.referencia_id && pedidos[r.referencia_id]) || 'un pedido';
  if (r.tipo === 'bom_desde_plano') return String(d.texto ?? `${quien} generó REV-00 desde plano para ${pedido}`);
  if (r.tipo === 'bom_plano_ia') {
    const costo = typeof d.costo_usd_aprox === 'number' ? ` · costo aprox. US$${d.costo_usd_aprox}` : '';
    return `${quien} leyó con IA el plano ${String(d.clave ?? '')} (${String(d.paginas ?? '?')} páginas${d.resultado === 'error' ? ', con error' : ''}${costo})`;
  }
  return `${quien} ${r.tipo === 'bom_completado' ? 'terminó' : 'inició'} la explosión de ${pedido}`;
}

export function HistorialBom({ desde, usuario, pedidos }: { desde: Date | null; usuario: string; pedidos: Record<string, string> }) {
  const [limite, setLimite] = useState(50);
  const dia = desde ? desde.toLocaleDateString('en-CA', { timeZone: ZONA_HORARIA }) : '';
  const { datos, error } = useDatos(`historial-bom:${dia}:${usuario}:${limite}`, async () => {
    const p = new URLSearchParams({ tipo: TIPOS, limite: String(limite), ...(dia ? { desde: dia } : {}), ...(usuario.trim() ? { usuario: usuario.trim() } : {}) });
    const r = await fetch(`/api/historial?${p}`);
    const d = await r.json().catch(() => null);
    if (!r.ok || !d) throw new Error(d?.error || `Error ${r.status}`);
    return d as { registros: RegistroHistorial[]; total: number };
  });
  if (error && !datos) return <p className="p-6 text-center text-sm text-red-300">{error}</p>;
  if (!datos) return <p className="flex items-center justify-center gap-2 p-12 text-sm text-white/50"><Loader2 className="h-5 w-5 animate-spin text-cyan-400" /> Cargando…</p>;
  if (!datos.registros.length) return <p className="p-12 text-center text-sm text-white/40">No hay movimientos de BOM con esos filtros.</p>;
  return (
    <>
      <ol className="divide-y divide-white/[0.06]">
        {datos.registros.map(r => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 sm:px-6">
            <Bomb className={`h-4 w-4 shrink-0 ${r.tipo === 'bom_desde_plano' ? 'text-violet-400' : 'text-amber-400'}`} />
            <p className="min-w-0 flex-1 text-sm text-white">{textoDe(r, pedidos)}</p>
            <time dateTime={r.created_at} className="font-mono text-xs text-white/60">{cuando(r.created_at)}</time>
          </li>
        ))}
      </ol>
      {datos.registros.length < datos.total && limite < 200 && (
        <div className="border-t border-white/10 p-4 text-center">
          <button type="button" onClick={() => setLimite(l => Math.min(200, l + 50))} className="min-h-[44px] rounded-xl border border-white/15 bg-white/[0.06] px-5 text-xs font-semibold text-white/70 hover:bg-white/10">Ver más ({datos.total - datos.registros.length})</button>
        </div>
      )}
    </>
  );
}
