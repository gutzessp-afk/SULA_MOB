-- ════════════════════════════════════════════════════════════════════════════
-- EXPLOSIÓN — Fecha de planta · quién recibió en almacén · Observaciones · alertas de material
-- Correr UNA vez en Supabase → SQL Editor. Se puede volver a correr. No borra datos.
--
--  bom_revision_lineas:
--    fecha_planta          date        día en que el material entró a la explosión (se pone sola al subir)
--    recibido_por          text        quién recibió en almacén la última entrega (Pidio, Kevin, Oscar…)
--    fecha_hora_recepcion  timestamptz fecha y hora de esa última entrega (la pone el servidor)
--    observacion           text        lista de OBSERVACIONES ('DETENIDO POR CALIDAD' o NULL)
--    observacion_nota      text        nota libre de la observación
--  La columna `comprado` NO se borra: ya no se muestra ni se edita (comprado = tiene OC).
--
--  Tablas nuevas:
--    almacen_receptores   nombres de quién recibe en almacén (se administran en Usuarios)
--    bom_recepciones      historial de cada entrega de material (no se borra)
--    alertas_material     una alerta de "material sin pedir" por pedido, por día y por canal
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.bom_revision_lineas
  ADD COLUMN IF NOT EXISTS fecha_planta          date,
  ADD COLUMN IF NOT EXISTS recibido_por          text,
  ADD COLUMN IF NOT EXISTS fecha_hora_recepcion  timestamptz,
  ADD COLUMN IF NOT EXISTS observacion           text,
  ADD COLUMN IF NOT EXISTS observacion_nota      text;

-- Explosiones que ya existen: la fecha de planta es el día (hora de México) de la primera
-- revisión de esa explosión en la que apareció la clave (sin clave: la descripción).
WITH llaves AS (
  SELECT l.id,
         l.explosion_id,
         COALESCE(NULLIF(lower(btrim(l.clave)), ''), 'd:' || lower(btrim(l.descripcion))) AS llave,
         (r.created_at AT TIME ZONE 'America/Mexico_City')::date AS dia
  FROM public.bom_revision_lineas l
  JOIN public.bom_revisiones r ON r.id = l.revision_id
),
primera AS (
  SELECT explosion_id, llave, min(dia) AS dia FROM llaves GROUP BY explosion_id, llave
)
UPDATE public.bom_revision_lineas l
SET fecha_planta = p.dia
FROM llaves k
JOIN primera p ON p.explosion_id = k.explosion_id AND p.llave = k.llave
WHERE l.id = k.id AND l.fecha_planta IS NULL;

-- Para la alerta: materiales sin OC por explosión
CREATE INDEX IF NOT EXISTS bom_revision_lineas_revision_idx ON public.bom_revision_lineas (revision_id);

-- ── Quién recibe en almacén ──
CREATE TABLE IF NOT EXISTS public.almacen_receptores (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre     text NOT NULL,
  activo     boolean NOT NULL DEFAULT true,
  orden      integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS almacen_receptores_nombre_uq ON public.almacen_receptores (lower(nombre));

INSERT INTO public.almacen_receptores (nombre, orden) VALUES ('Pidio', 1), ('Kevin', 2), ('Oscar', 3)
ON CONFLICT DO NOTHING;

-- ── Historial de entregas en almacén ──
CREATE TABLE IF NOT EXISTS public.bom_recepciones (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  explosion_id   uuid NOT NULL REFERENCES public.bom_explosiones(id) ON DELETE CASCADE,
  -- La línea de la revisión en que se registró (las revisiones nuevas copian la línea con origen_id)
  linea_id       uuid,
  clave          text NOT NULL DEFAULT '',
  descripcion    text NOT NULL DEFAULT '',
  cantidad       numeric(14,3),           -- lo que llegó en esta entrega (+0.3)
  total_despues  numeric(14,3),           -- total recibido después de esta entrega
  necesaria      numeric(14,3),           -- cantidad necesaria en ese momento
  estado         text NOT NULL,           -- estado de almacén que quedó
  recibido_por   text NOT NULL,           -- quién lo recibió físicamente
  fecha_hora     timestamptz NOT NULL DEFAULT now(),
  capturado_por  text,                    -- quién lo registró en el sistema
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bom_recepciones_explosion_idx ON public.bom_recepciones (explosion_id, fecha_hora DESC);

-- ── Alertas de material sin pedir (una por pedido, por día y por canal) ──
CREATE TABLE IF NOT EXISTS public.alertas_material (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proyecto_id   uuid NOT NULL REFERENCES public.proyectos(id) ON DELETE CASCADE,
  explosion_id  uuid REFERENCES public.bom_explosiones(id) ON DELETE CASCADE,
  fecha         date NOT NULL,            -- día (hora de México) de la alerta
  canal         text NOT NULL,            -- 'whatsapp' | 'campana'
  enviado       boolean NOT NULL DEFAULT false,
  error         text,
  mensaje       text NOT NULL DEFAULT '',
  sin_pedir     integer NOT NULL DEFAULT 0,
  detenidos     integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proyecto_id, fecha, canal)
);

-- RLS (mismo criterio que bom_revision_lineas: las API son las que validan el perfil)
ALTER TABLE public.almacen_receptores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bom_recepciones    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alertas_material   ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "almacen_receptores_all" ON public.almacen_receptores;
CREATE POLICY "almacen_receptores_all" ON public.almacen_receptores FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "bom_recepciones_all" ON public.bom_recepciones;
CREATE POLICY "bom_recepciones_all" ON public.bom_recepciones FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "alertas_material_all" ON public.alertas_material;
CREATE POLICY "alertas_material_all" ON public.alertas_material FOR ALL USING (true) WITH CHECK (true);

NOTIFY pgrst, 'reload schema';

-- Comprobación: 5 columnas nuevas, 3 nombres y 3 tablas
SELECT column_name, data_type FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'bom_revision_lineas'
  AND column_name IN ('fecha_planta', 'recibido_por', 'fecha_hora_recepcion', 'observacion', 'observacion_nota')
ORDER BY column_name;
SELECT nombre, activo, orden FROM public.almacen_receptores ORDER BY orden;
SELECT count(*) FILTER (WHERE fecha_planta IS NULL) AS lineas_sin_fecha_planta, count(*) AS lineas FROM public.bom_revision_lineas;
