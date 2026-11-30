'use client';

/**
 * Explosión — panel de madera — /madera/bom/[id]
 * ───────────────────────────────────────────────
 * El espacio de trabajo del admin (EspacioBom.tsx + HojaExplosion.tsx) con los permisos de madera.
 *
 * RUTA: src/app/madera/bom/[id]/page.tsx
 */

import { EspacioBom } from '@/app/admin/bom/[id]/EspacioBom';

export default function Page() {
  return <EspacioBom perfil="madera" />;
}
