'use client';

/**
 * Dashboard del admin — /admin/dashboard
 * ──────────────────────────────────────
 * La pantalla es src/components/dashboard/DashboardProduccion.tsx (la comparte con /madera); aquí va lo
 * propio del admin: de dónde salen sus datos, su campana y sus avisos.
 *
 * RUTA: src/app/admin/dashboard/page.tsx
 */

import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { cargarProyectos, cargarTodas } from '@/lib/cache-datos';
import { DashboardProduccion, type Area, type AvanceEstacion, type FuenteDashboard, type Proyecto } from '@/components/dashboard/DashboardProduccion';
import { NotificationBellAdmin, useAvisos, type AvisosAdmin } from '@/components/dashboard/NotificationBellAdmin';
import { tipoDe } from '@/components/dashboard/PanelNotificaciones';
import { obtenerPerfil } from '@/app/admin/perfil/actions';

const SIN_AVISOS: AvisosAdmin = { lista: [], cargando: false, esNueva: () => false, sinLeer: 0, marcarVistas: () => {}, recargar: () => {} };

const FUENTE: FuenteDashboard = {
  clave: '',
  proyectos: () => cargarProyectos<Proyecto>(),
  areas: async () => {
    const { data, error } = await supabase.from('areas').select('*').order('orden', { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as Area[];
  },
  avances: () => cargarTodas<AvanceEstacion>('producto_area_avance'),
  productos: () => cargarTodas<{ id: string; proyecto_id: string }>('proyecto_productos', 'id, proyecto_id'),
  recientes: async () => {
    const { data, error } = await supabase
      .from('avances')
      .select('area_id, created_at')
      .gte('created_at', new Date(Date.now() - 86_400_000).toISOString())
      .limit(1000);
    if (error) throw new Error(error.message);
    return (data ?? []) as { area_id: string; created_at: string }[];
  },
  nombre: async () => (await obtenerPerfil())?.nombre ?? '',
};

export default function DashboardPage() {
  // Los mismos avisos que la campanita del panel (vienen del layout del admin)
  const avisos = useAvisos() ?? SIN_AVISOS;

  // Avisos sin leer de la campana, por tipo ("2 de pagos, 1 de almacén")
  const nuevos = avisos.lista.filter(avisos.esNueva);
  const porTipo = new Map<string, number>();
  for (const n of nuevos) { const t = tipoDe(n).plural; porTipo.set(t, (porTipo.get(t) ?? 0) + 1); }

  return (
    <DashboardProduccion
      tema="admin"
      fuente={FUENTE}
      avisos={{
        total: nuevos.length,
        texto: [...porTipo].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${n} de ${t}`).join(', '),
        ver: <Link href="/admin/notificaciones" className="font-semibold text-[var(--d-acento-texto)] hover:underline">Ver →</Link>,
      }}
      campana={<NotificationBellAdmin avisos={avisos} />}
    />
  );
}
