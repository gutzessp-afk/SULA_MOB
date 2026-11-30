'use client';

/**
 * Dashboard del ÁREA DE MADERA — /madera
 * ────────────────────────────────────────
 * El mismo Dashboard de producción del admin (src/components/dashboard/DashboardProduccion.tsx) con los
 * colores de madera y ligas a /madera. Datos solo por la API: /api/dashboard/resumen,
 * /api/madera/proyectos, /api/madera/avance y /api/bom?resumen=1.
 * Lo que antes era esta pantalla (compras y almacén) está en /madera/compras.
 *
 * RUTA: src/app/madera/page.tsx
 */

import { useState } from 'react';
import { DashboardProduccion, type Area, type AvanceEstacion, type FuenteDashboard, type Proyecto } from '@/components/dashboard/DashboardProduccion';
import { getAvisos, type AvisoErp } from '@/app/erp/notificaciones-actions';
import { useConsultaPeriodica } from '@/hooks/useConsultaPeriodica';
import { sesionPanel } from './actions';
import { cargarProyectosMadera, pedirApi } from './api';

interface Avance {
  areas: Area[];
  avances: AvanceEstacion[];
  productos: { id: string; proyecto_id: string }[];
  recientes: { area_id: string; created_at: string }[];
}

// Áreas, avances, productos y recientes vienen en una sola respuesta: quien la pida mientras está en curso la comparte
let enCurso: Promise<Avance> | null = null;
const cargarAvance = () => (enCurso ??= pedirApi<Avance>('/api/madera/avance').finally(() => { enCurso = null; }));

const FUENTE: FuenteDashboard = {
  clave: 'madera:',
  proyectos: () => cargarProyectosMadera<Proyecto>(),
  areas: async () => (await cargarAvance()).areas,
  avances: async () => (await cargarAvance()).avances,
  productos: async () => (await cargarAvance()).productos,
  recientes: async () => (await cargarAvance()).recientes,
  nombre: async () => (await sesionPanel())?.nombre ?? '',
};

const TIPO_AVISO: Record<string, string> = {
  bom_pago: 'pagos', bom_almacen: 'almacén', bom_calidad: 'calidad', retraso_material: 'material sin pedir', chat: 'mensajes',
};

export default function MaderaDashboard() {
  // Avisos propios de la sesión (los mismos de la pestaña Avisos de Mobi), no los de toda la planta
  const [avisos, setAvisos] = useState<AvisoErp[]>([]);
  useConsultaPeriodica(async () => {
    const r = await getAvisos();
    if (r.error) console.error('[madera] avisos:', r.error);
    else setAvisos(r.avisos);
  }, 30_000, { eventos: ['notificaciones-actualizadas'] });

  const nuevos = avisos.filter(a => !a.leida);
  const porTipo = new Map<string, number>();
  for (const a of nuevos) { const t = TIPO_AVISO[a.tipo] ?? 'avisos'; porTipo.set(t, (porTipo.get(t) ?? 0) + 1); }

  return (
    <DashboardProduccion
      tema="madera"
      fuente={FUENTE}
      avisos={{
        total: nuevos.length,
        texto: [...porTipo].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${n} de ${t}`).join(', '),
        ver: <span>Míralos en Mobi → Avisos</span>,
      }}
    />
  );
}
