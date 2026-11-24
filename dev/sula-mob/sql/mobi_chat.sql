-- ════════════════════════════════════════════════════════════════════════════
-- MOBI — chat entre perfiles (admin, compras, finanzas, almacén, madera) + avisos
-- Correr UNA vez en Supabase → SQL Editor. Se puede volver a correr. No borra datos.
--
--  chat_conversaciones   directas (2 personas) y canales (grupo fijo, ej. "Materiales")
--  chat_participantes    quién está en cada conversación y hasta qué mensaje leyó
--  chat_mensajes         los mensajes (autor_id NULL + sistema = true → aviso automático de SULA MOB)
--  notificaciones.conversacion_id   el aviso "Israel: 3 mensajes nuevos" de cada conversación
--
-- SEGURIDAD: las 3 tablas quedan con RLS ACTIVADO y SIN políticas: con la clave pública (anon)
-- nadie puede leer ni escribir el chat. Solo las rutas del servidor (/api/chat/*) entran, con la
-- SERVICE ROLE KEY. Hay que poner SUPABASE_SERVICE_ROLE_KEY en .env.local y en Vercel
-- (Supabase → Project Settings → API → service_role). Sin ella el chat responde
-- "Falta configurar SUPABASE_SERVICE_ROLE_KEY" y el resto del sistema sigue igual.
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.chat_conversaciones (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo               text NOT NULL CHECK (tipo IN ('directa', 'canal')),
  nombre             text NOT NULL DEFAULT '',          -- "Materiales" (canales); vacío en directas
  -- Identifica la conversación sin duplicados: 'materiales' o 'directa:<idMenor>:<idMayor>'
  clave              text NOT NULL UNIQUE,
  ultimo_mensaje_at  timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chat_participantes (
  conversacion_id  uuid NOT NULL REFERENCES public.chat_conversaciones(id) ON DELETE CASCADE,
  -- id de la sesión: usuarios.id, o el id de Supabase Auth de un admin sin fila en usuarios
  usuario_id       uuid NOT NULL,
  nombre           text NOT NULL DEFAULT '',
  rol              text NOT NULL DEFAULT '',
  ultimo_leido_id  bigint NOT NULL DEFAULT 0,           -- último mensaje que ya vio
  unido_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversacion_id, usuario_id)
);
CREATE INDEX IF NOT EXISTS chat_participantes_usuario_idx ON public.chat_participantes (usuario_id);

CREATE TABLE IF NOT EXISTS public.chat_mensajes (
  id               bigserial PRIMARY KEY,
  conversacion_id  uuid NOT NULL REFERENCES public.chat_conversaciones(id) ON DELETE CASCADE,
  autor_id         uuid,                                 -- NULL = mensaje del sistema
  autor_nombre     text NOT NULL DEFAULT '',
  autor_rol        text NOT NULL DEFAULT '',
  sistema          boolean NOT NULL DEFAULT false,
  texto            text NOT NULL CHECK (char_length(texto) BETWEEN 1 AND 4000),
  proyecto_id      uuid REFERENCES public.proyectos(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_mensajes_conversacion_idx ON public.chat_mensajes (conversacion_id, id DESC);
CREATE INDEX IF NOT EXISTS chat_mensajes_autor_idx ON public.chat_mensajes (autor_id, created_at DESC);

-- Aviso de chat agrupado por conversación (1 por conversación mientras no se lea)
ALTER TABLE public.notificaciones
  ADD COLUMN IF NOT EXISTS conversacion_id uuid REFERENCES public.chat_conversaciones(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS notificaciones_chat_idx
  ON public.notificaciones (destinatario_id, conversacion_id) WHERE conversacion_id IS NOT NULL;

-- Las alertas de material ya no van por WhatsApp: el canal ahora es 'app'
-- (las filas viejas 'whatsapp' / 'campana' se quedan como historial)

-- ── Canal "Materiales" con todos los usuarios activos de esos perfiles ──
INSERT INTO public.chat_conversaciones (tipo, nombre, clave)
VALUES ('canal', 'Materiales', 'materiales')
ON CONFLICT (clave) DO NOTHING;

INSERT INTO public.chat_participantes (conversacion_id, usuario_id, nombre, rol)
SELECT c.id, u.id, btrim(coalesce(u.nombre, '') || ' ' || coalesce(u.apellidos, '')), lower(r.nombre)
FROM public.usuarios u
JOIN public.roles r ON r.id = u.rol_id
CROSS JOIN public.chat_conversaciones c
WHERE c.clave = 'materiales'
  AND coalesce(u.activo, true)
  AND lower(r.nombre) IN ('admin', 'compras', 'finanzas', 'almacen', 'madera')
ON CONFLICT (conversacion_id, usuario_id) DO NOTHING;

-- ── RLS: activado y sin políticas (nadie entra con la clave pública) ──
ALTER TABLE public.chat_conversaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_participantes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_mensajes       ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "chat_conversaciones_all" ON public.chat_conversaciones;
DROP POLICY IF EXISTS "chat_participantes_all" ON public.chat_participantes;
DROP POLICY IF EXISTS "chat_mensajes_all" ON public.chat_mensajes;

NOTIFY pgrst, 'reload schema';

-- Comprobación: el canal y cuántos miembros tiene
SELECT c.nombre, count(p.usuario_id) AS miembros
FROM public.chat_conversaciones c
LEFT JOIN public.chat_participantes p ON p.conversacion_id = c.id
WHERE c.clave = 'materiales'
GROUP BY c.nombre;
