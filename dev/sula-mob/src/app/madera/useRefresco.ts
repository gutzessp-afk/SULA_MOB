/**
 * useRefresco.ts — vuelve a pedir los datos cada 30 s y al regresar a la pestaña (solo si está a la vista)
 * La primera carga la hace useDatos. Madera consulta la API en vez de abrir Realtime con la llave pública.
 *
 * RUTA: src/app/madera/useRefresco.ts
 */

import { useEffect } from 'react';

export function useRefresco(recargar: () => Promise<void>) {
  useEffect(() => {
    const siVisible = () => { if (document.visibilityState === 'visible') void recargar(); };
    const cada = setInterval(siVisible, 30_000);
    document.addEventListener('visibilitychange', siVisible);
    return () => { clearInterval(cada); document.removeEventListener('visibilitychange', siVisible); };
  }, [recargar]);
}
