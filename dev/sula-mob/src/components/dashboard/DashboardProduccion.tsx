'use client';

/**
 * DashboardProduccion.tsx — el Dashboard de producción (admin y área de madera)
 * ──────────────────────────────────────────────────────────────────────────────
 * Layout vertical para trabajar:
 *   saludo (+ línea de avisos nuevos) → "Prioridades de producción" (4 tarjetas que filtran
 *   la tabla "Qué atender hoy") → "Indicadores de entrega" + "Nuevos vs terminados" +
 *   "Dónde está el trabajo" → explosión de material → tabla de proyectos activos →
 *   panal de áreas + matriz proyecto × área.
 * Cada número dice de dónde sale y cuántos se evaluaron; sin datos se dice, nunca un 0 inventado.
 * La parte de arriba sale de /api/dashboard/resumen (calculado en el servidor, con la
 * misma proyección que Mobi) y se ve bien en los 3 temas (variables --d-* de tema.css).
 * Los datos salen de la caché (useDatos): se muestran al instante si ya se habían
 * cargado y se actualizan solos mientras la pestaña está a la vista.
 *
 * Cada panel pasa su `fuente` (de dónde se leen los datos) y su `tema`:
 *   · admin  (src/app/admin/dashboard/page.tsx): sus tablas + Realtime, ligas a /admin.
 *   · madera (src/app/madera/page.tsx): SOLO la API (sin tablas ni Realtime con la llave pública),
 *     consulta cada 30 s, acento naranja (data-perfil="madera") y ligas a /madera. Sin liga a
 *     Terminados (no tiene ese módulo).
 *
 * RUTA: src/components/dashboard/DashboardProduccion.tsx
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDatos } from '@/lib/cache-datos';
import { TemaToggle } from '@/components/TemaToggle';
import { BadgePrioridad } from '@/components/BadgePrioridad';
import { HexagonGrid } from '@/components/dashboard/HexagonGrid';
import { HeatMatrix, type FilaCalor } from '@/components/dashboard/HeatMatrix';
import { StatCards, type StatCard } from '@/components/dashboard/StatCards';
import { QueAtenderHoy } from '@/components/dashboard/QueAtenderHoy';
import { IndicadoresEntrega } from '@/components/dashboard/IndicadoresEntrega';
import { DondeEstaTrabajo } from '@/components/dashboard/DondeEstaTrabajo';
import type { TemaPanel } from '@/components/dashboard/paleta';
import { useResumenBom } from '@/components/admin/EstadoBom';
import { PanelBom } from '@/components/dashboard/PanelBom';
import { EnVivo } from '@/components/EnVivo';
import { useRealtimeAvances } from '@/hooks/useRealtimeAvances';
import { ETIQUETA_ESTADO, estaCancelado, estadoEntrega, fechaEntrega, fechaHoy, fechaLegible, ZONA_HORARIA, type EstadoEntrega } from '@/lib/entregas';
import { Bell, Calendar, Download, RefreshCw } from 'lucide-react';
import type { ResumenDashboard } from '@/app/api/dashboard/resumen/route';

// Recharts pesa ~100 KB: se descarga aparte para que lo demás aparezca primero
const NuevosVsTerminados = dynamic(() => import('@/components/dashboard/NuevosVsTerminados'), {
  ssr: false,
  loading: () => <div className="h-full min-h-[180px] animate-pulse rounded-xl bg-[var(--d-suave)]" />,
});

export interface Proyecto {
  id: string;
  codigo: string;
  nombre: string;
  progreso: number;
  cliente?: string;
  referencia_sucursal?: string | null;
  prioridad?: string;
  created_at?: string;
  descripcion?: string;
  fecha_maxima?: string | null;
  estados?: { nombre: string } | { nombre: string }[] | null;
}

export interface Area {
  id: string;
  nombre: string;
  activo: boolean;
  peso?: number;
}

export interface AvanceEstacion {
  producto_id?: string;
  area_id: string;
  porcentaje: number;
  completado: boolean;
  piezas_totales?: number;
  piezas_completadas?: number;
}

export interface FuenteDashboard {
  /** Prefijo de la caché: los datos de un panel no se mezclan con los del otro */
  clave: string;
  proyectos: () => Promise<Proyecto[]>;
  areas: () => Promise<Area[]>;
  avances: () => Promise<AvanceEstacion[]>;
  productos: () => Promise<{ id: string; proyecto_id: string }[]>;
  /** Avances de las últimas 24 h */
  recientes: () => Promise<{ area_id: string; created_at: string }[]>;
  /** Primer nombre para el saludo ('' si no se sabe) */
  nombre: () => Promise<string>;
}

/** Línea "N avisos nuevos: 2 de pagos, 1 de almacén" */
export interface AvisosNuevos { total: number; texto: string; ver: ReactNode }

const REFRESCO_MS = 60_000;
// Madera no usa Realtime (llave pública): pregunta a la API más seguido
const REFRESCO_MADERA_MS = 30_000;
const MAX_TABLA = 10;
const MAX_ATENDER = 6;
const DIA_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** Filtro de la tabla "Qué atender hoy" (tarjeta elegida) */
type Filtro = 'activos' | 'vencidos' | 'riesgo' | 'semana';

/** Avance de una fila de producto_area_avance (piezas si las tiene; si no, su porcentaje) */
const pctFila = (f: AvanceEstacion) => (f.piezas_totales && f.piezas_totales > 0
  ? Math.min(100, Math.round(((f.piezas_completadas || 0) / f.piezas_totales) * 100))
  : f.porcentaje || (f.completado ? 100 : 0));

/** "Buenos días, Oskar" + "lunes 23 de noviembre"; vacío hasta montar para que no difiera del servidor */
function useSaludo(cargarNombre: () => Promise<string>) {
  const [nombre, setNombre] = useState('');
  const [hora, setHora] = useState<number | null>(null);
  const [fecha, setFecha] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      const ahora = new Date();
      setHora(Number(ahora.toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: ZONA_HORARIA })) % 24);
      setFecha(ahora.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: ZONA_HORARIA }));
    }, 0);
    void cargarNombre().then(n => { if (n) setNombre(n.trim().split(/\s+/)[0]); }).catch(() => { /* sin nombre, solo el saludo */ });
    return () => clearTimeout(t);
  }, [cargarNombre]);
  const saludo = hora === null ? 'Hola' : hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches';
  return { titulo: `${saludo}${nombre ? `, ${nombre}` : ''}`, fecha: fecha.replace(/,/g, '') };
}

/** Resumen de la parte de arriba; lanza error si el endpoint falla (la tarjeta dice "No disponible") */
async function cargarResumen(): Promise<ResumenDashboard> {
  const r = await fetch('/api/dashboard/resumen', { cache: 'no-store' });
  const json = await r.json().catch(() => null);
  if (!r.ok || !json) throw new Error(json?.error || `Error ${r.status} al cargar el resumen`);
  const resumen = json as ResumenDashboard;
  if (resumen.errores?.length) console.error('[dashboard] partes del resumen no disponibles:', resumen.errores);
  return resumen;
}

/** Sección de la parte de arriba: título grande, frase en gris y, a la derecha, una liga */
function Seccion({ titulo, frase, extra, children, retraso = 0 }: { titulo: string; frase?: string; extra?: React.ReactNode; children: React.ReactNode; retraso?: number }) {
  // Columna flexible: un hijo con flex-1 crece hasta la altura de la sección vecina (misma altura por fila)
  return (
    <section className="sula-entrada flex min-w-0 flex-col gap-4" style={{ animationDelay: `${retraso}ms` }}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-1">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-[var(--d-texto)]">{titulo}</h2>
          {frase && <p className="mt-0.5 text-sm text-[var(--d-texto-3)]">{frase}</p>}
        </div>
        {extra}
      </div>
      {children}
    </section>
  );
}

/** Caja con título chico para la gráfica y "Dónde está el trabajo" */
function Caja({ titulo, extra, children, className = '' }: { titulo: string; extra?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={`tarjeta-d flex min-w-0 flex-col rounded-2xl p-4 sm:p-5 ${className}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold text-[var(--d-texto)]">{titulo}</h3>
        {extra}
      </div>
      {children}
    </div>
  );
}

function NoDisponible() {
  return <p className="py-6 text-center text-xs text-[var(--d-texto-3)]">No disponible</p>;
}

/** "jueves 26" a partir de AAAA-MM-DD */
const diaYNumero = (f: string) => `${DIA_SEMANA[new Date(`${f}T12:00:00Z`).getUTCDay()]} ${Number(f.slice(8, 10))}`;
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function DashboardProduccion({ tema, fuente, avisos, campana }: {
  tema: TemaPanel;
  fuente: FuenteDashboard;
  avisos: AvisosNuevos;
  /** Campana del panel (madera ve sus avisos en Mobi) */
  campana?: ReactNode;
}) {
  const router = useRouter();
  const madera = tema === 'madera';
  const datosProyectos = useDatos(`${fuente.clave}proyectos`, fuente.proyectos);
  const datosAreas = useDatos(`${fuente.clave}areas`, fuente.areas);
  const datosAvances = useDatos(`${fuente.clave}avance-areas`, fuente.avances);
  const datosProductos = useDatos(`${fuente.clave}productos-proyecto`, fuente.productos);
  const resumenBom = useResumenBom({ periodica: madera });

  // Ligas del panel: madera nunca sale a /admin. Su pedido abre la explosión; si no tiene, el pedido en solo lectura
  const ligaProyectos = madera ? '/madera/proyectos' : '/admin/proyectos';
  const ligaPedido = (id: string) => (!madera ? `/admin/proyectos/${id}` : resumenBom[id] ? `/madera/bom/${resumenBom[id].id}` : `/madera/proyectos?ver=${id}`);
  const colorCodigo = madera ? 'text-orange-400' : 'text-blue-400';

  // Parte de arriba: prioridades, indicadores de entrega, semanas y áreas
  const datosResumen = useDatos(`${fuente.clave}dashboard-resumen`, cargarResumen);
  const [filtro, setFiltro] = useState<Filtro>('activos');
  const [areaFiltro, setAreaFiltro] = useState<string | null>(null);
  const saludo = useSaludo(fuente.nombre);
  const datosRecientes = useDatos(`${fuente.clave}avances-24h`, fuente.recientes);

  // Los dados de baja (cancelados) no cuentan en nada
  const proyectos = useMemo(() => (datosProyectos.datos ?? []).filter(p => !estaCancelado(p)), [datosProyectos.datos]);
  const areas = useMemo(() => datosAreas.datos ?? [], [datosAreas.datos]);
  const avances = useMemo(() => {
    const todos = datosAvances.datos ?? [];
    if (!datosProyectos.datos || !datosProductos.datos) return todos;
    const visibles = new Set(proyectos.map(p => p.id));
    const fuera = new Set(datosProductos.datos.filter(x => !visibles.has(x.proyecto_id)).map(x => x.id));
    return fuera.size ? todos.filter(f => !f.producto_id || !fuera.has(f.producto_id)) : todos;
  }, [datosAvances.datos, datosProyectos.datos, datosProductos.datos, proyectos]);
  const actualizando = datosProyectos.actualizando || datosAreas.actualizando || datosAvances.actualizando || datosResumen.actualizando;
  const cargandoProyectos = datosProyectos.cargando;

  const fetchMetrics = () => Promise.all([
    datosProyectos.recargar(), datosAreas.recargar(), datosAvances.recargar(),
    datosProductos.recargar(), datosResumen.recargar(), datosRecientes.recargar(),
  ]);

  // En vivo: cuando un operador registra piezas se recarga solo (el refresco de cada minuto queda de respaldo)
  const realtime = useRealtimeAvances(() => void fetchMetrics(), { habilitado: !madera });
  const enVivo = !madera ? realtime : datosResumen.error || datosProyectos.error ? 'desconectado' : datosResumen.actualizadoEn ? 'en_vivo' : 'conectando';

  // Se actualiza solo cada minuto (madera, cada 30 s) mientras la pestaña está a la vista, y al volver a ella
  const sincronizar = useRef(fetchMetrics);
  useEffect(() => {
    sincronizar.current = fetchMetrics;
  });
  useEffect(() => {
    const siVisible = () => { if (document.visibilityState === 'visible') void sincronizar.current(); };
    const intervalo = setInterval(siVisible, madera ? REFRESCO_MADERA_MS : REFRESCO_MS);
    document.addEventListener('visibilitychange', siVisible);
    return () => { clearInterval(intervalo); document.removeEventListener('visibilitychange', siVisible); };
  }, [madera]);

  // Estado de entrega de cada proyecto (misma regla que alertas y calendario)
  const estadoDe = useMemo(() => {
    const mapa = new Map<string, EstadoEntrega>();
    for (const p of proyectos) mapa.set(p.id, estadoEntrega(Number(p.progreso) || 0, fechaEntrega(p)));
    return mapa;
  }, [proyectos]);
  const cuenta = (...estados: EstadoEntrega[]) => proyectos.filter(p => estados.includes(estadoDe.get(p.id)!)).length;

  // Activos: primero los atrasados, luego los que se entregan antes; sin fecha al final
  const activos = useMemo(() => {
    const orden = (p: Proyecto) => (estadoDe.get(p.id) === 'atrasado' ? 0 : 1);
    return proyectos
      .filter(p => { const e = estadoDe.get(p.id); return e === 'en_proceso' || e === 'pendiente' || e === 'atrasado'; })
      .sort((a, b) => orden(a) - orden(b) || (fechaEntrega(a) || '9999').localeCompare(fechaEntrega(b) || '9999') || (Number(b.progreso) || 0) - (Number(a.progreso) || 0));
  }, [proyectos, estadoDe]);
  const topProyectos = activos.slice(0, MAX_TABLA);

  // Rendimiento por área: promedio del avance de cada producto en esa área
  const rendimientoAreas = useMemo(() => areas.map(area => {
    const filas = avances.filter(a => a.area_id === area.id);
    let hechas = 0;
    let totales = 0;
    for (const f of filas) {
      if (f.piezas_totales && f.piezas_totales > 0) {
        totales += f.piezas_totales;
        hechas += Math.min(f.piezas_completadas || 0, f.piezas_totales);
      }
    }
    const rendimiento = filas.length ? Math.round(filas.reduce((s, f) => s + pctFila(f), 0) / filas.length) : 0;
    return { ...area, rendimiento, piezasCompletadas: hechas, piezasTotales: totales, productos: filas.length };
  }), [areas, avances]);

  // Panal: áreas activas en el orden del flujo (el que se define en Áreas), con su actividad de las últimas 24 h
  const estaciones = useMemo(() => {
    const recientes = datosRecientes.datos ?? [];
    return rendimientoAreas
      .filter(a => a.activo)
      .map(a => ({
        id: a.id, nombre: a.nombre, rendimiento: a.rendimiento, hechas: a.piezasCompletadas, totales: a.piezasTotales,
        productos: a.productos, actividad: recientes.filter(x => x.area_id === a.id).length,
      }));
  }, [rendimientoAreas, datosRecientes.datos]);

  // Matriz de calor: avance de cada proyecto en cada área (promedio de sus productos)
  const celdasCalor = useMemo(() => {
    const proyectoDe = new Map((datosProductos.datos ?? []).map(x => [x.id, x.proyecto_id]));
    const suma = new Map<string, { total: number; n: number }>();
    for (const f of avances) {
      const proyecto = f.producto_id ? proyectoDe.get(f.producto_id) : undefined;
      if (!proyecto) continue;
      const clave = `${proyecto}|${f.area_id}`;
      const g = suma.get(clave) ?? { total: 0, n: 0 };
      g.total += pctFila(f); g.n++;
      suma.set(clave, g);
    }
    return new Map([...suma].map(([k, g]) => [k, Math.round(g.total / g.n)]));
  }, [avances, datosProductos.datos]);
  const filasCalor: FilaCalor[] = activos.slice(0, 8).map(p => ({ id: p.id, codigo: p.codigo, nombre: p.nombre }));

  // Eficiencia: piezas terminadas contra programadas en todas las áreas (sin piezas, el avance promedio)
  const piezas = avances.reduce((t, f) => (f.piezas_totales && f.piezas_totales > 0
    ? { hechas: t.hechas + Math.min(f.piezas_completadas || 0, f.piezas_totales), totales: t.totales + f.piezas_totales }
    : t), { hechas: 0, totales: 0 });
  const eficienciaGlobal = piezas.totales
    ? Math.round((piezas.hechas / piezas.totales) * 100)
    : proyectos.length ? Math.round(proyectos.reduce((s, p) => s + (Number(p.progreso) || 0), 0) / proyectos.length) : 0;

  // Prioridades: con el resumen null (falló) cada tarjeta dice "No disponible"
  const r = datosResumen.datos;
  const pr = r?.prioridades ?? null;
  const cargandoResumen = datosResumen.cargando;
  const tarjetas: StatCard[] = [
    {
      id: 'activos', titulo: 'Pedidos activos', valor: pr?.activos ?? null,
      linea: pr ? `${plural(pr.nuevosSemana, 'nuevo', 'nuevos')} y ${plural(pr.terminadosSemana, 'terminado', 'terminados')} esta semana` : '',
    },
    {
      id: 'vencidos', titulo: 'Vencidos', valor: pr?.vencidos.total ?? null,
      linea: pr ? (pr.vencidos.peor ? `El más atrasado: ${pr.vencidos.peor.codigo} · ${plural(pr.vencidos.peor.dias, 'día', 'días')}` : 'Ninguno pasó su fecha de entrega') : '',
      tono: pr?.vencidos.total ? 'rojo' : 'neutro',
    },
    {
      id: 'riesgo', titulo: 'En riesgo', valor: pr?.enRiesgo ?? null,
      linea: pr && pr.enRiesgo !== null ? (pr.enRiesgo ? 'Su avance va atrás de lo necesario para llegar a la fecha' : 'Al ritmo actual, todos llegan a su fecha') : '',
      tono: pr?.enRiesgo ? 'ambar' : 'neutro',
    },
    {
      id: 'semana', titulo: 'Entregas · próximos 7 días', valor: pr?.entregas7d.total ?? null,
      linea: pr ? (pr.entregas7d.proxima ? `${pr.entregas7d.proxima.codigo} el ${diaYNumero(pr.entregas7d.proxima.fecha)}` : 'Ninguna entrega esta semana') : '',
    },
  ];
  // La tabla se filtra con la tarjeta elegida y con el área tocada en "Dónde está el trabajo"
  const atenderFiltrados = (pr?.atender ?? []).filter(p => (
    filtro === 'vencidos' ? p.estado === 'vencido'
      : filtro === 'riesgo' ? p.estado === 'riesgo'
        : filtro === 'semana' ? p.diasRestantes !== null && p.diasRestantes >= 0 && p.diasRestantes <= 6
          : true
  ) && (!areaFiltro || p.area?.nombre === areaFiltro));
  const vacioTabla = !pr?.atender.length ? 'No hay pedidos activos'
    : filtro === 'vencidos' ? 'No hay pedidos vencidos'
      : filtro === 'riesgo' ? 'No hay pedidos en riesgo'
        : filtro === 'semana' ? 'Ninguna entrega en los próximos 7 días'
          : 'Ningún pedido en esa área';
  const semanaActual = r?.semanas?.at(-1);
  const sinArea = pr && r?.dondeEsta ? pr.activos - r.dondeEsta.reduce((t, d) => t + d.pedidos, 0) : 0;

  const exportarReporte = () => {
    const ahora = new Date();
    const fechaStr = fechaHoy();
    const horaStr = ahora.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    const texto = (t: string | undefined) => `"${(t || '').replace(/"/g, '""')}"`;
    const lines: string[] = [
      'REPORTE DE PRODUCCIÓN — SULA MOB',
      `Fecha de generación:,${fechaStr} ${horaStr}`,
      '',
      '═══ RESUMEN ═══',
      'Métrica,Valor',
      `Proyectos totales,${proyectos.length}`,
      `Activos,${activos.length}`,
      `Completados,${cuenta('completado')}`,
      `Atrasados,${cuenta('atrasado')}`,
      `Eficiencia global,${eficienciaGlobal}%`,
      '',
      '═══ DETALLE POR PROYECTO ═══',
      'Código,Proyecto,Cliente,Prioridad,Progreso %,Estado,Fecha Entrega',
      ...proyectos.map(p => {
        const estado = estadoDe.get(p.id);
        return `${texto(p.codigo)},${texto(p.nombre)},${texto(p.cliente || 'General')},${(p.prioridad || 'media').toUpperCase()},${p.progreso}%,${estado ? ETIQUETA_ESTADO[estado] : ''},${fechaEntrega(p) || '—'}`;
      }),
      '',
      '═══ RENDIMIENTO POR ÁREA ═══',
      'Área,Peso %,Rendimiento %,Piezas Completadas,Piezas Totales',
      ...rendimientoAreas.map(a => `${texto(a.nombre)},${a.peso || 0}%,${a.rendimiento}%,${a.piezasCompletadas},${a.piezasTotales}`),
      '',
      `Generado por SULA MOB — ${fechaStr}`,
    ];
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Reporte_Produccion_SULA_${fechaStr}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const tarjeta = 'rounded-2xl border border-white/[0.08] bg-white/[0.04] backdrop-blur-xl';
  const boton = 'flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.07] text-white/70 hover:bg-white/[0.12] hover:text-white transition-colors';
  const barra = (p: Proyecto) => (estadoDe.get(p.id) === 'atrasado' ? 'bg-red-500' : 'bg-gradient-to-r from-sky-500 to-emerald-400');
  const colorPct = (p: Proyecto) => (estadoDe.get(p.id) === 'atrasado' ? 'text-red-400' : 'text-emerald-400');

  return (
    <div data-perfil={madera ? 'madera' : undefined} className="mx-auto max-w-7xl space-y-6 px-1 pb-12 text-white sm:space-y-8 sm:px-4">

      {/* ═══ ENCABEZADO: saludo y un solo grupo de botones ═══ */}
      <header className="sula-entrada relative z-30 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1 pt-1">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-bold leading-tight text-[var(--d-texto)] sm:text-2xl">{saludo.titulo}</h1>
          <p className="mt-0.5 flex items-center gap-x-2 text-[12px] text-[var(--d-texto-2)]">
            {saludo.fecha && <span className="first-letter:uppercase">{saludo.fecha}</span>}
            {saludo.fecha && enVivo !== 'conectando' && <span aria-hidden="true">·</span>}
            <EnVivo estado={enVivo} />
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => void fetchMetrics()} className={boton} title="Actualizar" aria-label="Actualizar">
            <RefreshCw className={`h-4 w-4 ${actualizando ? 'animate-spin' : ''}`} />
          </button>
          <button type="button" onClick={exportarReporte} className={boton} title="Descargar reporte (CSV)" aria-label="Descargar reporte (CSV)">
            <Download className="h-4 w-4" />
          </button>
          {campana}
          <TemaToggle />
        </div>
      </header>

      {/* Línea de avisos sin leer (las notificaciones viven en la campana) */}
      {avisos.total > 0 && (
        <p className="sula-entrada -mt-1 flex flex-wrap items-center gap-x-1.5 px-1 text-xs text-[var(--d-texto-2)]">
          <Bell className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
          <span className="font-semibold text-[var(--d-texto)]">{plural(avisos.total, 'aviso nuevo', 'avisos nuevos')}:</span>
          <span>{avisos.texto}</span>
          <span aria-hidden="true">·</span>
          {avisos.ver}
        </p>
      )}

      {/* Madera: si la API falla se dice (los datos en pantalla pueden ser los últimos guardados) */}
      {madera && [datosResumen, datosProyectos, datosAvances].some(d => d.error) && (
        <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">
          {[...new Set([datosResumen, datosProyectos, datosAvances].map(d => d.error).filter(Boolean))].join(' ')}
        </p>
      )}

      {r?.errores?.length ? (
        <p className="px-1 text-[11px] text-amber-500" role="status">Algunos datos no se pudieron cargar: {r.errores.map(e => e.split(':')[0]).join(', ')}. Lo demás está al día.</p>
      ) : null}

      {/* ═══ PRIORIDADES DE PRODUCCIÓN ═══ */}
      <Seccion titulo="Prioridades de producción" frase="Identifica el atraso, revisa el bloqueo y asigna la siguiente acción." retraso={50}>
        <StatCards
          cards={tarjetas}
          cargando={cargandoResumen}
          activa={filtro}
          onClick={id => { setFiltro(f => (f === id ? 'activos' : id as Filtro)); }}
        />
        <div className="tarjeta-d rounded-2xl p-4 sm:p-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h3 className="text-sm font-bold text-[var(--d-texto)]">
              Qué atender hoy
              {(filtro !== 'activos' || areaFiltro) && (
                <button type="button" onClick={() => { setFiltro('activos'); setAreaFiltro(null); }} className="ml-2 rounded-full bg-[var(--d-suave)] px-2 py-0.5 text-[11px] font-semibold text-[var(--d-texto-2)] hover:text-[var(--d-texto)]">
                  {[tarjetas.find(t => t.id === filtro && filtro !== 'activos')?.titulo, areaFiltro].filter(Boolean).join(' · ')} ✕
                </button>
              )}
            </h3>
            <Link href={ligaProyectos} className="text-[11px] font-semibold text-[var(--d-acento-texto)] hover:underline">Ver todos →</Link>
          </div>
          {cargandoResumen
            ? <div className="space-y-2">{[0, 1, 2].map(i => <div key={i} className="h-11 animate-pulse rounded-lg bg-[var(--d-suave)]" />)}</div>
            : !pr
              ? <NoDisponible />
              : <QueAtenderHoy pedidos={atenderFiltrados.slice(0, MAX_ATENDER)} total={atenderFiltrados.length} vacio={vacioTabla} ligaPedido={ligaPedido} ligaTodos={ligaProyectos} />}
        </div>
      </Seccion>

      {/* ═══ INDICADORES DE ENTREGA (+ dónde está el trabajo) | NUEVOS VS TERMINADOS — misma altura por fila ═══ */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Seccion
          titulo="Indicadores de entrega"
          frase="Cómo se han entregado los pedidos terminados."
          extra={madera ? undefined : <Link href="/admin/terminados" className="text-xs font-semibold text-[var(--d-acento-texto)] hover:underline">Ver terminados →</Link>}
          retraso={100}
        >
          {!cargandoResumen && !r?.entregas
            ? <div className="tarjeta-d rounded-2xl"><NoDisponible /></div>
            : <IndicadoresEntrega datos={r?.entregas ?? undefined} cargando={cargandoResumen} />}
          <Caja titulo="Dónde está el trabajo" extra={<span className="text-[11px] text-[var(--d-texto-3)]">pedidos activos por área actual · toca una para filtrar</span>}>
            {cargandoResumen
              ? <div className="h-12 animate-pulse rounded-xl bg-[var(--d-suave)]" />
              : !r?.dondeEsta || !pr
                ? <NoDisponible />
                : <DondeEstaTrabajo datos={r.dondeEsta} sinArea={sinArea} elegida={areaFiltro} onElegir={setAreaFiltro} />}
          </Caja>
        </Seccion>

        <Seccion titulo="Flujo de pedidos" frase="¿Sacamos más de lo que entra, o se está juntando?" retraso={150}>
          <Caja
            titulo="Nuevos vs terminados por semana"
            className="flex-1"
            extra={(
              <span className="flex items-center gap-3 text-[11px] text-[var(--d-texto-3)]">
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[var(--d-acento)]" />Nuevos</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-500" />Terminados</span>
              </span>
            )}
          >
            <div className="h-[200px] xl:h-auto xl:min-h-[200px] xl:flex-1">
              {cargandoResumen
                ? <div className="h-full animate-pulse rounded-xl bg-[var(--d-suave)]" />
                : !r?.semanas
                  ? <NoDisponible />
                  : r.semanas.every(s => !s.nuevos && !s.terminados)
                    ? <p className="flex h-full items-center justify-center text-xs text-[var(--d-texto-3)]">Sin pedidos nuevos ni terminados en las últimas 8 semanas</p>
                    : <NuevosVsTerminados datos={r.semanas} tema={tema} />}
            </div>
            {semanaActual && pr && (
              <p className="mt-2 text-[11px] text-[var(--d-texto-3)]">
                Esta semana: {plural(semanaActual.nuevos, 'nuevo', 'nuevos')} · {plural(semanaActual.terminados, 'terminado', 'terminados')} · Pendientes acumulados: {pr.activos}
              </p>
            )}
          </Caja>
        </Seccion>
      </div>

      {/* ═══ EXPLOSIÓN DE MATERIAL (BOM) ═══ */}
      <PanelBom proyectos={proyectos} tarjeta={tarjeta} resumen={resumenBom} base={madera ? '/madera/bom' : '/admin/bom'} colorCodigo={colorCodigo} />

      {/* ═══ PROYECTOS ACTIVOS ═══ */}
      <section className={`sula-entrada ${tarjeta} overflow-hidden`} style={{ animationDelay: '200ms' }}>
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3 sm:px-5">
          <h3 className="text-sm font-bold text-white">
            Proyectos activos <span className="font-mono text-white/40">{activos.length}</span>
          </h3>
          <Link href={ligaProyectos} className={`-my-2 whitespace-nowrap py-2 text-[11px] font-semibold hover:underline ${colorCodigo}`}>Ver todos<span className="hidden sm:inline"> los proyectos</span> →</Link>
        </div>

        {cargandoProyectos ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map(i => <div key={i} className="h-10 animate-pulse rounded-lg bg-white/[0.05]" />)}</div>
        ) : topProyectos.length === 0 ? (
          <p className="py-8 text-center text-xs text-white/40">No hay proyectos activos.</p>
        ) : (
          <>
            {/* Celular: tarjetas */}
            <div className="divide-y divide-white/[0.06] md:hidden">
              {topProyectos.map(p => (
                <Link key={p.id} href={ligaPedido(p.id)} className="block p-3.5 transition-colors active:bg-white/[0.04]">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className={`font-mono text-xs font-bold ${colorCodigo}`}>{p.codigo}</span>
                    <BadgePrioridad prioridad={p.prioridad} />
                  </div>
                  <p className="truncate text-sm font-semibold text-white">{p.nombre}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/40">
                      <div className={`h-full transition-all ${barra(p)}`} style={{ width: `${p.progreso}%` }} />
                    </div>
                    <span className={`font-mono text-[11px] font-bold ${colorPct(p)}`}>{p.progreso}%</span>
                  </div>
                  {estadoDe.get(p.id) === 'atrasado' && (
                    <p className="mt-1.5 text-[10px] font-bold uppercase text-red-400">Atrasado · entrega {fechaLegible(fechaEntrega(p))}</p>
                  )}
                </Link>
              ))}
            </div>

            {/* md en adelante: tabla */}
            <div className="hidden md:block">
              <table className="w-full table-fixed text-left text-sm">
                <thead className="text-[10px] font-bold uppercase tracking-wider text-white/40">
                  <tr className="border-b border-white/[0.06]">
                    <th className="w-28 px-5 py-2.5">Código</th>
                    <th className="px-3 py-2.5">Nombre</th>
                    <th className="hidden w-[18%] px-3 py-2.5 xl:table-cell">Sucursal</th>
                    <th className="w-28 px-3 py-2.5">Entrega</th>
                    <th className="w-[18%] px-3 py-2.5">Progreso</th>
                    <th className="w-28 px-5 py-2.5 text-right">Prioridad</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {topProyectos.map(p => {
                    const entrega = fechaEntrega(p);
                    const atrasado = estadoDe.get(p.id) === 'atrasado';
                    return (
                      <tr key={p.id} onClick={() => router.push(ligaPedido(p.id))} className="cursor-pointer transition-colors hover:bg-white/[0.04]">
                        <td className={`px-5 py-3 font-mono text-xs font-bold ${colorCodigo}`}>
                          <Link href={ligaPedido(p.id)} onClick={e => e.stopPropagation()}>{p.codigo}</Link>
                        </td>
                        <td className="truncate px-3 py-3 font-semibold text-white" title={p.nombre}>{p.nombre}</td>
                        <td className="hidden truncate px-3 py-3 text-white/55 xl:table-cell" title={p.cliente ? `Cliente: ${p.cliente}` : undefined}>{p.referencia_sucursal || p.cliente || '—'}</td>
                        <td className={`whitespace-nowrap px-3 py-3 text-xs ${atrasado ? 'font-bold text-red-400' : 'text-white/50'}`}>
                          {entrega ? <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" />{fechaLegible(entrega)}</span> : '—'}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/40">
                              <div className={`h-full ${barra(p)}`} style={{ width: `${p.progreso}%` }} />
                            </div>
                            <span className={`w-9 text-right font-mono text-[11px] font-bold ${colorPct(p)}`}>{p.progreso}%</span>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-right"><BadgePrioridad prioridad={p.prioridad} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        {activos.length > MAX_TABLA && (
          <p className="border-t border-white/[0.06] px-4 py-2.5 text-center text-[11px] text-white/40">
            Mostrando {MAX_TABLA} de {activos.length} · <Link href={ligaProyectos} className={`hover:underline ${colorCodigo}`}>ver todos</Link>
          </p>
        )}
      </section>

      {/* ═══ ÁREAS ═══ */}
      <div className="grid grid-cols-1 gap-3 sm:gap-4 xl:grid-cols-3">
        <section className={`sula-entrada ${tarjeta} flex min-h-[280px] min-w-0 flex-col gap-2 p-4 sm:p-5`} style={{ animationDelay: '250ms' }}>
          <h3 className="text-sm font-bold text-white">Áreas de producción</h3>
          <div className="flex flex-1 items-center justify-center">
            {datosAvances.cargando || datosAreas.cargando
              ? <div className="h-[220px] w-full animate-pulse rounded-xl bg-white/[0.04]" />
              : <HexagonGrid areas={estaciones} />}
          </div>
        </section>

        <section className={`sula-entrada ${tarjeta} flex min-w-0 flex-col gap-3 p-4 sm:p-5 xl:col-span-2`} style={{ animationDelay: '300ms' }}>
          <h3 className="text-sm font-bold text-white">Proyecto × área</h3>
          {cargandoProyectos || datosProductos.cargando
            ? <div className="h-[220px] animate-pulse rounded-xl bg-white/[0.04]" />
            : <HeatMatrix proyectos={filasCalor} areas={estaciones} celdas={celdasCalor} ligaPedido={ligaPedido} colorCodigo={madera ? 'text-orange-400' : undefined} />}
        </section>
      </div>
    </div>
  );
}
