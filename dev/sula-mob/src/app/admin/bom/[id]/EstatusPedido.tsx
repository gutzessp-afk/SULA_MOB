'use client';

/**
 * EstatusPedido.tsx
 * ─────────────────
 * Estatus de Explosión (/admin/bom/[id]): el admin marca por qué no se puede explosionar (causas
 * del catálogo u "Otro motivo" escrito a mano), agrega una descripción y, cuando cada causa queda
 * resuelta, la palomea. Sin causas pendientes se puede iniciar.
 * Lista de un renglón por causa: activas sin resolver arriba (rojo), sin marcar en gris, resueltas
 * tachadas en verde. Las causas del catálogo anterior se ven como "otros motivos" con su texto.
 * Desplegable: cerrada es una barra con el indicador, chips de las causas activas y los botones de
 * reporte. Empieza abierta si hay causas sin resolver; lo que elija el usuario se recuerda por explosión.
 *
 * Las casillas se guardan al momento; los textos 700 ms después de dejar de escribir.
 * Guarda con PATCH /api/bom { accion: 'guardar_estatus' }. "Reporte de problemas" descarga el reporte
 * (PDF imprimible o Excel) de /api/bom/exportar?tipo=estatus.
 *
 * RUTA: src/app/admin/bom/[id]/EstatusPedido.tsx
 */

import { useId, useRef, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, ChevronRight, FileSpreadsheet, FileText, Loader2, Plus, X } from 'lucide-react';
import { esDelCatalogo, MOTIVOS_PREDEFINIDOS, type MotivoBloqueo } from '@/lib/bom-motivos';

type MotivoLocal = Pick<MotivoBloqueo, 'id' | 'texto' | 'detalle' | 'resuelto'> & Partial<MotivoBloqueo>;

const TARJETA = 'rounded-[20px] sm:rounded-[26px] border border-white/20 bg-white/[0.05] shadow-[0_32px_90px_-28px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-[1.7]';

/** id para un motivo escrito a mano (único dentro del pedido) */
const idOtroMotivo = () => `otro-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  return `${d.getDate()} ${meses[d.getMonth()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function EstatusPedido({
  motivos: motivosIniciales, notas: notasIniciales, editable, reportes = true, explosionId, onGuardar,
}: {
  explosionId: string;
  motivos: MotivoBloqueo[];
  notas: string;
  /** false = solo lectura (explosión ya iniciada o terminada) */
  editable: boolean;
  /** Botones del reporte de problemas (la API solo se lo da al admin) */
  reportes?: boolean;
  onGuardar: (motivos: MotivoLocal[], notas: string) => Promise<boolean>;
}) {
  const [motivos, setMotivos] = useState<MotivoLocal[]>(motivosIniciales);
  const [notas, setNotas] = useState(notasIniciales);
  const [otro, setOtro] = useState('');
  const [guardando, setGuardando] = useState(false);
  // Abierta/cerrada: lo que eligió el usuario para esta explosión; si no, abierta solo con causas sin resolver
  const claveAbierta = `bom-estatus-abierto-${explosionId}`;
  const [abierta, setAbiertaState] = useState(() => {
    try {
      const v = localStorage.getItem(claveAbierta);
      if (v === '1' || v === '0') return v === '1';
    } catch { /* sin almacenamiento */ }
    return motivosIniciales.some(m => !m.resuelto);
  });
  const setAbierta = (v: boolean) => {
    setAbiertaState(v);
    try { localStorage.setItem(claveAbierta, v ? '1' : '0'); } catch { /* sin almacenamiento: no pasa nada */ }
  };
  const idContenido = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ultimo = useRef({ motivos: motivosIniciales as MotivoLocal[], notas: notasIniciales });

  const guardar = async () => {
    clearTimeout(timer.current);
    setGuardando(true);
    try {
      await onGuardar(ultimo.current.motivos, ultimo.current.notas);
    } finally {
      setGuardando(false);
    }
  };

  /** Aplica el cambio y lo guarda: al momento (casillas) o con espera (textos) */
  const cambiar = (nuevos: MotivoLocal[], nuevasNotas: string, inmediato: boolean) => {
    setMotivos(nuevos);
    setNotas(nuevasNotas);
    ultimo.current = { motivos: nuevos, notas: nuevasNotas };
    clearTimeout(timer.current);
    if (inmediato) void guardar();
    else timer.current = setTimeout(() => void guardar(), 700);
  };

  const urlReporte = (formato: 'pdf' | 'xlsx') => `/api/bom/exportar?id=${encodeURIComponent(explosionId)}&formato=${formato}&tipo=estatus`;

  /** Guarda lo que se esté escribiendo y luego abre/descarga el reporte, para que salga completo */
  const descargarReporte = async (formato: 'pdf' | 'xlsx') => {
    // La pestaña se abre en el clic (si se abre después del guardado, el navegador la bloquea)
    const pestana = formato === 'pdf' ? window.open('', '_blank') : null;
    await guardar();
    if (pestana) pestana.location.assign(urlReporte(formato));
    else window.location.assign(urlReporte(formato));
  };

  const marcar = (id: string, texto: string) => cambiar([...motivos, { id, texto, detalle: '', resuelto: false }], notas, true);
  const quitar = (id: string) => cambiar(motivos.filter(m => m.id !== id), notas, true);

  const agregarOtro = () => {
    const texto = otro.trim();
    if (!texto) return;
    setOtro('');
    cambiar([...motivos, { id: idOtroMotivo(), texto, detalle: '', resuelto: false }], notas, true);
  };

  // Quién/cuándo lo pone el servidor: se toma de lo último guardado (props) para cada motivo
  const guardados = new Map(motivosIniciales.map(m => [m.id, m]));
  const meta = (m: MotivoLocal) => ({ ...m, ...(guardados.get(m.id) && { reportado_en: guardados.get(m.id)!.reportado_en, reportado_por: guardados.get(m.id)!.reportado_por, resuelto_en: guardados.get(m.id)!.resuelto_en }) });

  /*
   * Renglones: las causas del catálogo (marcadas o no) + los "otros motivos" (escritos a mano o del
   * catálogo anterior). Orden: activas sin resolver → sin marcar → resueltas. En solo lectura, solo las marcadas.
   */
  const porId = new Map(motivos.map(m => [m.id, m]));
  const todas = [
    ...MOTIVOS_PREDEFINIDOS.map(c => ({ id: c.id as string, texto: c.texto as string, otro: false, motivo: porId.get(c.id) ?? null })),
    ...motivos.filter(m => !esDelCatalogo(m.id)).map(m => ({ id: m.id, texto: m.texto, otro: true, motivo: m })),
  ].filter(f => editable || f.motivo);
  const rango = (f: (typeof todas)[number]) => (f.motivo ? (f.motivo.resuelto ? 2 : 0) : 1);
  const filas = [...todas].sort((a, b) => rango(a) - rango(b));

  const pendientes = motivos.filter(m => !m.resuelto).length;
  const estado = pendientes > 0
    ? { css: 'bg-red-500/15 text-red-300 border-red-400/30', icono: <AlertTriangle className="w-4 h-4" />, txt: `${pendientes} causa${pendientes === 1 ? '' : 's'} sin resolver` }
    : { css: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30', icono: <CheckCircle2 className="w-4 h-4" />, txt: motivos.length ? 'Causas resueltas — LISTO para explosionar' : 'Sin bloqueos — LISTO para explosionar' };

  return (
    <div className={`${TARJETA} p-4 sm:p-5`}>
      {/* ── Barra (siempre visible): abrir/cerrar · indicador · chips de causas activas · reporte ── */}
      <div className="flex items-center gap-x-3 gap-y-2 flex-wrap">
        <button type="button" onClick={() => setAbierta(!abierta)} aria-expanded={abierta} aria-controls={idContenido}
          className="group flex-1 min-w-[220px] flex items-center gap-2 flex-wrap text-left rounded-lg -m-1 p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60">
          <ChevronRight className={`w-4 h-4 text-white/60 shrink-0 transition-transform duration-300 ${abierta ? 'rotate-90' : ''}`} />
          <span className="text-base font-bold text-white">Estatus de Explosión</span>
          {!abierta && motivos.filter(m => !m.resuelto).map(m => (
            <span key={m.id} className="px-2 py-0.5 rounded-full border border-red-400/30 bg-red-500/10 text-[11px] font-semibold text-red-200">{m.texto}</span>
          ))}
        </button>
        <div className="flex items-center gap-2 flex-wrap">
          {guardando && <Loader2 className="w-4 h-4 text-blue-400 animate-spin" aria-label="Guardando" />}
          <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold ${estado.css}`}>{estado.icono}{estado.txt}</span>
          {reportes && (<>
          <span className="text-xs text-white/45">Reporte de problemas:</span>
          <a
            href={urlReporte('pdf')}
            target="_blank"
            rel="noopener"
            onClick={e => { e.preventDefault(); void descargarReporte('pdf'); }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-red-600/70 hover:bg-red-500 text-white text-xs font-semibold"
          >
            <FileText className="w-3.5 h-3.5" /> PDF
          </a>
          <a
            href={urlReporte('xlsx')}
            onClick={e => { e.preventDefault(); void descargarReporte('xlsx'); }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-600/80 hover:bg-emerald-500 text-white text-xs font-semibold"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
          </a>
          </>)}
        </div>
      </div>

      {/* ── Contenido desplegable (animación suave con grid-rows) ── */}
      <div id={idContenido} inert={!abierta} className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${abierta ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
      <div className="overflow-hidden">
      <div className="space-y-5 pt-4">
      <p className="text-xs text-white/50">
        {editable ? '¿Por qué no se puede explosionar todavía? Marca las causas y palomea cada una cuando quede resuelta.' : 'Causas que se reportaron antes de la explosión.'}
      </p>

      {/* ── Reporte de bloqueo ── */}
      {pendientes > 0 && (
        <div className="rounded-xl border border-red-400/30 bg-red-500/[0.07] p-4" role="alert">
          <p className="text-sm font-bold text-red-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" /> Este pedido no puede explosionarse por las siguientes causas:
          </p>
          <ol className="mt-2 space-y-2 list-decimal list-inside">
            {motivos.filter(m => !m.resuelto).map(meta).map(m => (
              <li key={m.id} className="text-sm text-white/85">
                <span className="font-semibold">{m.texto}</span>
                {m.detalle && <span className="text-white/65"> — {m.detalle}</span>}
                <span className="block pl-5 text-[11px] text-white/45">
                  {m.reportado_en ? `Reportado el ${fechaCorta(m.reportado_en)}` : 'Reportado ahora'}
                  {m.reportado_por ? ` por ${m.reportado_por}` : ''}
                </span>
              </li>
            ))}
          </ol>
          {notas.trim() && <p className="mt-3 text-xs text-white/65 whitespace-pre-wrap"><span className="font-bold text-white/50">Descripción: </span>{notas}</p>}
        </div>
      )}

      {/* ── Lista de causas: un renglón por causa ── */}
      {filas.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-white/40">
            {editable ? 'No puedo explosionar porque… (marca la causa; cuando quede resuelta, palomea "Resuelta")' : 'Causas reportadas'}
          </p>
          <ul className="space-y-1.5">
            {filas.map(f => {
              const m = f.motivo ? meta(f.motivo) : null;
              const activa = !!m && !m.resuelto;
              const resuelta = !!m && m.resuelto;
              return (
                <li key={f.id} className={`flex items-start gap-3 px-3 py-2.5 rounded-xl border transition-all ${activa ? 'bg-red-500/[0.09] border-red-400/40' : resuelta ? 'bg-emerald-500/[0.05] border-emerald-400/20' : 'bg-white/[0.015] border-white/[0.07]'}`}>
                  {/* ¿Es causa? */}
                  <input
                    type="checkbox"
                    checked={!!m}
                    disabled={!editable}
                    onChange={() => (m ? quitar(f.id) : marcar(f.id, f.texto))}
                    aria-label={`Causa: ${f.texto}`}
                    className="mt-1 w-4 h-4 rounded accent-red-500 shrink-0 cursor-pointer disabled:cursor-default"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className={`text-sm ${activa ? 'font-bold text-red-100' : resuelta ? 'font-semibold text-emerald-200 line-through decoration-emerald-400/60' : 'text-white/45'}`}>
                      {f.texto}
                      {f.otro && <span className="ml-2 align-middle px-1.5 py-0.5 rounded-md bg-white/[0.07] text-[10px] font-bold text-white/50 no-underline">otro motivo</span>}
                    </p>
                    {m && (editable ? (
                      <input
                        type="text"
                        value={m.detalle}
                        onChange={e => cambiar(motivos.map(x => (x.id === m.id ? { ...x, detalle: e.target.value } : x)), notas, false)}
                        placeholder="Detalle (opcional)..."
                        maxLength={500}
                        className="w-full bg-transparent border-0 text-xs text-white/70 placeholder:text-white/25 focus:outline-none"
                      />
                    ) : m.detalle ? <p className="text-xs text-white/60">{m.detalle}</p> : null)}
                    {m && (
                      <p className="text-[10px] text-white/35">
                        {m.reportado_en ? <>Reportado {fechaCorta(m.reportado_en)}{m.reportado_por ? ` · ${m.reportado_por}` : ''}</> : 'Reportado ahora'}
                        {m.resuelto && m.resuelto_en && <> · Resuelta {fechaCorta(m.resuelto_en)}{m.resuelto_por ? ` · ${m.resuelto_por}` : ''}</>}
                      </p>
                    )}
                  </div>
                  {/* Resuelta (solo si ya es causa) */}
                  {m && (
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={m.resuelto}
                      aria-label={`Resuelta: ${f.texto}`}
                      onClick={() => cambiar(motivos.map(x => (x.id === m.id ? { ...x, resuelto: !x.resuelto } : x)), notas, true)}
                      disabled={!editable}
                      className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-all disabled:opacity-70 ${m.resuelto ? 'bg-emerald-500 border-emerald-400 text-white' : 'border-white/25 text-white/60 hover:border-white/45 hover:text-white'}`}
                    >
                      <Check className="w-3.5 h-3.5" /> Resuelta
                    </button>
                  )}
                  {editable && f.otro && (
                    <button type="button" onClick={() => quitar(f.id)} aria-label={`Quitar ${f.texto}`} className="text-white/30 hover:text-red-300 mt-1 shrink-0">
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* ── Otro motivo (al final de la lista) ── */}
      {editable && (
        <div className="flex gap-2">
          <input
            type="text"
            value={otro}
            onChange={e => setOtro(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); agregarOtro(); } }}
            placeholder="Otro motivo (escríbelo y da Enter)..."
            maxLength={200}
            className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/10 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-blue-500/50"
          />
          <button type="button" onClick={agregarOtro} disabled={!otro.trim()} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.12] text-white/80 text-sm font-semibold border border-white/10 disabled:opacity-40">
            <Plus className="w-4 h-4" /> Agregar
          </button>
        </div>
      )}

      {/* ── Descripción / reporte ── */}
      {(editable || notas) && (
        <div className="space-y-1.5">
          <label htmlFor="bom-notas" className="text-[11px] font-bold uppercase tracking-wide text-white/40">Descripción / reporte</label>
          {editable ? (
            <textarea
              id="bom-notas"
              value={notas}
              onChange={e => cambiar(motivos, e.target.value, false)}
              placeholder="Describe con tus palabras por qué no se puede explosionar o qué se necesita..."
              rows={3}
              maxLength={4000}
              className="w-full p-3 rounded-xl bg-white/[0.03] border border-white/10 text-sm text-white placeholder:text-white/25 focus:outline-none focus:border-blue-500/50 resize-y"
            />
          ) : (
            <p id="bom-notas" className="text-sm text-white/70 whitespace-pre-wrap">{notas}</p>
          )}
        </div>
      )}
      </div>
      </div>
      </div>
    </div>
  );
}
