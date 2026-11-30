'use client';

/**
 * BOM — Lista de Explosiones — /admin/bom
 * ────────────────────────────────────────
 * Explosiones de material de los pedidos activos (los terminados al 100% no aparecen).
 * Al hacer clic en una se abre su espacio de trabajo, /admin/bom/[id].
 *
 * Soltar el PDF de un plano en la pantalla abre el asistente con el pedido sugerido por su clave.
 *
 * Con ?proyecto=UUID (el 💣 de Proyectos) abre directo la explosión de ese proyecto,
 * creándola si todavía no existe. Con ?desde_plano=UUID abre el asistente "Crear explosión desde plano".
 *
 * RUTA: src/app/admin/bom/page.tsx
 */

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Bomb, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { ExplosionDesdePlano } from '@/components/bom/ExplosionDesdePlano';
import { PortalPanel } from '@/components/PortalPanel';
import { ListaExplosiones, type Explosion } from '@/components/bom/ListaExplosiones';
import { useRecargaAgrupada } from '@/hooks/useRecargaAgrupada';

const TARJETA = 'rounded-[20px] sm:rounded-[26px] border border-white/20 bg-white/[0.05] shadow-[0_32px_90px_-28px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-[1.7]';

const Cargando = () => (
  <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 text-blue-400 animate-spin" /></div>
);

/* useSearchParams necesita un límite de Suspense */
export default function BomListaPage() {
  return (
    <Suspense fallback={<Cargando />}>
      <BomLista />
    </Suspense>
  );
}

function BomLista() {
  const router = useRouter();
  const parametros = useSearchParams();
  const proyectoParam = parametros.get('proyecto');
  // ?desde_plano=UUID (👁 de Proyectos) abre el asistente con ese pedido; '' = cerrado
  const planoParam = parametros.get('desde_plano') ?? '';
  const [asistente, setAsistente] = useState<{ archivo?: File } | null>(planoParam ? {} : null);
  const [arrastrando, setArrastrando] = useState(false);
  const [avisoArrastre, setAvisoArrastre] = useState('');
  const contador = useRef(0);
  const [explosiones, setExplosiones] = useState<Explosion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  /* ── ?proyecto=UUID → abrir (o crear) la explosión de ese proyecto ── */
  useEffect(() => {
    if (!proyectoParam) return;
    let vigente = true;
    fetch('/api/bom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proyecto_id: proyectoParam }),
    })
      .then(res => res.json())
      .then(d => {
        if (!vigente) return;
        if (d.explosion?.id) router.replace(`/admin/bom/${d.explosion.id}`);
        else router.replace('/admin/bom');
      })
      .catch(() => { if (vigente) router.replace('/admin/bom'); });
    return () => { vigente = false; };
  }, [proyectoParam, router]);

  /* ── Cargar ── */
  const cargar = useCallback(async () => {
    try {
      const res = await fetch('/api/bom', { cache: 'no-store' });
      if (!res.ok) throw new Error('Error al cargar BOM');
      const d = await res.json();
      setExplosiones(d.explosiones || []);
      setError('');
    } catch {
      setError('No se pudieron cargar las explosiones de material.');
    } finally {
      setCargando(false);
    }
  }, []);

  /* ── Supabase real-time ──
     Carga al abrir y recarga (agrupando eventos seguidos) con cada cambio y al reconectarse. */
  const recargar = useRecargaAgrupada(cargar, 500);
  useEffect(() => {
    const ch = supabase
      .channel('bom-lista-rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bom_explosiones' }, recargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bom_detalles' }, recargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bom_revisiones' }, recargar)
      .subscribe(status => { if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR') recargar(); });
    // Primera carga de inmediato, sin esperar a que se conecte el tiempo real
    const primera = setTimeout(() => void cargar(), 0);
    return () => { clearTimeout(primera); void supabase.removeChannel(ch); };
  }, [cargar, recargar]);

  /* ── Soltar el PDF de un plano en cualquier parte de la lista ── */
  const abierto = !!asistente;
  useEffect(() => {
    if (proyectoParam || abierto) return;
    const conArchivos = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const entra = (e: DragEvent) => { if (!conArchivos(e)) return; e.preventDefault(); contador.current++; setArrastrando(true); };
    const sobre = (e: DragEvent) => { if (conArchivos(e)) e.preventDefault(); };
    const sale = () => { contador.current = Math.max(0, contador.current - 1); if (!contador.current) setArrastrando(false); };
    const suelta = (e: DragEvent) => {
      if (!conArchivos(e)) return;
      e.preventDefault();
      contador.current = 0;
      setArrastrando(false);
      const pdfs = Array.from(e.dataTransfer?.files ?? []).filter(f => /\.pdf$/i.test(f.name));
      setAvisoArrastre(!pdfs.length ? 'Suelta el PDF de un plano.' : pdfs.length > 1 ? `Se tomó ${pdfs[0].name}: suelta un plano a la vez.` : '');
      if (pdfs.length) setAsistente({ archivo: pdfs[0] });
    };
    window.addEventListener('dragenter', entra);
    window.addEventListener('dragover', sobre);
    window.addEventListener('dragleave', sale);
    window.addEventListener('drop', suelta);
    return () => {
      window.removeEventListener('dragenter', entra);
      window.removeEventListener('dragover', sobre);
      window.removeEventListener('dragleave', sale);
      window.removeEventListener('drop', suelta);
    };
  }, [proyectoParam, abierto]);

  if (proyectoParam) return <Cargando />;

  return (
    <div className="space-y-6 sm:space-y-8 max-w-7xl mx-auto px-2 sm:px-0 pb-8">

      {/* ═══ HEADER ═══ */}
      <div className={`${TARJETA} relative overflow-hidden px-5 py-6 sm:p-8 flex flex-wrap items-center gap-5 lg:pl-16`}>
        <div className="w-14 h-14 rounded-2xl bg-amber-950/60 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
          <Bomb className="w-6 h-6" />
        </div>
        <div className="min-w-[180px] flex-1">
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-wide leading-tight">BOM — Explosión de Material</h1>
          <p className="text-xs sm:text-sm text-white/60 mt-1.5 leading-relaxed">Selecciona un pedido para iniciar o continuar su explosión de material.</p>
        </div>
        <button type="button" onClick={() => setAsistente({})} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-violet-600 px-4 text-xs font-semibold text-white hover:bg-violet-500 sm:text-sm">
          <Bomb className="h-4 w-4 shrink-0" /> Crear explosión desde plano
        </button>
      </div>

      {avisoArrastre && <p role="status" className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">{avisoArrastre}</p>}
      {arrastrando && (
        <PortalPanel>
          <div className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center bg-violet-950/70 p-6 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-violet-400 bg-black/30 px-10 py-12 text-center">
              <Bomb className="h-14 w-14 text-violet-300" />
              <p className="text-xl font-bold text-white">Suelta el plano para generar su explosión</p>
            </div>
          </div>
        </PortalPanel>
      )}
      {asistente && (
        <ExplosionDesdePlano
          proyectoInicial={planoParam || undefined}
          archivo={asistente.archivo}
          onCerrar={() => { setAsistente(null); if (planoParam) router.replace('/admin/bom'); }}
          onCreada={id => router.push(`/admin/bom/${id}`)}
        />
      )}

      <ListaExplosiones explosiones={explosiones} cargando={cargando} error={error} ligaHoja={id => `/admin/bom/${id}`} />
    </div>
  );
}
