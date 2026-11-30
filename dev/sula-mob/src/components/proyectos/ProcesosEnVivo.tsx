'use client';

/**
 * ProcesosEnVivo.tsx
 * ──────────────────
 * Pestaña "Procesos en vivo" del 👁: en qué proceso va el pedido, la línea de áreas en orden de producción,
 * una tarjeta por área y el resumen de tiempos. Los relojes suben cada segundo a partir de lo que calculó el
 * servidor (src/lib/procesos-pedido.ts); no escribe nada.
 *
 * RUTA: src/components/proyectos/ProcesosEnVivo.tsx
 */

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Circle, Loader2, PauseCircle, PlayCircle } from 'lucide-react';
import { duracionLegible, formatTiempo } from '@/lib/bom-tiempo';
import { fechaLegible, ZONA_HORARIA } from '@/lib/entregas';
import type { EstadoProceso, ProcesoArea } from '@/lib/procesos-pedido';
import { useTranscurrido, type EstadoProcesos } from './useProcesos';

const ESTADO: Record<EstadoProceso, { texto: string; paso: string; icono: typeof Circle }> = {
  sin_iniciar: { texto: 'Sin iniciar', paso: 'border-white/15 bg-white/[0.04] text-white/45', icono: Circle },
  en_curso: { texto: 'En curso', paso: 'border-blue-400/40 bg-blue-500/15 text-blue-300', icono: PlayCircle },
  en_pausa: { texto: 'En pausa', paso: 'border-amber-400/40 bg-amber-500/15 text-amber-300', icono: PauseCircle },
  terminada: { texto: 'Terminada', paso: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300', icono: CheckCircle2 },
};

const diaDe = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: ZONA_HORARIA });
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { timeZone: ZONA_HORARIA, hour: '2-digit', minute: '2-digit', hour12: false });
/** "10:42" si es de hoy; si no, "25 nov 10:42" */
function cuando(iso: string): string {
  if (diaDe(iso) === diaDe(new Date().toISOString())) return hora(iso);
  return `${new Date(iso).toLocaleDateString('es-MX', { timeZone: ZONA_HORARIA, day: 'numeric', month: 'short' })} ${hora(iso)}`;
}
/** Con segundos mientras es corto o está corriendo */
const reloj = (seg: number) => (seg < 86_400 ? formatTiempo(seg) : `${duracionLegible(seg)} ${String(Math.floor(seg) % 60).padStart(2, '0')}s`);

const Dato = ({ titulo, children }: { titulo: string; children: React.ReactNode }) => (
  <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
    <p className="text-[10px] font-bold uppercase text-white/40">{titulo}</p>
    <div className="mt-0.5 break-words text-[13px] font-semibold text-white">{children}</div>
  </div>
);

export function ProcesosEnVivo({ estado }: { estado: EstadoProcesos }) {
  const { datos, recibidoEn, error } = estado;
  const p = datos?.procesos;
  const enMarcha = !!p && ((!!p.inicio && !p.fin) || p.relojes > 0);
  const mas = useTranscurrido(recibidoEn, enMarcha);
  // null = la que está en curso (o, si no hay, en la que va); '' = ninguna abierta
  const [abierta, setAbierta] = useState<string | null>(null);
  const [ultima, setUltima] = useState('');

  if (!datos || !p) {
    return error
      ? <p role="alert" className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300">No se pudieron leer los procesos: {error} (reintentando…)</p>
      : <p className="flex items-center justify-center gap-2 py-10 text-sm text-white/50"><Loader2 className="h-5 w-5 animate-spin" /> Cargando procesos…</p>;
  }

  const actual = p.areas.find(a => a.nombre === p.vaEn);
  const enCurso = p.areas.filter(a => a.estado === 'en_curso');
  // Si el trabajo termina mientras se ve, su tarjeta se queda abierta (no salta a otra área)
  const conTrabajo = (actual?.estado === 'en_curso' ? actual : enCurso[0])?.id ?? '';
  if (conTrabajo && conTrabajo !== ultima) setUltima(conTrabajo);
  const abiertaId = abierta ?? (conTrabajo || ultima || actual?.id || '');
  const area = p.areas.find(a => a.id === abiertaId);
  const otras = enCurso.filter(a => a.nombre !== p.vaEn);
  const segVivo = (a: ProcesoArea) => (a.enCurso?.seg ?? 0) + (a.relojes ? mas : 0);
  const trabajado = (a: ProcesoArea) => a.trabajadoSeg + a.relojes * mas;
  const total = p.totalSeg + (p.inicio && !p.fin ? mas : 0);

  return (
    <div className="space-y-4">
      {/* Línea de estado */}
      <div className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-[13px] leading-relaxed text-white/75">
        {p.vaEn ? (
          <>Va en: <b className="text-white">{p.vaEn}</b>
            {actual?.enCurso && actual.relojes > 0 && <span className="text-blue-300"> (en curso desde {cuando(actual.enCurso.inicio)} · <span className="font-mono tabular-nums">{reloj(segVivo(actual))}</span>)</span>}
            {actual?.pausa && <span className="text-amber-300"> (en pausa: {actual.pausa})</span>}
          </>
        ) : p.areas.length || p.sinPasar.length ? <>Todas sus áreas están terminadas</> : <>Este pedido todavía no tiene áreas asignadas</>}
        {' · '}Avance general <b className="text-white">{datos.progreso} %</b>
        {p.inicio && <> · {p.fin ? 'Tardó' : 'Lleva'} <b className="text-white">{duracionLegible(total)}</b> {p.fin ? 'en total' : 'desde que inició'}</>}
        {!p.inicio && <> · Sin avances registrados</>}
        {datos.entrega && <> · Entrega <b className={datos.diasAtraso ? 'text-red-400' : 'text-white'}>{fechaLegible(datos.entrega)}{datos.diasAtraso ? ` (atrasado ${datos.diasAtraso} d)` : ''}</b></>}
        {datos.cancelado && <> · <b className="text-red-400">Dado de baja</b></>}
        {otras.length > 0 && <p className="mt-1 text-xs text-blue-300">También hay trabajo en: {otras.map(a => a.nombre).join(', ')}</p>}
      </div>

      {p.incidencias.some(i => i.abierto) && (
        <div className="rounded-xl border-2 border-red-500/50 bg-red-500/10 px-4 py-3 text-xs text-red-300" role="alert">
          <p className="flex items-center gap-1.5 font-bold"><AlertTriangle className="h-4 w-4" /> Incidencias abiertas del pedido</p>
          {p.incidencias.filter(i => i.abierto).map(i => <p key={i.id} className="mt-1">{cuando(i.hora)} · {i.motivo}</p>)}
        </div>
      )}

      {/* Línea de procesos */}
      {p.areas.length > 0 && (
        <ol className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:gap-y-2" aria-label="Procesos del pedido">
          {p.areas.map((a, i) => {
            const e = ESTADO[a.estado];
            const seg = a.estado === 'en_curso' ? segVivo(a) : trabajado(a);
            return (
              <li key={a.id} className="flex min-w-0 items-center">
                {i > 0 && <span aria-hidden className="mx-1 hidden h-0.5 w-3 rounded bg-slate-500 sm:block" />}
                <button
                  type="button"
                  aria-expanded={a.id === abiertaId}
                  onClick={() => setAbierta(a.id === abiertaId ? '' : a.id)}
                  className={`flex w-full min-h-[44px] items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition-all sm:w-auto ${e.paso} ${a.alerta ? 'border-2 !border-red-500' : ''} ${a.id === abiertaId ? 'ring-2 ring-slate-400/70' : ''}`}
                >
                  <e.icono className={`h-4 w-4 shrink-0 ${a.estado === 'en_curso' ? 'animate-pulse' : ''}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-bold">{a.nombre}{a.alerta && <AlertTriangle aria-label="con retraso" className="ml-1 inline h-3.5 w-3.5 text-red-400" />}</span>
                    <span className="block font-mono text-[10px] tabular-nums opacity-80">
                      {a.estado === 'en_curso' ? `${reloj(seg)} · en curso` : seg > 0 ? `${duracionLegible(seg)}${a.aprox ? ' aprox.' : ''}` : '—'}
                    </span>
                  </span>
                  <span className="sr-only">{e.texto}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {p.sinPasar.length > 0 && <p className="text-[11px] text-white/40">Este pedido no pasa por: {p.sinPasar.join(', ')}.</p>}

      {area && <TarjetaArea a={area} trabajado={trabajado(area)} pausa={area.pausaSeg} />}

      {/* Resumen de tiempos */}
      <section>
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-white/60">Tiempos{p.aprox && <span className="ml-2 normal-case font-normal text-amber-300">con áreas aproximadas</span>}</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Dato titulo="Total del pedido">{p.inicio ? duracionLegible(total) : '—'}</Dato>
          <Dato titulo="Trabajado">{p.trabajadoSeg || p.relojes ? `${duracionLegible(p.trabajadoSeg + p.relojes * mas)}${p.aprox ? ' aprox.' : ''}` : '—'}</Dato>
          <Dato titulo="Detenido">
            {p.inicio ? duracionLegible(p.detenidoSeg + (!p.fin && p.relojes === 0 ? mas : 0)) : '—'}
            {p.inicio && <span className="block text-[10px] font-normal text-white/40">sin ningún reloj corriendo</span>}
          </Dato>
          <Dato titulo="Área más lenta">{p.masLenta ? <>{p.masLenta.nombre} <span className="text-white/50">· {duracionLegible(p.masLenta.seg)} ({p.masLenta.pct} %)</span></> : '—'}</Dato>
        </div>
      </section>

      <p className="text-[11px] text-white/40" role="status">
        {error ? <span className="text-amber-300">No se pudo actualizar (reintentando…). Datos de las {hora(new Date(recibidoEn).toISOString())}.</span> : <>Actualizado {hora(new Date(recibidoEn).toISOString())} · cada 10 s</>}
      </p>
    </div>
  );
}

function TarjetaArea({ a, trabajado, pausa }: { a: ProcesoArea; trabajado: number; pausa: number }) {
  const e = ESTADO[a.estado];
  // Las piezas del área; el % del área (promedio por partida) es el que sale en el Dashboard
  const pct = a.estado === 'terminada' ? 100 : a.totales > 0 ? Math.min(99, Math.round((a.hechas / a.totales) * 100)) : a.pct;
  return (
    <section className={`space-y-3 rounded-2xl border bg-white/[0.03] p-4 ${a.alerta ? 'border-2 border-red-500' : 'border-white/10'}`} aria-label={a.nombre}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-white">{a.nombre}</h3>
        <span className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold uppercase ${e.paso}`}>{e.texto}{a.pausa ? ` · ${a.pausa}` : ''}</span>
      </div>
      <div>
        <p className="mb-1 text-xs text-white/60">{a.totales > 0 ? <>Piezas: <b className="text-white">{a.hechas} de {a.totales} · {pct} %</b>{a.pct !== pct && <> · Avance del área (promedio por partida): <b className="text-white/85">{a.pct} %</b></>}</> : <>Avance del área: <b className="text-white">{a.pct} %</b></>}</p>
        <div className="h-2 overflow-hidden rounded-full border border-white/10 bg-black/40">
          <div className={`h-full transition-all duration-500 ${pct >= 100 ? 'bg-emerald-400' : a.estado === 'en_curso' ? 'bg-blue-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Dato titulo="Tiempo trabajado"><span className="font-mono tabular-nums">{a.relojes ? reloj(trabajado) : trabajado ? duracionLegible(trabajado) : '—'}</span>{a.aprox && <span className="text-amber-300"> aprox.</span>}</Dato>
        <Dato titulo="En pausa">{pausa ? duracionLegible(pausa) : '—'}</Dato>
        <Dato titulo="Inició">{a.inicio ? cuando(a.inicio) : '—'}</Dato>
        <Dato titulo="Terminó">{a.termino ? cuando(a.termino) : '—'}</Dato>
      </div>
      <p className="text-xs text-white/60">
        Operador(es): <b className="text-white/85">{a.operadores.join(', ') || '—'}</b>
        {a.trabajandoAhora.length > 0 && <span className="text-blue-300"> · Ahora: {a.trabajandoAhora.join(', ')}{a.relojes > 1 ? ` (${a.relojes} relojes)` : ''}</span>}
      </p>
      {a.aprox && <p className="text-[11px] text-amber-300">Esta área no tiene cronómetros: el tiempo va del primer al último avance.</p>}
      {a.avisos.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-[10px] font-bold uppercase text-white/40">Retrasos</h4>
          {a.avisos.map(v => (
            <p key={v.id} className={`flex items-start gap-1.5 text-xs ${v.abierto ? 'font-semibold text-red-300' : 'text-white/45'}`}>
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" /> {cuando(v.hora)} · {v.motivo}{v.abierto ? '' : ' (ya avanzó)'}
            </p>
          ))}
        </div>
      )}
      <div>
        <h4 className="mb-1 text-[10px] font-bold uppercase text-white/40">Últimos movimientos</h4>
        {a.movimientos.length === 0 ? <p className="text-xs text-white/40">Sin movimientos.</p> : (
          <ul className="space-y-1">
            {a.movimientos.map((m, i) => <li key={`${m.hora}-${i}`} className="text-xs text-white/70"><span className="font-mono text-white/45">{cuando(m.hora)}</span> · {m.texto}</li>)}
          </ul>
        )}
      </div>
    </section>
  );
}
