-- ════════════════════════════════════════════════════════════════════════════
-- AUDITORÍA — consultas de REVISIÓN (solo leen, no cambian nada)
-- Correr en Supabase → SQL Editor y pasarle el resultado al agente (docs/AUDITORIA.md).
-- ════════════════════════════════════════════════════════════════════════════

-- 1. RLS por tabla y sus políticas: qué puede hacer la llave pública (anon) en cada tabla.
--    rls_activo = false → cualquiera con la llave del navegador lee Y escribe esa tabla.
SELECT c.relname AS tabla,
       c.relrowsecurity AS rls_activo,
       c.relforcerowsecurity AS rls_forzado,
       coalesce(string_agg(p.policyname || ' [' || p.cmd || ' → ' || array_to_string(p.roles, ',') || ']', ' | '), '(sin políticas)') AS politicas
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
LEFT JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = c.relname
WHERE c.relkind IN ('r', 'p')
GROUP BY c.relname, c.relrowsecurity, c.relforcerowsecurity
ORDER BY c.relrowsecurity, c.relname;

-- 1b. Permisos (GRANT) de anon y authenticated por tabla
SELECT table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS permisos
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;

-- 2. Consultas más lentas (solo si pg_stat_statements está activo; si da error, ignorar)
SELECT round(total_exec_time::numeric, 0) AS ms_total, calls, round(mean_exec_time::numeric, 1) AS ms_promedio,
       left(regexp_replace(query, '\s+', ' ', 'g'), 160) AS consulta
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 20;

-- 3. Buckets de Storage: cuáles son públicos y si tienen límite de tamaño o de tipo
SELECT id, name, public, file_size_limit, allowed_mime_types FROM storage.buckets ORDER BY name;

-- 4. Funciones SECURITY DEFINER y su search_path (cada una debería tenerlo fijo)
SELECT p.proname AS funcion,
       p.prosecdef AS security_definer,
       coalesce(array_to_string(p.proconfig, ', '), '(sin search_path fijo)') AS configuracion
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
WHERE p.prosecdef
ORDER BY p.proname;

-- 5. Tablas publicadas en Realtime (el navegador las escucha con la llave pública)
SELECT schemaname, tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime' ORDER BY tablename;

-- 6. Quién es admin (deben salir solo Gibrán y Oskar)
SELECT u.nombre, u.correo, r.nombre AS rol, u.activo
FROM usuarios u LEFT JOIN roles r ON r.id = u.rol_id
WHERE lower(r.nombre) = 'admin';
