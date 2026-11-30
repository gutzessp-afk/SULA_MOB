'use client';

/**
 * ExplosionResumen.tsx
 * ────────────────────
 * Pestaña "Explosión de materiales" del 👁: lo que antes salía en la columna BOM de Proyectos (estado, inició,
 * lleva) más la revisión, los números de compras y las causas del Estatus de Explosión.
 *
 * RUTA: src/components/proyectos/ExplosionResumen.tsx
 */

import Link from 'next/link';
import { AlertTriangle, Bomb, FileSpreadsheet, Loader2 } from 'lucide-react';
import type { TemaPanel } from '@/components/dashboard/paleta';
import { duracionLegible, ESTATUS_BOM, estatusBom, segundosTrabajados } from '@/lib/bom-tiempo';
import { etiquetaRev, fechaHoraMx } from '@/lib/explosion-revisiones';
import { useTranscurrido, type EstadoProcesos } from './useProcesos';

export function ExplosionResumen({ proyectoId, estado, tema }: { proyectoId: string; estado: EstadoProcesos; tema: TemaPanel }) {
  const { datos, recibidoEn, error } = estado;
  const madera = tema === 'madera';
  const e = datos?.explosion ?? null;
  const est = e ? estatusBom(e) : null;
  const mas = useTranscurrido(recibidoEn, est === 'en_proceso');
  const boton = `inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white ${madera ? 'bg-amber-600 hover:bg-amber-500' : 'bg-blue-600 hover:bg-blue-500'}`;

  if (!datos) {
    return error
      ? <p role="alert" className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300">No se pudo leer la explosión: {error} (reintentando…)</p>
      : <p className="flex items-center justify-center gap-2 py-10 text-sm text-white/50"><Loader2 className="h-5 w-5 animate-spin" /> Cargando explosión…</p>;
  }

  const numeros = e?.numeros;
  const tarjetas = numeros ? [
    { titulo: 'Materiales', valor: String(numeros.materiales) },
    { titulo: 'Pedidos (con OC)', valor: `${numeros.pedidos} de ${numeros.seCompran}` },
    { titulo: 'Pagados', valor: String(numeros.pagados) },
    { titulo: 'Recibidos en almacén', valor: String(numeros.recibidos) },
    { titulo: 'Faltan por pedir', valor: String(numeros.faltan), alerta: numeros.faltan > 0 },
    { titulo: 'Pagado incompleto', valor: String(numeros.pagadoIncompleto), alerta: numeros.pagadoIncompleto > 0 },
  ] : [];
  // La hora del servidor + lo que ha corrido aquí: el reloj del navegador puede estar mal
  const seg = e ? segundosTrabajados(e, Date.parse(datos.ahora)) + mas : 0;

  return (
    <div className="space-y-4">
      {e && est && (
        <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${ESTATUS_BOM[est].css}`}>{ESTATUS_BOM[est].txt}</span>
            {e.revision && <span className="rounded-lg border border-white/15 bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] font-bold text-white/75">{etiquetaRev(e.revision.numero)}{e.revision.estado === 'borrador' ? ' · borrador' : ''}</span>}
            {e.revision?.desdePlano && <span className="rounded-lg border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[11px] font-bold text-violet-300">Generada desde plano</span>}
          </div>
          {e.fecha_inicio && (
            <p className="text-xs text-white/60">
              Inició: <b className="text-white/85">{fechaHoraMx(e.fecha_inicio)}</b>
              {est === 'completado'
                ? <>{e.fecha_termino && <> · Terminó: <b className="text-white/85">{fechaHoraMx(e.fecha_termino)}</b></>} · Tardó: <b className="text-emerald-400">{duracionLegible(seg)}</b></>
                : <> · Lleva: <b className="tabular-nums text-white/85">{duracionLegible(seg)}</b></>}
            </p>
          )}
        </div>
      )}

      {e && e.causas.length > 0 && (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          <p className="flex items-center gap-1.5 font-bold"><AlertTriangle className="h-4 w-4" /> Estatus de explosión</p>
          <ul className="mt-1 list-inside list-disc space-y-0.5">{e.causas.map(c => <li key={c}>{c}</li>)}</ul>
        </div>
      )}

      {tarjetas.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {tarjetas.map(t => (
            <div key={t.titulo} className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase text-white/40">{t.titulo}</p>
              <p className={`text-lg font-bold tabular-nums ${t.alerta ? 'text-amber-300' : 'text-white'}`}>{t.valor}</p>
            </div>
          ))}
        </div>
      )}

      {e?.revision ? (
        <Link href={madera ? `/madera/bom/${e.id}` : `/admin/bom/${e.id}`} className={boton}><Bomb className="h-4 w-4" /> Abrir hoja de explosión</Link>
      ) : (
        <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-5 text-center">
          <p className="text-sm text-white/60">Este pedido todavía no tiene explosión.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link href={madera ? (e ? `/madera/bom/${e.id}` : '/madera/bom') : `/admin/bom?proyecto=${proyectoId}`} className={boton}><FileSpreadsheet className="h-4 w-4" /> Subir Excel</Link>
            {!madera && datos.progreso < 100 && !datos.cancelado && (
              <Link href={`/admin/bom?desde_plano=${proyectoId}`} className={boton}><Bomb className="h-4 w-4" /> Crear desde plano</Link>
            )}
          </div>
        </div>
      )}
      {error && <p className="text-[11px] text-amber-300" role="status">No se pudo actualizar (reintentando…).</p>}
    </div>
  );
}
