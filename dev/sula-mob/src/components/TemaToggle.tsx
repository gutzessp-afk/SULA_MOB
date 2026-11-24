'use client';

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';

export type Tema = 'negro' | 'azul' | 'blanco';

const CLAVE = 'sula_theme';
const EVENTO = 'sula-tema';
const ORDEN: Tema[] = ['negro', 'azul', 'blanco'];
/** Nombre, ícono y colores de la vista previa (fondo · tarjeta · acento) */
const DATOS: Record<Tema, { icono: typeof Moon; nombre: string; muestra: [string, string, string] }> = {
  negro: { icono: Moon, nombre: 'Negro', muestra: ['#060810', '#1a1d26', '#2563EB'] },
  azul: { icono: Palette, nombre: 'Azul', muestra: ['#0B1A3A', '#12244A', '#60A5FA'] },
  blanco: { icono: Sun, nombre: 'Blanco', muestra: ['#F5F7FB', '#FFFFFF', '#1D4ED8'] },
};

/**
 * Script que va en el <head>: aplica el tema guardado antes de pintar la página,
 * para que no se vea un parpadeo del tema negro al cargar. Negro es el de siempre
 * (sin atributo); "oscuro", el nombre anterior, también cuenta como negro.
 */
export const SCRIPT_TEMA = `try{var t=localStorage.getItem('${CLAVE}');if(t==='azul'||t==='blanco')document.documentElement.dataset.theme=t}catch(e){}`;

const leer = (): Tema => {
  const t = document.documentElement.dataset.theme;
  return t === 'azul' || t === 'blanco' ? t : 'negro';
};
const suscribir = (aviso: () => void) => {
  window.addEventListener(EVENTO, aviso);
  return () => window.removeEventListener(EVENTO, aviso);
};

export function aplicarTema(tema: Tema) {
  if (tema === 'negro') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = tema;
  try {
    localStorage.setItem(CLAVE, tema);
  } catch {
    // Sin almacenamiento el tema dura hasta recargar
  }
  window.dispatchEvent(new Event(EVENTO));
}

/** Tema activo; se actualiza al cambiarlo con el menú */
export function useTema(): Tema {
  return useSyncExternalStore(suscribir, leer, () => 'negro' as Tema);
}

/** Botón de tema: abre un menú chico con Negro, Azul y Blanco; el elegido se recuerda en este navegador */
export function TemaToggle({ className = '' }: { className?: string }) {
  const tema = useTema();
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const idMenu = useId();
  const { icono: Icono, nombre } = DATOS[tema];

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
  }, [abierto]);

  return (
    <div className="relative" ref={caja}>
      <button
        type="button"
        onClick={() => setAbierto(a => !a)}
        title={`Tema: ${nombre}`}
        aria-label={`Tema: ${nombre}. Cambiar tema`}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={idMenu}
        className={`sula-boton flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.07] transition-all duration-300 hover:border-white/20 hover:bg-white/[0.12] active:scale-90 ${className}`}
      >
        <Icono key={tema} className="h-4 w-4 text-blue-400 animate-in spin-in-180 duration-300" />
      </button>

      {abierto && (
        <div
          id={idMenu}
          role="menu"
          aria-label="Tema"
          className="sula-menu absolute right-0 top-full z-[60] mt-2 w-48 overflow-hidden rounded-xl border border-white/15 bg-[#0b0f17] p-1 shadow-2xl shadow-black/50 animate-in fade-in slide-in-from-top-2 duration-150"
        >
          {ORDEN.map(t => {
            const [fondo, tarjeta, acento] = DATOS[t].muestra;
            const activo = t === tema;
            return (
              <button
                key={t}
                type="button"
                role="menuitemradio"
                aria-checked={activo}
                onClick={() => { aplicarTema(t); setAbierto(false); }}
                className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${activo ? 'bg-white/[0.08] text-white' : 'text-white/70 hover:bg-white/[0.05] hover:text-white'}`}
              >
                {/* Vista previa: fondo, una tarjeta y el acento */}
                <span className="relative h-7 w-10 shrink-0 overflow-hidden rounded-md border border-black/20" style={{ backgroundColor: fondo }} aria-hidden="true">
                  <span className="absolute inset-x-1.5 top-1.5 h-3 rounded-sm" style={{ backgroundColor: tarjeta, boxShadow: t === 'blanco' ? '0 0 0 1px #E4E7EC' : undefined }} />
                  <span className="absolute bottom-1 left-1.5 h-1 w-4 rounded-full" style={{ backgroundColor: acento }} />
                </span>
                <span className="flex-1">{DATOS[t].nombre}</span>
                {activo && <Check className="h-3.5 w-3.5 text-blue-400" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
