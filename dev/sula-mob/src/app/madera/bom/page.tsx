'use client';

/**
 * BOM 💣 del ÁREA DE MADERA — /madera/bom
 * ────────────────────────────────────────
 * La lista de explosiones del admin (src/components/bom/ListaExplosiones.tsx) en naranja, con:
 *   · 4 números de compras (lo que era "Compras y almacén") y el interruptor Solo madera / Todos
 *   · "Subir archivo sin pedido" (lo que era "Subir archivos")
 *   · los pedidos SIN ALTA en su propio filtro
 * GET /api/bom?sin_explosion=1 cada 30 s (sin Realtime).
 *
 * RUTA: src/app/madera/bom/page.tsx
 */

import { useCallback, useMemo, useState } from 'react';
import { AlertCircle, Bomb, Upload } from 'lucide-react';
import { TemaToggle } from '@/components/TemaToggle';
import { ListaExplosiones, type Explosion } from '@/components/bom/ListaExplosiones';
import { useDatos } from '@/lib/cache-datos';
import { pedirApi } from '../api';
import { avanceDe, dinero, pct, SelectorAlcance, TARJETA, type ExplosionCompras } from '../compras';
import { useRefresco } from '../useRefresco';
import { SubirArchivos } from './SubirArchivos';

type Fila = ExplosionCompras & Explosion;

export default function BomMadera() {
  const { datos, cargando, error, recargar } = useDatos('madera:bom', () => pedirApi<{ explosiones: Fila[]; avisos?: string[] }>('/api/bom?sin_explosion=1'));
  useRefresco(recargar);
  const [soloMadera, setSoloMadera] = useState(true);
  const [subir, setSubir] = useState(false);
  const cerrarSubir = useCallback(() => setSubir(false), []);

  // "Materiales" de cada tarjeta: solo Madera o todos
  const explosiones = useMemo(() => (datos?.explosiones ?? []).map(e => (e.revision ? { ...e, revision: { ...e.revision, lineas: avanceDe(e, soloMadera).total } } : e)), [datos, soloMadera]);
  const t = useMemo(() => (datos?.explosiones ?? []).filter(e => !e.sin_alta).reduce((s, e) => {
    const a = avanceDe(e, soloMadera);
    return {
      total: s.total + a.total, comprados: s.comprados + a.comprados, almacen: s.almacen + a.almacen, sinOc: s.sinOc + a.sin_oc,
      oc: s.oc + (e.ordenes?.total ?? 0), pagado: s.pagado + (e.ordenes?.pagado ?? 0),
    };
  }, { total: 0, comprados: 0, almacen: 0, sinOc: 0, oc: 0, pagado: 0 }), [datos, soloMadera]);

  const numeros = [
    { titulo: 'Comprados', valor: `${pct(t.comprados, t.total)}%`, detalle: `${t.comprados} de ${t.total}` },
    { titulo: 'En almacén', valor: `${pct(t.almacen, t.total)}%`, detalle: `${t.almacen} de ${t.total}` },
    { titulo: 'Sin orden de compra', valor: String(t.sinOc), detalle: 'materiales' },
    { titulo: 'Por pagar', valor: `$${dinero(Math.max(0, t.oc - t.pagado))}`, detalle: `de $${dinero(t.oc)} en OC` },
  ];

  return (
    <div data-perfil="madera" className="space-y-5 sm:space-y-6 max-w-7xl mx-auto px-2 sm:px-0 pb-8">
      <div className={`${TARJETA} relative z-30 px-5 py-5 sm:p-7 flex flex-wrap items-center gap-4`}>
        <div className="w-14 h-14 rounded-2xl bg-amber-950/60 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0"><Bomb className="w-6 h-6" /></div>
        <div className="min-w-[180px] flex-1">
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-wide leading-tight">BOM — Explosión de Material</h1>
          <p className="text-xs sm:text-sm text-white/60 mt-1.5">Selecciona un pedido para ver su explosión de material.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectorAlcance soloMadera={soloMadera} onCambio={setSoloMadera} />
          <button type="button" onClick={() => setSubir(true)} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold">
            <Upload className="w-4 h-4" /> Subir archivo sin pedido
          </button>
          <TemaToggle />
        </div>
      </div>

      {!cargando && !!datos && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
          {numeros.map(n => (
            <div key={n.titulo} className="rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2.5">
              <p className="text-[11px] font-semibold text-white/55">{n.titulo}</p>
              <p className="text-lg font-bold text-white tabular-nums leading-tight">{n.valor} <span className="text-[11px] font-normal text-white/45">{n.detalle}</span></p>
            </div>
          ))}
        </div>
      )}

      {datos?.avisos?.map(a => <p key={a} className="flex items-start gap-1.5 text-xs text-amber-300"><AlertCircle className="w-4 h-4 shrink-0" /> {a}</p>)}
      {error && datos && <p className="flex items-center gap-2 text-sm text-red-300" role="alert"><AlertCircle className="w-4 h-4" /> {error}</p>}

      <ListaExplosiones tema="madera" explosiones={explosiones} cargando={cargando} error={datos ? '' : error} ligaHoja={id => `/madera/bom/${id}`} />

      {subir && <SubirArchivos onCerrar={cerrarSubir} onSubido={() => void recargar()} />}
    </div>
  );
}
