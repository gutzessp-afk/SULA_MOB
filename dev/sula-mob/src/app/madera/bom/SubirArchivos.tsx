'use client';

/**
 * SubirArchivos.tsx — "Subir archivo sin pedido" (ventana de /madera/bom)
 * ────────────────────────────────────────────────────────────────────────
 * Lo que era la página /madera/subir, sin elegir pedido: el Excel y la OC se mandan SIN explosion_id y
 * la API toma el pedido del archivo (PEDIDO del encabezado o REFERENCIA de la OC). Si el pedido no está
 * dado de alta, queda como "SIN ALTA" y se liga solo al darlo de alta; una OC sin Excel queda en espera
 * y se aplica sola al subirlo (src/lib/explosion-pedido.ts). Para un pedido que ya existe, también se
 * puede soltar el archivo en su hoja (/madera/bom/[id]).
 *   · Excel (.xlsx) → POST /api/bom/revisiones/importar (siguiente REV-xx)
 *   · PDF  (.pdf)   → POST /api/bom/revisiones/compras (orden de compra)
 *
 * RUTA: src/app/madera/bom/SubirArchivos.tsx
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { etiquetaRev, fechaMx } from '@/lib/explosion-revisiones';

interface OcEspera { id: string; folio: string; pedido_numero: string | null; proveedor: string | null; total: number | null }

/** ok = verde, aviso = ámbar (se guardó pero hay que saber algo), error = rojo */
interface Resultado { tipo: 'ok' | 'aviso' | 'error'; texto: string }

const COLOR_RESULTADO = {
  ok: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  aviso: 'border-amber-400/30 bg-amber-500/10 text-amber-200',
  error: 'border-red-400/25 bg-red-500/10 text-red-200',
};

type Tipo = 'excel' | 'pdf';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const dinero = (n: number) => n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** fetch que nunca truena: devuelve el status y el JSON (o el error de conexión) */
async function enviar(url: string, init: RequestInit): Promise<{ status: number; datos: Record<string, unknown> }> {
  try {
    const res = await fetch(url, init);
    return { status: res.status, datos: await res.json().catch(() => ({})) };
  } catch {
    return { status: 0, datos: { error: 'No hay conexión con el servidor.' } };
  }
}

/** Qué tipos de archivo trae lo que se está arrastrando (por MIME; el nombre no se ve hasta soltar) */
function tiposArrastrados(e: React.DragEvent): Set<Tipo> {
  const tipos = new Set<Tipo>();
  for (const item of Array.from(e.dataTransfer.items)) {
    if (item.kind !== 'file') continue;
    if (item.type === 'application/pdf') tipos.add('pdf');
    else if (item.type === MIME_XLSX || item.type.includes('spreadsheet') || item.type.includes('excel')) tipos.add('excel');
  }
  return tipos;
}

export function SubirArchivos({ onCerrar, onSubido }: { onCerrar: () => void; /** Se guardó algo: recargar la lista */ onSubido: () => void }) {
  // Arrastre sobre la ventana: null = no se arrastra; el set dice qué tipos trae
  const [arrastre, setArrastre] = useState<Set<Tipo> | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  // Hoja del último archivo subido
  const [hojaId, setHojaId] = useState('');
  const [enEspera, setEnEspera] = useState<OcEspera[]>([]);
  const [errorEspera, setErrorEspera] = useState('');
  const [verEspera, setVerEspera] = useState(false);
  const inputExcel = useRef<HTMLInputElement>(null);
  const inputPdf = useRef<HTMLInputElement>(null);
  const profundidad = useRef(0);

  const cargar = useCallback(async () => {
    const r = await enviar('/api/bom/revisiones/compras?en_espera=1', { cache: 'no-store' });
    if (r.status === 200) { setEnEspera((r.datos.ordenes as OcEspera[]) ?? []); setErrorEspera(''); }
    else setErrorEspera('No se pudieron leer las órdenes de compra en espera.');
  }, []);

  useEffect(() => {
    const primera = setTimeout(() => void cargar(), 0);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    document.addEventListener('keydown', esc);
    return () => { clearTimeout(primera); document.removeEventListener('keydown', esc); };
  }, [cargar, onCerrar]);

  /** Excel → nueva revisión. El pedido sale del encabezado del Excel */
  const subirExcel = async (archivo: File): Promise<{ resultados: Resultado[]; explosionId?: string }> => {
    const form = new FormData();
    form.append('archivo', archivo);
    form.append('modo', 'siguiente');
    const r = await enviar('/api/bom/revisiones/importar', { method: 'POST', body: form });
    if (r.status !== 200) return { resultados: [{ tipo: 'error', texto: `${archivo.name}: ${String(r.datos.error ?? 'no se pudo importar el Excel.')}` }] };
    const rev = r.datos.revision as { numero: number } | undefined;
    const numero = String(r.datos.pedido ?? '');
    const avisos = (r.datos.avisos as string[] | undefined) ?? [];
    const aplicadas = Number(r.datos.oc_aplicadas ?? 0);
    const salida: Resultado[] = [{
      tipo: 'ok',
      texto: `Pedido ${numero}${r.datos.sin_alta ? ' (sin alta)' : ''}: se importaron ${String(r.datos.lineas ?? 0)} materiales como ${rev ? etiquetaRev(rev.numero) : 'nueva revisión'}.${aplicadas ? ` Se aplicaron ${aplicadas} orden(es) de compra que estaban en espera.` : ''}`,
    }];
    for (const a of avisos) salida.push({ tipo: 'aviso', texto: a });
    return { resultados: salida, explosionId: r.datos.explosion_id as string | undefined };
  };

  /** PDF → orden de compra. El pedido sale de la REFERENCIA; sin Excel queda en espera */
  const subirPdf = async (archivo: File): Promise<{ resultados: Resultado[]; explosionId?: string }> => {
    const form = new FormData();
    form.append('archivo', archivo);
    const r = await enviar('/api/bom/revisiones/compras', { method: 'POST', body: form });
    if (r.status !== 200) return { resultados: [{ tipo: 'error', texto: String(r.datos.error ?? `${archivo.name}: no se pudo leer.`) }] };
    const avisos = ((r.datos.avisos as string[] | undefined) ?? []).map(a => ({ tipo: 'aviso' as const, texto: a }));
    if (r.datos.tipo === 'oc_espera') {
      const numero = String(r.datos.pedido ?? '');
      const texto = r.datos.ya_estaba
        ? `La OC ${String(r.datos.folio)} ya estaba en espera del Excel del pedido ${numero}.`
        : `OC ${String(r.datos.folio)} guardada en espera: se aplica sola cuando subas el Excel del pedido ${numero}.`;
      return { resultados: [{ tipo: 'aviso', texto }, ...avisos] };
    }
    const o = r.datos.orden as { folio: string; proveedor: string | null; referencia: string | null; partidas: unknown[]; total: number | null; monto_pagado: number | null };
    const fuera = (r.datos.no_encontradas as { clave: string; descripcion: string }[] | undefined) ?? [];
    const pedidosOc = o.partidas.length - fuera.length;
    const total = Number(o.total) || 0;
    const porPagar = Math.max(0, total - (Number(o.monto_pagado) || 0));
    // Proveedor y fecha de la OC (la que quedó en FECHA de compras)
    const datosOc = [o.proveedor, fechaMx(typeof r.datos.fecha === 'string' ? r.datos.fecha : null)].filter(Boolean).join(', ');
    const salida: Resultado[] = [{
      tipo: 'ok',
      texto: `OC ${o.folio}${datosOc ? ` (${datosOc})` : ''}: ${pedidosOc} material${pedidosOc === 1 ? ' quedó' : 'es quedaron'} con OC y fecha${fuera.length ? ` · ${fuera.length} clave${fuera.length === 1 ? ' no está' : 's no están'} en la explosión (${fuera.map(p => p.clave).join(', ')})` : ''}${total ? ` · total $${dinero(total)} · ${porPagar ? `por pagar $${dinero(porPagar)}` : 'pagada'}` : ''}.`,
    }];
    if (r.datos.sin_fecha) salida.push({ tipo: 'aviso', texto: `La OC ${o.folio} no trae fecha: se puso la de hoy.` });
    // Claves de la OC que no están en la explosión: aviso, no error
    for (const p of fuera) salida.push({ tipo: 'aviso', texto: `La OC ${o.folio} trae ${p.clave} (${p.descripcion.slice(0, 60)}), que no está en la explosión.` });
    return { resultados: [...salida, ...avisos], explosionId: r.datos.explosion_id as string | undefined };
  };

  const subir = async (lista: File[]) => {
    if (!lista.length || subiendo) return;
    const excels = lista.filter(f => /\.xlsx$/i.test(f.name));
    const pdfs = lista.filter(f => /\.pdf$/i.test(f.name));
    const otros = lista.filter(f => !excels.includes(f) && !pdfs.includes(f));
    setSubiendo(true);
    setResultados([]);
    setHojaId('');
    const salida: Resultado[] = otros.map(f => ({ tipo: 'error' as const, texto: `${f.name}: solo se aceptan Excel (.xlsx) o PDF.` }));
    let ultimoPedido: string | undefined;
    try {
      // Primero la explosión (las OC necesitan los materiales) y después las órdenes de compra
      for (const f of excels) { const r = await subirExcel(f); salida.push(...r.resultados); ultimoPedido = r.explosionId ?? ultimoPedido; }
      for (const f of pdfs) { const r = await subirPdf(f); salida.push(...r.resultados); ultimoPedido = r.explosionId ?? ultimoPedido; }
    } finally {
      await cargar();
      setHojaId(ultimoPedido ?? '');
      onSubido();
      setResultados(salida);
      setSubiendo(false);
    }
  };

  /* ── Arrastre: se puede soltar en cualquier parte de la ventana ── */
  const arrastreHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      profundidad.current++;
      setArrastre(tiposArrastrados(e));
    },
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); },
    onDragLeave: () => { profundidad.current = Math.max(0, profundidad.current - 1); if (!profundidad.current) setArrastre(null); },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      profundidad.current = 0;
      setArrastre(null);
      void subir(Array.from(e.dataTransfer.files));
    },
  };

  /** Una mitad de la franja de archivos */
  const mitad = (tipo: Tipo) => {
    const excel = tipo === 'excel';
    const resaltada = !!arrastre && (arrastre.size === 0 || arrastre.has(tipo));
    return (
      <button type="button" onClick={() => (excel ? inputExcel : inputPdf).current?.click()} disabled={subiendo}
        className={`flex items-center gap-3 px-4 rounded-2xl border-2 border-dashed text-left transition-all duration-200 disabled:opacity-60 ${arrastre ? 'min-h-[140px]' : 'min-h-[80px]'} ${resaltada
          ? (excel ? 'border-emerald-400 bg-emerald-500/15' : 'border-red-400 bg-red-500/15')
          : 'border-amber-200/25 bg-black/20 hover:border-amber-300/50'}`}>
        <span className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center font-mono text-[12px] font-bold border ${excel ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-300' : 'bg-red-500/10 border-red-400/25 text-red-300'}`}>
          {subiendo ? <Loader2 className="w-5 h-5 animate-spin" /> : excel ? 'XLS' : 'PDF'}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-white">{excel ? 'Excel → explosión' : 'PDF → orden de compra'}</span>
          <span className="block text-xs text-white/50">{subiendo ? 'Subiendo…' : 'Arrastra aquí o da clic'}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-labelledby="subir-titulo" {...arrastreHandlers}>
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[20px] sm:rounded-[26px] border border-white/20 bg-[#0d111a] shadow-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="subir-titulo" className="text-lg font-bold text-white">Subir archivo sin pedido</h2>
            <p className="text-xs text-white/55 mt-0.5">El pedido se toma del Excel o de la OC, aunque todavía no esté dado de alta.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/10"><X className="w-5 h-5" /></button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {mitad('excel')}
          {mitad('pdf')}
        </div>
        <input ref={inputExcel} type="file" multiple accept={`.xlsx,${MIME_XLSX}`} className="hidden"
          onChange={e => { const l = Array.from(e.target.files ?? []); e.target.value = ''; void subir(l); }} />
        <input ref={inputPdf} type="file" multiple accept=".pdf,application/pdf" className="hidden"
          onChange={e => { const l = Array.from(e.target.files ?? []); e.target.value = ''; void subir(l); }} />

        {resultados.length > 0 && (
          <ul className="space-y-1.5" aria-live="polite">
            {resultados.map((r, i) => (
              <li key={i} className={`flex items-start gap-2 px-3 py-2 rounded-xl text-sm border ${COLOR_RESULTADO[r.tipo]}`}>
                {r.tipo === 'ok' ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />}
                <span>{r.texto}</span>
              </li>
            ))}
          </ul>
        )}
        {hojaId && (
          <Link href={`/madera/bom/${hojaId}`} className="inline-flex items-center px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold">Abrir su hoja de explosión →</Link>
        )}
        {errorEspera && <p className="flex items-center gap-2 text-sm text-red-300"><AlertCircle className="w-4 h-4" /> {errorEspera}</p>}
        {enEspera.length > 0 && (
          <div className="text-[11px]">
            <button type="button" onClick={() => setVerEspera(v => !v)} aria-expanded={verEspera} className="text-amber-300/90 hover:text-amber-200 underline-offset-2 hover:underline">
              {enEspera.length} orden(es) de compra en espera del Excel
            </button>
            {verEspera && (
              <ul className="mt-1.5 space-y-1 rounded-lg border border-white/10 bg-black/20 px-2.5 py-2">
                {enEspera.map(o => (
                  <li key={o.id} className="flex items-center gap-2 text-white/65">
                    <span className="font-mono text-white/85">OC {o.folio}</span>
                    <span>· pedido {o.pedido_numero ?? '—'}</span>
                    <span className="ml-auto tabular-nums">{o.total != null ? `$${dinero(Number(o.total))}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
