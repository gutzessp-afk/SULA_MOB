'use client';

/**
 * EstadoBom.tsx
 * ─────────────
 * useResumenBom() trae el estado de la explosión (BOM) de todos los pedidos de una vez
 * (GET /api/bom?resumen=1) y se actualiza en tiempo real con cambios en bom_explosiones. Lo usan el Panel de
 * Control y el 💣 de madera. (La columna BOM de Proyectos se quitó: está en el 👁 → Explosión de materiales.)
 *
 * RUTA: src/components/admin/EstadoBom.tsx
 */

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useRecargaAgrupada } from '@/hooks/useRecargaAgrupada';
import type { TiemposExplosion } from '@/lib/bom-tiempo';

export type ResumenBom = TiemposExplosion & { id: string; proyecto_id: string };

/** Con `periodica` (madera) no abre Realtime con la llave pública: pregunta a la API cada 30 s */
export function useResumenBom({ periodica = false }: { periodica?: boolean } = {}): Record<string, ResumenBom> {
  const [resumen, setResumen] = useState<Record<string, ResumenBom>>({});
  const cargar = useCallback(
    () => fetch('/api/bom?resumen=1', { cache: 'no-store' })
      .then(res => (res.ok ? res.json() : null))
      .then(d => { if (d?.resumen) setResumen(d.resumen); })
      .catch(() => {}),
    [],
  );
  const recargar = useRecargaAgrupada(cargar, 500);
  useEffect(() => {
    if (periodica) {
      const primera = setTimeout(() => void cargar(), 0);
      const cada = setInterval(() => { if (document.visibilityState === 'visible') void cargar(); }, 30_000);
      return () => { clearTimeout(primera); clearInterval(cada); };
    }
    const ch = supabase
      // Nombre único por instancia: Proyectos y el Panel de Control lo usan por separado
      .channel(`bom-resumen-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bom_explosiones' }, recargar)
      .subscribe(status => { if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR') recargar(); });
    // Primera carga de inmediato, sin esperar a que se conecte el tiempo real
    const primera = setTimeout(() => void cargar(), 0);
    return () => { clearTimeout(primera); void supabase.removeChannel(ch); };
  }, [cargar, recargar, periodica]);
  return resumen;
}
