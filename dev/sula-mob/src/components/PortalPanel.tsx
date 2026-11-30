'use client';

/**
 * PortalPanel.tsx — dibuja una ventana en la raíz del panel (.sula-admin), para que no la tapen el menú
 * lateral ni el encabezado del celular (el contenido de la página vive debajo de ellos) y conserve el tema.
 * Solo se usa en ventanas que abre el usuario: no corre en el servidor.
 *
 * RUTA: src/components/PortalPanel.tsx
 */

import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

const sinCambios = () => () => {};

export function PortalPanel({ children, perfil }: { children: React.ReactNode; perfil?: 'madera' }) {
  const enNavegador = useSyncExternalStore(sinCambios, () => true, () => false);
  if (!enNavegador) return null;
  return createPortal(<div data-perfil={perfil}>{children}</div>, document.querySelector('.sula-admin') ?? document.body);
}
