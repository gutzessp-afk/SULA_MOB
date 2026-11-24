'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { Layers, Plus, UserCheck, Edit3, Trash2, AlertCircle, Loader2, Percent, GripVertical, ChevronUp, ChevronDown } from 'lucide-react';

interface Usuario { id: string; nombre: string; apellidos?: string; }
interface Area {
  id: string;
  nombre: string;
  descripcion?: string;
  peso: number;
  responsable_id?: string;
  activo: boolean;
  /** Lugar de la estación en el flujo de producción (1, 2, 3...) */
  orden: number;
  usuarios?: Usuario | null;
}

// DICCIONARIO COMPLETO DE IMÁGENES TÉCNICAS
const defaultAreaImages: Record<string, string> = {
  'corte de tubo': '/images/corte_tubo.webp',
  'corte tubo': '/images/corte_tubo.webp',
  'doblez': '/images/dobles.webp',
  'dobles': '/images/dobles.webp',
  'corte de lamina': '/images/corte_lamina.webp',
  'corte de lámina': '/images/corte_lamina.webp',
  'corte lamina': '/images/corte_lamina.webp',
  'corte de laser': '/images/cortelaser.webp',
  'corte de láser': '/images/cortelaser.webp',
  'corte laser': '/images/cortelaser.webp',
  'soldadura': '/images/soldadura.webp',
  'soldadura y pulido': '/images/soldadura.webp',
  'soldaduraa': '/images/soldadura.webp',
  'punteado': '/images/punteado.webp',
  'alambrón': '/images/alambron.webp',
  'alambron': '/images/alambron.webp',
  'troquel': '/images/troquel.webp',
  'troquelado': '/images/troquel.webp',
  'pintura': '/images/pintura.webp',
  'empaque': '/images/empaque.webp',
  'corte de madera': '/images/corte_madera2.webp',
  'corte madera': '/images/corte_madera2.webp',
  'madera': '/images/corte_madera2.webp',
  'instalaciones': '/images/instalaciones.webp',
};

// HELPER CON FALLBACK INTELIGENTE
const getAreaImage = (nombreArea: string): string => {
  if (!nombreArea) return '/images/nueva.webp';
  const normalized = nombreArea.trim().toLowerCase();

  if (defaultAreaImages[normalized]) {
    return defaultAreaImages[normalized];
  }

  if (normalized.includes('laser') || normalized.includes('láser')) return '/images/cortelaser.webp';
  if (normalized.includes('puntead')) return '/images/punteado.webp';
  if (normalized.includes('troquel')) return '/images/troquel.webp';
  if (normalized.includes('madera')) return '/images/corte_madera2.webp';
  if (normalized.includes('tubo')) return '/images/corte_tubo.webp';
  if (normalized.includes('lamina') || normalized.includes('lámina')) return '/images/corte_lamina.webp';
  if (normalized.includes('soldad') || normalized.includes('pulid')) return '/images/soldadura.webp';
  if (normalized.includes('doble')) return '/images/dobles.webp';
  if (normalized.includes('pintur')) return '/images/pintura.webp';
  if (normalized.includes('empaq')) return '/images/empaque.webp';
  if (normalized.includes('alambr')) return '/images/alambron.webp';

  return '/images/nueva.webp';
};

export default function ActividadesPage() {
  const [areas, setAreas] = useState<Area[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [peso, setPeso] = useState<number>(15);
  const [responsableId, setResponsableId] = useState('');

  // Arrastrar para reordenar (computadora) y flechas (celular, donde no hay arrastre nativo)
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fetchUsuarios = useCallback(async () => {
    const { data } = await supabase.from('usuarios').select('id, nombre, apellidos').eq('activo', true);
    if (data) setUsuarios(data as Usuario[]);
  }, []);

  const fetchAreas = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');

    try {
      const { data: areasData, error: areasError } = await supabase
        .from('areas')
        .select(`*, usuarios!areas_responsable_id_fkey (id, nombre, apellidos)`)
        .order('orden', { ascending: true });

      if (areasError) {
        const { data: fallbackData } = await supabase.from('areas').select('*').order('orden', { ascending: true });
        setAreas((fallbackData || []) as Area[]);
      } else {
        setAreas((areasData || []) as Area[]);
      }
    } catch (err) {
      const error = err as Error;
      setErrorMsg('Error al consultar las áreas: ' + error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    async function init() {
      await fetchUsuarios();
      if (isMounted) await fetchAreas();
    }
    void init();
    return () => { isMounted = false; };
  }, [fetchUsuarios, fetchAreas]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!nombre.trim()) return;

    try {
      // Una estación nueva entra al final del flujo
      const maxOrden = areas.reduce((max, a) => Math.max(max, a.orden || 0), 0);
      const payload = {
        nombre: nombre.trim(),
        descripcion: descripcion.trim() || null,
        peso: peso || 0,
        responsable_id: responsableId ? responsableId : null,
        activo: true,
        ...(editingId ? {} : { orden: maxOrden + 1 }),
      };

      if (editingId) {
        const { error } = await supabase.from('areas').update(payload).eq('id', editingId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('areas').insert([payload]);
        if (error) throw error;
      }

      resetForm();
      void fetchAreas();
    } catch (err) {
      const error = err as Error;
      alert('No se pudo guardar el área: ' + error.message);
    }
  }

  /** Mueve una estación al lugar de otra y guarda solo las que cambiaron de número */
  async function handleReorder(fromId: string, toId: string) {
    if (fromId === toId || saving) return;
    const items = [...areas];
    const fromIdx = items.findIndex(a => a.id === fromId);
    const toIdx = items.findIndex(a => a.id === toId);
    if (fromIdx === -1 || toIdx === -1) return;

    const [moved] = items.splice(fromIdx, 1);
    items.splice(toIdx, 0, moved);
    const reordered = items.map((item, i) => ({ ...item, orden: i + 1 }));
    const cambiadas = reordered.filter(a => areas.find(x => x.id === a.id)?.orden !== a.orden);
    setAreas(reordered); // se ve al instante; si falla el guardado se recarga lo de la base

    setSaving(true);
    const resultados = await Promise.all(cambiadas.map(a => supabase.from('areas').update({ orden: a.orden }).eq('id', a.id)));
    const fallo = resultados.find(r => r.error);
    if (fallo) {
      setErrorMsg('No se pudo guardar el orden: ' + fallo.error!.message);
      void fetchAreas();
    }
    setSaving(false);
  }

  /** Flechas: sube o baja una estación un lugar */
  const mover = (index: number, paso: -1 | 1) => {
    const destino = areas[index + paso];
    if (destino) void handleReorder(areas[index].id, destino.id);
  };

  function handleStartEdit(area: Area) {
    setEditingId(area.id);
    setNombre(area.nombre);
    setDescripcion(area.descripcion || '');
    setPeso(area.peso || 0);
    setResponsableId(area.responsable_id || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetForm() {
    setEditingId(null);
    setNombre('');
    setDescripcion('');
    setPeso(15);
    setResponsableId('');
  }

  async function handleDeleteArea(area: Area) {
    if (!confirm(`¿Estás seguro de eliminar el área "${area.nombre}"?`)) return;

    const { error } = await supabase.from('areas').delete().eq('id', area.id);
    if (error) {
      alert('No se puede eliminar la estación si tiene referencias asociadas.');
    } else {
      void fetchAreas();
    }
  }

  const totalPeso = areas.reduce((acc, curr) => acc + (Number(curr.peso) || 0), 0);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-8">
      <div 
        className="sula-oscuro relative overflow-hidden rounded-[26px] border border-white/20 bg-white/[0.05] p-6 sm:p-8 shadow-[0_32px_90px_-28px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-[1.7] flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-cover bg-center"
        style={{ backgroundImage: `linear-gradient(to right, rgba(11,15,23,0.95), rgba(18,24,36,0.8)), url('/images/nuevap.webp')` }}
      >
        <div>
          <h1 className="text-2xl font-bold text-white tracking-wide">Configuración de Áreas y Ponderación</h1>
          <p className="text-xs text-white/65 mt-1">Asigna el porcentaje de importancia de cada estación dentro del flujo del 100%. Arrastra las tarjetas (o usa las flechas) para ordenar el flujo de producción.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {saving && (
            <div className="bg-emerald-500/20 border border-emerald-400/30 px-3 py-2 rounded-2xl backdrop-blur-md text-xs text-emerald-300 flex items-center gap-2 animate-pulse" role="status">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Guardando orden...
            </div>
          )}
          <div className="bg-white/10 border border-white/15 px-4 py-2 rounded-2xl backdrop-blur-md text-xs text-white flex items-center gap-2">
            <Percent className="w-4 h-4 text-emerald-400" />
            <span>Suma total configurada: <strong className="text-emerald-400 font-mono text-sm">{totalPeso}%</strong></span>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-500/20 border border-red-400/35 p-4 rounded-2xl flex items-center gap-3 text-sm text-red-100 backdrop-blur-sm">
          <AlertCircle className="w-5 h-5 text-red-300 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* FORMULARIO */}
      <form onSubmit={handleSubmit} className="relative overflow-hidden rounded-[26px] border border-white/20 bg-white/[0.05] p-6 shadow-[0_32px_90px_-28px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-[1.7] space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-white/60">
          {editingId ? 'Editar Área / Estación' : 'Registrar Nueva Estación'}
        </h2>
        
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <input
            type="text"
            placeholder="Nombre estación (Ej: Corte tubo)"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            className="h-[48px] rounded-2xl border border-white/20 bg-white/[0.07] px-4 text-sm text-white outline-none focus:border-white/50"
            required
          />
          <input
            type="text"
            placeholder="Descripción..."
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            className="h-[48px] rounded-2xl border border-white/20 bg-white/[0.07] px-4 text-sm text-white outline-none focus:border-white/50"
          />
          <div className="relative flex items-center">
            <input
              type="number"
              step="0.1"
              min="0"
              max="100"
              placeholder="Peso % (Ej: 25)"
              value={peso}
              onChange={(e) => setPeso(parseFloat(e.target.value) || 0)}
              className="w-full h-[48px] rounded-2xl border border-white/20 bg-white/[0.07] px-4 text-sm text-white outline-none focus:border-white/50 pr-8"
              required
            />
            <span className="absolute right-3 text-xs text-white/50 font-bold">%</span>
          </div>

          <select
            value={responsableId}
            onChange={(e) => setResponsableId(e.target.value)}
            className="h-[48px] rounded-2xl border border-white/20 bg-[#121824] px-4 text-sm text-white outline-none focus:border-white/50"
          >
            <option value="">Sin responsable</option>
            {usuarios.map((u) => (
              <option key={u.id} value={u.id}>{u.nombre} {u.apellidos || ''}</option>
            ))}
          </select>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="bg-white/10 hover:bg-white/20 text-white font-semibold text-xs px-4 py-2.5 rounded-xl border border-white/10"
            >
              Cancelar
            </button>
          )}
          <button
            type="submit"
            className="bg-white text-neutral-900 hover:bg-white/90 font-bold text-xs px-6 py-2.5 rounded-xl flex items-center gap-2 shadow-lg shadow-black/30"
          >
            <Plus className="w-4 h-4" />
            {editingId ? 'Guardar Estación' : 'Crear Estación'}
          </button>
        </div>
      </form>

      {/* LISTADO DE ÁREAS CON SUS RESPECTIVAS IMÁGENES */}
      {loading ? (
        <div className="flex justify-center items-center py-20 text-white/50 gap-3">
          <Loader2 className="w-6 h-6 animate-spin text-red-500" />
          <span>Cargando estaciones de planta...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {areas.map((a, i) => {
            const bgImg = getAreaImage(a.nombre);
            const destino = overId === a.id && dragId !== null && dragId !== a.id;
            return (
              <div
                key={a.id}
                draggable={!saving}
                onDragStart={(e) => { setDragId(a.id); e.dataTransfer.effectAllowed = 'move'; }}
                onDragEnd={() => { setDragId(null); setOverId(null); }}
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (overId !== a.id) setOverId(a.id); }}
                onDragLeave={() => setOverId(o => (o === a.id ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragId && dragId !== a.id) void handleReorder(dragId, a.id);
                  setDragId(null); setOverId(null);
                }}
                className={`relative overflow-hidden rounded-[26px] border bg-white/[0.05] shadow-[0_32px_90px_-28px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-[1.7] flex flex-col justify-between cursor-grab active:cursor-grabbing transition-all duration-300 ease-out ${
                  !a.activo ? 'opacity-50' : ''
                } ${
                  destino ? 'border-emerald-400/60 scale-[1.03] shadow-2xl shadow-emerald-500/20' : 'border-white/20 hover:border-white/40'
                } ${dragId === a.id ? 'opacity-40 ring-2 ring-emerald-400/40' : ''}`}
              >
                <div 
                  className="sula-oscuro h-36 bg-cover bg-center relative p-4 flex justify-between items-start"
                  style={{ backgroundImage: `linear-gradient(to bottom, rgba(11,15,23,0.3), rgba(18,24,36,0.9)), url('${bgImg}')` }}
                >
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-xl bg-black/60 backdrop-blur-md flex items-center justify-center text-red-400 border border-white/10">
                      <Layers className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-mono font-bold text-white/80 bg-black/50 backdrop-blur-md px-2 py-1 rounded-lg border border-white/10" title="Lugar en el flujo de producción">
                      #{i + 1}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 backdrop-blur-md">
                      Peso: {a.peso}%
                    </span>
                    <div className="hidden sm:flex w-8 h-8 rounded-xl bg-black/40 backdrop-blur-md items-center justify-center text-white/50 hover:text-white/80 border border-white/10 transition-colors cursor-grab active:cursor-grabbing" title="Arrastra para cambiar el orden" aria-hidden="true">
                      <GripVertical className="w-4 h-4" />
                    </div>
                  </div>
                </div>

                <div className="p-6 space-y-4 flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="text-lg font-bold text-white">{a.nombre}</h3>
                    <p className="text-xs text-white/60 mt-1 leading-relaxed min-h-[32px]">
                      {a.descripcion || 'Sin descripción.'}
                    </p>
                  </div>

                  <div className="bg-white/[0.07] border border-white/10 p-3 rounded-2xl flex items-center justify-between text-xs text-white/70">
                    <span className="flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-white/50" /> Encargado:
                    </span>
                    <span className="font-semibold text-white">
                      {a.usuarios ? `${a.usuarios.nombre} ${a.usuarios.apellidos || ''}` : 'Sin asignar'}
                    </span>
                  </div>

                  <div className="flex justify-end items-center gap-2 pt-2 border-t border-white/10">
                    {/* Flechas para ordenar: funcionan también con el dedo */}
                    <div className="mr-auto flex gap-1">
                      <button
                        type="button"
                        onClick={() => mover(i, -1)}
                        disabled={i === 0 || saving}
                        aria-label={`Subir ${a.nombre}`}
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-white/60 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:hover:bg-transparent"
                      >
                        <ChevronUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => mover(i, 1)}
                        disabled={i === areas.length - 1 || saving}
                        aria-label={`Bajar ${a.nombre}`}
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-white/60 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:hover:bg-transparent"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleStartEdit(a)}
                      className="p-2 text-white/70 hover:text-white hover:bg-white/10 rounded-xl text-xs flex items-center gap-1 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteArea(a)}
                      className="p-2 text-red-300 hover:text-red-100 hover:bg-red-500/20 rounded-xl text-xs flex items-center gap-1 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Eliminar
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}