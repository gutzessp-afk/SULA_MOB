import './globals.css'
import './movil.css'
import './tema.css'
import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { RegistrarServiceWorker } from '@/components/InstallPWA'
import { SCRIPT_TEMA } from '@/components/TemaToggle'
import { cn } from '@/lib/utils'

// Geist alojada en el proyecto: no depende de descargar de Google Fonts (sin internet/proxy usaba otra letra)
const geist = localFont({
  src: './fonts/Geist-Variable.woff2',
  weight: '100 900',
  display: 'swap',
  variable: '--font-sans',
})

export const metadata: Metadata = {
  title: 'SULA MOB',
  description: 'Sistema de Mantenimiento y Operaciones',
  icons: { apple: '/icons/apple-touch-icon.png' },
  other: {
    'mobile-web-app-capable': 'yes',
    'apple-mobile-web-app-capable': 'yes',
    'apple-mobile-web-app-status-bar-style': 'black-translucent',
    'apple-mobile-web-app-title': 'SULA MOB',
  },
}

// El viewport va en su propio export (así lo maneja Next.js)
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,        // permite hacer zoom (accesibilidad)
  userScalable: true,
  viewportFit: 'cover',   // iPhone con notch: la app usa toda la pantalla
  themeColor: '#07080c',  // barra del navegador del color del fondo
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    // El script del tema cambia data-theme antes de que React cargue: por eso suppressHydrationWarning
    <html lang="es" className={cn('dark', 'font-sans', geist.variable)} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
      </head>
      <body className="bg-[#0b0c10] text-slate-100 antialiased selection:bg-red-500 selection:text-white">
        {children}
        <RegistrarServiceWorker />
      </body>
    </html>
  )
}