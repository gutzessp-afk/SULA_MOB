'use client';

/**
 * ExplosionDesdePlano.tsx — asistente "Crear explosión desde plano" (solo admin)
 * ──────────────────────────────────────────────────────────────────────────────
 * 1 Pedido · 2 Planos por partida (despiece guardado o PDF) · 3 Cálculo (modo y merma) · 4 Vista previa.
 * Pedido sin explosión → REV-00; con REV-xx → la siguiente, con lo que cambia (agregado, cambió, quitado) antes de
 * crearla. Se puede abrir con un PDF arrastrado (`archivo`) o con un plano del Catálogo (`plano`): se reconoce si es
 * una orden de compra, se sugiere el pedido por la clave y se asigna a su partida.
 * La vista previa la calcula el servidor cada vez que se cambia algo (/api/bom/desde-plano/calcular); aquí solo
 * se guarda lo que eligió el admin. Nada se escribe hasta "Crear REV-xx (borrador)", que exige cero rojos.
 *
 * RUTA: src/components/bom/ExplosionDesdePlano.tsx
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Bomb, Check, ChevronDown, Loader2, Plus, Search, Trash2, Undo2, Upload, X } from 'lucide-react';
import { PortalPanel } from '@/components/PortalPanel';
import { useDebounce } from '@/hooks/useDebounce';
import { CLASIFICACIONES, colorClasificacion, etiquetaRev, UNIDADES } from '@/lib/explosion-revisiones';
import type { MaterialCatalogo } from '@/lib/explosion-desde-plano/claves';
import type { Cambio, Decision, Siguiente } from '@/lib/explosion-desde-plano/rev-siguiente';
import type { Solicitud, Sugerido } from '@/lib/explosion-desde-plano/servidor';
import type { Agregado, Edicion, Eleccion, RenglonVista, VistaPrevia } from '@/lib/explosion-desde-plano/vista-previa';

interface PedidoLista { id: string; codigo: string; nombre: string; actual: number | null; terminada: boolean }
interface Plano { clave: string; descripcion: string | null }
interface Partida { id: string; clave: string; descripcion: string; cantidad: number; clavePlano: string }
interface Pedido { id: string; codigo: string; nombre: string; partidas: Partida[]; ultima: { numero: number; borrador: boolean } | null }
type VistaSiguiente = Pick<Siguiente, 'cambios' | 'avisos' | 'resumen' | 'sinCambios'> & { numero: number; base: { id: string; numero: number; borrador: boolean } };
/** El plano con el que se abrió el asistente */
interface Origen { nombre: string; claves: string[]; sugeridos: Sugerido[]; archivo: File | null; despiece: string | null }
export interface PlanoCatalogoInicial { fileId: string; nombre: string; clave: string | null; conDespiece: boolean }
type Merma = 'lamina' | 'inox' | 'tubo' | 'madera';
type Medida = { largo?: string; ancho?: string; cantidad?: string };

const RUTA = '/api/bom/desde-plano';
const PASOS = ['Pedido', 'Planos', 'Cálculo', 'Vista previa'];
const MERMAS: { id: Merma; texto: string }[] = [{ id: 'lamina', texto: 'Lámina' }, { id: 'inox', texto: 'Inoxidable' }, { id: 'tubo', texto: 'Tubo' }, { id: 'madera', texto: 'Madera' }];
const COLOR = {
  verde: { punto: 'bg-emerald-400', borde: 'border-emerald-400/30', texto: 'text-emerald-300', nombre: 'Verde' },
  ambar: { punto: 'bg-amber-400', borde: 'border-amber-400/50', texto: 'text-amber-300', nombre: 'Ámbar' },
  rojo: { punto: 'bg-red-500', borde: 'border-red-500/60', texto: 'text-red-300', nombre: 'Rojo' },
} as const;
const MOTIVO: Record<RenglonVista['motivo'], string> = {
  alias: 'Clave aprendida', exacta: 'Descripción igual', parecida: 'Clave sugerida', ninguna: 'Sin clave', elegida: 'Elegida por ti', agregada: 'Agregado a mano',
};
const CAMPO = 'min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 text-sm text-white placeholder:text-white/35 focus:border-violet-400/60 focus:outline-none max-sm:text-base';
const PRINCIPAL = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 text-sm font-bold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40';
const SECUNDARIO = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-4 text-xs font-semibold text-white/75 hover:bg-white/[0.1] disabled:opacity-40';
const dinero = (t: string) => Number(t).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
/** "10" (%) ↔ "0.1" */
const aFraccion = (t: string) => (/^\d{1,3}(\.\d{1,2})?$/.test(t.trim()) ? String(Math.round(Number(t) * 100) / 10000) : undefined);
const aPorciento = (t: string) => String(Math.round(Number(t) * 10000) / 100);

class ErrorApi extends Error {
  constructor(mensaje: string, readonly datos: { confirmar?: string } | null) { super(mensaje); }
}

async function pedir<T>(url: string, opciones?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: 'no-store', ...opciones });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) throw new ErrorApi(d?.error || `Error ${r.status}`, d);
  return d as T;
}
const json = (cuerpo: unknown, signal?: AbortSignal): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal });
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : 'No se pudo completar.');

export function ExplosionDesdePlano({ proyectoInicial, archivo, plano, onOc, onCerrar, onCreada }: {
  proyectoInicial?: string;
  /** PDF arrastrado */
  archivo?: File;
  /** Plano del Catálogo */
  plano?: PlanoCatalogoInicial;
  /** Qué hacer si el PDF resulta ser una orden de compra (sin esto solo se avisa) */
  onOc?: (archivo: File) => void;
  onCerrar: () => void;
  onCreada: (explosionId: string) => void;
}) {
  const [paso, setPaso] = useState(0);
  const [error, setError] = useState('');
  const [pedidos, setPedidos] = useState<PedidoLista[] | null>(null);
  const [filtro, setFiltro] = useState('');
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [cargando, setCargando] = useState(proyectoInicial || archivo || plano ? (archivo ? 'Revisando el PDF…' : plano ? 'Trayendo el plano…' : 'Cargando pedido…') : '');
  const [origen, setOrigen] = useState<Origen | null>(null);
  const [oc, setOc] = useState<{ folio: string; archivo: File } | null>(null);
  /** El plano con el que se abrió todavía no tiene partida */
  const [porAsignar, setPorAsignar] = useState(false);
  const [confirmarLectura, setConfirmarLectura] = useState<{ partida: Partida; archivo: File; mensaje: string } | null>(null);
  const [decisiones, setDecisiones] = useState<Record<string, Decision>>({});
  const [siguiente, setSiguiente] = useState<VistaSiguiente | null>(null);
  const [nombres, setNombres] = useState<Record<string, string>>({});
  const [planos, setPlanos] = useState<Record<string, string | null>>({});
  const [leyendo, setLeyendo] = useState<string | null>(null);
  const [notas, setNotas] = useState<Record<string, string>>({});
  const [modo, setModo] = useState<'completa' | 'consumido'>('completa');
  const [mermas, setMermas] = useState<Record<Merma, string>>({ lamina: '', inox: '', tubo: '', madera: '' });
  const [elecciones, setElecciones] = useState<Record<string, Eleccion>>({});
  const [ediciones, setEdiciones] = useState<Record<string, Edicion>>({});
  const [medidas, setMedidas] = useState<Record<string, Medida>>({});
  const [agregados, setAgregados] = useState<Agregado[]>([]);
  const [vista, setVista] = useState<VistaPrevia | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [creando, setCreando] = useState(false);
  const [creada, setCreada] = useState<{ id: string; revision: number; materiales: number; avisos: string[] } | null>(null);
  const ocupado = !!leyendo || creando;

  const subirPlano = useCallback(async (ped: Pedido, p: Partida, pdf: File, decision?: 'guardado' | 'leer') => {
    setLeyendo(p.id);
    setError('');
    setConfirmarLectura(null);
    try {
      const form = new FormData();
      form.set('proyecto_id', ped.id);
      form.set('partida_id', p.id);
      form.set('plano', pdf);
      if (decision) form.set('decision', decision);
      const d = await pedir<{ clave: string; origen: 'guardado' | 'ia'; advertencias: string[] }>(`${RUTA}/leer`, { method: 'POST', body: form });
      setNombres(n => ({ ...n, [d.clave]: n[d.clave] || p.descripcion }));
      // Las partidas con esa misma clave usan el plano recién leído
      setPlanos(a => ({ ...a, ...Object.fromEntries(ped.partidas.filter(x => x.id === p.id || x.clavePlano === d.clave).map(x => [x.id, d.clave])) }));
      setNotas(n => ({ ...n, [p.id]: [d.origen === 'ia' ? 'Plano leído.' : '', ...d.advertencias].filter(Boolean).join(' ') }));
    } catch (e) {
      if (e instanceof ErrorApi && e.datos?.confirmar === 'leer') setConfirmarLectura({ partida: p, archivo: pdf, mensaje: e.message });
      else setError(`${p.clave || p.descripcion}: ${mensajeDe(e)}`);
    } finally {
      setLeyendo(null);
    }
  }, []);

  /** Pone el plano con el que se abrió el asistente en una partida */
  const asignar = useCallback((ped: Pedido, p: Partida, o: Origen) => {
    setPorAsignar(false);
    if (o.despiece) {
      const clave = o.despiece;
      setNombres(n => ({ ...n, [clave]: n[clave] || o.nombre }));
      setPlanos(a => ({ ...a, ...Object.fromEntries(ped.partidas.filter(x => x.id === p.id || x.clavePlano === clave).map(x => [x.id, clave])) }));
    } else if (o.archivo) void subirPlano(ped, p, o.archivo);
  }, [subirPlano]);

  const abrirPedido = useCallback(async (id: string, o: Origen | null) => {
    setCargando('Cargando pedido…');
    setError('');
    try {
      const d = await pedir<{ pedido: Pedido; previa: Partial<Solicitud> | null; planos: Plano[]; parametros: Record<string, string> }>(`${RUTA}?proyecto_id=${id}`);
      const guardados = new Map(d.planos.map(p => [p.clave, p.descripcion ?? '']));
      const previa = d.previa;
      setPedido(d.pedido);
      setNombres(Object.fromEntries(guardados));
      // Con una REV generada desde plano se sigue desde ahí. Sin explosión: la partida cuya clave ya tiene despiece
      // queda elegida. Con una REV del ingeniero: solo los planos que se arrastren o se elijan.
      setPlanos(Object.fromEntries(d.pedido.partidas.map(p => [p.id, previa ? previa.planos?.[p.id] ?? null : !d.pedido.ultima && guardados.has(p.clavePlano) ? p.clavePlano : null])));
      const m = (k: Merma) => aPorciento(previa?.mermas?.[k] || d.parametros[`merma_${k}`]);
      setMermas({ lamina: m('lamina'), inox: m('inox'), tubo: m('tubo'), madera: m('madera') });
      setModo(previa?.modo ?? 'completa');
      setElecciones(previa?.elecciones ?? {}); setEdiciones(previa?.ediciones ?? {}); setMedidas(previa?.medidas ?? {}); setAgregados(previa?.agregados ?? []); setDecisiones(previa?.decisiones ?? {});
      setNotas({}); setVista(null); setSiguiente(null); setConfirmarLectura(null);
      setPaso(1);
      if (o && (o.archivo || o.despiece)) {
        // Las claves vienen con la del nombre del archivo primero
        const suya = o.claves.map(c => d.pedido.partidas.find(p => p.clavePlano === c)).find(Boolean);
        const unica = suya ?? (d.pedido.partidas.length === 1 ? d.pedido.partidas[0] : null);
        if (unica) asignar(d.pedido, unica, o);
        else setPorAsignar(true);
      }
    } catch (e) {
      setError(mensajeDe(e));
      setPaso(0);
    } finally {
      setCargando('');
    }
  }, [asignar]);

  // Al abrir: qué es el PDF (o el plano del Catálogo) y, si ya se sabe el pedido, se carga
  useEffect(() => {
    let vigente = true;
    const arrancar = async () => {
      let o: Origen | null = null;
      try {
        if (archivo) {
          const form = new FormData();
          form.set('plano', archivo);
          const d = await pedir<{ oc: { folio: string } | null; claves: string[]; sugeridos: Sugerido[] }>(`${RUTA}/identificar`, { method: 'POST', body: form });
          if (!vigente) return;
          if (d.oc) { setOc({ folio: d.oc.folio, archivo }); setCargando(''); return; }
          o = { nombre: archivo.name, claves: d.claves, sugeridos: d.sugeridos, archivo, despiece: null };
        } else if (plano) {
          const d = await pedir<{ sugeridos: Sugerido[] }>(`${RUTA}?sugerir=${encodeURIComponent(plano.clave ?? '')}`);
          let pdf: File | null = null;
          if (!plano.conDespiece) {
            const r = await fetch(`/api/ver-plano?fileId=${encodeURIComponent(plano.fileId)}&download=1`);
            if (!r.ok || !r.headers.get('Content-Type')?.includes('pdf')) throw new Error('No se pudo bajar el plano de Drive.');
            pdf = new File([await r.blob()], /\.pdf$/i.test(plano.nombre) ? plano.nombre : `${plano.nombre}.pdf`, { type: 'application/pdf' });
          }
          if (!vigente) return;
          o = { nombre: plano.nombre, claves: plano.clave ? [plano.clave] : [], sugeridos: d.sugeridos, archivo: pdf, despiece: plano.conDespiece ? plano.clave : null };
        }
      } catch (e) {
        if (vigente) { setError(mensajeDe(e)); setCargando(''); }
        return;
      }
      if (!vigente) return;
      setOrigen(o);
      if (proyectoInicial) await abrirPedido(proyectoInicial, o);
      else setCargando('');
    };
    const t = setTimeout(() => {
      void arrancar();
      pedir<{ pedidos: PedidoLista[] }>(RUTA).then(d => { if (vigente) setPedidos(d.pedidos); }).catch(e => { if (vigente) setError(mensajeDe(e)); });
    }, 0);
    return () => { vigente = false; clearTimeout(t); };
  }, [proyectoInicial, archivo, plano, abrirPedido]);

  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && !ocupado && !creada) onCerrar(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [ocupado, creada, onCerrar]);

  const cuerpo = () => ({
    proyecto_id: pedido?.id, modo, planos, elecciones, ediciones, medidas, agregados, decisiones,
    mermas: Object.fromEntries(MERMAS.flatMap(m => { const f = aFraccion(mermas[m.id]); return f === undefined ? [] : [[m.id, f]]; })),
  });
  // Cada cambio vuelve a calcular en el servidor; un cambio nuevo cancela el cálculo anterior
  const firma = JSON.stringify(cuerpo());
  const firmaLista = useDebounce(firma, 350);
  useEffect(() => {
    if (paso !== 3) return;
    const corte = new AbortController();
    const t = setTimeout(() => {
      setCalculando(true);
      pedir<{ vista: VistaPrevia; siguiente: VistaSiguiente | null }>(`${RUTA}/calcular`, { ...json(JSON.parse(firmaLista), corte.signal) })
        .then(d => { setVista(d.vista); setSiguiente(d.siguiente); setError(''); })
        .catch(e => { if (!corte.signal.aborted) setError(mensajeDe(e)); })
        .finally(() => { if (!corte.signal.aborted) setCalculando(false); });
    }, 0);
    return () => { clearTimeout(t); corte.abort(); };
  }, [paso, firmaLista]);
  // La vista en pantalla corresponde a lo último que se eligió
  const alDia = !calculando && firma === firmaLista && !error;

  const crear = async () => {
    if (creando) return;
    setCreando(true);
    setError('');
    try {
      const d = await pedir<{ explosion_id: string; revision: number; materiales: number; avisos: string[] }>(`${RUTA}/confirmar`, json({ ...cuerpo(), base_revision: siguiente?.base.id ?? null }));
      if (d.avisos.length) setCreada({ id: d.explosion_id, revision: d.revision, materiales: d.materiales, avisos: d.avisos });
      else onCreada(d.explosion_id);
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setCreando(false);
    }
  };

  const conPlano = pedido?.partidas.filter(p => planos[p.id]).length ?? 0;
  const mermaMala = MERMAS.some(m => aFraccion(mermas[m.id]) === undefined);
  const sugeridos = new Map([...(origen?.sugeridos ?? [])].reverse().map(x => [x.proyecto_id, x]));
  const ordenSugerido = (id: string) => { const i = origen?.sugeridos.findIndex(x => x.proyecto_id === id) ?? -1; return i < 0 ? 9999 : i; };
  // Los que sugiere el plano van primero
  const lista = (pedidos ?? []).filter(p => `${p.codigo} ${p.nombre}`.toLowerCase().includes(filtro.trim().toLowerCase()))
    .sort((a, b) => ordenSugerido(a.id) - ordenSugerido(b.id));
  const revNueva = etiquetaRev(siguiente?.numero ?? 0);
  const r = vista?.resumen;

  return (
    <PortalPanel>
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/80 p-2 backdrop-blur-md sm:p-6" role="dialog" aria-modal="true" aria-labelledby="desde-plano">
      <div className={`relative my-2 w-full ${paso === 3 ? 'max-w-6xl' : 'max-w-3xl'} rounded-[20px] border border-white/20 bg-[#0E131F] p-4 shadow-2xl sm:p-6`}>
        <div className="flex items-start justify-between gap-3">
          <h2 id="desde-plano" className="flex items-center gap-2 text-base font-bold text-white sm:text-lg"><Bomb className="h-5 w-5 text-violet-400" /> Crear explosión desde plano{pedido ? <span className="text-white/50"> · {pedido.codigo}</span> : null}</h2>
          <button type="button" aria-label="Cerrar" disabled={ocupado} onClick={onCerrar} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-40"><X className="h-5 w-5" /></button>
        </div>
        <ol className="mt-3 grid grid-cols-4 gap-1.5" aria-label="Pasos">
          {PASOS.map((t, i) => (
            <li key={t} aria-current={i === paso ? 'step' : undefined} className={`rounded-lg border px-1.5 py-1.5 text-center text-[11px] font-bold ${i === paso ? 'border-violet-400/60 bg-violet-500/20 text-violet-200' : i < paso ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300' : 'border-white/10 text-white/40'}`}>{i + 1}. {t}</li>
          ))}
        </ol>

        {error && <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2.5 text-xs font-semibold text-red-300"><AlertCircle className="h-4 w-4 shrink-0" /> {error}</p>}

        {creada ? (
          <div className="mt-5 space-y-3">
            <p className="text-sm font-semibold text-emerald-300">{etiquetaRev(creada.revision)} (borrador) creada con {creada.materiales} materiales.</p>
            {creada.avisos.map(a => <p key={a} className="text-xs text-amber-300">{a}</p>)}
            <button type="button" className={PRINCIPAL} onClick={() => onCreada(creada.id)}>Abrir hoja de explosión</button>
          </div>
        ) : oc ? (
          <div className="mt-5 space-y-3">
            <p className="text-sm text-white">Esto parece la <b>OC {oc.folio}</b>, no un plano. {onOc ? 'Súbela con "Subir OC (PDF)".' : 'Súbela en la hoja de su pedido, con "Subir OC (PDF)".'}</p>
            <div className="flex flex-wrap gap-2">
              {onOc && <button type="button" className={PRINCIPAL} onClick={() => { onOc(oc.archivo); onCerrar(); }}><Upload className="h-4 w-4" /> Subir OC {oc.folio}</button>}
              <button type="button" className={SECUNDARIO} onClick={onCerrar}>Cerrar</button>
            </div>
          </div>
        ) : cargando ? <p className="flex items-center justify-center gap-2 py-12 text-sm text-white/55"><Loader2 className="h-5 w-5 animate-spin" /> {cargando}</p> : (
          <div className="mt-4 space-y-4">
            {paso === 0 && (
              <>
                <p className="text-xs text-white/60">{origen ? <>¿De qué pedido es <b className="text-white">{origen.nombre}</b>?{sugeridos.size ? '' : ' Su clave no coincide con ninguna partida: elígelo.'}</> : 'Pedidos activos.'}</p>
                <input value={filtro} onChange={e => setFiltro(e.target.value)} placeholder="Buscar pedido…" aria-label="Buscar pedido" className={CAMPO} />
                {!pedidos ? !error && <p className="py-6 text-center text-sm text-white/50">Cargando…</p> : lista.length === 0 ? <p className="py-6 text-center text-sm text-white/50">{pedidos.length ? 'Ningún pedido coincide.' : 'No hay pedidos activos.'}</p> : (
                  <ul className="max-h-[50vh] space-y-1.5 overflow-y-auto">
                    {lista.map(p => (
                      <li key={p.id}>
                        <button type="button" disabled={p.terminada} onClick={() => void abrirPedido(p.id, origen)} className={`flex min-h-[44px] w-full flex-wrap items-center gap-x-3 gap-y-0.5 rounded-xl border px-4 py-2 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50 ${sugeridos.has(p.id) ? 'border-violet-400/60 bg-violet-500/15' : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]'}`}>
                          <b className="font-mono text-violet-300">{p.codigo}</b><span className="min-w-0 flex-1 truncate text-white/75">{p.nombre}</span>
                          <span className="text-[11px] text-white/55">{p.terminada ? 'Explosión terminada: da "Editar" en su hoja' : p.actual === null ? 'Sin explosión → se creará REV-00' : `Tiene ${etiquetaRev(p.actual)} → se creará ${etiquetaRev(p.actual + 1)}`}</span>
                          {sugeridos.has(p.id) && <span className="w-full text-[11px] font-semibold text-violet-300">Sugerido por el plano: {sugeridos.get(p.id)!.clave} · {sugeridos.get(p.id)!.descripcion}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}

            {paso === 1 && pedido && (
              <>
                <p className="text-xs text-white/60">Qué plano le toca a cada partida. Los que ya tienen despiece se usan sin volver a leerlos; una partida sin plano no suma materiales.</p>
                {pedido.ultima && <p className="rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-300">{pedido.codigo} tiene {etiquetaRev(pedido.ultima.numero)}{pedido.ultima.borrador ? ' (borrador): se cerrará y' : ':'} lo del plano entra como <b>{etiquetaRev(pedido.ultima.numero + 1)}</b>. Solo cambia lo de las partidas con plano.</p>}
                {porAsignar && origen && (
                  <label className="block rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2.5 text-xs font-semibold text-amber-300">¿A qué partida corresponde {origen.nombre}?
                    <select value="" onChange={e => { const p = pedido.partidas.find(x => x.id === e.target.value); if (p) asignar(pedido, p, origen); }} className={`${CAMPO} mt-1.5 [&>option]:bg-white [&>option]:text-black`}>
                      <option value="">Elegir partida…</option>
                      {pedido.partidas.map(p => <option key={p.id} value={p.id}>{p.clave} · {p.descripcion.slice(0, 70)} ({p.cantidad})</option>)}
                    </select>
                  </label>
                )}
                {confirmarLectura && (
                  <div role="alert" className="space-y-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-300">
                    <p className="font-semibold">{confirmarLectura.mensaje}</p>
                    <p>Leer el PDF usa IA y reemplaza el despiece guardado de esa clave (también en Despiece y en la Matriz de Corte).</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={SECUNDARIO} onClick={() => void subirPlano(pedido, confirmarLectura.partida, confirmarLectura.archivo, 'guardado')}>Usar el guardado</button>
                      <button type="button" className={SECUNDARIO} onClick={() => void subirPlano(pedido, confirmarLectura.partida, confirmarLectura.archivo, 'leer')}>Leer este PDF</button>
                      <button type="button" className={SECUNDARIO} onClick={() => setConfirmarLectura(null)}>Cancelar</button>
                    </div>
                  </div>
                )}
                {pedido.partidas.length === 0 && <p className="text-sm text-amber-300">Este pedido no tiene partidas.</p>}
                <ul className="space-y-2">
                  {pedido.partidas.map(p => (
                    <FilaPlano
                      key={p.id}
                      partida={p}
                      clave={planos[p.id] ?? null}
                      nombre={planos[p.id] ? nombres[planos[p.id]!] ?? '' : ''}
                      nota={notas[p.id]}
                      leyendo={leyendo === p.id}
                      bloqueada={!!leyendo}
                      onElegir={plano => { setPlanos(a => ({ ...a, [p.id]: plano?.clave ?? null })); if (plano) setNombres(n => ({ ...n, [plano.clave]: plano.descripcion ?? '' })); }}
                      onArchivo={f => { if (!leyendo) void subirPlano(pedido, p, f); }}
                    />
                  ))}
                </ul>
                <Pie>
                  <button type="button" className={SECUNDARIO} disabled={!!leyendo} onClick={() => { setPedido(null); setPaso(0); }}>Cambiar pedido</button>
                  <button type="button" className={PRINCIPAL} disabled={!conPlano || !!leyendo || !!confirmarLectura} onClick={() => setPaso(2)}>Continuar ({conPlano} de {pedido.partidas.length} con plano)</button>
                </Pie>
              </>
            )}

            {paso === 2 && (
              <>
                <fieldset className="space-y-2">
                  <legend className="mb-1 text-xs font-bold uppercase text-white/50">Modo de compra</legend>
                  {([['completa', 'Completa', 'Tramos y hojas enteras, con plan de corte.'], ['consumido', 'Consumido', 'Lo neto más la merma.']] as const).map(([id, t, d]) => (
                    <label key={id} className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-4 py-2 ${modo === id ? 'border-violet-400/60 bg-violet-500/15' : 'border-white/10 bg-white/[0.04]'}`}>
                      <input type="radio" name="modo" checked={modo === id} onChange={() => setModo(id)} className="h-4 w-4 accent-violet-500" />
                      <span className="text-sm text-white"><b>{t}</b> <span className="text-white/55">— {d}</span></span>
                    </label>
                  ))}
                </fieldset>
                <div>
                  <p className="mb-1 text-xs font-bold uppercase text-white/50">Merma (%)</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {MERMAS.map(m => (
                      <label key={m.id} className="text-[11px] text-white/60">{m.texto}
                        <input inputMode="decimal" value={mermas[m.id]} onChange={e => setMermas(a => ({ ...a, [m.id]: e.target.value }))} aria-invalid={aFraccion(mermas[m.id]) === undefined} className={`${CAMPO} mt-1 font-mono ${aFraccion(mermas[m.id]) === undefined ? '!border-red-500' : ''}`} />
                      </label>
                    ))}
                  </div>
                  <p className="mt-2 text-[11px] text-white/40">En modo Completa el tubo no lleva merma (va por plan de corte); la lámina y la madera sí, antes de pasar a hojas.</p>
                </div>
                <Pie>
                  <button type="button" className={SECUNDARIO} onClick={() => setPaso(1)}>Atrás</button>
                  <button type="button" className={PRINCIPAL} disabled={mermaMala} onClick={() => setPaso(3)}>Calcular</button>
                </Pie>
              </>
            )}

            {paso === 3 && (
              <>
                {!vista ? !error && <p className="flex items-center justify-center gap-2 py-12 text-sm text-white/55"><Loader2 className="h-5 w-5 animate-spin" /> Calculando…</p> : (
                  <>
                    {r && (
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm text-white/75" role="status">
                        <b className="text-white">{r.materiales} materiales</b> · <span className="text-emerald-300">{r.verdes} verdes</span> · <span className="text-amber-300">{r.ambar} ámbar</span> · <span className="text-red-300">{r.rojos} rojos</span> · {r.sinPlano} partida{r.sinPlano === 1 ? '' : 's'} sin plano · Estimado <b className="text-white">{dinero(r.total)}</b>
                        {r.sinCosto > 0 && <span className="text-amber-300"> ({r.sinCosto} sin costo)</span>}
                        {!alDia && !error && <Loader2 className="h-4 w-4 animate-spin text-white/50" aria-label="Calculando" />}
                      </p>
                    )}
                    {siguiente && <CambiosRev s={siguiente} onDecidir={d => setDecisiones(x => ({ ...x, ...d }))} />}
                    <details open={!siguiente || !!r?.rojos} className="group">
                      <summary className={`cursor-pointer py-1 text-xs font-bold text-white/70 ${siguiente ? '' : 'hidden'}`}>Materiales que calcula el plano ({vista.renglones.length})</summary>
                      <div className="space-y-2 pt-1">
                    <ul className="space-y-2">
                      {[...vista.renglones].sort((a, b) => Number(b.confianza === 'rojo') - Number(a.confianza === 'rojo')).map(x => (
                        <Renglon
                          key={x.id}
                          r={x}
                          edicion={ediciones[x.id] ?? {}}
                          medidas={medidas}
                          onClave={el => setElecciones(a => ({ ...a, ...Object.fromEntries(x.grupos.map(g => [g, el])) }))}
                          onEditar={ed => setEdiciones(a => ({ ...a, [x.id]: { ...a[x.id], ...ed } }))}
                          onMedida={(id, m) => setMedidas(a => ({ ...a, [id]: { ...a[id], ...m } }))}
                          onQuitar={() => (x.id.startsWith('agregado:') ? setAgregados(a => a.filter((_, i) => `agregado:${i}` !== x.id)) : setEdiciones(a => ({ ...a, [x.id]: { ...a[x.id], quitar: true } })))}
                        />
                      ))}
                    </ul>
                    {vista.quitados.map(q => (
                      <p key={q.id} className="flex flex-wrap items-center gap-2 text-xs text-white/45"><span className="line-through">{q.texto}</span><button type="button" className="inline-flex min-h-[44px] items-center gap-1 font-semibold text-violet-300" onClick={() => setEdiciones(a => ({ ...a, [q.id]: { ...a[q.id], quitar: false } }))}><Undo2 className="h-3.5 w-3.5" /> Regresar</button></p>
                    ))}
                    <Agregar onAgregar={m => setAgregados(a => [...a, m])} />
                      </div>
                    </details>
                    {!siguiente && vista.sinPlano.length > 0 && <Aviso titulo={`Partidas sin plano (${vista.sinPlano.length}): no suman materiales`} lineas={vista.sinPlano.map(p => [p.clave, p.descripcion].filter(Boolean).join(' · '))} />}
                    {vista.delCliente.length > 0 && <Aviso titulo={`Suministrado por el cliente (${vista.delCliente.length}): no se incluye`} lineas={vista.delCliente} />}
                  </>
                )}
                <Pie>
                  <button type="button" className={SECUNDARIO} disabled={creando} onClick={() => setPaso(2)}>Atrás</button>
                  <button type="button" className={PRINCIPAL} disabled={!vista || !alDia || creando || (!siguiente && !r?.materiales) || !!r?.rojos || !!siguiente?.sinCambios} onClick={() => void crear()}>
                    {creando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bomb className="h-4 w-4" />} {r?.rojos ? `Resuelve ${r.rojos} rojo${r.rojos === 1 ? '' : 's'} para crear` : siguiente?.sinCambios ? `El plano no cambia nada respecto a ${etiquetaRev(siguiente.base.numero)}` : `Crear ${revNueva} (borrador)`}
                  </button>
                </Pie>
              </>
            )}
          </div>
        )}
      </div>
    </div>
    </PortalPanel>
  );
}

const Pie = ({ children }: { children: React.ReactNode }) => <div className="flex flex-wrap justify-between gap-2 border-t border-white/10 pt-4 max-sm:[&>button]:flex-1">{children}</div>;

const Aviso = ({ titulo, lineas }: { titulo: string; lineas: string[] }) => (
  <details className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
    <summary className="cursor-pointer font-bold">{titulo}</summary>
    <ul className="mt-1.5 list-inside list-disc space-y-0.5">{lineas.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>
  </details>
);

/* ═══ Siguiente revisión: qué cambia ═══ */

const CAMBIO: Record<Cambio['tipo'], { texto: string; css: string; signo: string }> = {
  agregado: { texto: 'Agregado', css: 'border-sky-400/50 bg-sky-500/15 text-sky-300', signo: '+' },
  cambio: { texto: 'Cambió', css: 'border-pink-400/50 bg-pink-500/15 text-pink-300', signo: '~' },
  quitado: { texto: 'Quitado', css: 'border-red-500/60 bg-red-500/15 text-red-300', signo: '−' },
  decidir: { texto: 'Por decidir', css: 'border-amber-400/50 bg-amber-500/10 text-amber-300', signo: '?' },
};

function CambiosRev({ s, onDecidir }: { s: VistaSiguiente; onDecidir: (d: Record<string, Decision>) => void }) {
  const r = s.resumen, n = (c: number, uno: string, varios: string) => `${c} ${c === 1 ? uno : varios}`;
  // Claves que puso el ingeniero: las que el admin puede decidir
  const decidibles = s.cambios.filter(c => c.decision !== null);
  const todas = (d: Decision) => onDecidir(Object.fromEntries(decidibles.map(c => [c.clave.trim().toUpperCase(), d])));
  return (
    <section className="space-y-2 rounded-2xl border border-white/15 bg-white/[0.03] p-3" aria-label={`Cambios de ${etiquetaRev(s.numero)}`}>
      <p className="text-sm font-bold text-white" role="status">
        {s.sinCambios ? `El plano no cambia nada respecto a ${etiquetaRev(s.base.numero)}` : `${etiquetaRev(s.numero)}: ${n(r.agregados, 'agregado', 'agregados')} · ${n(r.cambiaron, 'cambió', 'cambiaron')} · ${n(r.quitados, 'quitado', 'quitados')} · ${n(r.avisos, 'aviso', 'avisos')}`}
        {r.porDecidir > 0 && <span className="text-amber-300"> · {r.porDecidir} por decidir (se dejan como están)</span>}
      </p>
      {s.base.borrador && !s.sinCambios && <p className="text-xs text-sky-300">{etiquetaRev(s.base.numero)} está en borrador: al crear {etiquetaRev(s.numero)} se cierra.</p>}
      {decidibles.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={SECUNDARIO} onClick={() => todas('dejar')}>Dejar todas las del ingeniero</button>
          <button type="button" className={SECUNDARIO} onClick={() => todas('plano')}>Usar la del plano en todas</button>
          <button type="button" className={SECUNDARIO} onClick={() => todas('sumar')}>Sumar en todas</button>
        </div>
      )}
      <ul className="max-h-[45vh] space-y-1.5 overflow-y-auto">
        {s.cambios.map(c => (
          <li key={`${c.tipo}-${c.clave}`} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2 ${CAMBIO[c.tipo].css}`}>
            <span className="text-[10px] font-bold uppercase">{CAMBIO[c.tipo].signo} {CAMBIO[c.tipo].texto}</span>
            <span className={`min-w-0 flex-1 text-xs text-white ${c.tipo === 'quitado' ? 'line-through' : ''}`}><b className="font-mono">{c.clave}</b> {c.descripcion}</span>
            <b className="font-mono text-xs tabular-nums text-white">{c.antes !== null && c.despues !== null && c.antes !== c.despues ? `${c.antes} → ${c.despues}` : c.despues ?? c.antes} <span className="font-sans font-normal text-white/60">{c.unidad}</span></b>
            {c.decision && (
              <select aria-label={`Qué hacer con ${c.clave}`} value={c.decision} onChange={e => onDecidir({ [c.clave.trim().toUpperCase()]: e.target.value as Decision })} className={`${CAMPO} !w-auto [&>option]:bg-white [&>option]:text-black`}>
                <option value="dejar">Dejar la del ingeniero ({c.antes})</option>
                <option value="plano">Usar la del plano ({c.plano})</option>
                <option value="sumar">Sumar el plano (+{c.plano})</option>
              </select>
            )}
            {c.nota && <span className="w-full text-[11px]">{c.nota}</span>}
          </li>
        ))}
      </ul>
      {s.avisos.length > 0 && <Aviso titulo={`Avisos (${s.avisos.length})`} lineas={s.avisos} />}
    </section>
  );
}

/* ═══ Paso 2 ═══ */

function Leyendo() {
  const [seg, setSeg] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeg(s => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="mt-2" role="status">
      <p className="flex items-center gap-2 text-xs font-semibold text-violet-300"><Loader2 className="h-4 w-4 animate-spin" /> Leyendo plano… {seg} s <span className="font-normal text-white/45">(suele tardar alrededor de un minuto)</span></p>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/40"><div className="h-full bg-violet-500 transition-all duration-1000" style={{ width: `${Math.min(95, seg * 1.4)}%` }} /></div>
    </div>
  );
}

function FilaPlano({ partida, clave, nombre, nota, leyendo, bloqueada, onElegir, onArchivo }: {
  partida: Partida; clave: string | null; nombre: string; nota?: string; leyendo: boolean; bloqueada: boolean;
  onElegir: (p: Plano | null) => void; onArchivo: (f: File) => void;
}) {
  const archivo = useRef<HTMLInputElement>(null);
  const [buscar, setBuscar] = useState<string | null>(null);
  const texto = useDebounce(buscar ?? '', 300);
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [fallo, setFallo] = useState('');
  useEffect(() => {
    if (buscar === null) return;
    let vigente = true;
    pedir<{ planos: Plano[] }>(`${RUTA}?planos=${encodeURIComponent(texto)}`).then(d => { if (vigente) { setPlanos(d.planos); setFallo(''); } }).catch(e => { if (vigente) setFallo(mensajeDe(e)); });
    return () => { vigente = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir y al terminar de escribir
  }, [texto, buscar === null]);

  return (
    <li className={`rounded-xl border p-3 ${clave ? 'border-emerald-400/30 bg-emerald-500/[0.06]' : 'border-white/10 bg-white/[0.03]'}`}>
      <p className="text-sm text-white"><b className="font-mono text-violet-300">{partida.clave || '—'}</b> · {partida.descripcion} <span className="whitespace-nowrap text-white/55">· {partida.cantidad} pieza{partida.cantidad === 1 ? '' : 's'}</span></p>
      {leyendo ? <Leyendo /> : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {clave ? <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-emerald-300"><Check className="h-4 w-4 shrink-0" /> <span className="min-w-0 break-words">Despiece {clave}{nombre ? ` · ${nombre}` : ''}</span></span> : <span className="text-xs font-semibold text-amber-300">Sin plano</span>}
          <span className="flex flex-wrap gap-1.5 sm:ml-auto">
            <button type="button" disabled={bloqueada} className={SECUNDARIO} onClick={() => setBuscar(b => (b === null ? '' : null))} aria-expanded={buscar !== null}><Search className="h-3.5 w-3.5" /> Elegir plano</button>
            <button type="button" disabled={bloqueada} className={SECUNDARIO} onClick={() => archivo.current?.click()}><Upload className="h-3.5 w-3.5" /> Subir PDF</button>
            {clave && <button type="button" disabled={bloqueada} className={SECUNDARIO} onClick={() => onElegir(null)}>Sin plano</button>}
          </span>
          <input ref={archivo} type="file" accept="application/pdf,.pdf" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onArchivo(f); }} />
        </div>
      )}
      {nota && <p className="mt-1.5 text-[11px] text-amber-300">{nota}</p>}
      {buscar !== null && !leyendo && (
        <div className="mt-2 space-y-1.5">
          <input autoFocus value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Clave o nombre del plano…" aria-label="Buscar plano con despiece" className={CAMPO} />
          {fallo && <p className="text-xs text-red-300">{fallo}</p>}
          <ul className="max-h-56 space-y-1 overflow-y-auto">
            {planos.map(p => <li key={p.clave}><button type="button" onClick={() => { onElegir(p); setBuscar(null); }} className="min-h-[44px] w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-left text-xs text-white/75 hover:bg-white/[0.09]"><b className="font-mono text-white">{p.clave}</b> {p.descripcion}</button></li>)}
            {!planos.length && !fallo && <li className="py-2 text-center text-xs text-white/45">Ningún plano con despiece coincide.</li>}
          </ul>
        </div>
      )}
    </li>
  );
}

/* ═══ Paso 4 ═══ */

function BuscadorClave({ inicial, opciones, onElegir }: { inicial: string; opciones: MaterialCatalogo[]; onElegir: (m: Eleccion) => void }) {
  const [texto, setTexto] = useState(inicial);
  const lista = useDebounce(texto, 300);
  const [hallados, setHallados] = useState<MaterialCatalogo[]>([]);
  const [fallo, setFallo] = useState('');
  useEffect(() => {
    if (!lista.trim()) return;
    let vigente = true;
    pedir<{ claves: MaterialCatalogo[] }>(`${RUTA}?claves=${encodeURIComponent(lista)}`).then(d => { if (vigente) { setHallados(d.claves); setFallo(''); } }).catch(e => { if (vigente) setFallo(mensajeDe(e)); });
    return () => { vigente = false; };
  }, [lista]);
  const todas = texto.trim() ? hallados : opciones;
  return (
    <div className="space-y-1.5 rounded-xl border border-violet-400/30 bg-violet-500/[0.06] p-2.5">
      <input autoFocus value={texto} onChange={e => setTexto(e.target.value)} placeholder="Clave o descripción (ej. tubo c18)…" aria-label="Buscar clave" className={CAMPO} />
      {fallo && <p className="text-xs text-red-300">{fallo}</p>}
      {!texto.trim() && opciones.length > 0 && <p className="text-[10px] font-bold uppercase text-white/45">Las más parecidas</p>}
      <ul className="max-h-60 space-y-1 overflow-y-auto">
        {todas.map(m => (
          <li key={m.clave}><button type="button" onClick={() => onElegir({ clave: m.clave })} className="min-h-[44px] w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-left text-xs text-white/75 hover:bg-white/[0.09]"><b className="font-mono text-white">{m.clave}</b> {m.descripcion} <span className="text-white/45">· {m.unidad} · {Number(m.costo) > 0 ? dinero(m.costo) : 'sin costo'}</span></button></li>
        ))}
        {texto.trim() && lista === texto && !hallados.length && !fallo && (
          <li><button type="button" onClick={() => onElegir({ clave: texto.trim() })} className="min-h-[44px] w-full rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-1.5 text-left text-xs text-amber-300">Usar <b className="font-mono">{texto.trim()}</b> aunque no está en ninguna explosión anterior</button></li>
        )}
      </ul>
    </div>
  );
}

function Renglon({ r, edicion, medidas, onClave, onEditar, onMedida, onQuitar }: {
  r: RenglonVista; edicion: Edicion; medidas: Record<string, Medida>;
  onClave: (e: Eleccion) => void; onEditar: (e: Edicion) => void; onMedida: (id: string, m: Medida) => void; onQuitar: () => void;
}) {
  const c = COLOR[r.confianza];
  const [buscando, setBuscando] = useState(false);
  const [abierto, setAbierto] = useState(r.confianza === 'rojo');
  const propio = r.id.startsWith('agregado:');
  return (
    <li className={`rounded-xl border-2 bg-white/[0.03] p-3 ${c.borde}`}>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2 lg:grid-cols-[1fr_110px_120px_130px_110px] lg:items-center">
        <div className="col-span-2 min-w-0 lg:col-span-1">
          <p className="flex items-center gap-2">
            <span title={c.nombre} aria-label={c.nombre} role="img" className={`h-2.5 w-2.5 shrink-0 rounded-full ${c.punto}`} />
            <b className="font-mono text-xs text-white">{r.clave || 'SIN CLAVE'}</b>
            <span className={`text-[10px] font-bold uppercase ${c.texto}`}>{MOTIVO[r.motivo]}</span>
            <span className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: colorClasificacion(r.clasificacion) }} /><span className="text-[10px] text-white/50">{r.clasificacion || '—'}</span>
          </p>
          <p className="mt-0.5 break-words text-[13px] font-semibold text-white">{r.descripcion}</p>
          {r.textos.length > 0 && <p className="break-words text-[11px] text-white/45">Plano: {r.textos.slice(0, 3).join(' · ')}{r.textos.length > 3 ? ` (+${r.textos.length - 3})` : ''}</p>}
        </div>
        <label className="text-[10px] uppercase text-white/40">Cantidad
          <input inputMode="decimal" value={edicion.cantidad ?? r.cantidad ?? ''} disabled={propio} placeholder={r.cantidad ?? '—'} onChange={e => onEditar({ cantidad: e.target.value.replace(',', '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') })} className={`${CAMPO} mt-0.5 font-mono`} />
        </label>
        <label className="text-[10px] uppercase text-white/40">Unidad
          <input list="unidades-plano" value={edicion.unidad ?? r.unidad} disabled={propio} onChange={e => onEditar({ unidad: e.target.value.slice(0, 40) })} className={`${CAMPO} mt-0.5`} />
        </label>
        <div className="text-[10px] uppercase text-white/40">Costo · Estimado
          <p className={`text-[13px] font-semibold normal-case tabular-nums ${Number(r.costo) > 0 ? 'text-white' : 'text-amber-300'}`}>{Number(r.costo) > 0 ? <>{dinero(r.costo)}<span className="block text-white/60">{dinero(r.estimado)}</span></> : 'Sin costo'}</p>
        </div>
        <div className="flex justify-end gap-1.5">
          {r.confianza === 'ambar' && r.motivo === 'parecida' && <button type="button" title="Confirmar la clave sugerida" aria-label={`Confirmar ${r.clave}`} onClick={() => onClave({ clave: r.clave })} className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-400/40 bg-emerald-500/15 text-emerald-300"><Check className="h-4 w-4" /></button>}
          <button type="button" title="Quitar" aria-label={`Quitar ${r.descripcion}`} onClick={onQuitar} className="flex h-11 w-11 items-center justify-center rounded-xl border border-red-400/30 bg-red-500/10 text-red-300"><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>
      {r.problemas.length > 0 && <ul className={`mt-2 space-y-0.5 text-xs font-semibold ${r.confianza === 'rojo' ? 'text-red-300' : 'text-white/50'}`}>{r.problemas.map(p => <li key={p} className="flex gap-1.5"><AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" /> {p}</li>)}</ul>}
      {r.avisos.map(a => <p key={a} className="mt-1 text-[11px] text-amber-300">{a}</p>)}
      {!propio && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {r.opciones.length > 0 && (
            <select aria-label="Opciones de clave" value={r.opciones.some(o => o.clave === r.clave) ? r.clave : ''} onChange={e => { if (e.target.value) onClave({ clave: e.target.value }); }} className={`${CAMPO} !w-auto max-w-full [&>option]:bg-white [&>option]:text-black`}>
              <option value="">{r.clave ? 'Otra clave…' : 'Elegir clave parecida…'}</option>
              {r.opciones.map(o => <option key={o.clave} value={o.clave}>{o.clave} · {o.descripcion.slice(0, 60)}</option>)}
            </select>
          )}
          <button type="button" className={SECUNDARIO} aria-expanded={buscando} onClick={() => setBuscando(b => !b)}><Search className="h-3.5 w-3.5" /> Buscar clave</button>
          <button type="button" className={SECUNDARIO} aria-expanded={abierto} onClick={() => setAbierto(a => !a)}><ChevronDown className={`h-3.5 w-3.5 transition-transform ${abierto ? 'rotate-180' : ''}`} /> Ver de dónde sale</button>
          {edicion.cantidad !== undefined && r.cantidadCalculada && <button type="button" className={SECUNDARIO} onClick={() => onEditar({ cantidad: undefined })}><Undo2 className="h-3.5 w-3.5" /> Usar lo calculado ({r.cantidadCalculada})</button>}
        </div>
      )}
      {buscando && <div className="mt-2"><BuscadorClave inicial="" opciones={r.opciones} onElegir={m => { onClave(m); setBuscando(false); }} /></div>}
      {abierto && !propio && <DeDonde r={r} medidas={medidas} onMedida={onMedida} />}
      <datalist id="unidades-plano">{[...UNIDADES, 'm²'].map(u => <option key={u} value={u} />)}</datalist>
    </li>
  );
}

function DeDonde({ r, medidas, onMedida }: { r: RenglonVista; medidas: Record<string, Medida>; onMedida: (id: string, m: Medida) => void }) {
  const pintura = r.familia === 'pintura';
  // Las que les falta un dato (o se les capturó uno) van primero
  const piezas = [...r.piezas].sort((a, b) => Number(!!b.falta.length || !!medidas[b.id]) - Number(!!a.falta.length || !!medidas[a.id]));
  return (
    <div className="mt-2 space-y-2 rounded-xl border border-white/10 bg-black/20 p-3 text-xs text-white/70">
      <p className="font-semibold text-white">{r.detalle.join(' · ')}</p>
      <ul className="max-h-64 space-y-1 overflow-y-auto">
        {piezas.map((p, i) => (
          <li key={`${p.id}-${i}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{p.descripcion} <b className="text-white">{pintura ? (p.largoMm ? `${Number(p.largoMm).toFixed(3)} m²` : '') : [p.largoMm, p.anchoMm].filter(Boolean).join(' × ') + (p.largoMm ? ' mm' : '')} × {p.cantidad}</b> <span className="text-white/40">{p.partida}</span></span>
            {(p.falta.length > 0 || medidas[p.id]) && (['largo', 'ancho', 'cantidad'] as const).filter(f => p.falta.includes(f) || medidas[p.id]?.[f] !== undefined).map(f => (
              <label key={f} className="inline-flex items-center gap-1 text-red-300">{f === 'cantidad' ? 'cantidad por mueble' : `${f} mm`}
                <input inputMode="decimal" value={medidas[p.id]?.[f] ?? ''} onChange={e => onMedida(p.id, { [f]: e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') })} className="min-h-[36px] w-24 rounded-lg border border-red-400/50 bg-white/[0.06] px-2 font-mono text-white max-sm:min-h-[44px] max-sm:text-base" />
              </label>
            ))}
          </li>
        ))}
      </ul>
      {r.plan && r.plan.plan.length > 0 && (
        <div>
          <p className="font-bold text-white">Plan de corte</p>
          <ol className="space-y-0.5">
            {r.plan.plan.map((t, i) => {
              const antes = r.plan!.plan.slice(0, i).reduce((s, x) => s + x.veces, 0) + 1;
              return <li key={i}><b className="text-violet-300">T{antes}{t.veces > 1 ? `–T${antes + t.veces - 1}` : ''}</b>: {t.cortes.map(c => `${c.piezas}×${c.largoMm}`).join(' + ')} mm <span className="text-white/45">(sobran {t.sobraMm} mm{t.veces > 1 ? ' en cada uno' : ''})</span></li>;
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

function Agregar({ onAgregar }: { onAgregar: (m: Agregado) => void }) {
  const vacio: Agregado = { clave: '', descripcion: '', unidad: 'Pieza', clasificacion: '', costo: '', cantidad: '' };
  const [m, setM] = useState<Agregado | null>(null);
  if (!m) return <button type="button" className={SECUNDARIO} onClick={() => setM(vacio)}><Plus className="h-4 w-4" /> Agregar material</button>;
  const elegir = async (e: Eleccion) => {
    const d = await pedir<{ claves: MaterialCatalogo[] }>(`${RUTA}?claves=${encodeURIComponent(e.clave)}`).catch(() => null);
    const cat = d?.claves.find(x => x.clave === e.clave);
    setM(a => a && { ...a, clave: e.clave, ...(cat ? { descripcion: cat.descripcion, unidad: cat.unidad, clasificacion: cat.clasificacion, costo: cat.costo } : {}) });
  };
  const decimal = (t: string) => t.replace(',', '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
  const lista = !!m.clave.trim() && !!m.descripcion.trim() && Number(m.cantidad) > 0;
  return (
    <div className="space-y-2 rounded-xl border border-violet-400/40 bg-violet-500/[0.06] p-3">
      <p className="text-xs font-bold text-white">Agregar material</p>
      {!m.clave ? <BuscadorClave inicial="" opciones={[]} onElegir={e => void elegir(e)} /> : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
          <p className="col-span-2 self-center font-mono text-sm font-bold text-white sm:col-span-1">{m.clave}</p>
          <input aria-label="Descripción" placeholder="Descripción" value={m.descripcion} onChange={e => setM({ ...m, descripcion: e.target.value.slice(0, 300) })} className={`${CAMPO} col-span-2`} />
          <input aria-label="Cantidad" placeholder="Cantidad" inputMode="decimal" value={m.cantidad} onChange={e => setM({ ...m, cantidad: decimal(e.target.value) })} className={CAMPO} />
          <input aria-label="Unidad" list="unidades-plano" value={m.unidad} onChange={e => setM({ ...m, unidad: e.target.value.slice(0, 40) })} className={CAMPO} />
          <select aria-label="Clasificación" value={m.clasificacion} onChange={e => setM({ ...m, clasificacion: e.target.value })} className={`${CAMPO} [&>option]:bg-white [&>option]:text-black`}>
            {['', ...new Set([...CLASIFICACIONES.map(c => c.nombre), m.clasificacion].filter(Boolean))].map(c => <option key={c} value={c}>{c || 'Clasificación'}</option>)}
          </select>
          <input aria-label="Costo" placeholder="Costo" inputMode="decimal" value={m.costo} onChange={e => setM({ ...m, costo: decimal(e.target.value) })} className={CAMPO} />
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" className={PRINCIPAL} disabled={!lista} onClick={() => { onAgregar({ ...m, costo: m.costo || '0' }); setM(null); }}>Agregar</button>
        <button type="button" className={SECUNDARIO} onClick={() => setM(null)}>Cancelar</button>
      </div>
    </div>
  );
}
