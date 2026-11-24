'use client';

/**
 * RecepcionAlmacen.tsx
 * ────────────────────
 * Usuarios → pestaña "Recepción almacén": los nombres de quién recibe el material en almacén
 * (Pidio, Kevin, Oscar…). Se eligen en la hoja de explosión al registrar una llegada.
 * Agregar, corregir el nombre, desactivar/activar y ordenar (subir/bajar). No se borran, para que el
 * historial siga diciendo quién recibió. API: /api/almacen/receptores (solo admin escribe).
 *
 * RUTA: src/app/admin/usuarios/RecepcionAlmacen.tsx
 */

import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Plus } from 'lucide-react';

interface Receptor { id: string; nombre: string; activo: boolean; orden: number }

export function RecepcionAlmacen() {
  const [lista, setLista] = useState<Receptor[] | null>(null);
  const [error, setError] = useState('');
  const [nuevo, setNuevo] = useState('');
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const res = await fetch('/api/almacen/receptores', { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo leer la lista.');
      setLista(d.receptores ?? []);
      setError('');
    } catch (e) {
      setLista([]);
      setError(e instanceof Error ? e.message : 'No se pudo leer la lista.');
    }
  }, []);

  useEffect(() => { const t = setTimeout(() => void cargar(), 0); return () => clearTimeout(t); }, [cargar]);

  const enviar = async (metodo: 'POST' | 'PATCH', cuerpo: Record<string, unknown>) => {
    setGuardando(true);
    try {
      const res = await fetch('/api/almacen/receptores', { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || 'No se guardó.'); return false; }
      setError('');
      return true;
    } catch {
      setError('No se guardó. Revisa tu conexión.');
      return false;
    } finally {
      await cargar();
      setGuardando(false);
    }
  };

  const agregar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nuevo.trim()) return;
    if (await enviar('POST', { nombre: nuevo })) setNuevo('');
  };

  /** Intercambia el orden con el vecino (arriba o abajo) */
  const mover = async (i: number, paso: -1 | 1) => {
    if (!lista) return;
    const a = lista[i];
    const b = lista[i + paso];
    if (!a || !b) return;
    // Si dos tenían el mismo orden, se separan
    const oa = a.orden === b.orden ? b.orden + paso : b.orden;
    if (await enviar('PATCH', { id: a.id, orden: Math.max(0, oa) })) await enviar('PATCH', { id: b.id, orden: Math.max(0, a.orden) });
  };

  return (
    <section className="bg-[#121824] border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4 max-w-2xl">
      <div>
        <h2 className="text-sm font-bold uppercase text-slate-400">Quién recibe en almacén</h2>
        <p className="text-xs text-slate-500 mt-1">Al registrar que llegó material en la hoja de explosión se elige uno de estos nombres; la fecha y hora se ponen solas. Desactivar a alguien lo quita de la lista sin borrar su historial.</p>
      </div>
      <form onSubmit={agregar} className="flex gap-2">
        <input value={nuevo} onChange={e => setNuevo(e.target.value)} placeholder="Nombre (ej. Kevin)" aria-label="Nombre nuevo" maxLength={60}
          className="flex-1 min-w-0 bg-[#0B0F17] border border-slate-800 rounded-lg p-2.5 text-sm text-white outline-none focus:border-red-500" />
        <button type="submit" disabled={guardando || !nuevo.trim()} className="bg-red-600 hover:bg-red-700 text-white font-semibold text-sm px-4 py-2.5 rounded-lg flex items-center gap-2 disabled:opacity-50">
          {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Agregar
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {lista === null ? (
        <div className="py-6 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-slate-500" /></div>
      ) : !lista.length ? (
        <p className="text-sm text-slate-500">Todavía no hay nombres. ¿Ya se corrió sql/explosion_planta_recepcion_observaciones.sql?</p>
      ) : (
        <ul className="divide-y divide-slate-800/60 rounded-xl border border-slate-800">
          {lista.map((r, i) => (
            <li key={r.id} className="flex items-center gap-2 px-3 py-2">
              <input key={`${r.id}-${r.nombre}`} defaultValue={r.nombre} aria-label={`Nombre de ${r.nombre}`} maxLength={60}
                onBlur={e => { const v = e.target.value.trim(); if (v && v !== r.nombre) void enviar('PATCH', { id: r.id, nombre: v }); else e.target.value = r.nombre; }}
                className={`flex-1 min-w-0 bg-transparent border border-transparent hover:border-slate-700 focus:border-red-500 rounded-md px-2 py-1 text-sm outline-none ${r.activo ? 'text-white' : 'text-slate-500 line-through'}`} />
              <button type="button" disabled={guardando || i === 0} onClick={() => void mover(i, -1)} aria-label={`Subir a ${r.nombre}`} className="p-1.5 rounded-md text-slate-400 hover:text-white disabled:opacity-30"><ArrowUp className="w-4 h-4" /></button>
              <button type="button" disabled={guardando || i === lista.length - 1} onClick={() => void mover(i, 1)} aria-label={`Bajar a ${r.nombre}`} className="p-1.5 rounded-md text-slate-400 hover:text-white disabled:opacity-30"><ArrowDown className="w-4 h-4" /></button>
              <button type="button" disabled={guardando} onClick={() => void enviar('PATCH', { id: r.id, activo: !r.activo })}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-md border ${r.activo ? 'border-emerald-700 text-emerald-400' : 'border-slate-700 text-slate-400'}`}>
                {r.activo ? 'Activo' : 'Inactivo'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
