'use client';

/**
 * PanelNotificaciones.tsx
 * ───────────────────────
 * Las notificaciones más recientes en el dashboard (máximo 5 renglones):
 *   · ícono por tipo: pedido nuevo · pago · almacén · retraso · área terminada
 *   · pestañas Todas · Producción · Compras (pagos y almacén de la explosión)
 *   · avisos repetidos agrupados: mismo pedido y tipo dentro de 10 minutos se ven como uno,
 *     con contador ("PED-0002 · 3 avisos de pagos"); al tocarlo se despliegan
 *   · texto en 2 líneas como máximo y la hora relativa
 * Comparte datos con la campanita (useAvisosAdmin), así que "Marcar vistas" se refleja en los dos.
 * Los colores salen de las variables del tema (--d-*, src/app/tema.css).
 *
 * RUTA: src/components/dashboard/PanelNotificaciones.tsx
 */

import { useId, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Banknote, Bell, CheckCheck, CheckCircle2, ChevronDown, Package, Truck, type LucideIcon } from 'lucide-react';
import { codigoDe, hace, urgente, type Aviso, type AvisosAdmin } from '@/components/dashboard/NotificationBellAdmin';
import { agruparPorVentana } from '@/lib/agrupar-avisos';

const MAX_VISIBLES = 5;

type Pestana = 'todas' | 'produccion' | 'compras';
const PESTANAS: { id: Pestana; nombre: string }[] = [
  { id: 'todas', nombre: 'Todas' },
  { id: 'produccion', nombre: 'Producción' },
  { id: 'compras', nombre: 'Compras' },
];

interface Tipo { clave: string; icono: LucideIcon; color: string; plural: string; compras: boolean }

export function tipoDe(n: Aviso): Tipo {
  if (n.tipo === 'bom_pago') return { clave: 'pago', icono: Banknote, color: 'text-emerald-500', plural: 'pagos', compras: true };
  if (n.tipo === 'bom_almacen') return { clave: 'almacen', icono: Truck, color: 'text-sky-500', plural: 'almacén', compras: true };
  if (n.tipo === 'nuevo_proyecto') return { clave: 'pedido', icono: Package, color: 'text-blue-500', plural: 'pedidos nuevos', compras: false };
  if (n.tipo === 'area_terminada') return { clave: 'area', icono: CheckCircle2, color: 'text-emerald-500', plural: 'áreas terminadas', compras: false };
  if (urgente(n)) return { clave: 'retraso', icono: AlertTriangle, color: 'text-red-500', plural: 'retrasos', compras: false };
  return { clave: 'otro', icono: Bell, color: 'text-amber-500', plural: 'avisos', compras: false };
}

interface Grupo { clave: string; tipo: Tipo; avisos: Aviso[] }

/** Junta los avisos del mismo pedido y tipo que llegaron con menos de 10 minutos entre el primero y el último */
function agrupar(lista: Aviso[]): Grupo[] {
  return agruparPorVentana(lista, n => (n.proyecto_id ? `${n.proyecto_id}|${tipoDe(n).clave}` : null), n => n.created_at)
    .map(g => ({ clave: g.clave, tipo: tipoDe(g.avisos[0]), avisos: g.avisos }));
}

function Renglon({ n, nueva, mostrarCodigo = true }: { n: Aviso; nueva: boolean; mostrarCodigo?: boolean }) {
  const texto = (
    <span className="min-w-0 flex-1">
      <span className={`line-clamp-2 text-xs leading-snug ${nueva ? 'font-semibold text-[var(--d-texto)]' : 'text-[var(--d-texto-2)]'}`}>{n.mensaje || n.tipo || 'Notificación'}</span>
      <span className="mt-0.5 block text-[10px] text-[var(--d-texto-3)]">
        {[mostrarCodigo ? codigoDe(n) : '', n.destinatarios > 1 ? `a ${n.destinatarios} personas` : '', hace(n.created_at)].filter(Boolean).join(' · ')}
      </span>
    </span>
  );
  return n.href
    ? <Link href={n.href} className="flex rounded-lg px-1 py-1 transition-colors hover:bg-[var(--d-suave)]">{texto}</Link>
    : <div className="flex px-1 py-1">{texto}</div>;
}

export function PanelNotificaciones({ avisos }: { avisos: AvisosAdmin }) {
  const { lista, cargando, sinLeer, esNueva, marcarVistas } = avisos;
  const [pestana, setPestana] = useState<Pestana>('todas');
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const base = useId();

  const filtrada = lista.filter(n => pestana === 'todas' || (tipoDe(n).compras === (pestana === 'compras')));
  const grupos = agrupar(filtrada).slice(0, MAX_VISIBLES);
  const alternar = (clave: string) => setAbiertos(prev => {
    const s = new Set(prev);
    if (s.has(clave)) s.delete(clave); else s.add(clave);
    return s;
  });

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h3 className="flex items-center gap-2 whitespace-nowrap text-sm font-bold text-[var(--d-texto)]">
          Notificaciones
          {sinLeer > 0 && <span className="min-w-[18px] rounded-full bg-red-500 px-1.5 py-0.5 text-center text-[10px] font-bold text-white">{sinLeer}</span>}
        </h3>
        <div className="flex shrink-0 items-center gap-1">
          {sinLeer > 0 && (
            <button type="button" onClick={marcarVistas} className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-1.5 text-[11px] font-semibold text-[var(--d-texto-2)] hover:text-[var(--d-texto)]" title="Marcar todas como vistas" aria-label="Marcar todas como vistas">
              {/* En la columna angosta (xl) solo el ícono; el texto vuelve en pantallas muy anchas */}
              <CheckCheck className="h-3.5 w-3.5" /> <span className="xl:hidden 2xl:inline">Marcar vistas</span>
            </button>
          )}
          <Link href="/admin/notificaciones" className="inline-flex min-h-[36px] items-center whitespace-nowrap px-1 text-[11px] font-semibold text-[var(--d-acento-texto)] hover:underline">Ver todas →</Link>
        </div>
      </div>

      <div role="tablist" aria-label="Tipo de notificación" className="flex gap-1 rounded-lg bg-[var(--d-suave)] p-0.5">
        {PESTANAS.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`${base}-${t.id}`}
            aria-selected={pestana === t.id}
            aria-controls={`${base}-lista`}
            onClick={() => setPestana(t.id)}
            className={`flex-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors ${pestana === t.id ? 'bg-[var(--d-tarjeta-solida)] text-[var(--d-texto)] shadow-sm' : 'text-[var(--d-texto-3)] hover:text-[var(--d-texto)]'}`}
          >
            {t.nombre}
          </button>
        ))}
      </div>

      <div id={`${base}-lista`} role="tabpanel" aria-labelledby={`${base}-${pestana}`}>
        {cargando ? (
          <div className="space-y-2">{[0, 1, 2].map(i => <div key={i} className="h-12 animate-pulse rounded-xl bg-[var(--d-suave)]" />)}</div>
        ) : grupos.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--d-texto-3)]">{pestana === 'todas' ? 'Sin notificaciones' : `Sin notificaciones de ${pestana === 'compras' ? 'compras' : 'producción'}`}</p>
        ) : (
          <ul className="divide-y divide-[var(--d-borde)]">
            {grupos.map(g => {
              const { icono: Icono, color } = g.tipo;
              const nueva = g.avisos.some(esNueva);
              const varios = g.avisos.length > 1;
              const abierto = abiertos.has(g.clave);
              const idDetalle = `${base}-${g.clave}`;
              return (
                <li key={g.clave} className="flex items-start gap-2.5 py-2">
                  <span className="relative mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--d-suave)]">
                    <Icono className={`h-3.5 w-3.5 ${color}`} aria-hidden="true" />
                    {nueva && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-red-500" aria-label="Nueva" />}
                  </span>
                  {!varios ? (
                    <Renglon n={g.avisos[0]} nueva={nueva} />
                  ) : (
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => alternar(g.clave)}
                        aria-expanded={abierto}
                        aria-controls={idDetalle}
                        className="flex w-full items-start gap-2 rounded-lg px-1 py-1 text-left transition-colors hover:bg-[var(--d-suave)]"
                      >
                        <span className="min-w-0 flex-1">
                          <span className={`line-clamp-2 text-xs leading-snug ${nueva ? 'font-semibold text-[var(--d-texto)]' : 'text-[var(--d-texto-2)]'}`}>
                            {codigoDe(g.avisos[0]) || 'Sin pedido'} · {g.avisos.length} avisos de {g.tipo.plural}
                          </span>
                          <span className="mt-0.5 block text-[10px] text-[var(--d-texto-3)]">{hace(g.avisos[0].created_at)}</span>
                        </span>
                        <ChevronDown className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--d-texto-3)] transition-transform ${abierto ? 'rotate-180' : ''}`} aria-hidden="true" />
                      </button>
                      {abierto && (
                        <ul id={idDetalle} className="mt-1 space-y-0.5 border-l-2 border-[var(--d-borde)] pl-2">
                          {g.avisos.map(n => <li key={n.id}><Renglon n={n} nueva={esNueva(n)} mostrarCodigo={false} /></li>)}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
