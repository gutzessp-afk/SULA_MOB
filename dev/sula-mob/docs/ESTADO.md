# ESTADO DEL PROYECTO — bitácora de relevo entre agentes

> **Este archivo es el "dónde nos quedamos".** Lo leen y lo actualizan TODOS los agentes que trabajen en SULA MOB: Claude en la nube, Claude local (Orca), Hermes…
> - **Al empezar:** lee `AGENTS.md`, luego este archivo completo, luego el spec de la tarea en curso (`docs/specs/`).
> - **Al terminar** (o si te vas a quedar sin tokens o contexto): actualiza las secciones "En curso", "Siguiente paso exacto" y "Bitácora", y haz commit **aunque el trabajo vaya a medias**.
> - Nunca dejes cambios sin commit y sin nota aquí. El siguiente agente no ve tu conversación, **solo ve el repo**.

**Última actualización:** 2026-11-30 · Claude local

---

## 1. En producción / ya instalado

- Producción: proyectos, despiece, catálogo, calendario, áreas, reportes, usuarios, notificaciones (push, correo, realtime).
- Pedidos PDF de Click Balance (plantilla anterior **y** nueva) → proyecto `PED-####`.
- **BOM / Explosión v4.x:**
  - Hoja de explosión con revisiones REV-xx (azul, rosa, rojo).
  - Importar y exportar el Excel SULA; quitar o reemplazar el Excel.
  - OC desde PDF con el folio en la columna OC.
  - Compra/Almacén con fechas y pagos por OC (total, pagado, por pagar).
- **Área de madera** (`/madera`, rol `madera`, cuenta en Supabase Auth):
  - Sidebar propio con colores de madera.
  - "Subir archivos" con la franja Excel → explosión | PDF → OC.
  - Hoja con descargas Excel/PDF.
- **Mobi** (Groq) en admin, operador y madera, con conocimiento ampliado.
- **Arrastrar un pedido PDF** en el Dashboard del admin → orden nueva.
- **Lector de OC** que entiende el PDF original de Click Balance (acomodo pegado) y el de antes.
- **Indicador por material:** PEDIDO · OC xxxx / FALTA PEDIR, resumen "Pedidos X de Y", filtros y columna SE COMPRA.
- **Madera "SIN ALTA":** subir Excel/PDF sin elegir pedido y aunque el pedido no esté dado de alta (OC en espera).

## 2. Entregado, por confirmar que quedó completo

Revisa en el código o pregunta a Gutz; si ya está, muévelo a la sección 1.

- [ ] Bugs del operador (`docs/specs/SPEC-operador-bugs-y-reportes.md`):
  - "faltan piezas" con 4518/4518,
  - corrección que no se guarda,
  - mensajes verde y rojo juntos,
  - "2 piezas por hacer" estando al 100%,
  - reloj en curso en un área cerrada,
  - % general en 95%,
  - "Failed to fetch".
- [ ] Rediseño de la tarjeta de retrasos en Reportes (`TarjetaRetraso.tsx`).
- [ ] Borrar el reporte de prueba del Pedido 3517. Es SQL que corre Gutz.
- [ ] Columnas de pagos en `bom_ordenes_compra` (subtotal, iva, total, monto_pagado, fecha_pago). Salió el error "Could not find the 'iva' column" y se le dio a Gutz el SQL para agregarlas.

## 3. En curso

### Tarea P: Arrastrar plano → siguiente REV (A) · Catálogo v2 (B) · Carpetas en Drive (C) (spec 30-nov-2026, sin SQL) — **A MEDIAS**
- **Rama local `plano-rev-catalogo-drive`** (sale de `procesos-y-plano`). SIN push ni deploy.
- **A — hecha y probada** (intermediario local, escrituras solo en memoria): franja de la hoja, hoja sin revisiones y lista de BOM aceptan el PDF; OC → aviso con botón; asistente con todos los pedidos y su REV; `rev-siguiente.ts`. No hay dónde guardar la partida por línea: lo que aportó el plano a cada clave queda en `encabezado.desde_plano.aplicado` (con la solicitud completa, que NO sale en `GET /api/bom/revisiones` porque trae costos).
  - **⚠ Decisión para Gutz:** si la clave la puso el ingeniero y el plano cubre solo algunas partidas, la cantidad de la hoja es de todo el pedido. Reemplazarla compraría de menos, así que por defecto se DEJA y se elige por renglón: dejar, usar la del plano o sumar. Con todas las partidas cubiertas manda el plano.
  - Una línea del plano con OC, pago o recepción no se quita (aviso). Un borrador abierto se cierra al crear la siguiente. En la hoja, lo que cambió se pinta azul y lo que bajó rojo (los colores de siempre); el rosa es "cambió en la revisión anterior". La vista previa sí usa azul/rosa/rojo.
  - PDF de una clave que ya tiene despiece: si la huella es la de la última lectura se reusa; si no, se pregunta (leerlo reemplaza el despiece de esa clave).
- **B — solo el servidor:** `src/lib/catalogo.ts`, `GET /api/catalogo` (filtros, páginas, `arbol=1`, `id=`), `GET /api/catalogo/miniatura/{id}` (pdfjs-dist + canvas, bucket privado `planos-miniaturas`, que se crea solo la primera vez). La miniatura se dibuja bien con 3 PDF locales; **no se probó** contra Storage. **Falta toda la pantalla** (números, chips, tarjetas, panel lateral, árbol, "Generar explosión": `ExplosionDesdePlano` ya acepta `plano={{ fileId, nombre, clave, conDespiece }}`). La pantalla actual sigue igual.
- **C — sin empezar.** `google-drive.ts` ya tiene el permiso `drive`, `supportsAllDrives` y `carpetasDrive()`. Comprobado (solo lectura): la cuenta de servicio hoy **no es Editor** de PLANOS (`canAddChildren: false`).
- **Falta también:** Mobi, y la prueba con escrituras reales.

### Tarea O: Proyectos sin columna BOM · Procesos en vivo en el 👁 · Ícono 💣 · Explosión desde plano (spec 30-nov-2026)
- **Hecho (rama local `procesos-y-plano`, sale de `madera-v2`; SIN push ni deploy; los 🔴 siguen abiertos).** El SQL (`explosion_desde_plano.sql`) ya está corrido en Supabase (tablas `bom_alias_materiales`, `bom_parametros_explosion` y columna `bom_revisiones.fuente`); **el archivo no está en el repo**: Gutz lo tiene, hay que agregarlo a `sql/`.
- **A/C:** Proyectos (admin y madera) sin columna BOM; PROGRESO GLOBAL ocupa el espacio. `Bomb` en lugar de `Zap` en menú, Proyectos, BOM, hoja, tarjeta del Dashboard y hoja de /erp.
- **B:** 👁 con Resumen · **Procesos en vivo** (abre ahí) · Explosión de materiales. `GET /api/proyectos/{id}/procesos` (admin y madera; los demás 403; solo lee) cada 10 s, se pausa con la pestaña oculta y se detiene al cerrar. Cálculo en `src/lib/procesos-pedido.ts` con `areaActual` y `resumirAvance` (los del Dashboard). Tiempos = cronómetros reales del operador (`trabajos_pieza` − `pausas_pieza`); solo un área con avances y sin cronómetro sale "aprox.". Área al 100 % sin ningún registro = no asignada ("no pasa por"). Detenido = tiempo sin ningún reloj (si dos áreas trabajan a la vez no se cuenta doble).
- **D:** asistente en BOM ("Crear explosión desde plano"), en la hoja sin revisiones ("Generar desde plano") y en el 👁. Cálculo y claves en `src/lib/explosion-desde-plano/` (decimal.js, zod), rutas `/api/bom/desde-plano{,/calcular,/leer,/confirmar}` solo admin. `/confirmar` recalcula en el servidor (no recibe renglones). REV-00 borrador `fuente='plano'`, `origen='manual'`; renglones ámbar en `encabezado.desde_plano.sugeridas` (puntito). **El Excel del ingeniero sobre ese borrador lo cierra y entra como REV-01 sin preguntar** (`importar/route.ts`); si el Excel es de otro pedido no se toca nada. Historial: nueva pestaña "BOM".
- **IA:** `analizar-plano` ya usa Claude, así que se reusa sin cambios (`leer-plano.ts` solo la llama). Variables, las mismas de Vercel: `ANTHROPIC_API_KEY` (y opcional `ANTHROPIC_PLANO_MODEL`; sin ella, el modelo de esa ruta). Sin `temperature: 0`: los modelos actuales de Claude la rechazan con error 400. Límites: 60 páginas y 30 lecturas al día; se cambian agregando `ia_max_paginas`, `ia_max_llamadas_dia` o `max_partidas` en `bom_parametros_explosion` (0 = apagado). Cada lectura queda en `activity_log` (`bom_plano_ia`) **antes** de llamar; tokens y costo son **estimados** (la ruta no los regresa).
- **Dependencias nuevas:** `decimal.js`, `zod` (ya venía de otras), `tsx` (dev). `npm test` = `tests/*.test.ts` (27 pruebas con datos inventados).
- **⚠ Para Gutz:** 1) la tabla `incidencias` no guarda el área: salen en un cuadro rojo del pedido, no en el borde de un área (los **retrasos** sí marcan su área). 2) los operadores comparten usuario: sale "Operador de planta", no Kevin. 3) "Va en" es el del Dashboard (primera área sin terminar); si se trabaja en otra, se dice aparte. 4) herrajes: muchos planos los nombran distinto a Click Balance, así que las primeras explosiones traerán varios rojos/ámbar hasta que aprenda alias. 5) la lista master de precios no está en una tabla: el catálogo son solo las claves de explosiones anteriores. 6) el último costo > 0 de cada clave es el que se usa.
- **Verificado** con un intermediario local (lee la base real, escrituras solo en memoria): los 11 pedidos cuadran con Qué atender hoy; 403 por rol; reloj y cambio del operador visto en < 5 s; 0 consultas al cerrar; asistente completo con los despieces reales de PED-3517 (43 materiales), alias, 409 con rojos, REV-00 → Excel → REV-01 ligada 41 de 41; lectura real con Claude de UN plano inventado (12 s) y segunda vez sin IA; límites. Negro, Azul y Blanco, 1440 y 390. tsc, lint, test, build. **No probado:** escrituras en la base real (si `activity_log.tipo` o `bom_revisiones.fuente` tienen un CHECK que no acepte `bom_desde_plano`/`bom_plano_ia`/`plano`, saldrá el error en pantalla), un plano real de varias hojas desde el asistente, operador real registrando, respuestas de Mobi.

### Tarea N: Madera v2 — Dar de baja reversible, Terminados y BOM 💣 (spec 30-nov-2026, sin SQL)
- **Hecho (rama local `madera-v2`, commit aparte, SIN push ni deploy; los 🔴 siguen abiertos).** L y M quedaron en sus propios commits en la misma rama.
- **Menú:** Dashboard · Proyectos · Terminados · BOM (bomba). `/madera/compras` y `/madera/subir` → `/madera/bom`.
- **Baja reversible** (`src/lib/cancelar-proyecto.ts`): `POST /api/proyectos/{id}/cancelar` (admin, madera) pone `estado_id` = cancelado, Historial `pedido_cancelado` (guarda el estado anterior) y aviso a los admin; no borra nada; 409 si ya estaba cancelado o está al 100%. `POST …/reactivar` (solo admin) regresa el estado anterior (sin registro: `en_proceso`). Si el Historial o el aviso fallan, se dice en pantalla.
- **Borrado definitivo:** nuevo `DELETE /api/proyectos/{id}` solo admin (los demás 403). Los botones del admin (Proyectos y Terminados) ya lo usan en vez de borrar con la llave pública; mismo texto y resultado. Sigue faltando RLS (C1).
- **Cancelados fuera de:** Dashboard (los dos), Qué atender hoy, Proyectos, BOM (admin, /erp, madera; `GET /api/bom`), Mobi, alertas. Admin → Proyectos: filtro Activos / Cancelados y "Reactivar".
- **BOM madera:** lista y hoja son los componentes del admin (`components/bom/ListaExplosiones.tsx`, `admin/bom/[id]/EspacioBom.tsx` con `perfil="madera"`). 4 números, interruptor Solo madera/Todos, "Subir archivo sin pedido" (ventana) y filtro "Sin alta" aparte (no entra en Todos, para que los contadores cuadren con el admin). La hoja trae todos los materiales (`completa`, como ya los veía en Subir archivos) y abre filtrada en Madera; **sus descargas traen todos los materiales**.
- **⚠ Para Gutz:** 1) el **operador sigue viendo** los pedidos cancelados (su código no se tocó): si registra avances, el pedido cancelado avanza. 2) Historial guarda la baja en `activity_log`, pero la página Historial no lista ese tipo (tampoco los `bom_*`). 3) Si se cancela, reactiva y cancela el mismo pedido en menos de 10 min, el segundo aviso no se repite (regla de `avisarRol`). 4) A4 sigue abierto: la hoja completa hace más visible que madera puede editar compras/almacén de líneas que no son de madera.
- **Verificado** con un intermediario local que lee la base real y bloquea toda escritura (no se tocó ningún pedido ni se mandó push): cancelar/reactivar completo (11→10→11 activos), 403/409, Terminados, filtros BOM = admin (11 y 11), pantalla de baja, reactivar y subir; HTML del admin igual (dashboard, terminados, bom, hoja; en Proyectos solo el filtro nuevo), 1440 y 390 px. Negro, Azul y Blanco (muestra). tsc, lint, build. **No probado:** escribir de verdad en la base (baja real, aviso real y push), borrado real por la ruta nueva, subir un archivo real sin alta (la API no cambió), login real y Mobi.

### Tarea M: Perfil de madera — Dashboard del admin + Proyectos (spec 30-nov-2026, sin SQL)
- **⚠ DECISIÓN PARA GUTZ — 🗑 "Dar de baja" NO se habilitó para madera.** Hoy no da de baja: **borra** (`src/lib/eliminar-proyecto.ts`, DELETE de avances, componentes, partidas, retrasos, notificaciones, productos y el proyecto; no se puede deshacer). Por la regla 4.1 del spec, madera queda con ⚡ y 👁. Para habilitarlo, primero hacer una baja reversible (por ejemplo, estado `cancelado`, que `src/lib/entregas.ts` ya entiende) por ruta del servidor, con Historial y aviso a los admin. El borrado del admin sigue igual y sale **del navegador con la llave pública** (parte de C1): no hay ruta que responda 403, lo cierra RLS.
- **Orden con la auditoría:** el spec pedía cerrar antes los 🔴. El 30-nov se comprobó que C1–C4 siguen abiertos y Gutz decidió "Madera ya, los 🔴 después". Los 🔴 siguen pendientes.
- **Hecho (local, sin commit, sin desplegar):** menú Dashboard · Proyectos · Compras y almacén · Subir archivos. `/madera` = Dashboard del admin en naranja; `/madera/proyectos` (`?ver=<id>` abre un pedido); `/madera/compras` = el Dashboard anterior, movido sin cambios.
- **Componentes compartidos** (salieron de las páginas del admin): `components/dashboard/DashboardProduccion.tsx` (`tema`, `fuente`), `components/proyectos/ListaProyectos.tsx` (`acciones`: el botón que no viene no se dibuja), `components/proyectos/VistaPedido.tsx`. El "Ver" del admin es una ventana, no una pantalla, así que madera usa la misma (más avance por área) y no hizo falta `/madera/proyectos/[id]`. Colores: `data-perfil="madera"` en `tema.css`.
- **API:** `GET /api/dashboard/resumen`, `/api/madera/proyectos`, `/api/madera/proyectos/[id]`, `/api/madera/avance` → admin y madera (los demás 403); sin precios ni `pin_hash`. Madera no lee tablas ni abre Realtime en estas dos pantallas: consulta cada 30 s ("En vivo" = la última consulta respondió). `proxy.ts` no cambió de reglas (ya cubría `/madera/**`).
- **Diferencias a propósito:** sin campana (la línea de avisos nuevos sí, con SUS avisos; se ven en Mobi → Avisos); sin liga a Terminados; el CSV se quedó (mismos datos de la pantalla, sin dinero); pedido sin explosión → ⚡ apagado y el clic del dashboard abre el pedido. La barra de avance normal es café para no confundirse con el ámbar de "en riesgo". Al cerrar sesión, madera ya borra la caché del navegador.
- **Verificado** (cookies firmadas de prueba, solo lectura): tsc, lint, build; resumen de madera = el del admin (11 activos, 5 vencidos); 403 a compras, finanzas, almacén, operador y sin sesión; como madera, `desde-pedido`, `parse-pdf`, `catalogo` y `seguimiento` → 403, escribir en `/api/madera/**` → 405, `/admin/**` → `/madera`; 0 ligas a /admin; 0 peticiones a Supabase desde el navegador en Dashboard y Proyectos; clic en pedido → `/madera/bom/…`; HTML de Dashboard y Proyectos del admin (1440 y 390 px, y "Ver") igual al de antes; Compras y almacén igual al Dashboard anterior; Negro, Azul y Blanco en 1440 y 390 px sin scroll lateral. **No probado:** login real de brayanh y las respuestas nuevas de Mobi.
- **Editar y fechas** del admin no tienen ruta de API (editar escribe con la llave pública; el plan vive en localStorage): tampoco hay 403 que probar; lo cierra C1.

### Tarea L: Lector de pedidos que se adapta a plantillas nuevas (respaldo con IA)
- **Orden de lectores** (`src/app/api/parse-pdf/route.ts`, se queda con el primero que saque número + ≥ 1 partida con clave, y lo dice en `metodo`): 1 `plantilla-original` y 2 `plantilla-watts` (parseText, sin cambios: en el diff solo cambió el `return` final) · 3 `plantilla-3` (partidas con campos separados por espacios, en orden unidad-cantidad-precio-importe-clave-descripción o cantidad-unidad-clave-descripción) · 4 `ia` (`src/lib/pedido-ia.ts`, Groq con la misma `GROQ_API_KEY` de Mobi, temperature 0, solo JSON). Si nada funciona: lo de siempre (lo que sacó el lector 1–2, o "No se reconoció el formato del pedido") y el error real en consola.
- **La IA no puede inventar:** número solo dígitos (se rellena a 4), fechas válidas, y cada partida necesita clave SULA que esté TAL CUAL en el texto del PDF, cantidad > 0 y descripción; lo demás se descarta y se avisa. Máx. 15,000 caracteres (si se recorta, se avisa).
- **Pantalla:** Proyectos ("Cargar Pedido PDF") y el arrastre del Dashboard (`SoltarPedido`) muestran "⚠ Plantilla nueva leída con IA. Revisa número, fechas y partidas antes de crear la orden." cuando `metodo === 'ia'`. Nada se crea solo. `/madera/subir` no lee pedidos.
- **`/api/parse-pdf` ahora es solo admin** (antes no revisaba sesión; con la IA gastaría cuota de Groq). Sus dos usuarios son pantallas del admin.
- **Confidencialidad (autorizado por Gutz):** con plantilla desconocida, el TEXTO del pedido (cliente, sucursal, claves, descripciones) se manda a Groq. Nunca el PDF ni planos, y solo cuando los lectores 1–3 fallan.
- **Verificado:** con pedidos de prueba (datos inventados): plantilla 3 → PED-0005, 3 partidas; columnas en otro orden → IA real de Groq, 3 partidas, fechas, sucursal y quién elaboró correctos; IA simulada con una clave inventada → esa partida se descarta; sin `GROQ_API_KEY` → error claro; almacén → 403. tsc, lint, build.
- **25-nov, Ped_5.pdf real ("No se reconoció"):** la causa era la detección de la plantilla Watts: buscaba GRUPO AVANT en TODO el texto y en Ped_5 ese es el cliente final (renglón bajo el número), así que no corría `leerEncabezadoWatts` y el número "5" no se leía. Ahora el emisor se busca en el bloque "Elaborado por:" (`RE_EMISOR_WATTS`); la nota ya era opcional y los espacios se recortan. La IA sí había entrado, pero Groq regresó la clave con la cantidad pegada (`1.000.000.002-1-0073-0006`) y cantidad null → la validación las descartó (bien). Se le explicó al prompt el formato pegado y que la dirección del emisor no es la referencia, y si la clave termina en `d-d-dddd-dddd` se toma esa.
- **Probado con los PDF reales de `~/PRUEBAS` y el mismo pdf-parse 1.1.1 de la ruta:** Ped_5 → `plantilla-watts`, PED-0005, Guillermo Ramirez, 2026-11-19 / 2026-11-23, MUESTRAS DUNKIN II, 3 partidas con cantidad 1. Contra el código anterior (HEAD): Ped_3511, Pedido_7, pedido watts 3 y los viejos 3517, 3518, 3521, 3522, 3527, 3529 salen **idénticos**. El respaldo de IA con el texto de Ped_5 también da el resultado correcto. No estaba `Ped_2.pdf` (pedido watts 3 y Pedido_7 son de la misma plantilla y salen igual). Rarezas que ya existían y no cambian: 3518 lee "elaborado por" como la nota y 3522 sale sin fecha de entrega.

### Tarea K: Chat de Mobi — siempre con el usuario correcto (cambio de sesión entre pestañas)
- **Causa de la captura 2:** dos pestañas del mismo navegador comparten la cookie; el menú se quedó con almacén y Mobi ya preguntaba con madera. No había mensajes cruzados en la base.
- **Hecho (local, sin commit, sin SQL):** los layouts (admin, /erp, /madera) pasan `usuarioPagina` a MobiChat; todas las respuestas de `/api/chat/*` traen `yo`. Si no coinciden (o llega `BroadcastChannel('sula-sesion')` desde el login/logout de otra pestaña) Mobi vacía su estado, deja de mostrar mensajes, avisos y caja de texto, y pone a todo lo ancho "Cambiaste de usuario en otra pestaña (ahora eres …) [Recargar]" o "Se cerró la sesión [Ir al login]". `POST /api/chat/mensajes` exige `usuarioPagina` = sesión, si no → 409 y no guarda. Sonido por usuario (`mobi_sonido:<id>`); al cerrar sesión se borran las claves `mobi_*` de ese usuario. (Mobi no guarda borradores ni otras claves.)
- **Verificado:** envío desfasado → 409 y la base sigue con los mismos mensajes; misma página de almacén con la cookie cambiada a madera → aviso en ≤ 10 s, sin lista ni caja de texto (Blanco escritorio); aviso instantáneo por BroadcastChannel (Negro 390 px); "Recargar" con sesión de madera en /erp lleva a /madera. tsc, lint, build. No probé a mano el login/logout real de dos pestañas (sin contraseñas).

### Tarea J: Chat con todos los perfiles + admin · sesión firmada y permisos por perfil (spec unificado 24-nov)
- **Datos (24-nov, pedido por Gutz):** Gibrán y Oskar ya tenían rol admin (lo cambió Gutz). Borrados de `usuarios` (no estaban en Auth, sin FK que lo impidiera): tadeo@, areli@, aldo@, tedyy@. No se tocaron las cuentas "Operador". `SESSION_SECRET` generado solo en `.env.local`.
- **⚠ ANTES DE SUBIR A VERCEL:** poner `SESSION_SECRET` (otro, `openssl rand -base64 48`) y `SUPABASE_SERVICE_ROLE_KEY` en Vercel. Sin `SESSION_SECRET` nadie puede iniciar sesión (se falla cerrado). Al subir, **todos vuelven a iniciar sesión una vez** (las cookies viejas ya no valen).
- **Sesión firmada** (`src/lib/sesion-firma.ts`, Web Crypto HMAC-SHA256): la cookie sigue siendo JSON + `exp` + `firma` (no `base64url.firma` como decía el spec) porque el código del operador, que no se toca, la lee con `JSON.parse`. La firma cubre todos los campos; alterada, vencida o del formato viejo → login. Vence a las 12 h (admin y perfiles; "Mantener sesión" ahora = 12 h, antes 7 días); el operador conserva 7 días.
- **Rol desde la base** (`src/lib/sesion.ts`, caché 60 s): `esAdmin` = rol `admin` en usuarios. El login de Auth exige fila activa en usuarios (ya no "toda cuenta de Auth es admin"). Usan la sesión verificada: proxy, `admin-api` (rolSesion/esAdmin → todas las APIs), chat, `registrar-actividad`, /erp, /madera, perfil, push, notificar, mobi.
- **Proxy:** /admin solo admin; /erp perfiles ERP + admin; /madera madera + admin; /operator igual que antes; los demás van a SU panel.
- **Ligas neutrales `/ir/bom/{id}`** (proyecto o explosión): chat (PED-1234, 📎), Avisos, campana /erp y el aviso automático de material; ligas viejas `/admin/bom/…` en el texto se abren por `/ir/bom`. Sin acceso → su panel con `?aviso=sin-acceso` (**el panel todavía no muestra ese mensaje**).
- **Chat:** lista Canales · Recientes · Perfiles (por perfil, sin mí, sin correo); clic en una persona abre o crea la directa; sin "Nuevo mensaje". Personas = activos de los 5 roles que están en Supabase Auth (`auth.admin.listUsers`, caché 60 s; si falla, error, nunca la lista sin filtrar). Mobi (IA) no explica el admin a quien no es admin.
- **Verificado (cookies firmadas de prueba):** cookie vieja con rol admin y cookie alterada → login; almacén/madera a /admin, /admin/usuarios, /admin/bom → su panel; APIs de admin → 403 (almacén y alterada), 200 Oskar; `/ir/bom` → /erp, /madera, /admin según perfil y /login sin sesión; lista de personas = las 6 cuentas de Auth; Materiales con 6 miembros; 0 claves duplicadas; operador 403 en /api/chat. Pantallas: almacén Blanco escritorio, Oskar Azul 390 px. tsc, lint, build. **No probé un login real** (no tengo contraseñas): probarlo con cada perfil y con el operador.
- **Permisos por API** (revisión dentro de cada ruta, con la sesión verificada):

| Ruta | Quién |
|---|---|
| alertas, analizar-plano, bom/detalles, bom/exportar, bom/revisiones/lineas, catalogo/**, generar-matriz-corte, historial/**, matriz-corte-plano, plano-versiones, plantilla-despiece, proyectos/**, reportes/**, ver-plano, push | solo admin |
| dashboard/resumen, madera/** (GET) | admin, madera |
| proyectos/[id]/cancelar (POST) | admin, madera |
| proyectos/[id] (DELETE), proyectos/[id]/reactivar (POST) | solo admin |
| bom (GET), bom/revisiones (GET), bom/revisiones/excel, bom/recepciones | perfiles del BOM (admin, madera, compras, finanzas, almacén); madera solo lo suyo; almacén sin costos |
| bom/revisiones/compras | por acción: OC (admin, madera, compras), pagos (admin, madera, finanzas), almacén (admin, madera, almacén), observaciones (admin, madera, compras, almacén); fechas de planta/recepción solo admin |
| bom/revisiones/importar | excel: admin, madera, compras |
| almacen/receptores | GET perfiles del BOM · POST/PATCH admin |
| chat/** | admin, compras, finanzas, almacén, madera (+ participante de la conversación) |
| mobi, notificar | cualquier sesión válida |
| cron/alertas-material | `Authorization: Bearer CRON_SECRET` |
| parse-pdf | **sin revisión de sesión** (no se toca por regla; anotado) |

### Tarea I: Chat de Mobi — quién envía y quién recibe · sonido
- **Causa del "todo sale como mío":** la prueba fue en el mismo navegador (cookie `sula_session` compartida): en `chat_mensajes` los 2 mensajes tienen remitente brayanh (madera). Probar con incógnito u otro navegador.
- **Hecho (local, sin commit, sin SQL):** el servidor regresa `mio` (remitente_id === sesión, como texto) y `remitente { nombre, rol }`; el lado lo decide solo `mio`. Mías a la derecha en azul con pico abajo a la derecha; del otro a la izquierda en gris con avatar (inicial y color del perfil), nombre y pastilla (solo en el primero de una racha < 3 min); aviso automático ámbar a lo ancho. Encabezado "Tú: <usuario>". `src/lib/sonidos.ts` (Web Audio, sin archivos): chat 880→1320 Hz, suave en la conversación abierta, aviso 660 Hz; se desbloquea con el primer clic/tecla; no suena en la primera consulta ni con mis mensajes; un solo sonido por consulta. Botón 🔔/🔕 (`mobi_sonido`), título `(n) SULA MOB`, consulta del globito cada 30 s aunque la pestaña esté oculta.
- **Verificado:** con dos sesiones separadas (perfiles de navegador distintos) compras ve los mensajes de madera a la izquierda con avatar y madera a la derecha con "Visto"; Negro (escritorio) y Blanco (390 px); tsc, lint y build. **El sonido no se pudo oír en las pruebas automáticas** (navegador sin audio): falta probarlo a mano (pruebas 4–7 del spec).

### Tarea H: Mobi con chat entre perfiles y avisos · sin WhatsApp ni botón "Revisar material sin pedir ahora"
- **24-nov: las tablas reales NO son las de `sql/mobi_chat.sql`** (se corrió otra versión). El código ya se adaptó sin tocar la BD: `chat_participantes (conversacion_id, usuario_id, ultimo_leido_at, created_at)` (nombre y rol salen de usuarios + roles; leído por fecha), `chat_mensajes (remitente_id, es_sistema, …)`, `alertas_material (materiales, destino, …)`, `bom_recepciones (recibio, usuario_id, usuario_nombre, …)`. Solo chatean usuarios con fila activa en usuarios (llaves a usuarios.id); las cuentas admin solo de Supabase Auth reciben 403 con el motivo. Probado con la service role: canal Materiales con nombres, enviar, aviso agrupado ("2 mensajes nuevos"), leído, 403 a no participante (mensajes de prueba borrados).
- **SQL `sql/mobi_chat.sql`: ya corrido** (verificado: con la clave anon las 3 tablas del chat regresan vacío y el insert da "violates row-level security policy").
- **`SUPABASE_SERVICE_ROLE_KEY`: ya está en `.env.local`; falta en Vercel.** `supabaseServidor()` cae a la clave anon (no hay service role en ningún lado), y las tablas del chat tienen RLS sin políticas, así que el chat responde 503 "falta configurar SUPABASE_SERVICE_ROLE_KEY" y el mensaje del sistema en "Materiales" del cron falla (queda en `alertas_material.error`). El resto del sistema sigue igual. A propósito el chat NO cae a la clave anon (sería legible por cualquiera, repo público).
- **Hecho (local, sin commit):** quitados `src/lib/whatsapp.ts`, el botón y su lógica, `?proyecto=`/POST del cron y las variables WHATSAPP_*/CALLMEBOT_* de `.env.local` (en Vercel nunca estuvieron). Cron: campana `retraso_material` + mensaje del sistema en "Materiales", `alertas_material.canal = 'app'`; si una parte falla, la siguiente corrida del día reintenta solo esa. `src/lib/chat.ts` + `/api/chat/{conversaciones,mensajes,leido,no-leidos,usuarios,pedidos}` (sesión + rol + participante → 401/403, 2,000 caracteres, 20/min → 429). Mobi con pestañas Mobi · Mensajes · Avisos (admin, /erp, /madera; operador sin cambios), globito, pantalla completa en celular, consulta periódica 30/10/4 s pausada con la pestaña oculta. Aviso de chat agrupado ("Israel: 3 mensajes nuevos", sin el texto del mensaje porque `notificaciones` se lee con anon). La campana de /erp abre la conversación. La campana global del admin ya no muestra avisos de chat (son personales).
- **Verificado:** tsc, lint, build; 503/403/401 de las rutas; cron 401 sin secreto; `grep whatsapp|callmebot src` vacío; Avisos con datos reales de finanzas (agrupados), Blanco/Negro/Azul, 390 px.
- **Pendiente (con la service role):** pruebas 3–9 del spec (cron con secreto, chat directo, Visto, aviso agrupado, canal, Reintentar, link de pedido). No corrí el cron con secreto: manda avisos reales a finanzas y compras.
- **`src/proxy.ts` no se tocó:** su matcher no incluye `/api`, cada ruta de chat valida el rol.
- **Riesgo conocido:** la cookie `sula_session` no está firmada; quien la falsifique con otro id podría leer sus conversaciones (igual que el resto del sistema).
- `almacen_receptores` regresó vacío con la clave anon: revisar que existan Pidio, Kevin y Oscar (Usuarios → Recepción almacén).

### Tarea G: Explosión — fecha de planta, alerta de material sin pedir (WhatsApp), sin CHECK, quién recibe, Observaciones, temas en todo el sistema
- **SQL:** `sql/explosion_planta_recepcion_observaciones.sql` — **falta que Gutz lo corra**. Sin él la hoja muestra "Could not find the table almacen_receptores" y no se pueden crear revisiones ni importar.
- **Hecho en local (sin commit, sin desplegar):** FECHA DE PLANTA (se conserva por clave en REV nuevas; solo admin la corrige), sin ESTADO ni CHECK (comprado = tiene OC: madera, /erp, Mobi), ALMACÉN con RECIBIÓ + FECHA Y HORA + historial `bom_recepciones`, OBSERVACIONES "Detenido por calidad" + nota + filtro + aviso, alerta `src/lib/alertas-material.ts` + cron `vercel.json` 15:00 UTC (WhatsApp y el botón manual se quitaron en la Tarea H), pestaña Usuarios → Recepción almacén, Excel/PDF con columnas nuevas (importa formato viejo y nuevo), Mobi y temas por variables, Blanco en /erp y /madera, selector de tema en /erp y /madera.
- **Verificado:** tsc, lint y build; cron 401 sin secreto; 403 a no-admin; error real de WhatsApp con número enmascarado; Excel nuevo se reimporta bien; PDF con y sin costos; capturas Blanco de todas las pantallas del admin, /erp, /madera, Mobi; Negro sin cambios; 390 px sin scroll lateral.
- **Pendiente (requiere el SQL):** pruebas reales de fecha de planta al subir REV-00/REV-01, recepción con nombre e historial, Detenido por calidad, alerta con WhatsApp y campana, repetirla el mismo día.
- **Por confirmar con Gutz:** días 2 y 10 (env), el nombre "Pidio", `APP_URL` (el spec dice sulamti.vercel.app; el sitio es sula-mob.vercel.app). Variables para Vercel: CRON_SECRET, ALERTA_*, APP_URL y SUPABASE_SERVICE_ROLE_KEY.
- **Pantallas en Azul** no se revisaron una por una (solo hoja y dashboard).

### Tarea F: Dashboard del admin v2 ("Prioridades de producción" + "Indicadores de entrega") y 3 temas
**Specs:** `SPEC-dashboard-admin-parte-superior-y-temas.md` (temas + avisos sin repetir) y `SPEC dashboard v2` (reemplaza su sección 3). **SQL:** no lleva.

| Qué | Estado |
|---|---|
| Temas Negro · Azul · Blanco (`TemaToggle.tsx` con menú, variables `--d-*` y capa Blanco en `tema.css`, solo dentro de `.sula-admin`) | 🟨 hecho |
| `GET /api/dashboard/resumen` (solo admin): prioridades + tabla "Qué atender hoy", indicadores de entrega, 8 semanas, dónde está el trabajo | 🟨 hecho |
| `src/lib/resumen-produccion.ts`: proyección/en riesgo, carga, área actual, qué lo frena, indicadores; Mobi la usa (misma respuesta) | 🟨 hecho |
| Componentes: `StatCards` (limpias), `QueAtenderHoy`, `IndicadoresEntrega`, `NuevosVsTerminados`, `DondeEstaTrabajo` | 🟨 hecho |
| Sin panel de notificaciones en el dashboard: línea "N avisos nuevos" + campana | 🟨 hecho |
| `avisarRol`: no repite el mismo aviso al mismo usuario en 10 min | 🟨 hecho |

**Notas / pendientes:**
- `retrasos` no tiene "resuelto": un retraso cuenta como abierto mientras su área no registre avance después del reporte.
- "Dónde está el trabajo" va debajo de los indicadores (no debajo de la gráfica) para que las dos columnas midan lo mismo.
- Sin usar en el dashboard (no se borraron, esperan confirmación): `RitmoProduccion.tsx`, `CargaAreas.tsx`, `EstadoPedidos.tsx`, `PanelNotificaciones.tsx`. `ActividadAvances.tsx` sí se borró (lo reemplazó el v1).
- La campana del admin NO tiene pestañas ni agrupa por 10 min (solo junta las copias por destinatario); el spec v2 lo daba por hecho.
- Tema Blanco: se revisaron Dashboard, Proyectos y BOM (legibles). Pendiente revisar el resto del admin en Blanco (Despiece, Calendario, Reportes, matriz Proyecto × área y panal de áreas). La animación de Mobi (puntos amarillos) se nota más sobre blanco.
- Los avisos repetidos ya guardados en la base no se borran; solo se evitan los nuevos.

### Tarea A (AHORA): Perfiles ERP — compras, finanzas, almacén (solo Dashboard + BOM)
**Spec:** `docs/specs/SPEC-perfiles-erp.md`  ·  **SQL:** `sql/roles_erp.sql` (+ plantilla de cuentas que NO se sube)

| Paso | Qué | Estado |
|---|---|---|
| 1 | SQL de roles + cuentas en Supabase Auth (Gutz) | ✅ 19-nov (3 cuentas listas) |
| 2 | `admin-api.ts`: `puedeVerBom`, `puede(accion)`, `verCostos` | 🟨 hecho, sin commit |
| 3 | Login + proxy → `/erp` | 🟨 hecho, sin commit |
| 4 | Panel `/erp` (layout, dashboard por perfil, BOM lista y detalle) | 🟨 hecho, sin commit |
| 5 | `HojaExplosion` con prop `perfil` | 🟨 hecho, sin commit |
| 6 | APIs con permiso por acción (403 real) y sin costos para almacén | 🟨 hecho, sin commit |
| 7 | Mobi con los roles nuevos | 🟨 hecho, sin commit |
| 8 | Pruebas con una cuenta por perfil + commit | 🟨 probado local con sesión simulada; falta Gutz con las 3 cuentas y el commit |

### Tarea B (DESPUÉS de A): Estados de Finanzas y Almacén por partida + campana + plantilla Excel de SULA
**Spec:** `docs/specs/SPEC-explosion-estados-finanzas-almacen.md` · **SQL:** `sql/explosion_estados.sql`
Reemplaza a `SPEC-explosion-v5-plantilla-v2-y-roles.md` (obsoleto: el pago ahora es por partida y el Excel usa la plantilla de SULA).

| Paso | Qué | Estado |
|---|---|---|
| 1 | SQL de estados (Gutz) | ✅ corrido (las 4 columnas existen) |
| 2 | Tipos/constantes de estados | 🟨 hecho, sin commit |
| 3 | Al subir explosión: PENDIENTE DE PAGO / PENDIENTE DE RECIBIR | 🟨 hecho, sin commit |
| 4 | API: cambiar estados, fecha automática, permisos | 🟨 hecho; permisos y validaciones probados (403/400); escritura sin probar por Claude |
| 5 | Notificaciones + campana en `/erp` | 🟨 hecho, sin probar con avisos reales |
| 6 | Hoja con columnas FINANZAS / ALMACÉN | 🟨 hecho, sin commit |
| 7 | Excel con la plantilla de SULA (leer y escribir) | 🟨 hecho; regresión OK (P-0002, P-3492, P-3518, Quarry: mismos materiales y totales) |
| 8 | PDF y Mobi | 🟨 hecho, sin commit |

### Tarea C: Almacén — RECIBIDO / FALTAN + "pagado incompleto" + arreglos de la hoja
**Spec:** pegado por Gutz el 19-nov (sin SQL) · 🟨 hecho en local por Claude local, sin commit
- RECIBIDO ("4 de 5", "+ llegada" que suma) y FALTAN (calculado); el estado se ajusta solo con la cantidad (`estadoAlmacenPorCantidad`).
- "Pagado incompleto" (PAGADO y parcial, o por recibir 3+ días después del pago): pastilla, filtro, resumen, KPI en `/erp` (almacén y compras), aviso a compras y finanzas, Mobi.
- Excel: ALMACEN O7:R7 (O estado · P RECIBIDO · Q FALTAN con fórmula · R FECHA · S SE COMPRA); lee el formato nuevo y el anterior (CANTIDAD).
- Hoja: Clave + Descripción fijas al desplazar, secciones y "Totales X:" siempre visibles, sin renglón vacío para quien no edita materiales, fechas dd/mm/aaaa.

 · 🟨 a medias · ✅ terminado y con commit

## 4. Siguiente paso exacto

1. ✅ Base de datos lista (roles, 3 cuentas y columnas de estados).
2. ✅ Tareas A y B hechas en local por Claude local (19-nov), sin commit.
3. Gutz prueba en `npm run dev` con las 3 cuentas: pruebas 1-8 de la Tarea A y 1-11 de la Tarea B (sobre todo: avisos en la campana, PARCIALMENTE RECIBIDO con cantidad, masivo por OC, Excel descargado y vuelto a subir).
3. Al final, con Gutz: guardar todo y subir a GitHub ("Paso final" del spec). Hasta hoy, nada de lo hecho después del BOM v4.3 está en GitHub.

## 5. Decisiones abiertas (solo Gutz las cierra)

- Cuentas reales de Compras, Finanzas y Almacén: las da de alta Gutz en Supabase Auth. Los correos **no** se escriben en el repo.
- ¿Madera sigue capturando pagos o pasa todo a Finanzas? Por ahora: los sigue capturando.
- Recepción parcial: por ahora se captura la cantidad recibida (decidido en el spec).
- En los Excel reales de P-3492 y P-3518 hay **costos estimados escritos a mano que no cuadran** con costo × cantidad. Hay que revisarlo con el ingeniero; la plantilla v2 usa fórmulas.

## 6. Reglas de relevo

- **Una tarea a la vez.** No empieces la fase siguiente si la actual no compila.
- Antes de un cambio grande: `git checkout -b <tarea>`. Al terminar cada fase: commit (`feat(erp): fase 2 — permisos por perfil`) y actualiza la tabla de la sección 3.
- Si te vas a quedar sin contexto: deja **lo que funciona** en commit; lo que no compila va comentado o en una rama, con nota aquí.
- Los specs nuevos los escribe Claude (nube) en `docs/specs/`. Si un agente necesita cambiar una decisión, la anota en la sección 5 y no la inventa.
- El código de `src/app/operator` es de los compañeros: solo se toca con un spec que lo pida.

## 7. Bitácora (lo más nuevo arriba)

| Fecha | Agente | Qué hizo | Commit |
|---|---|---|---|
| 2026-11-30 | Claude local | Tarea O: Proyectos sin columna BOM, Procesos en vivo en el 👁, ícono 💣 y Explosión desde plano | rama `procesos-y-plano` (sin push) |
| 2026-11-30 | Claude local | Tarea N: madera v2 (baja reversible, Terminados, BOM como el admin), filtro Cancelados/Reactivar, borrado del admin por API | rama `madera-v2`, sin push |
| 2026-11-30 | Claude local | Tarea M: madera con Dashboard del admin (naranja) y Proyectos (⚡ y 👁); sin Dar de baja porque borra de verdad; APIs solo lectura admin + madera | rama `madera-v2`, sin push; 🔴 de la auditoría siguen abiertos |
| 2026-11-25 | Claude local | Tarea L: lector de pedidos con plantilla 3 y respaldo con IA (Groq) validado contra el texto; parse-pdf solo admin | local, sin commit; falta probar con Ped_2/Ped_5 reales |
| 2026-11-24 | Claude local | Tarea K: Mobi detecta cambio de usuario entre pestañas (aviso + Recargar, 409 al enviar desfasado, BroadcastChannel) | local, sin commit |
| 2026-11-24 | Claude local | Tarea J: chat con todos los perfiles (solo cuentas de Auth) y admin; sesión firmada (HMAC) + rol desde la base; proxy por perfil; ligas /ir/bom; usuarios no-Auth borrados | local, sin commit; falta SESSION_SECRET y service role en Vercel |
| 2026-11-24 | Claude local | Tarea I: chat con mío/del otro calculado en el servidor, burbujas con avatar y nombre, sonido de mensajes y avisos | local, sin commit |
| 2026-11-24 | Claude local | Tarea H: Mobi con Mensajes (chat entre perfiles) y Avisos; sin WhatsApp ni botón manual; alerta diaria a campana + canal Materiales | local, sin commit; SQL corrido; falta SUPABASE_SERVICE_ROLE_KEY |
| 2026-11-23 | Claude local | Tarea G: fecha de planta, alerta de material sin pedir (WhatsApp + campana + cron), sin CHECK, quién recibió + historial, Observaciones, temas en todo el sistema y Mobi | local, sin commit; falta correr el SQL |
| 2026-11-23 | Claude local | Tarea F: dashboard del admin v2 (prioridades, qué atender hoy, indicadores de entrega, nuevos vs terminados, dónde está el trabajo), temas Negro/Azul/Blanco, avisos sin repetir | desplegado en Vercel (sin commit) |
| 2026-11-20 | Claude local | Tarea E: fecha de la OC en FECHA de compras + Estatus de Explosión desplegable | pendiente |
| 2026-11-20 | Claude local | Tarea D: ajustes del BOM (resumen compacto, filtros, OC plegable, REV por Excel con preguntas, ESTATUS, tabla con scroll propio y arrastre, Estatus de Explosión, Mobi chico) | pendiente |
| 2026-11-19 | Claude local | Tareas A, B y C subidas a GitHub y desplegadas en Vercel | 6cb0f35 |
| 2026-11-19 | Claude local | Tarea C: RECIBIDO/FALTAN, "+ llegada", pagado incompleto (pastilla, filtro, KPI, aviso, Mobi), Excel O–R, arreglos de la hoja (columnas fijas, secciones, fechas dd/mm/aaaa) | pendiente (Paso final con Gutz) |
| 2026-11-19 | Claude local | Tarea B: estados FINANZAS/ALMACÉN por partida (API con fecha automática, masivo por OC, Historial), campana `/erp` + `notificar-erp.ts`, hoja con grupos COMPRAS/FINANZAS/ALMACÉN, Excel con la plantilla de SULA (J–Q, leyenda, listas, "Se compra" en R), PDF, Mobi | pendiente (Paso final con Gutz) |
| 2026-11-19 | Claude local | Tarea A: perfiles ERP pasos 2-7 (permisos 403, login/proxy `/erp`, panel, hoja por perfil, almacén sin costos, Mobi) | pendiente (Paso final con Gutz) |
| 2026-11-19 | Claude (nube) | Spec de estados Finanzas/Almacén por partida + campana + plantilla SULA (Tarea B) | (lo sube Gutz) |
| 2026-11-19 | Claude (nube) | Spec de perfiles ERP (compras, finanzas, almacén) + SQL de roles y plantilla de cuentas | (lo sube Gutz) |
| 2026-11-18 | Claude (nube) | `AGENTS.md` completo, matriz de roles, plantilla v2 (Excel), spec Explosión v5, este archivo de relevo | (lo sube Gutz) |
| 2026-11-18 | Claude local | Lector de OC real + indicador "ya pedido" + madera SIN ALTA | (ver git log) |
