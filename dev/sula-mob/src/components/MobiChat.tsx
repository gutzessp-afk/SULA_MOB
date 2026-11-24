'use client';

/**
 * MobiChat.tsx — Mobi flotante. Con `chat` (admin, /erp, /madera) la ventana tiene 3 pestañas:
 *   Mobi (el asistente, sin cambios) · Mensajes (chat entre perfiles) · Avisos (las de la campana)
 * y el robot lleva un globito rojo con mensajes + avisos sin leer (consulta cada 30 s, pausada con la
 * pestaña del navegador oculta). En celular la ventana con pestañas abre a pantalla completa.
 * Sin `chat` (operador) queda solo el asistente, como siempre.
 * La campana de /erp abre una conversación con el evento de ventana 'mobi-abrir' { conversacionId }.
 * Sonido (src/lib/sonidos.ts): si en la consulta del globito subieron los mensajes suena el tono de
 * chat; si subieron los avisos, el de aviso. No suena en la primera consulta (lo viejo sin leer) ni con
 * 🔕. Esa consulta sigue cada 30 s aunque la pestaña esté oculta, y el título queda "(n) SULA MOB".
 * Cambio de usuario en otra pestaña (la cookie es una para todo el navegador): el layout pasa
 * `usuarioPagina` (con quién se dibujó la página) y cada respuesta del chat trae `yo` (la sesión del
 * servidor). Si no coinciden — o llega el aviso por BroadcastChannel('sula-sesion') — Mobi deja de
 * mostrar el chat, vacía lo que tenía y pone a todo lo ancho "Cambiaste de usuario… [Recargar]".
 *
 * RUTA: src/components/MobiChat.tsx
 */

import { useState, useRef, useEffect, useCallback, FormEvent } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, BellOff, Bot, MessageCircle, Minus, Send, X } from 'lucide-react';
import { playMobiBienvenida, playMobiDing, playMobiPop } from '@/lib/mobiSound';
import { guardarSonido, prepararSonidos, sonarAviso, sonarMensaje, sonidoActivo, usarSonidoDe } from '@/lib/sonidos';
import { escucharSesion } from '@/lib/sesion-canal';
import { MobiMensajes } from '@/components/mobi/MobiMensajes';
import { MobiAvisos, type BaseMobi } from '@/components/mobi/MobiAvisos';
import MobiRobot from './MobiRobot';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  /** Saludo y avisos de error: se muestran en el chat pero no se mandan como historial */
  local?: boolean;
}

const SALUDO_RESPALDO = '¡Hola! 👋 Soy Mobi, tu asistente de SULA MOB. ¿En qué te puedo ayudar?';

/** Hoja de explosión (admin, madera, ERP y "Subir archivos"): ahí Mobi va chico y se puede esconder */
const RUTA_BOM = /\/bom\/[^/]+$|^\/madera\/subir/;

/** Globito rojo con el total sin leer */
function Globito({ n, className = '' }: { n: number; className?: string }) {
  if (!n) return null;
  return (
    <span aria-label={`${n} sin leer`} className={`pointer-events-none absolute flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white shadow ring-2 ring-white/80 ${className}`}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

const NOMBRE_ROL: Record<string, string> = { admin: 'Admin', compras: 'Compras', finanzas: 'Finanzas', almacen: 'Almacén', madera: 'Madera', operador: 'Operador' };

/** La página quedó con otro usuario: se cambió (o se cerró) la sesión en otra pestaña */
export type Desfase = { tipo: 'cambio'; nombre?: string; rol?: string } | { tipo: 'cierre' };

export default function MobiChat({ chat, usuarioPagina = null }: { chat?: BaseMobi; usuarioPagina?: string | null } = {}) {
  // robot: cuerpo completo con el letrero de bienvenida al cargar · head: cabeza flotante · chat: ventana abierta
  // oculto: solo una pestañita en la orilla (dentro del BOM, para no tapar la barra ni la esquina de la tabla)
  const [estado, setChatState] = useState<'robot' | 'head' | 'chat' | 'oculto'>('robot');
  const enBom = RUTA_BOM.test(usePathname() ?? '');
  // En el BOM no se muestra el robot grande: directo la cabeza chica
  const chatState = enBom && estado === 'robot' ? 'head' : !enBom && estado === 'oculto' ? 'head' : estado;
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const saludoPedido = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Pestañas (solo con chat): asistente · mensajes · avisos
  const [pestana, setPestana] = useState<'mobi' | 'mensajes' | 'avisos'>('mobi');
  const [sinLeer, setSinLeer] = useState<{ mensajes: number; avisos: number }>({ mensajes: 0, avisos: 0 });
  const [yoNombre, setYoNombre] = useState<string | null>(null);
  const [conSonido, setConSonido] = useState(() => (typeof window === 'undefined' ? true : sonidoActivo()));
  const avisosAntes = useRef<number | null>(null);
  const [abrirConv, setAbrirConv] = useState<string | null>(null);
  const [salto, setSalto] = useState(false);
  const mensajesAntes = useRef<number | null>(null);
  const [desfase, setDesfase] = useState<Desfase | null>(null);
  const router = useRouter();

  /** Lo que llegó del servidor es de otro usuario: se deja de mostrar el chat y se vacía lo que había */
  const marcarDesfase = useCallback((d: Desfase) => {
    setDesfase(d);
    setSinLeer({ mensajes: 0, avisos: 0 });
    setYoNombre(null);
    setAbrirConv(null);
    mensajesAntes.current = null;
    avisosAntes.current = null;
  }, []);

  // Globito: mensajes + avisos sin leer. Si llegaron mensajes nuevos, el robot salta una vez (sin sonido)
  const contar = useCallback(async () => {
    if (!chat) return;
    try {
      const res = await fetch('/api/chat/no-leidos', { cache: 'no-store' });
      // Sin sesión: se cerró en otra pestaña
      if (res.status === 401) { if (usuarioPagina) marcarDesfase({ tipo: 'cierre' }); return; }
      if (!res.ok) return;
      const d = await res.json();
      if (usuarioPagina && d.yo?.id && String(d.yo.id) !== String(usuarioPagina)) {
        marcarDesfase({ tipo: 'cambio', nombre: d.yo.nombre, rol: d.yo.rol });
        return;
      }
      const mensajes = Number(d.mensajes) || 0;
      const avisos = Number(d.avisos) || 0;
      // Solo lo que llega DESPUÉS de la primera consulta suena (lo viejo sin leer no)
      if (mensajesAntes.current !== null && mensajes > mensajesAntes.current) {
        setSalto(true);
        setTimeout(() => setSalto(false), 1600);
        sonarMensaje();
      }
      if (avisosAntes.current !== null && avisos > avisosAntes.current) sonarAviso();
      mensajesAntes.current = mensajes;
      avisosAntes.current = avisos;
      setSinLeer({ mensajes, avisos });
      if (typeof d.yoNombre === 'string') setYoNombre(d.yoNombre);
    } catch {
      // Sin conexión: se queda el último conteo
    }
  }, [chat, usuarioPagina, marcarDesfase]);

  // El ajuste de sonido es de este usuario (mobi_sonido:<id>)
  useEffect(() => {
    if (!chat || !usuarioPagina) return;
    usarSonidoDe(usuarioPagina);
    const t = setTimeout(() => setConSonido(sonidoActivo()), 0);
    return () => clearTimeout(t);
  }, [chat, usuarioPagina]);

  // Otra pestaña inició o cerró sesión: aviso al instante, sin esperar la siguiente consulta
  useEffect(() => {
    if (!chat || !usuarioPagina) return;
    return escucharSesion(m => {
      if (m.tipo === 'cierre') marcarDesfase({ tipo: 'cierre' });
      else if (m.id && String(m.id) !== String(usuarioPagina)) marcarDesfase({ tipo: 'cambio', nombre: m.nombre, rol: m.rol });
    });
  }, [chat, usuarioPagina, marcarDesfase]);
  // Cada 30 s aunque la pestaña esté oculta (para que suene en otra pestaña); al regresar, recuenta ya
  useEffect(() => {
    if (!chat) return;
    prepararSonidos();
    const primera = setTimeout(() => void contar(), 0);
    const cada = setInterval(() => void contar(), 30_000);
    const alVolver = () => { if (document.visibilityState === 'visible') void contar(); };
    const alAvisar = () => void contar();
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('notificaciones-actualizadas', alAvisar);
    return () => {
      clearTimeout(primera);
      clearInterval(cada);
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('notificaciones-actualizadas', alAvisar);
    };
  }, [chat, contar]);

  // La campana (u otra parte) pide abrir una conversación
  useEffect(() => {
    if (!chat) return;
    const abrir = (e: Event) => {
      const id = (e as CustomEvent<{ conversacionId?: string }>).detail?.conversacionId;
      if (!id) return;
      setAbrirConv(id);
      setPestana('mensajes');
      setChatState('chat');
    };
    window.addEventListener('mobi-abrir', abrir);
    return () => window.removeEventListener('mobi-abrir', abrir);
  }, [chat]);
  const totalSinLeer = chat && !desfase ? sinLeer.mensajes + sinLeer.avisos : 0;

  // Aviso a todo lo ancho (página y Mobi): la pantalla quedó con otro usuario
  const aviso = desfase ? (
    <div role="alert" className="fixed inset-x-0 top-0 z-[90] flex flex-wrap items-center justify-center gap-x-4 gap-y-2 bg-amber-500 px-4 py-2.5 text-center text-sm font-semibold text-slate-950 shadow-lg">
      <span>
        {desfase.tipo === 'cierre'
          ? 'Se cerró la sesión en otra pestaña.'
          : <>Cambiaste de usuario en otra pestaña{desfase.nombre ? <> (ahora eres <b>{desfase.nombre}{desfase.rol ? ` · ${NOMBRE_ROL[desfase.rol] ?? desfase.rol}` : ''}</b>)</> : ''}. Recarga para continuar.</>}
      </span>
      <button type="button" onClick={() => (desfase.tipo === 'cierre' ? router.push('/login') : window.location.reload())}
        className="rounded-lg bg-slate-950 px-3 py-1 text-xs font-bold text-white hover:bg-slate-800">
        {desfase.tipo === 'cierre' ? 'Ir al login' : 'Recargar'}
      </button>
    </div>
  ) : null;

  // Título de la pestaña: "(2) SULA MOB" mientras haya no leídos; vuelve al de la página al llegar a 0
  const tituloOriginal = useRef<string | null>(null);
  useEffect(() => {
    if (!chat) return;
    if (tituloOriginal.current === null) tituloOriginal.current = document.title;
    document.title = totalSinLeer ? `(${totalSinLeer > 99 ? '99+' : totalSinLeer}) SULA MOB` : tituloOriginal.current;
  }, [chat, totalSinLeer]);
  useEffect(() => () => { if (tituloOriginal.current !== null) document.title = tituloOriginal.current; }, []);

  const alternarSonido = () => { const v = !conSonido; setConSonido(v); guardarSonido(v); };

  // Sonido y voz de entrada, una sola vez y con un pequeño retraso para que primero se vea el robot.
  // Si el navegador bloquea el audio al cargar, suenan con la primera interacción.
  // El nombre se pide al servidor (la cookie de sesión es httpOnly); si tarda, saluda sin nombre.
  useEffect(() => {
    const nombre: Promise<string> = fetch('/api/mobi')
      .then((res) => res.json())
      .then((data) => (typeof data?.nombre === 'string' ? data.nombre : ''))
      .catch(() => '');
    const conLimite = Promise.race([
      nombre,
      new Promise<string>((resolve) => setTimeout(() => resolve(''), 2000)),
    ]);
    let cancelar = () => {};
    const timer = setTimeout(() => {
      cancelar = playMobiBienvenida(conLimite);
    }, 500);
    return () => {
      clearTimeout(timer);
      cancelar();
    };
  }, []);

  // El robot completo saluda unos segundos y se reduce a la cabeza
  useEffect(() => {
    if (chatState !== 'robot') return;
    const timer = setTimeout(() => setChatState('head'), 4000);
    return () => clearTimeout(timer);
  }, [chatState]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading, chatState]);

  useEffect(() => {
    if (chatState === 'chat' && !isLoading) inputRef.current?.focus();
  }, [chatState, isLoading]);

  // La primera vez que se abre, pide el saludo con el nombre y el resumen del día.
  // El nombre lo pone el servidor: la cookie de sesión es httpOnly y aquí no se puede leer.
  async function openChat() {
    setChatState('chat');
    playMobiPop();
    if (saludoPedido.current) return;
    saludoPedido.current = true;

    setIsLoading(true);
    let saludo = SALUDO_RESPALDO;
    try {
      const res = await fetch('/api/mobi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'greeting' }),
      });
      const data = await res.json();
      if (data.ok && data.reply) saludo = data.reply;
    } catch {
      // Sin conexión: se queda el saludo genérico
    }
    setMessages((prev) => [{ role: 'assistant', content: saludo, local: true }, ...prev]);
    setIsLoading(false);
    playMobiDing();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;

    const updatedMessages: Message[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(updatedMessages);
    setInput('');
    setIsLoading(true);

    const responder = (content: string, local = false) =>
      setMessages((prev) => [...prev, { role: 'assistant', content, local }]);

    try {
      const res = await fetch('/api/mobi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: updatedMessages
            .filter((m) => !m.local)
            .map(({ role, content }) => ({ role, content })),
        }),
      });

      const data = await res.json();

      if (data.ok) {
        responder(data.reply);
        playMobiDing();
      } else {
        responder(data.error || 'Ups, algo salió mal. Intenta de nuevo. 😅', true);
      }
    } catch {
      responder('No pude conectarme. Revisa tu conexión a internet. 🔌', true);
    } finally {
      setIsLoading(false);
    }
  }

  if (chatState === 'robot') {
    return (<>
      {aviso}
      <button
        onClick={() => setChatState('head')}
        className="fixed bottom-6 right-6 z-50 animate-in fade-in slide-in-from-bottom-4 duration-700"
        aria-label="Minimizar a Mobi"
      >
        <MobiRobot variant="full" />
        <Globito n={totalSinLeer} className="right-2 top-6" />
      </button>
    </>);
  }

  if (chatState === 'oculto') {
    return (<>
      {aviso}
      <button
        onClick={() => setChatState('head')}
        className="fixed bottom-28 right-0 z-50 rounded-l-lg bg-blue-600/85 px-1.5 py-2 text-[10px] font-bold text-white shadow-lg hover:bg-blue-500 [writing-mode:vertical-rl]"
        aria-label="Mostrar a Mobi"
      >
        Mobi{totalSinLeer ? ` · ${totalSinLeer > 99 ? '99+' : totalSinLeer}` : ''}
      </button>
    </>);
  }

  if (chatState === 'head') {
    if (enBom) {
      // Dentro del BOM: cabeza más chica en la esquina, con botón para esconderla
      return (<>
      {aviso}
        <div className="fixed bottom-3 right-3 z-50 h-10 w-10">
          {/* La cabeza mide 56 px: se dibuja al 71% dentro de un cuadro de 40 px */}
          <button onClick={openChat} className={`block h-14 w-14 origin-top-left scale-[0.714] transition-transform hover:scale-[0.8] ${salto ? 'animate-bounce' : ''}`} aria-label={totalSinLeer ? `Abrir Mobi (${totalSinLeer} sin leer)` : 'Abrir chat con Mobi'}>
            <MobiRobot variant="head" />
          </button>
          <Globito n={totalSinLeer} className="-right-2 -top-2" />
          <button
            onClick={() => setChatState('oculto')}
            className="absolute -top-2 -left-2 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--m-borde)] bg-[var(--m-barra)] text-[var(--m-texto-2)] hover:text-[var(--m-texto)]"
            aria-label="Esconder a Mobi"
            title="Esconder a Mobi (queda una pestaña en la orilla)"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
    </>);
    }
    return (<>
      {aviso}
      <button
        onClick={openChat}
        className={`fixed bottom-6 right-6 z-50 transition-transform animate-in fade-in zoom-in-50 duration-500 hover:scale-110 active:scale-95 ${salto ? 'animate-bounce' : ''}`}
        aria-label={totalSinLeer ? `Abrir Mobi (${totalSinLeer} sin leer)` : 'Abrir chat con Mobi'}
      >
        <MobiRobot variant="head" />
        <Globito n={totalSinLeer} className="-right-1 -top-1" />
      </button>
    </>);
  }

  return (<>
      {aviso}
    <div className={`fixed bottom-4 right-4 z-50 flex max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] flex-col ${chat ? 'h-[580px] w-[400px] max-sm:inset-0 max-sm:h-auto max-sm:max-h-none max-sm:w-auto max-sm:max-w-none max-sm:rounded-none' : 'h-[520px] w-[380px]'} overflow-hidden rounded-2xl border border-[var(--m-borde)] bg-[var(--m-ventana)] shadow-[var(--m-sombra)] backdrop-blur-xl animate-in fade-in slide-in-from-bottom-4 duration-300 sm:bottom-6 sm:right-6`}>
      <div className="flex items-center justify-between border-b border-[var(--m-borde)] bg-gradient-to-r from-blue-600/90 to-blue-800/90 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="relative flex h-9 w-9 items-center justify-center rounded-full bg-black/25">
            <MobiRobot variant="mini" />
            <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-blue-800 bg-green-400" />
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Mobi</p>
            <p className="text-[10px] text-white/60">Asistente SULA MOB • En línea</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {chat && (
            <button type="button" onClick={alternarSonido} aria-pressed={!conSonido} title={conSonido ? 'Silenciar sonidos' : 'Activar sonidos'}
              aria-label={conSonido ? 'Silenciar sonidos de Mobi' : 'Activar sonidos de Mobi'}
              className="rounded-lg p-1.5 text-white/70 transition-all hover:bg-white/10 hover:text-white">
              {conSonido ? <Bell className="h-[17px] w-[17px]" /> : <BellOff className="h-[17px] w-[17px]" />}
            </button>
          )}
          <button
            onClick={() => setChatState('head')}
            className="rounded-lg p-1.5 text-white/60 transition-all hover:bg-white/10 hover:text-white"
            aria-label="Minimizar chat"
          >
            <Minus className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>

      {chat && (
        <div role="tablist" aria-label="Secciones de Mobi" className="flex gap-1 border-b border-[var(--m-borde)] bg-[var(--m-barra)] p-1.5">
          {([['mobi', 'Mobi', Bot, 0], ['mensajes', 'Mensajes', MessageCircle, sinLeer.mensajes], ['avisos', 'Avisos', Bell, sinLeer.avisos]] as const).map(([id, nombre, Icono, n]) => (
            <button key={id} type="button" role="tab" aria-selected={pestana === id} onClick={() => { setPestana(id); if (id !== 'mensajes') setAbrirConv(null); }}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${pestana === id ? 'bg-blue-600 text-white' : 'text-[var(--m-texto-2)] hover:bg-[var(--m-globo)] hover:text-[var(--m-texto)]'}`}>
              <Icono className="h-3.5 w-3.5" /> {nombre}
              {n > 0 && <span className={`rounded-full px-1.5 text-[10px] font-bold ${pestana === id ? 'bg-white/25 text-white' : 'bg-red-600 text-white'}`}>{n > 99 ? '99+' : n}</span>}
            </button>
          ))}
        </div>
      )}

      {chat && desfase && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-[var(--m-texto)]">
          <p className="font-semibold">{desfase.tipo === 'cierre' ? 'Se cerró la sesión.' : 'Esta pestaña quedó con otro usuario.'}</p>
          <p className="text-xs text-[var(--m-texto-2)]">Por seguridad no se muestran mensajes ni avisos hasta que recargues.</p>
        </div>
      )}
      {chat && !desfase && pestana === 'mensajes' && (
        <MobiMensajes yoNombre={yoNombre} abrirId={abrirConv} usuarioPagina={usuarioPagina} onCambio={() => void contar()}
          onDesfase={yo => marcarDesfase({ tipo: 'cambio', nombre: yo.nombre, rol: yo.rol })} />
      )}
      {chat && !desfase && pestana === 'avisos' && (
        <MobiAvisos onCambio={() => void contar()} onAbrirConversacion={id => { setAbrirConv(id); setPestana('mensajes'); }} />
      )}

      {(!chat || (!desfase && pestana === 'mobi')) && (<>
      <div className="mobi-scroll flex-1 space-y-3 overflow-y-auto p-4">
        {messages.map((msg, i) => (
          <div
            key={i}
            className={`flex animate-in fade-in slide-in-from-bottom-2 duration-200 ${
              msg.role === 'user' ? 'justify-end' : 'justify-start'
            }`}
          >
            {msg.role === 'assistant' && (
              <div className="mr-2 mt-1 shrink-0">
                <MobiRobot variant="mini" />
              </div>
            )}
            <div
              className={`max-w-[78%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-gradient-to-br from-blue-500 to-blue-700 text-white shadow-lg shadow-blue-500/20'
                  : 'border border-[var(--m-borde)] bg-[var(--m-globo)] text-[var(--m-globo-texto)]'
              }`}
            >
              {msg.content}
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex items-start justify-start animate-in fade-in duration-200">
            <div className="mr-2 mt-1 shrink-0">
              <MobiRobot variant="mini" />
            </div>
            <div className="rounded-2xl border border-[var(--m-borde)] bg-[var(--m-globo)] px-4 py-3">
              <div className="flex gap-1">
                <span className="h-2 w-2 animate-bounce rounded-full bg-blue-400" style={{ animationDelay: '0ms' }} />
                <span className="h-2 w-2 animate-bounce rounded-full bg-blue-400" style={{ animationDelay: '150ms' }} />
                <span className="h-2 w-2 animate-bounce rounded-full bg-blue-400" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleSubmit} className="border-t border-[var(--m-borde)] bg-[var(--m-barra)] p-3">
        <div className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Escribe tu pregunta..."
            maxLength={500}
            disabled={isLoading}
            className="min-w-0 flex-1 rounded-full border border-[var(--m-borde)] bg-[var(--m-campo)] px-4 py-2.5 text-[13px] text-[var(--m-texto)] placeholder:text-[var(--m-placeholder)] outline-none transition-all focus:border-blue-500/40 focus:shadow-[0_0_12px_rgba(59,130,246,0.3)] disabled:opacity-40"
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-white shadow-lg shadow-blue-500/20 transition-all hover:shadow-blue-500/40 disabled:opacity-30 disabled:shadow-none"
            aria-label="Enviar mensaje"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
      </>)}
    </div>
    </>);
}
