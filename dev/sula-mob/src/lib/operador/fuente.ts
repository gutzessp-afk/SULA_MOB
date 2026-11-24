// Letra de las pantallas del operador dentro de un proyecto: moderna y formal, tipo aplicación.
// Alojada en el proyecto (no se descarga de Google Fonts): así se ve igual aunque no haya internet/proxy.
import localFont from 'next/font/local'

export const fuenteOperador = localFont({
  src: './PlusJakartaSans-Variable.woff2',
  weight: '200 800',
  display: 'swap',
})
