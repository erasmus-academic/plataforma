# Estado del proyecto

**Actualizado:** 02/12/2026
**Fase:** incremento 0 desplegado en `pruebas`; comprobación de punta a punta (I0-01) completada por Fernán, falta Juan. El incremento 1, «Datos», está especificado y en marcha.
**Web de pruebas:** https://ea-pruebas-web.agreeabledesert-6e0f563e.spaincentral.azurecontainerapps.io

## Siguiente paso

Todo el trabajo está en [PLAN.md](PLAN.md), con una issue por paquete en GitHub (milestones «I0», «I1», «I2», «I3», «S» y «M»). **Asígnate la issue antes de empezar.**

| Paquete | Qué | Quién | Estado |
| --- | --- | --- | --- |
| I0-01 | Comprobación de punta a punta en la nube (#10) | Fernán, luego Juan | Fernán hecho (registro, verificación por correo, `/estudiante`, rol `team`, 2FA y `/equipo`); falta Juan |
| I1-01 | Cola de trabajos y worker desplegable: el `system.ping` se ejecuta en `pruebas`, en el entorno propio del worker (AR-11) | Juan | Hecho |
| I1-02 | Archivos: almacenamiento por contenido, disco local y Blob privado en Azure. En `pruebas`, `system.files_check` guarda y relee un archivo y el contenedor rechaza el acceso anónimo (HTTP 409) | Juan | Hecho |
| I1-03 | Textos de la web en `messages/es.json` (next-intl), con claves comprobadas al compilar y una prueba que impide texto fijo | Juan | Hecho |
| I1-04 | Evaluación de las fuentes de URJC y UAM: las dos se pueden conectar (Q-01 decidida, FU-01 y FU-02, #67) | Juan | Hecho |
| I1-05 | Fuentes: esquema `sources` (`source`, `capture`, `capture_review`, `fetch_attempt`), descargador respetuoso (robots.txt con caché y detección soft-404, bot, ritmo por servidor, ETag/304, reintentos, reserva TDM), doble huella AR-13 y espacio `captures/` en `@ea/files` (#15) | Juan | Hecho |
| I1-06 | Extracción determinista de PDF y HTML, limpieza de datos personales, fragmentos inmutables e informe de calidad (#16) | Juan | Hecho |
| I1-07 | Curación de instituciones, centros, titulaciones, planes, cohortes y vocabulario con fuente (#17) | Fernán | Hecho (pendiente dar de alta los dos pilotos en `/equipo/instituciones` con fuentes públicas verificadas) |
| I1-08 | Catálogo académico con créditos exactos, citas por campo, ediciones inmutables y asociación a planes (#18) | Fernán | Hecho (PR #119) |
| I1-09 | Conectores de origen: URJC (`urjc-guias-pdf`, FU-01) y UAM (`uam-sigma-html`, FU-02), registro de conectores y manejadores `sources.fetch` y `sources.extract` en `apps/worker` (#19) | Fernán | Integrado (PR #122); pendiente ejecutar la captura real en `pruebas` cuando se den de alta los pilotos |
| I1-10 | Destinos piloto (Q-02): UAM (Bergen, Brno, Pázmány y AGH) y URJC (Brno, TU Dresden, Politecnico di Milano, Lodz y Jönköping), con sus fuentes evaluadas en DOMINIO (apdo. 5.2) | Fernán y Juan | Hecho |
| I1-11 | Conectores de destino: conector configurable HTML/PDF y los 8 conectores piloto (`FU-03`–`FU-10`), bloqueo de hosts (`www4.ceda.polimi.it`), limpieza de datos personales y pruebas sin internet (#21) | Fernán | Integrado (PR #123); pendiente ejecutar la captura real en `pruebas` cuando se den de alta los destinos piloto |
| I1-12 | Back-office de fuentes, revisión y publicación de capturas, y cobertura por plan e institución (#22) | Fernán | Hecho (PR #121) |
| I1-13 | Catálogo público de instituciones, titulaciones y ediciones vigentes con fecha y enlace a la captura de origen (#23) | Fernán | Hecho (PR #120) |
| I1-15 | Autorización por recurso y ámbito (`authorize(actor, action, resource)`, #104) | Juan | Hecho |
| I1-16 | Retención de las guías originales (D18, #107). Depende de I1-05 y precede a I1-09 e I1-11 | Fernán | Hecho |
| I2-02a | Puerto de IA agnóstico de proveedor (`@ea/ai-port`, migración `0014`, `ai_run` append-only, `ai_cache`, interruptor `AI_ENABLED=false`, techo mensual en micro-euros, *framing* anti *prompt-injection*, guardia PII, `FakeAiAdapter`, `team.ai.cost.read` y `/equipo/coste`, AR-15, #26) | Fernán | Hecho (`I2-02b`, adaptador de proveedor real, bloqueado hasta `Q-03` en #25) |
| I2-04 | Curación y evaluación de normas con vigencia, versiones y cita literal (#28) | Fernán | Hecho. Falta verificar las fuentes vigentes y curar las normas piloto en `/equipo/normas` |
| I2-06a | Núcleo determinista de Análisis (`engine.analysis*`, migración `0015`, verificación literal de citas, bloques N:M disjuntos sin doble conteo de créditos, normas `I2-04`, estados honestos y abstención, `@ea/memory` `I2-07`, `@ea/ai-port` `I2-02a` con `FakeAiAdapter`, modo parcial con IA apagada, `student.analysis.manage` y trabajo idempotente `engine.analyze_destination`, AR-16, #30) | Fernán | En revisión (PR abierta, D09); `I2-06b` (LLM real, `I2-05` e `I2-11`) bloqueado hasta `Q-03` e `I2-03` |
| I2-07 | Memoria mínima (`memory.analysis_memory`, `analysis_dependency` e `invalidation_event`, migración `0013`), huella SHA-256 con versiones de similitud/LLM y marca parcial (AR-12), bloqueo parcial→completo, invalidación idempotente a `needs_review` y permisos mínimos de `ea_app` (#31) | Fernán | Hecho |
| I2-08 | Contexto académico del estudiante (`mobility.student_context`, migración `0010`), acción `student.context.manage` (`UserResource`), rutas `/api/estudiante/contexto` y autoborrado (#32) | Fernán | Hecho |
| I2-10 | Propuesta: borrador con conflictos optimistas, versión inmutable idempotente con instantánea autocontenida (`proposal_version_immutable`, migración `0012`) y exportación PDF «NO OFICIAL» en `exports/` (Q-07/D19, `student.proposals.manage`, rutas `/api/estudiante/propuestas/*`, #34) | Fernán | Hecho |
| I2-13 | Indicadores de valor para la universidad (D17, #106): informe agregado y k-anónimo (`minGroupSize >= 5`) en `@ea/mobility` desde `student_context`, `proposal_draft` y `proposal_version` (0 migraciones, 0 eventos nuevos en `@ea/audit`), trabajo `mobility.value_indicators_report` en `apps/worker` y comando `pnpm jobs:value-indicators` | Fernán | Hecho |
| I3-01 | Oferta: modelo `programme`, `call`, `agreement` y `offer` en `institutions` con plazos, fuente obligatoria, migración `0009` y permisos mínimos de `ea_app` (#37) | Fernán | Hecho (PR #124) |
| I3-02 | Fuentes de oferta: aprobación `FU-11` (XLSX UAM EPS 2027/28) y conector `uam-eps-offer-xlsx` en `@ea/sources` (lector ZIP/XML puro sin `docProps/core.xml`, parser `GII`/`GITT`/`GIB`/`GCID` `A:K`, descubrimiento HTML, normalizador AR-13, 0 migraciones); oferta URJC 2027/28 en curación manual (#38) | Fernán | En revisión (PR abierta, D09); pendiente ejecutar captura real en `pruebas` y curación manual de URJC por `/equipo/instituciones` |
| I3-03 | Destinos en estudio del estudiante (`mobility.destination_interest`, migración `0011`), acción `student.destinations.manage` (`UserResource`), rutas `/api/estudiante/destinos` y autoborrado auditado sin PII (#39) | Fernán | Hecho |
| I3-04 | Cribado determinista de todos los destinos en `@ea/engine` (0 IA, 0 migraciones), acción `student.screening.read` (`UserResource`) y ruta `GET /api/estudiante/cribado` (#40) | Fernán | Hecho |
| S-01 | IP real del cliente tras el proxy de Container Apps (`advanced.ipAddress` con `x-envoy-external-address`) para el límite de intentos (#43) | Juan | Hecho |
| S-02 | PostgreSQL con cuentas separadas para aplicación y migración (#44) | Fernán | Hecho |
| S-03 | Cortafuegos de PostgreSQL en `pruebas` según AR-14 (#45). Red privada en S-13 antes de I2-12 y de cualquier dato de estudiantes reales | Fernán | En `pruebas`, AR-14 verificado en Azure. Red privada pendiente en S-13 ([despliegue verificado](https://github.com/erasmus-academic/plataforma/actions/runs/46735239985)) |
| S-04 | Método `otp` de la verificación en dos pasos desactivado explícitamente (solo TOTP y códigos de respaldo, con prueba) (#46) | Juan | Hecho |
| S-05 | Recuperación de contraseña por correo (`/recuperar-contrasena` y `/restablecer-contrasena`, sin enumeración de cuentas, revocación de sesiones y auditoría `password.reset`) (#47) | Juan | Hecho |
| S-06 | Regeneración de códigos de respaldo en `/cuenta/seguridad` (invalida los anteriores, exige contraseña y audita `mfa.backup_codes_regenerated` sin secretos) (#48) | Juan | Hecho |
| S-07 | Retención y borrado: borrado de cuenta a petición en `/cuenta/seguridad` (con contraseña y confirmación, en cascada), limpieza periódica de `session`, `verification` y `rate_limit` (`identity.prune_expired` y `pnpm admin:prune-identity`), auditoría verificada sin datos personales (plazo pendiente de `Q-06`) y vía privilegiada documentada en el README (#49) | Juan | Hecho |
| S-08 | Alta atómica y reparación de usuarios sin membresía: transacción en alta, autorreparación segura al crear sesión (sin resucitar membresías revocadas ni caducadas) y comando `pnpm admin:repair-memberships` (#50) | Juan | Hecho |
| S-09 | Presupuesto mensual de Azure (`ea-presupuesto-mensual`, 20 €/mes con alertas al 50 %, 80 % y 100 % real y 100 % previsto para Fernán y Juan) y panel de coste (`ea-panel-coste`) (#51) | Fernán | Hecho |
| S-11 | Sentry para errores del servidor web y del worker con sanitización común y validación del DSN opcional (#53) | Fernán | Hecho |
| S-12 | Acciones de GitHub fijadas por SHA (con prueba automática) y Dependabot semanal para Actions, npm y Docker (#54) | Juan | Hecho |
| S-15 | Auditoría protegida en la base de datos: disparador `audit_event_append_only` en PostgreSQL que rechaza `UPDATE`, `DELETE` y `TRUNCATE` sobre `audit.event` (ADR-019) (#105) | Juan | Hecho |
| S-16 | Aviso diario del worker (#72): flujo `worker-watch`, cada día a las 05:30 UTC | Juan | Hecho |
| M0 | Organizar la fase de marca (#57): Figma Education, `MA-01` y `brand/README.md` | Fernán | Hecho |
| M1 | Nombre definitivo (#58) | Fernán y Juan | Listo |

**Incorporación de Juan:**
1. Aceptar la invitación a `erasmus-academic` (propietario).
2. Clonar el repositorio y seguir el README («Cómo arrancar»).
3. Registrarse en la web de pruebas y pedir el rol de equipo (I0-01).
4. Dar a su agente el prompt de inicio y empezar por una issue asignada.

## Pendiente de decidir

Las que bloquean paquetes están en PLAN.md, apartado 9. Quedan abiertas Q-03, Q-05, Q-06 y Q-08; Q-07 (formato de exportación PDF, D19) se decidió el 02/12, Q-04 (herramienta de diseño, MA-01) el 01/12, y Q-01 (FU-01 y FU-02), Q-02 (destinos piloto) y Q-09 (D18) el 30/11.

| Qué | Propuesta | Quién |
| --- | --- | --- |
| Tercera persona | Su papel y si ratifica lo decidido | Equipo |

## Últimos cambios

- 02/12/2026 · I2-06a (#30, AR-16): desdoble `I2-06a`/`I2-06b` en `PLAN.md` y `DECISIONES.md`; esquema `engine` (`analysis`, `analysis_block`, `analysis_claim`, `analysis_doubt`, migración `0015`, sin FKs entre esquemas y permisos mínimos de `ea_app`), verificación literal estricta de citas contra fragmentos limpios (`verifyLiteralCitations`), bloques N:M disjuntos sin doble conteo y aritmética decimal exacta `BigInt`, normas `I2-04` al bloque y a la propuesta, estados honestos (`recomendada`/`condicional`/`sin_evaluar`) con abstención obligatoria sin cita verificada, integración con `@ea/ai-port` (`FakeAiAdapter`) y degradación a modo parcial con IA apagada («parecido de temario, sin evaluar», huella parcial propia en `@ea/memory` nunca reutilizada como completa), permiso `UserResource` `student.analysis.manage`, trabajo idempotente `engine.analyze_destination` en `apps/worker` y pruebas unitarias y de integración contra PostgreSQL.
- 02/12/2026 · I3-02 (#38, FU-11): aprobación `FU-11` en `DECISIONES.md` (XLSX público UAM EPS 2027/28, 5 s, `Last-Modified`/HTTP 304, lista blanca `A:K`, Q-06 antes de producción; URJC 2027/28 en curación manual sin login), lector ZIP/OOXML puro determinista con `node:zlib` (excluye `docProps/core.xml`, `customXml/` y dibujos sin descomprimir), parser UAM EPS (`GII`/`GITT`/`GIB`/`GCID`, ceros explícitos frente a vacíos `null`, notas y restricción anual), descubridor HTML, normalizador AR-13 de oferta, registro `uam-eps-offer-xlsx` (0 migraciones) y pruebas unitarias e integración locales sin internet.
- 02/12/2026 · I2-02a (#26, AR-15): puerto de IA agnóstico de proveedor en `@ea/ai-port` (esquema `ai_port` con `ai_run` de solo inserción protegido por el disparador `ai_run_append_only` y `ai_cache`, migración `0014`, aritmética entera exacta en micro-euros, permisos mínimos `SELECT, INSERT` para `ea_app`), interruptor `AI_ENABLED=false` por defecto, techo mensual UTC con aviso, caché por huella SHA-256, *framing* anti *prompt-injection* (DOMINIO lección 11), guardia PII estricta (`AiPiiInputError`), `FakeAiAdapter` determinista, permiso central `team.ai.cost.read` (equipo global con 2FA), pantalla `/equipo/coste` sin textos ni PII y pruebas unitarias, de permisos, integración y Playwright/axe. `I2-02b` sigue bloqueado hasta decidir `Q-03` (#25).
- 02/12/2026 · I2-13 (#106, D17): informe agregado y k-anónimo de indicadores de valor para la universidad en `@ea/mobility` (`generateValueIndicatorsReport` y `aggregateValueIndicators`, 0 migraciones y 0 eventos nuevos en `@ea/audit`), con tiempo borrador→primera versión, versiones por propuesta, dudas abiertas y tasa de cierre, estado explícito para propuestas devueltas hasta hecho externo o I5, suelo duro de supresión `minGroupSize >= 5` sin revelar grupos suprimidos ni PII, trabajo idempotente `mobility.value_indicators_report` en `apps/worker`, comando `pnpm jobs:value-indicators` y pruebas unitarias, de privacidad e integración contra PostgreSQL.
- 02/12/2026 · I2-07 (#31): memoria mínima en `@ea/memory` (esquema `memory` con `analysis_memory`, `analysis_dependency` e `invalidation_event`, migración `0013` y disparadores de inmutabilidad/solo inserción), huella determinista SHA-256 incluyendo `similarityModelVersion`, `llmModelVersion`, `promptVersion` e `isPartial` (AR-12), consulta de reutilización que bloquea servir un análisis parcial como completo, invalidación idempotente en cascada a `needs_review` con ganchos transaccionales en `@ea/catalog` y `@ea/institutions`, permisos mínimos de `ea_app` y pruebas unitarias, de permisos y de integración.
- 02/12/2026 · I2-10 (#34) y Q-07 (D19): borradores de propuesta con concurrencia optimista (`mobility.proposal_draft`), versiones inmutables idempotentes con instantánea autocontenida y disparador `proposal_version_immutable` (`mobility.proposal_version`, migración `0012`), exportación PDF 1.4 determinista marcada «NO OFICIAL» en el espacio `exports/` de `@ea/files` (`mobility.proposal_export`), acción `UserResource` `student.proposals.manage`, rutas `/api/estudiante/propuestas/*` con `cache-control: private, no-store`, permisos mínimos de `ea_app` y pruebas de conflicto, idempotencia, inmutabilidad y actores negativos.
- 02/12/2026 · I3-04 (#40): cribado determinista de destinos en `@ea/engine` (0 IA, 0 migraciones), acción `student.screening.read` sobre `UserResource`, helpers de solo lectura en `@ea/institutions`, `@ea/catalog` y `@ea/mobility`, ruta `GET /api/estudiante/cribado` (`private, no-store`), auditoría sin PII y pruebas unitarias e integración con casos negativos por actor.
- 02/12/2026 · I3-03 (#39): lista privada de destinos en estudio del estudiante (`mobility.destination_interest`, migración `0011`, única entrada por destino sin crear un expediente por destino), acción `UserResource` `student.destinations.manage`, validación estricta con origen derivado de `student_context` y oferta verificada en `@ea/institutions`, rutas `/api/estudiante/destinos` y `/api/estudiante/destinos/[interestId]` con `cache-control: private, no-store`, permisos por columna de `ea_app` y pruebas contra actores negativos y manipulación de identificadores.
- 02/12/2026 · I3-02 (#38) documenta el Excel UAM EPS 2027/28, sus fichas de destino y las convocatorias UAM y URJC. Quedan pendientes la aprobación de fuentes y el conector.
- 01/12/2026 · I2-08 (#32): contexto académico privado del estudiante (`mobility.student_context`, migración `0010`), primera acción `UserResource` (`student.context.manage`), rutas `/api/estudiante/contexto` y `/api/estudiante/contexto/[contextId]`, autoborrado auditado con IDs opacos y pruebas negativas contra identificadores manipulados y equipo sin consentimiento.
