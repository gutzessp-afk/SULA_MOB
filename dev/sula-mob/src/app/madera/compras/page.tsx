/**
 * /madera/compras → /madera/bom (la opción se quitó del menú; para ligas y favoritos viejos)
 *
 * RUTA: src/app/madera/compras/page.tsx
 */

import { redirect } from 'next/navigation';

export default function Page() {
  redirect('/madera/bom');
}
