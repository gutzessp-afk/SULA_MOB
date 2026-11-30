/**
 * Proyectos del ÁREA DE MADERA — /madera/proyectos (?ver=<id> abre ese pedido en solo lectura)
 *
 * RUTA: src/app/madera/proyectos/page.tsx
 */

import { ProyectosMadera } from './ProyectosMadera';

export default async function Page({ searchParams }: { searchParams: Promise<{ ver?: string | string[] }> }) {
  const { ver } = await searchParams;
  return <ProyectosMadera verInicial={typeof ver === 'string' ? ver : null} />;
}
