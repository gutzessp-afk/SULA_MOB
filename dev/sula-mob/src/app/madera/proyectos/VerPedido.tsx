'use client';

/**
 * VerPedido.tsx — el pedido en solo lectura (Proyectos y Terminados de madera)
 * Pide las partidas y el avance por área al abrirse (GET /api/madera/proyectos/{id}).
 *
 * RUTA: src/app/madera/proyectos/VerPedido.tsx
 */

import { useEffect, useState } from 'react';
import type { AreaProgreso } from '@/components/ProgresoAreas';
import type { Proyecto } from '@/components/proyectos/ListaProyectos';
import { VistaPedido, type ProductoDB } from '@/components/proyectos/VistaPedido';
import { pedirApi } from '../api';

interface Detalle { productos: ProductoDB[]; areas: AreaProgreso[] }

export function VerPedido({ pedido, onCerrar }: { pedido: Proyecto; onCerrar: () => void }) {
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let vigente = true;
    pedirApi<Detalle>(`/api/madera/proyectos/${pedido.id}`)
      .then(d => { if (vigente) setDetalle(d); })
      .catch(e => { if (vigente) setError(e instanceof Error ? e.message : 'No se pudo leer el pedido.'); });
    return () => { vigente = false; };
  }, [pedido.id]);
  return (
    <VistaPedido
      tema="madera"
      pedido={pedido}
      productos={detalle?.productos ?? []}
      areas={detalle?.areas}
      cargando={!detalle && !error}
      error={error}
      onCerrar={onCerrar}
    />
  );
}
