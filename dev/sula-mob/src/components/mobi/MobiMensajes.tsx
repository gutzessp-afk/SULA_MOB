'use client';

/**
 * MobiMensajes.tsx
 * ────────────────
 * Pestaña "Mensajes" de Mobi: chat entre perfiles (admin, compras, finanzas, almacén, madera).
 *   · Lista: CANALES (Materiales) · RECIENTES (directas con mensajes) · PERFILES (todos los usuarios activos
 *     de los 5 roles que están en Auth, por perfil: Admin, Compras, Finanzas, Almacén, Madera; yo no salgo).
 *     Clic en una persona abre su directa o la crea en ese momento (nunca se duplica). Buscador en las 3.
 *   · Conversación: burbujas (mías a la derecha en azul, sin nombre; las del otro a la izquierda en gris,
 *     con avatar, nombre y perfil; aviso automático al centro en ámbar). El lado lo decide SOLO `mio`,
 *     que calcula el servidor con la sesión. Encabezado con "Tú: <usuario>". Hora, separador de día, "Visto",
 *     mensajes del sistema con su etiqueta, "Cargar anteriores" (50 en 50), Enter envía y
 *     Shift+Enter salta de línea, 2,000 caracteres, "Reintentar" si no se guardó,
 *     PED-1234 / P-3492 se vuelven link a su explosión y "📎 Pedido" para elegirlo.
 * Todo por /api/chat/* (src/lib/chat.ts): el navegador no lee las tablas del chat.
 * Consulta periódica (sin Realtime): lista cada 10 s, conversación abierta cada 4 s; se pausa con
 * la pestaña del navegador oculta (useConsultaPeriodica).
 * El texto se muestra como texto: los links se arman con componentes, nunca con HTML.
 *
 * RUTA: src/components/mobi/MobiMensajes.tsx
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, Hash, Loader2, Paperclip, RotateCcw, Search, Send, X } from 'lucide-react';
import { useConsultaPeriodica } from '@/hooks/useConsultaPeriodica';
import { etiquetaDia, horaCorta, tiempoRelativo, diaMx } from '@/components/mobi/tiempo';
import { sonarMensaje } from '@/lib/sonidos';

const MAX = 2000;

const NOMBRE_ROL: Record<string, string> = { admin: 'Admin', compras: 'Compras', finanzas: 'Finanzas', almacen: 'Almacén', madera: 'Madera' };
/** Fondo del avatar por perfil */
const AVATAR_ROL: Record<string, string> = {
  admin: 'bg-violet-600', compras: 'bg-emerald-600', finanzas: 'bg-blue-600', almacen: 'bg-amber-600', madera: 'bg-orange-600',
};
const MISMO_GRUPO_MS = 3 * 60_000;
/** Orden de los grupos de PERFILES */
const ORDEN_ROLES = ['admin', 'compras', 'finanzas', 'almacen', 'madera'] as const;

const COLOR_ROL: Record<string, string> = {
  admin: 'bg-violet-500/15 text-violet-600',
  compras: 'bg-emerald-500/15 text-emerald-600',
  finanzas: 'bg-blue-500/15 text-blue-600',
  almacen: 'bg-amber-500/15 text-amber-700',
  madera: 'bg-orange-500/15 text-orange-700',
};

interface Mensaje {
  id: number; autorId: string | null; autorNombre: string; autorRol: string; sistema: boolean
  texto: string; proyectoId: string | null; createdAt: string
  /** Calculado en el servidor: lo mandó la sesión */
  mio: boolean
  remitente: { nombre: string; rol: string } | null
}
interface Conversacion {
  id: string; tipo: 'directa' | 'canal'; nombre: string; rol: string | null; otroId: string | null
  ultimo: Mensaje | null; noLeidos: number; fecha: string
}
interface Persona { id: string; nombre: string; rol: string }
interface Pedido { proyectoId: string; codigo: string; nombre: string; explosionId: string | null }
interface Pendiente { tempId: string; texto: string; proyectoId: string | null; estado: 'enviando' | 'error'; error?: string }

export interface Yo { id: string; nombre: string; rol: string }

/** Error de la API con su estado y lo que respondió (409 = la sesión cambió) */
class ErrorApi extends Error {
  constructor(mensaje: string, public status: number, public datos: { yo?: Yo }) { super(mensaje) }
}

/** fetch JSON que lanza el error del servidor como texto */
async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  } catch {
    throw new Error('Sin conexión con el servidor.');
  }
  const datos = await res.json().catch(() => ({}));
  if (!res.ok) throw new ErrorApi(datos.error || `Error ${res.status}`, res.status, datos);
  return datos as T;
}

type Pedir = <T>(url: string, init?: RequestInit) => Promise<T>;

function PastillaRol({ rol }: { rol: string | null }) {
  if (!rol) return null;
  return <span className={`shrink-0 rounded-full px-1.5 py-px text-[9.5px] font-bold ${COLOR_ROL[rol] ?? 'bg-[var(--m-globo)] text-[var(--m-texto-2)]'}`}>{NOMBRE_ROL[rol] ?? rol}</span>;
}

/** Número de un código de pedido: "PED-0002" → 2, "P-3492" → 3492 */
const numeroPedido = (codigo: string) => Number(codigo.replace(/\D/g, '')) || null;

/** Texto con links: PED-1234 / P-3492 → /ir/bom (cada perfil cae en su panel) y URLs http(s) */
function TextoConLinks({ texto, pedidos }: { texto: string; pedidos: Pedido[] }) {
  const porNumero = useMemo(() => new Map(pedidos.map(p => [numeroPedido(p.codigo), p])), [pedidos]);
  const partes: ReactNode[] = [];
  const re = /\b(?:PED|P)-\d{1,6}\b|https?:\/\/[^\s<>"]+/gi;
  let ultimo = 0;
  for (const m of texto.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > ultimo) partes.push(texto.slice(ultimo, i));
    const t = m[0];
    if (/^https?:/i.test(t)) {
      // Ligas a una explosión (las nuevas /ir/bom/<id> y las viejas /admin/bom/<id>): siempre por /ir/bom,
      // que manda a cada perfil a SU panel (nadie que no sea admin abre /admin)
      const bom = /\/(?:admin|ir)\/bom\/([0-9a-f-]{36})/i.exec(t);
      partes.push(bom
        ? <Link key={i} href={`/ir/bom/${bom[1]}`} className="font-semibold underline underline-offset-2">ver explosión</Link>
        : <a key={i} href={t} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 break-all">{t}</a>);
    } else {
      const p = porNumero.get(numeroPedido(t));
      const href = p?.explosionId ? `/ir/bom/${p.proyectoId}` : null;
      partes.push(href ? <Link key={i} href={href} className="font-semibold underline underline-offset-2">{t}</Link> : t);
    }
    ultimo = i + t.length;
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo));
  return <>{partes}</>;
}

export function MobiMensajes({ yoNombre, abrirId, onCambio, usuarioPagina, onDesfase }: {
  /** Con qué usuario se dibujó la página (el layout); cada respuesta se compara con `yo` */
  usuarioPagina: string | null;
  /** La respuesta es de otro usuario (cambió la sesión en otra pestaña): MobiChat deja de mostrar el chat */
  onDesfase: (yo: Yo) => void;
  /** Nombre con el que escribe la sesión ("Tú: …") */
  yoNombre: string | null;
  /** Conversación que se pidió abrir desde un aviso */
  abrirId: string | null;
  /** Avisa a MobiChat para recontar el globito */
  onCambio: () => void;
}) {
  const [vista, setVista] = useState<'lista' | 'conv'>(abrirId ? 'conv' : 'lista');
  const [convId, setConvId] = useState<string | null>(abrirId);
  const [convs, setConvs] = useState<Conversacion[] | null>(null);
  const [error, setError] = useState('');
  const [buscar, setBuscar] = useState('');
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [personas, setPersonas] = useState<Persona[] | null>(null);

  // Si un aviso pide abrir otra conversación mientras la pestaña ya estaba montada
  const [abrirPrevio, setAbrirPrevio] = useState(abrirId);
  if (abrirId !== abrirPrevio) {
    setAbrirPrevio(abrirId);
    if (abrirId) { setConvId(abrirId); setVista('conv'); }
  }

  /** api() + revisa que la respuesta sea del mismo usuario de la página (si no, no se muestra nada) */
  const pedir = useCallback<Pedir>(async <T,>(url: string, init?: RequestInit) => {
    try {
      const d = await api<T & { yo?: Yo }>(url, init);
      if (usuarioPagina && d.yo?.id && String(d.yo.id) !== String(usuarioPagina)) {
        onDesfase(d.yo);
        throw new Error('La sesión cambió en otra pestaña. Recarga la página.');
      }
      return d;
    } catch (e) {
      if (e instanceof ErrorApi && e.status === 409 && e.datos.yo) onDesfase(e.datos.yo);
      throw e;
    }
  }, [usuarioPagina, onDesfase]);

  const cargarConvs = useCallback(async () => {
    try {
      const d = await pedir<{ conversaciones: Conversacion[] }>('/api/chat/conversaciones');
      setConvs(d.conversaciones);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron leer las conversaciones.');
      setConvs(prev => prev ?? []);
    }
  }, [pedir]);
  useConsultaPeriodica(cargarConvs, vista === 'lista' ? 10_000 : null, { recargarCon: vista });

  // Perfiles: todos los usuarios activos de los 5 roles que están en Auth (sin mí), una vez
  useEffect(() => {
    let vivo = true;
    void api<{ usuarios: Persona[] }>('/api/chat/usuarios')
      .then(d => { if (vivo) setPersonas(d.usuarios); })
      .catch(e => { if (vivo) { setPersonas([]); setError(e instanceof Error ? e.message : 'No se pudo leer la lista de personas.'); } });
    return () => { vivo = false; };
  }, []);

  // Pedidos para los links y el botón "📎 Pedido" (una vez)
  useEffect(() => {
    let vivo = true;
    void api<{ pedidos: Pedido[] }>('/api/chat/pedidos').then(d => { if (vivo) setPedidos(d.pedidos); }).catch(() => { /* sin links de pedido */ });
    return () => { vivo = false; };
  }, []);

  const abrirConv = (id: string) => { setConvId(id); setVista('conv'); };
  const actual = convs?.find(c => c.id === convId) ?? null;

  // Clic en una persona: abre su directa (o la crea en ese momento; nunca se duplica)
  const [abriendo, setAbriendo] = useState<string | null>(null);
  const escribirA = async (p: Persona) => {
    const existente = convs?.find(c => c.tipo === 'directa' && c.otroId === p.id);
    if (existente) { abrirConv(existente.id); return; }
    setAbriendo(p.id);
    try {
      const d = await pedir<{ conversacionId: string }>('/api/chat/conversaciones', { method: 'POST', body: JSON.stringify({ usuarioId: p.id }) });
      void cargarConvs();
      abrirConv(d.conversacionId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo abrir la conversación.');
    } finally {
      setAbriendo(null);
    }
  };

  if (vista === 'conv' && convId) {
    const persona = actual?.otroId ? personas?.find(p => p.id === actual.otroId) : undefined;
    return (
      <Conversacion
        key={convId} id={convId} titulo={actual?.nombre ?? persona?.nombre ?? 'Conversación'} rol={actual?.rol ?? persona?.rol ?? null} tipo={actual?.tipo ?? 'directa'}
        yoNombre={yoNombre} pedidos={pedidos} pedir={pedir} usuarioPagina={usuarioPagina}
        onVolver={() => { setVista('lista'); void cargarConvs(); onCambio(); }} onLeido={onCambio}
      />
    );
  }

  const t = buscar.trim().toLowerCase();
  const coincide = (texto: string) => !t || texto.toLowerCase().includes(t);
  const canales = (convs ?? []).filter(c => c.tipo === 'canal' && coincide(c.nombre));
  // Recientes: directas que ya tienen mensajes
  const recientes = (convs ?? []).filter(c => c.tipo === 'directa' && c.ultimo && coincide(`${c.nombre} ${NOMBRE_ROL[c.rol ?? ''] ?? ''}`));
  const noLeidosDe = new Map((convs ?? []).filter(c => c.tipo === 'directa' && c.otroId).map(c => [c.otroId as string, c.noLeidos]));
  const grupos = ORDEN_ROLES
    .map(rol => ({ rol, gente: (personas ?? []).filter(p => p.rol === rol && coincide(`${p.nombre} ${NOMBRE_ROL[rol]}`)) }))
    .filter(g => g.gente.length);
  const nada = convs !== null && personas !== null && !canales.length && !recientes.length && !grupos.length;

  const renglonConv = (c: Conversacion) => (
    <li key={c.id}>
      <button type="button" onClick={() => abrirConv(c.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--m-globo)]">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${c.tipo === 'canal' ? 'bg-blue-600' : AVATAR_ROL[c.rol ?? ''] ?? 'bg-slate-500'}`}>
          {c.tipo === 'canal' ? <Hash className="h-4 w-4" /> : c.nombre.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={`truncate text-[13px] text-[var(--m-texto)] ${c.noLeidos ? 'font-bold' : 'font-semibold'}`}>{c.nombre}</span>
            <PastillaRol rol={c.rol} />
            <span className="ml-auto shrink-0 text-[10px] text-[var(--m-texto-2)]">{c.ultimo ? tiempoRelativo(c.ultimo.createdAt) : ''}</span>
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <span className={`min-w-0 flex-1 truncate text-xs ${c.noLeidos ? 'text-[var(--m-texto)]' : 'text-[var(--m-texto-2)]'}`}>
              {c.ultimo ? `${c.ultimo.sistema ? '⚠ ' : c.ultimo.mio ? 'Tú: ' : c.tipo === 'canal' ? `${c.ultimo.autorNombre.split(' ')[0]}: ` : ''}${c.ultimo.texto.replace(/\s+/g, ' ')}` : 'Sin mensajes'}
            </span>
            {c.noLeidos > 0 && <span className="shrink-0 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{c.noLeidos > 99 ? '99+' : c.noLeidos}</span>}
          </span>
        </span>
      </button>
    </li>
  );
  const titulo = (txt: string) => <p className="px-4 pb-1 pt-3 text-[10px] font-extrabold uppercase tracking-wider text-[var(--m-texto-2)]">{txt}</p>;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-[var(--m-borde)] p-3">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--m-texto-2)]" />
          <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar por nombre…" aria-label="Buscar canal o persona"
            className="w-full rounded-lg border border-[var(--m-borde)] bg-[var(--m-campo)] py-1.5 pl-8 pr-2 text-[13px] text-[var(--m-texto)] outline-none placeholder:text-[var(--m-placeholder)] focus:border-blue-500/50 max-sm:text-base" />
        </label>
      </div>
      <div className="mobi-scroll min-h-0 flex-1 overflow-y-auto pb-2">
        {error && <p role="alert" className="px-4 py-3 text-xs text-red-500">{error}</p>}
        {convs === null || personas === null ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-blue-500" /></div>
        ) : nada ? (
          !error && <p className="px-4 py-10 text-center text-xs text-[var(--m-texto-2)]">{t ? 'Nada con ese nombre.' : 'No hay con quién chatear todavía.'}</p>
        ) : (<>
          {canales.length > 0 && (<>{titulo('Canales')}<ul className="divide-y divide-[var(--m-borde)]">{canales.map(renglonConv)}</ul></>)}
          {recientes.length > 0 && (<>{titulo('Recientes')}<ul className="divide-y divide-[var(--m-borde)]">{recientes.map(renglonConv)}</ul></>)}
          {grupos.length > 0 && titulo('Perfiles')}
          {grupos.map(g => (
            <div key={g.rol}>
              <p className="px-4 pb-0.5 pt-2 text-[11px] font-bold text-[var(--m-texto)]">{NOMBRE_ROL[g.rol]}</p>
              <ul>
                {g.gente.map(p => {
                  const n = noLeidosDe.get(p.id) ?? 0;
                  return (
                    <li key={p.id}>
                      <button type="button" disabled={!!abriendo} onClick={() => void escribirA(p)} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-[var(--m-globo)] disabled:opacity-60">
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white ${AVATAR_ROL[p.rol] ?? 'bg-slate-500'}`}>{p.nombre.slice(0, 1).toUpperCase()}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold text-[var(--m-texto)]">{p.nombre}</span>
                          <span className="block text-[10.5px] text-[var(--m-texto-2)]">Toca para escribir</span>
                        </span>
                        {abriendo === p.id ? <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                          : n > 0 && <span className="shrink-0 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{n > 99 ? '99+' : n}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </>)}
      </div>
    </div>
  );
}

function Conversacion({ id, titulo, rol, tipo, yoNombre, pedidos, pedir, usuarioPagina, onVolver, onLeido }: {
  id: string; titulo: string; rol: string | null; tipo: 'directa' | 'canal'; yoNombre: string | null
  pedir: Pedir; usuarioPagina: string | null
  pedidos: Pedido[]; onVolver: () => void; onLeido: () => void
}) {
  const [mensajes, setMensajes] = useState<Mensaje[] | null>(null);
  const [pendientes, setPendientes] = useState<Pendiente[]>([]);
  const [vistoHasta, setVistoHasta] = useState<string | null>(null);
  const [hayMas, setHayMas] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState('');
  const [texto, setTexto] = useState('');
  const [proyectoId, setProyectoId] = useState<string | null>(null);
  const [verPedidos, setVerPedidos] = useState(false);
  const [buscarPedido, setBuscarPedido] = useState('');
  const caja = useRef<HTMLDivElement>(null);
  const pegadoAbajo = useRef(true);
  const ultimoId = useRef(0);

  const bajar = () => requestAnimationFrame(() => { const c = caja.current; if (c) c.scrollTop = c.scrollHeight; });

  const marcarLeido = useCallback(async () => {
    try { await pedir('/api/chat/leido', { method: 'POST', body: JSON.stringify({ conversacionId: id }) }); onLeido(); } catch { /* se reintenta en la siguiente consulta */ }
  }, [id, onLeido, pedir]);

  // Primera carga y luego solo lo nuevo (cada 4 s)
  const consultar = useCallback(async () => {
    try {
      const nuevo = ultimoId.current > 0;
      const d = await pedir<{ mensajes: Mensaje[]; vistoHasta: string | null; hayMas: boolean }>(
        `/api/chat/mensajes?conversacion=${encodeURIComponent(id)}${nuevo ? `&despues=${ultimoId.current}` : ''}`,
      );
      setVistoHasta(d.vistoHasta);
      setError('');
      if (!nuevo) { setHayMas(d.hayMas); setMensajes(d.mensajes); bajar(); }
      else if (d.mensajes.length) {
        setMensajes(prev => { const ids = new Set((prev ?? []).map(m => m.id)); return [...(prev ?? []), ...d.mensajes.filter(m => !ids.has(m.id))]; });
        if (pegadoAbajo.current) bajar();
        // Llegó algo de otra persona: un solo sonido; suave si estoy viendo esta conversación
        if (d.mensajes.some(m => !m.mio)) sonarMensaje(document.visibilityState === 'visible');
      }
      if (d.mensajes.length) {
        ultimoId.current = Math.max(ultimoId.current, ...d.mensajes.map(m => m.id));
        void marcarLeido();
      } else if (!nuevo) void marcarLeido();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron leer los mensajes.');
      setMensajes(prev => prev ?? []);
    }
  }, [id, marcarLeido, pedir]);
  useConsultaPeriodica(consultar, 4_000);

  const anteriores = async () => {
    const primero = mensajes?.[0]?.id;
    if (!primero || cargandoMas) return;
    setCargandoMas(true);
    const c = caja.current;
    const alto = c?.scrollHeight ?? 0;
    try {
      const d = await pedir<{ mensajes: Mensaje[]; hayMas: boolean }>(`/api/chat/mensajes?conversacion=${encodeURIComponent(id)}&antes=${primero}`);
      setHayMas(d.hayMas);
      setMensajes(prev => [...d.mensajes, ...(prev ?? [])]);
      // Conserva la posición: lo que se veía sigue en su lugar
      requestAnimationFrame(() => { if (c) c.scrollTop = c.scrollHeight - alto; });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los anteriores.');
    } finally {
      setCargandoMas(false);
    }
  };

  const mandar = async (p: Pendiente) => {
    setPendientes(prev => prev.map(x => (x.tempId === p.tempId ? { ...x, estado: 'enviando', error: undefined } : x)));
    try {
      // usuarioPagina: si la sesión cambió en otra pestaña, el servidor responde 409 y no lo guarda
      const d = await pedir<{ mensaje: Mensaje; aviso?: string }>('/api/chat/mensajes', { method: 'POST', body: JSON.stringify({ conversacionId: id, texto: p.texto, proyectoId: p.proyectoId, usuarioPagina }) });
      setPendientes(prev => prev.filter(x => x.tempId !== p.tempId));
      setMensajes(prev => (prev ?? []).some(m => m.id === d.mensaje.id) ? prev : [...(prev ?? []), d.mensaje]);
      ultimoId.current = Math.max(ultimoId.current, d.mensaje.id);
      if (d.aviso) setError(d.aviso);
      bajar();
    } catch (e) {
      // No se guardó: se queda en rojo con "Reintentar"
      setPendientes(prev => prev.map(x => (x.tempId === p.tempId ? { ...x, estado: 'error', error: e instanceof Error ? e.message : 'No se envió.' } : x)));
    }
  };

  const enviar = () => {
    const limpio = texto.trim();
    if (!limpio || limpio.length > MAX) return;
    const p: Pendiente = { tempId: `t${Date.now()}${Math.random()}`, texto: limpio, proyectoId, estado: 'enviando' };
    setPendientes(prev => [...prev, p]);
    setTexto('');
    setProyectoId(null);
    pegadoAbajo.current = true;
    bajar();
    void mandar(p);
  };

  const teclas = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar(); }
  };

  const elegirPedido = (p: Pedido) => {
    setProyectoId(p.proyectoId);
    setTexto(prev => (prev.includes(p.codigo) ? prev : `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${p.codigo} `));
    setVerPedidos(false);
  };

  const pedidoDe = (pid: string | null) => (pid ? pedidos.find(p => p.proyectoId === pid) ?? null : null);
  const miUltimo = [...(mensajes ?? [])].reverse().find(m => m.mio)?.id ?? null;
  const tb = buscarPedido.trim().toLowerCase();
  const pedidosVisibles = pedidos.filter(p => !tb || `${p.codigo} ${p.nombre}`.toLowerCase().includes(tb)).slice(0, 40);
  const elegido = pedidoDe(proyectoId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-[var(--m-borde)] px-3 py-2">
        <button type="button" onClick={onVolver} aria-label="Regresar a la lista" className="rounded-lg p-1.5 text-[var(--m-texto-2)] hover:bg-[var(--m-globo)]"><ArrowLeft className="h-4 w-4" /></button>
        {tipo === 'canal' && <Hash className="h-4 w-4 shrink-0 text-blue-500" />}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="min-w-0 truncate text-sm font-bold text-[var(--m-texto)]">{titulo}</span>
            <PastillaRol rol={rol} />
          </span>
          {yoNombre && <span className="block truncate text-[10.5px] text-[var(--m-texto-2)]">Tú: {yoNombre}</span>}
        </span>
      </div>

      <div ref={caja} onScroll={e => { const c = e.currentTarget; pegadoAbajo.current = c.scrollHeight - c.scrollTop - c.clientHeight < 60; if (c.scrollTop < 30 && hayMas) void anteriores(); }}
        className="mobi-scroll min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-3">
        {hayMas && (
          <div className="flex justify-center pb-1">
            <button type="button" onClick={() => void anteriores()} disabled={cargandoMas} className="rounded-full border border-[var(--m-borde)] px-3 py-1 text-[11px] font-semibold text-[var(--m-texto-2)] hover:bg-[var(--m-globo)] disabled:opacity-60">
              {cargandoMas ? 'Cargando…' : 'Cargar anteriores'}
            </button>
          </div>
        )}
        {mensajes === null ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-blue-500" /></div>
        ) : !mensajes.length && !pendientes.length ? (
          <p className="py-10 text-center text-xs text-[var(--m-texto-2)]">Escribe el primer mensaje.</p>
        ) : null}
        {(mensajes ?? []).map((m, i) => {
          const previo = mensajes?.[i - 1];
          const nuevoDia = !previo || diaMx(previo.createdAt) !== diaMx(m.createdAt);
          const pedido = pedidoDe(m.proyectoId);
          // Nombre y avatar solo en el primero de una racha del mismo remitente (< 3 min)
          const continua = !!previo && !nuevoDia && !previo.sistema && !m.sistema && previo.autorId === m.autorId
            && Date.parse(m.createdAt) - Date.parse(previo.createdAt) < MISMO_GRUPO_MS;
          const chipPedido = pedido && (
            <Link href={`/ir/bom/${pedido.proyectoId}`}
              className={`mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${m.mio ? 'bg-white/20' : 'bg-[var(--m-campo)]'}`}>
              <Paperclip className="h-3 w-3" /> {pedido.codigo}
            </Link>
          );
          return (
            <Fragment key={m.id}>
              {nuevoDia && <p className="py-1 text-center text-[10.5px] font-semibold text-[var(--m-texto-2)]">{etiquetaDia(m.createdAt)}</p>}
              {m.sistema ? (
                <div className="my-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12.5px] leading-relaxed text-[var(--m-texto)]">
                  <p className="mb-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-600">⚠ SULA MOB · aviso automático</p>
                  <p className="whitespace-pre-wrap break-words"><TextoConLinks texto={m.texto} pedidos={pedidos} /></p>
                  <p className="mt-0.5 text-right text-[10px] text-[var(--m-texto-2)]">{horaCorta(m.createdAt)}</p>
                </div>
              ) : m.mio ? (
                <div className={`flex justify-end ${continua ? '' : 'pt-1'}`}>
                  <div className="max-w-[80%] rounded-2xl rounded-br-md bg-blue-600 px-3 py-1.5 text-[13px] leading-relaxed text-white">
                    <p className="whitespace-pre-wrap break-words"><TextoConLinks texto={m.texto} pedidos={pedidos} /></p>
                    {chipPedido}
                    <p className="text-right text-[10px] text-white/75">{horaCorta(m.createdAt)}</p>
                  </div>
                </div>
              ) : (
                <div className={`flex items-end gap-2 ${continua ? '' : 'pt-1'}`}>
                  {continua
                    ? <span className="w-7 shrink-0" />
                    : (
                      <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center self-start rounded-full text-[11px] font-bold text-white ${AVATAR_ROL[m.autorRol] ?? 'bg-slate-500'}`}>
                        {m.autorNombre.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                  <div className="min-w-0 max-w-[78%]">
                    {!continua && (
                      <p className="mb-0.5 flex items-center gap-1 pl-1 text-[11px] font-semibold text-[var(--m-texto-2)]">
                        <span className="truncate">{m.autorNombre}</span><PastillaRol rol={m.autorRol} />
                      </p>
                    )}
                    <div className="rounded-2xl rounded-bl-md border border-[var(--m-borde)] bg-[var(--m-globo)] px-3 py-1.5 text-[13px] leading-relaxed text-[var(--m-globo-texto)]">
                      <p className="whitespace-pre-wrap break-words"><TextoConLinks texto={m.texto} pedidos={pedidos} /></p>
                      {chipPedido}
                      <p className="text-right text-[10px] text-[var(--m-texto-2)]">{horaCorta(m.createdAt)}</p>
                    </div>
                  </div>
                </div>
              )}
              {m.mio && m.id === miUltimo && tipo === 'directa' && vistoHasta !== null && Date.parse(vistoHasta) >= Date.parse(m.createdAt) && !pendientes.length && (
                <p className="pr-1 text-right text-[10px] font-semibold text-[var(--m-texto-2)]">Visto</p>
              )}
            </Fragment>
          );
        })}
        {pendientes.map(p => (
          <div key={p.tempId} className="flex flex-col items-end gap-0.5">
            <div className={`max-w-[80%] rounded-2xl rounded-br-md px-3 py-1.5 text-[13px] leading-relaxed ${p.estado === 'error' ? 'border border-red-500 bg-red-500/10 text-red-600' : 'bg-blue-600/60 text-white'}`}>
              <p className="whitespace-pre-wrap break-words">{p.texto}</p>
            </div>
            {p.estado === 'enviando'
              ? <span className="text-[10px] text-[var(--m-texto-2)]">Enviando…</span>
              : (
                <span className="flex items-center gap-2 text-[10.5px] text-red-600">
                  No se envió: {p.error}
                  <button type="button" onClick={() => void mandar(p)} className="inline-flex items-center gap-0.5 font-bold underline"><RotateCcw className="h-3 w-3" /> Reintentar</button>
                  <button type="button" onClick={() => setPendientes(prev => prev.filter(x => x.tempId !== p.tempId))} aria-label="Descartar" className="opacity-70 hover:opacity-100"><X className="h-3 w-3" /></button>
                </span>
              )}
          </div>
        ))}
      </div>

      {error && <p role="alert" className="border-t border-[var(--m-borde)] px-3 py-1.5 text-[11px] text-red-500">{error}</p>}

      <div className="relative border-t border-[var(--m-borde)] bg-[var(--m-barra)] p-2.5">
        {verPedidos && (
          <div className="absolute inset-x-2.5 bottom-full mb-1 max-h-64 overflow-hidden rounded-xl border border-[var(--m-borde)] bg-[var(--m-ventana)] shadow-[var(--m-sombra)]">
            <input autoFocus value={buscarPedido} onChange={e => setBuscarPedido(e.target.value)} placeholder="Buscar pedido…" aria-label="Buscar pedido"
              className="w-full border-b border-[var(--m-borde)] bg-transparent px-3 py-2 text-[13px] text-[var(--m-texto)] outline-none placeholder:text-[var(--m-placeholder)] max-sm:text-base" />
            <ul className="mobi-scroll max-h-48 overflow-y-auto">
              {pedidosVisibles.map(p => (
                <li key={p.proyectoId}>
                  <button type="button" onClick={() => elegirPedido(p)} className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-[var(--m-globo)]">
                    <span className="font-mono text-xs font-bold text-[var(--m-texto)]">{p.codigo}</span>
                    <span className="min-w-0 truncate text-[11px] text-[var(--m-texto-2)]">{p.nombre}</span>
                  </button>
                </li>
              ))}
              {!pedidosVisibles.length && <li className="px-3 py-3 text-center text-xs text-[var(--m-texto-2)]">Sin pedidos.</li>}
            </ul>
          </div>
        )}
        {elegido && (
          <span className="mb-1.5 inline-flex items-center gap-1 rounded-md bg-[var(--m-globo)] px-2 py-0.5 text-[11px] font-semibold text-[var(--m-texto)]">
            <Paperclip className="h-3 w-3" /> {elegido.codigo}
            <button type="button" onClick={() => setProyectoId(null)} aria-label="Quitar pedido"><X className="h-3 w-3" /></button>
          </span>
        )}
        <div className="flex items-end gap-2">
          <button type="button" onClick={() => setVerPedidos(v => !v)} aria-expanded={verPedidos} title="Ligar un pedido"
            className="flex h-10 shrink-0 items-center gap-1 rounded-full border border-[var(--m-borde)] px-2.5 text-xs font-semibold text-[var(--m-texto-2)] hover:text-[var(--m-texto)]">
            <Paperclip className="h-3.5 w-3.5" /> Pedido
          </button>
          <textarea value={texto} onChange={e => setTexto(e.target.value.slice(0, MAX + 200))} onKeyDown={teclas} rows={1} placeholder="Escribe un mensaje…" aria-label="Mensaje"
            className="mobi-scroll max-h-28 min-h-10 min-w-0 flex-1 resize-none rounded-2xl border border-[var(--m-borde)] bg-[var(--m-campo)] px-3.5 py-2.5 text-[13px] text-[var(--m-texto)] outline-none placeholder:text-[var(--m-placeholder)] focus:border-blue-500/50 max-sm:text-base"
            style={{ fieldSizing: 'content' } as React.CSSProperties} />
          <button type="button" onClick={enviar} disabled={!texto.trim() || texto.trim().length > MAX} aria-label="Enviar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40">
            <Send className="h-4 w-4" />
          </button>
        </div>
        {texto.length > MAX - 200 && (
          <p className={`mt-1 text-right text-[10.5px] ${texto.trim().length > MAX ? 'font-bold text-red-500' : 'text-[var(--m-texto-2)]'}`}>{texto.trim().length} / {MAX}</p>
        )}
      </div>
    </div>
  );
}
