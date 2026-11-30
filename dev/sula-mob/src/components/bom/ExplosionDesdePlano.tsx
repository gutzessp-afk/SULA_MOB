'use client';

/**
 * ExplosionDesdePlano.tsx — asistente "Crear explosión desde plano" (solo admin)
 * ──────────────────────────────────────────────────────────────────────────────
 * 1 Pedido · 2 Planos por partida (despiece guardado o PDF) · 3 Cálculo (modo y merma) · 4 Vista previa.
 * La vista previa la calcula el servidor cada vez que se cambia algo (/api/bom/desde-plano/calcular); aquí solo
 * se guarda lo que eligió el admin. Nada se escribe hasta "Crear REV-00 (borrador)", que exige cero rojos.
 *
 * RUTA: src/components/bom/ExplosionDesdePlano.tsx
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Bomb, Check, ChevronDown, Loader2, Plus, Search, Trash2, Undo2, Upload, X } from 'lucide-react';
import { PortalPanel } from '@/components/PortalPanel';
import { useDebounce } from '@/hooks/useDebounce';
import { CLASIFICACIONES, colorClasificacion, UNIDADES } from '@/lib/explosion-revisiones';
import type { MaterialCatalogo } from '@/lib/explosion-desde-plano/claves';
import type { Agregado, Edicion, Eleccion, RenglonVista, VistaPrevia } from '@/lib/explosion-desde-plano/vista-previa';

interface PedidoLista { id: string; codigo: string; nombre: string }
interface Plano { clave: string; descripcion: string | null }
interface Partida { id: string; clave: string; descripcion: string; cantidad: number; clavePlano: string }
interface Pedido { id: string; codigo: string; nombre: string; partidas: Partida[] }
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

async function pedir<T>(url: string, opciones?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: 'no-store', ...opciones });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) throw new Error(d?.error || `Error ${r.status}`);
  return d as T;
}
const json = (cuerpo: unknown, signal?: AbortSignal): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal });
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : 'No se pudo completar.');

export function ExplosionDesdePlano({ proyectoInicial, onCerrar, onCreada }: { proyectoInicial?: string; onCerrar: () => void; onCreada: (explosionId: string) => void }) {
  const [paso, setPaso] = useState(0);
  const [error, setError] = useState('');
  const [pedidos, setPedidos] = useState<PedidoLista[] | null>(null);
  const [filtro, setFiltro] = useState('');
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [cargando, setCargando] = useState(!!proyectoInicial);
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
  const [creada, setCreada] = useState<{ id: string; materiales: number; avisos: string[] } | null>(null);
  const ocupado = !!leyendo || creando;

  const abrirPedido = useCallback(async (id: string) => {
    setCargando(true);
    setError('');
    try {
      const d = await pedir<{ pedido: Pedido; planos: Plano[]; parametros: Record<string, string> }>(`${RUTA}?proyecto_id=${id}`);
      const guardados = new Map(d.planos.map(p => [p.clave, p.descripcion ?? '']));
      setPedido(d.pedido);
      setNombres(Object.fromEntries(guardados));
      // La partida cuya clave ya tiene despiece queda elegida
      setPlanos(Object.fromEntries(d.pedido.partidas.map(p => [p.id, guardados.has(p.clavePlano) ? p.clavePlano : null])));
      setMermas({ lamina: aPorciento(d.parametros.merma_lamina), inox: aPorciento(d.parametros.merma_inox), tubo: aPorciento(d.parametros.merma_tubo), madera: aPorciento(d.parametros.merma_madera) });
      setNotas({}); setElecciones({}); setEdiciones({}); setMedidas({}); setAgregados([]); setVista(null);
      setPaso(1);
    } catch (e) {
      setError(mensajeDe(e));
      setPaso(0);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    let vigente = true;
    pedir<{ pedidos: PedidoLista[] }>(RUTA).then(d => { if (vigente) setPedidos(d.pedidos); }).catch(e => { if (vigente) setError(mensajeDe(e)); });
    const t = proyectoInicial ? setTimeout(() => { if (vigente) void abrirPedido(proyectoInicial); }, 0) : undefined;
    return () => { vigente = false; clearTimeout(t); };
  }, [proyectoInicial, abrirPedido]);

  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && !ocupado && !creada) onCerrar(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [ocupado, creada, onCerrar]);

  const cuerpo = () => ({
    proyecto_id: pedido?.id, modo, planos, elecciones, ediciones, medidas, agregados,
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
      pedir<{ vista: VistaPrevia }>(`${RUTA}/calcular`, { ...json(JSON.parse(firmaLista), corte.signal) })
        .then(d => { setVista(d.vista); setError(''); })
        .catch(e => { if (!corte.signal.aborted) setError(mensajeDe(e)); })
        .finally(() => { if (!corte.signal.aborted) setCalculando(false); });
    }, 0);
    return () => { clearTimeout(t); corte.abort(); };
  }, [paso, firmaLista]);
  // La vista en pantalla corresponde a lo último que se eligió
  const alDia = !calculando && firma === firmaLista && !error;

  const subirPlano = async (p: Partida, archivo: File) => {
    if (!pedido || leyendo) return;
    setLeyendo(p.id);
    setError('');
    try {
      const form = new FormData();
      form.set('proyecto_id', pedido.id);
      form.set('partida_id', p.id);
      form.set('plano', archivo);
      const d = await pedir<{ clave: string; origen: 'guardado' | 'ia'; advertencias: string[] }>(`${RUTA}/leer`, { method: 'POST', body: form });
      setNombres(n => ({ ...n, [d.clave]: n[d.clave] || p.descripcion }));
      // Todas las partidas con esa misma clave usan el plano recién leído
      setPlanos(a => ({ ...a, ...Object.fromEntries((pedido.partidas).filter(x => x.id === p.id || (x.clavePlano === d.clave && !a[x.id])).map(x => [x.id, d.clave])) }));
      setNotas(n => ({ ...n, [p.id]: [d.origen === 'ia' ? 'Plano leído.' : '', ...d.advertencias].filter(Boolean).join(' ') }));
    } catch (e) {
      setError(`${p.clave || p.descripcion}: ${mensajeDe(e)}`);
    } finally {
      setLeyendo(null);
    }
  };

  const crear = async () => {
    if (creando) return;
    setCreando(true);
    setError('');
    try {
      const d = await pedir<{ explosion_id: string; materiales: number; avisos: string[] }>(`${RUTA}/confirmar`, json(cuerpo()));
      if (d.avisos.length) setCreada({ id: d.explosion_id, materiales: d.materiales, avisos: d.avisos });
      else onCreada(d.explosion_id);
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setCreando(false);
    }
  };

  const conPlano = pedido?.partidas.filter(p => planos[p.id]).length ?? 0;
  const mermaMala = MERMAS.some(m => aFraccion(mermas[m.id]) === undefined);
  const lista = (pedidos ?? []).filter(p => `${p.codigo} ${p.nombre}`.toLowerCase().includes(filtro.trim().toLowerCase()));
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
            <p className="text-sm font-semibold text-emerald-300">REV-00 (borrador) creada con {creada.materiales} materiales.</p>
            {creada.avisos.map(a => <p key={a} className="text-xs text-amber-300">{a}</p>)}
            <button type="button" className={PRINCIPAL} onClick={() => onCreada(creada.id)}>Abrir hoja de explosión</button>
          </div>
        ) : cargando ? <p className="flex items-center justify-center gap-2 py-12 text-sm text-white/55"><Loader2 className="h-5 w-5 animate-spin" /> Cargando pedido…</p> : (
          <div className="mt-4 space-y-4">
            {paso === 0 && (
              <>
                <p className="text-xs text-white/60">Pedidos activos que todavía no tienen explosión.</p>
                <input value={filtro} onChange={e => setFiltro(e.target.value)} placeholder="Buscar pedido…" aria-label="Buscar pedido" className={CAMPO} />
                {!pedidos ? !error && <p className="py-6 text-center text-sm text-white/50">Cargando…</p> : lista.length === 0 ? <p className="py-6 text-center text-sm text-white/50">{pedidos.length ? 'Ningún pedido coincide.' : 'Todos los pedidos activos ya tienen explosión.'}</p> : (
                  <ul className="max-h-[50vh] space-y-1.5 overflow-y-auto">
                    {lista.map(p => (
                      <li key={p.id}><button type="button" onClick={() => void abrirPedido(p.id)} className="flex min-h-[44px] w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-left text-sm hover:bg-white/[0.08]"><b className="font-mono text-violet-300">{p.codigo}</b><span className="min-w-0 truncate text-white/75">{p.nombre}</span></button></li>
                    ))}
                  </ul>
                )}
              </>
            )}

            {paso === 1 && pedido && (
              <>
                <p className="text-xs text-white/60">Qué plano le toca a cada partida. Los que ya tienen despiece se usan sin volver a leerlos; una partida sin plano no suma materiales.</p>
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
                      onArchivo={f => void subirPlano(p, f)}
                    />
                  ))}
                </ul>
                <Pie>
                  <button type="button" className={SECUNDARIO} disabled={!!leyendo} onClick={() => { setPedido(null); setPaso(0); }}>Cambiar pedido</button>
                  <button type="button" className={PRINCIPAL} disabled={!conPlano || !!leyendo} onClick={() => setPaso(2)}>Continuar ({conPlano} de {pedido.partidas.length} con plano)</button>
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
                    {vista.sinPlano.length > 0 && <Aviso titulo={`Partidas sin plano (${vista.sinPlano.length}): no suman materiales`} lineas={vista.sinPlano.map(p => [p.clave, p.descripcion].filter(Boolean).join(' · '))} />}
                    {vista.delCliente.length > 0 && <Aviso titulo={`Suministrado por el cliente (${vista.delCliente.length}): no se incluye`} lineas={vista.delCliente} />}
                  </>
                )}
                <Pie>
                  <button type="button" className={SECUNDARIO} disabled={creando} onClick={() => setPaso(2)}>Atrás</button>
                  <button type="button" className={PRINCIPAL} disabled={!vista || !alDia || creando || !r?.materiales || r.rojos > 0} onClick={() => void crear()}>
                    {creando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bomb className="h-4 w-4" />} {r?.rojos ? `Resuelve ${r.rojos} rojo${r.rojos === 1 ? '' : 's'} para crear` : 'Crear REV-00 (borrador)'}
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
