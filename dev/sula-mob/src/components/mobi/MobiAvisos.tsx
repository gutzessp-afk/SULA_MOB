'use client';

/**
 * MobiAvisos.tsx
 * ──────────────
 * Pestaña "Avisos" de Mobi: las MISMAS notificaciones de la campana (tabla notificaciones de la sesión):
 * pagos, almacén, detenido por calidad, posible retraso por falta de material y mensajes.
 * Mismo pedido + mismo tipo dentro de 10 minutos = un renglón con contador (src/lib/agrupar-avisos.ts).
 * Clic → marca leído y abre la explosión del pedido (o la conversación, si es de chat).
 * Marcar leído aquí también lo marca en la campana: es el mismo registro.
 *
 * RUTA: src/components/mobi/MobiAvisos.tsx
 */

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Bell, CheckCheck, Loader2, MessageCircle, OctagonAlert, Truck, Wallet, type LucideIcon } from 'lucide-react';
import { getAvisos, marcarAvisoLeido, marcarTodosLeidos, type AvisoErp } from '@/app/erp/notificaciones-actions';
import { useConsultaPeriodica } from '@/hooks/useConsultaPeriodica';
import { agruparPorVentana } from '@/lib/agrupar-avisos';
import { tiempoRelativo } from '@/components/mobi/tiempo';

export type BaseMobi = 'admin' | 'erp' | 'madera';

const TIPO: Record<string, { icono: LucideIcon; color: string }> = {
  bom_pago: { icono: Wallet, color: 'text-emerald-500 bg-emerald-500/12' },
  bom_almacen: { icono: Truck, color: 'text-sky-500 bg-sky-500/12' },
  retraso_material: { icono: AlertTriangle, color: 'text-amber-500 bg-amber-500/12' },
  bom_calidad: { icono: OctagonAlert, color: 'text-red-500 bg-red-500/12' },
  chat: { icono: MessageCircle, color: 'text-blue-500 bg-blue-500/12' },
};
const tipoDe = (t: string) => TIPO[t] ?? { icono: Bell, color: 'text-[var(--m-texto-2)] bg-[var(--m-globo)]' };

export function MobiAvisos({ onAbrirConversacion, onCambio }: {
  onAbrirConversacion: (id: string) => void;
  /** Avisa a MobiChat para recontar el globito */
  onCambio: () => void;
}) {
  const router = useRouter();
  const [avisos, setAvisos] = useState<AvisoErp[] | null>(null);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    try {
      const r = await getAvisos(60);
      setAvisos(r.avisos);
      setError(r.error ? `No se pudieron leer los avisos: ${r.error}` : '');
    } catch {
      setError('No se pudieron leer los avisos. Revisa tu conexión.');
      setAvisos(prev => prev ?? []);
    }
  }, []);
  useConsultaPeriodica(cargar, 30_000, { eventos: ['notificaciones-actualizadas'] });

  const grupos = useMemo(
    () => agruparPorVentana(avisos ?? [], a => (a.proyectoId && a.tipo !== 'chat' ? `${a.proyectoId}|${a.tipo}` : null), a => a.createdAt),
    [avisos],
  );
  const sinLeer = (avisos ?? []).filter(a => !a.leida).length;

  const abrir = async (lista: AvisoErp[]) => {
    const a = lista[0];
    const pendientes = lista.filter(x => !x.leida);
    if (pendientes.length) {
      const ids = new Set(pendientes.map(x => x.id));
      setAvisos(prev => (prev ?? []).map(x => (ids.has(x.id) ? { ...x, leida: true } : x)));
      await Promise.all(pendientes.map(x => marcarAvisoLeido(x.id)));
      onCambio();
    }
    if (a.conversacionId) { onAbrirConversacion(a.conversacionId); return; }
    // Siempre por la liga neutral: cada perfil cae en SU panel
    if (a.explosionId || a.proyectoId) router.push(`/ir/bom/${a.explosionId ?? a.proyectoId}`);
  };

  const leerTodas = async () => {
    setAvisos(prev => (prev ?? []).map(x => ({ ...x, leida: true })));
    await marcarTodosLeidos();
    onCambio();
    await cargar();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-[var(--m-borde)] px-4 py-2 text-xs">
        <span className="font-semibold text-[var(--m-texto-2)]">{sinLeer ? `${sinLeer} sin leer` : 'Todo leído'}</span>
        {sinLeer > 0 && (
          <button type="button" onClick={() => void leerTodas()} className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold text-[var(--d-acento-texto)] hover:bg-[var(--m-globo)]">
            <CheckCheck className="h-3.5 w-3.5" /> Marcar todas como leídas
          </button>
        )}
      </div>
      <div className="mobi-scroll min-h-0 flex-1 overflow-y-auto">
        {error && <p role="alert" className="px-4 py-3 text-xs text-red-500">{error}</p>}
        {avisos === null ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-blue-500" /></div>
        ) : !grupos.length ? (
          <p className="px-4 py-10 text-center text-xs text-[var(--m-texto-2)]">No tienes avisos todavía.</p>
        ) : (
          <ul className="divide-y divide-[var(--m-borde)]">
            {grupos.map(g => {
              const a = g.avisos[0];
              const { icono: Icono, color } = tipoDe(a.tipo);
              const nuevos = g.avisos.filter(x => !x.leida).length;
              return (
                <li key={g.clave}>
                  <button type="button" onClick={() => void abrir(g.avisos)} className={`flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-[var(--m-globo)] ${nuevos ? '' : 'opacity-70'}`}>
                    <span className={`mt-0.5 shrink-0 rounded-lg p-1.5 ${color}`}><Icono className="h-3.5 w-3.5" aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-xs leading-snug text-[var(--m-texto)] ${nuevos ? 'font-semibold' : ''}`}>{a.mensaje}</span>
                      <span className="mt-0.5 block text-[10px] text-[var(--m-texto-2)]">
                        {tiempoRelativo(a.createdAt)}{g.avisos.length > 1 ? ` · ${g.avisos.length} avisos parecidos` : ''}
                      </span>
                    </span>
                    {nuevos > 0 && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-red-600" aria-label="Sin leer" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
