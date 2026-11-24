'use server'

import { cookies } from 'next/headers'
import { after } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import bcrypt from 'bcryptjs'
import { registrarActividad } from '@/lib/registrar-actividad'
import { ROLES_ERP, supabaseServidor } from '@/lib/admin-api'
import { COOKIE_SESION, valorSesionFirmada } from '@/lib/sesion-firma'

interface RoleData {
  nombre: string
}

const SIETE_DIAS = 60 * 60 * 24 * 7
/** Sesión firmada de admin y perfiles (src/lib/sesion-firma.ts): vence a las 12 h */
const DOCE_HORAS = 60 * 60 * 12

/** Perfiles ERP (compras, finanzas, almacén): entran a /erp con solo Dashboard y BOM */
const esRolErp = (rol: string | undefined): rol is (typeof ROLES_ERP)[number] => (ROLES_ERP as readonly string[]).includes(rol ?? '')

/** Página de inicio de cada rol */
function destinoDe(rol: string): string {
  if (rol === 'admin') return '/admin/dashboard'
  if (rol === 'madera') return '/madera'
  if (esRolErp(rol)) return '/erp'
  return '/operator'
}

/** Entrada o salida en el Historial (pestaña "Entradas y salidas"), después de responder */
function registrarSesion(tipo: 'login' | 'logout', usuario: { id?: string; nombre?: string; correo?: string; username?: string; rol?: string; dispositivo?: string }) {
  after(() =>
    registrarActividad({
      tipo,
      usuarioId: usuario.id,
      usuarioNombre: usuario.nombre || usuario.username || usuario.correo || 'Desconocido',
      detalle: { rol: usuario.rol ?? null, ...(usuario.dispositivo && { dispositivo: usuario.dispositivo }) },
    })
  )
}

export async function loginAction(prevState: unknown, formData: FormData) {
  const identifier = (formData.get('identifier') as string)?.trim()
  const password = formData.get('password') as string
  const selectedRole = (formData.get('role') as string)?.trim().toLowerCase() // 'admin' u 'operador'
  // La sesión firmada vence a las 12 h. "Mantener sesión iniciada": marcado, la cookie dura esas 12 h
  // aunque se cierre el navegador; sin marcar, el navegador la borra al cerrarse
  const duracion = formData.get('remember') !== null ? { maxAge: DOCE_HORAS } : {}

  if (!identifier || !password) {
    return { error: 'Por favor, ingresa tu usuario/correo y contraseña.' }
  }

  const cookieStore = await cookies()

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {}
        },
      },
    }
  )

  // 1. Intentar validar directamente con Supabase Auth
  try {
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: identifier,
      password: password,
    })

    if (authData?.user && !authError) {
      // Si seleccionó Operador pero es un usuario Auth (Admin)
      if (selectedRole === 'operador') {
        return { error: 'Esta cuenta es de Administrador. Por favor selecciona el perfil Administrador.' }
      }

      // Las cuentas de Supabase Auth son de administrador, SALVO el área de madera y los perfiles ERP
      // (compras, finanzas, almacén): se revisa el rol de su fila en usuarios (sql/rol_madera.sql,
      // sql/roles_erp.sql). Si la consulta falla, queda admin como siempre.
      // El rol sale SIEMPRE de usuarios (spec de seguridad): la cuenta de Auth debe tener fila activa ahí.
      // Admin = rol 'admin' en la base; ya no "toda cuenta de Auth es admin".
      const { data: fila, error: errFila } = await supabaseServidor()
        .from('usuarios')
        .select('nombre, apellidos, activo, roles ( nombre )')
        .eq('id', authData.user.id)
        .maybeSingle()
      if (errFila) return { error: `No se pudo revisar tu perfil: ${errFila.message}` }
      if (!fila || fila.activo === false) return { error: 'Tu cuenta no está dada de alta (o está desactivada) en Usuarios. Avisa al administrador.' }
      const relacion = fila.roles as unknown as RoleData | RoleData[] | null
      const rolAuth = (Array.isArray(relacion) ? relacion[0]?.nombre : relacion?.nombre)?.toLowerCase() || ''
      if (!rolAuth) return { error: 'Tu cuenta no tiene perfil asignado. Avisa al administrador.' }
      const nombreAuth = `${fila.nombre ?? ''} ${fila.apellidos ?? ''}`.trim()

      let valorAuth: string
      try {
        valorAuth = await valorSesionFirmada({ id: authData.user.id, correo: authData.user.email ?? undefined, nombre: nombreAuth || undefined, rol: rolAuth }, DOCE_HORAS * 1000)
      } catch (e) {
        return { error: e instanceof Error ? e.message : 'No se pudo crear la sesión.' }
      }
      cookieStore.set(COOKIE_SESION, valorAuth, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        ...duracion,
      })

      registrarSesion('login', { id: authData.user.id, correo: authData.user.email, rol: rolAuth })
      return { success: true, redirectUrl: destinoDe(rolAuth), usuario: { id: authData.user.id, nombre: nombreAuth, rol: rolAuth } }
    }
  } catch {}

  // 2. Si no es Supabase Auth, buscar en la tabla public.usuarios
  try {
    const { data: usuario } = await supabase
      .from('usuarios')
      .select(`
        id,
        nombre,
        apellidos,
        correo,
        username,
        password_hash,
        activo,
        roles ( nombre )
      `)
      .or(`correo.ilike.${identifier},username.ilike.${identifier}`)
      .maybeSingle()

    if (usuario && usuario.activo && usuario.password_hash) {
      const formattedHash = usuario.password_hash.replace(/^\$2a\$/, '$2b$')
      const isPasswordValid = await bcrypt.compare(password, formattedHash)

      if (isPasswordValid) {
        const roleRelation = usuario.roles as unknown as RoleData | RoleData[] | null
        const rawRoleName = Array.isArray(roleRelation) 
          ? roleRelation[0]?.nombre 
          : roleRelation?.nombre

        const userRole = (rawRoleName || 'operador').toLowerCase()

        // VALIDACIÓN ESTRICTA DEL ROL SELECCIONADO EN EL LOGIN
        // El área de madera y los perfiles ERP entran por el mismo formulario de correo y contraseña
        if (selectedRole === 'admin' && userRole !== 'admin' && userRole !== 'madera' && !esRolErp(userRole)) {
          return { error: 'Esta cuenta no tiene permisos de Administrador. Cambia el perfil a Operador.' }
        }

        if (selectedRole === 'operador' && userRole === 'admin') {
          return { error: 'Esta cuenta es de Administrador. Por favor selecciona el perfil Administrador.' }
        }

        // Guardar sesión en cookie
        let valorUsuario: string
        try {
          valorUsuario = await valorSesionFirmada({
            id: usuario.id,
            nombre: `${usuario.nombre} ${usuario.apellidos || ''}`.trim(),
            correo: usuario.correo,
            username: usuario.username,
            rol: userRole,
          }, DOCE_HORAS * 1000)
        } catch (e) {
          return { error: e instanceof Error ? e.message : 'No se pudo crear la sesión.' }
        }
        cookieStore.set(COOKIE_SESION, valorUsuario, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          ...duracion,
        })

        registrarSesion('login', { id: usuario.id, nombre: `${usuario.nombre} ${usuario.apellidos || ''}`.trim(), correo: usuario.correo, rol: userRole })
        return { success: true, redirectUrl: destinoDe(userRole), usuario: { id: usuario.id, nombre: `${usuario.nombre} ${usuario.apellidos || ''}`.trim(), rol: userRole } }
      }
    }
  } catch {
    return { error: 'Error al consultar la base de datos de usuarios.' }
  }

  return { error: 'Credenciales incorrectas. Verifica tu usuario y contraseña.' }
}

// Usuario compartido de planta (se crea una vez con sql/operador_acceso_directo.sql)
const USUARIO_OPERADOR = 'operador.planta'

/**
 * Botón "Operador" del login: entra sin correo ni contraseña.
 * No recibe nada del navegador: siempre usa el usuario compartido y siempre con rol operador.
 * La protección real es la clave de 3 dígitos de cada área.
 */
export async function entrarComoOperador(): Promise<{ error?: string; success?: boolean; redirectUrl?: string; usuario?: { id: string; nombre: string; rol: string } }> {
  const cookieStore = await cookies()

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll() {},
      },
    }
  )

  const { data: usuario, error } = await supabase
    .from('usuarios')
    .select('id, nombre, apellidos, correo, username, activo, roles ( nombre )')
    .eq('username', USUARIO_OPERADOR)
    .maybeSingle()

  if (error) {
    console.error('Error al buscar el usuario operador:', error)
    return { error: 'No se pudo entrar. Intenta de nuevo.' }
  }
  if (!usuario || !usuario.activo) {
    return { error: 'El acceso de operador no está configurado. Avisa al administrador.' }
  }

  // Candado extra: si alguien cambiara el rol de este usuario a admin, el botón deja de funcionar
  const roleRelation = usuario.roles as unknown as RoleData | RoleData[] | null
  const rol = (Array.isArray(roleRelation) ? roleRelation[0]?.nombre : roleRelation?.nombre)?.toLowerCase()
  if (rol !== 'operador') {
    console.error(`El usuario ${USUARIO_OPERADOR} no tiene rol operador (tiene "${rol}")`)
    return { error: 'El acceso de operador no está configurado. Avisa al administrador.' }
  }

  const sesion = {
    id: usuario.id,
    nombre: `${usuario.nombre} ${usuario.apellidos || ''}`.trim(),
    correo: usuario.correo,
    username: usuario.username,
    rol: 'operador',
    // Cada tableta/celular abre sus áreas por separado aunque todos usen el mismo usuario
    dispositivo: crypto.randomUUID(),
  }
  // El operador conserva sus 7 días (su panel no cambia); solo que la cookie ahora va firmada
  let valorOperador: string
  try {
    valorOperador = await valorSesionFirmada(sesion, SIETE_DIAS * 1000)
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'No se pudo crear la sesión.' }
  }
  cookieStore.set(COOKIE_SESION, valorOperador, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SIETE_DIAS,
  })

  registrarSesion('login', sesion)
  return { success: true, redirectUrl: '/operator/avances', usuario: { id: sesion.id, nombre: sesion.nombre, rol: 'operador' } }
}

/** Cierra la sesión: borra la cookie (es httpOnly, el navegador no puede borrarla) y sale de Supabase Auth */
export async function logoutAction() {
  const cookieStore = await cookies()
  try {
    const sesion = cookieStore.get('sula_session')?.value
    if (sesion) registrarSesion('logout', JSON.parse(sesion))
  } catch {}
  cookieStore.delete('sula_session')

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {}
        },
      },
    }
  )
  try {
    await supabase.auth.signOut()
  } catch {}
}
