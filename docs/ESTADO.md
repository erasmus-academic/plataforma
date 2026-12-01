# Estado del proyecto

**Actualizado:** 01/12/2026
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
| I1-06 | Extracción determinista por reglas (PDF y HTML, créditos decimales exactos), limpieza de datos personales en tres capas antes de guardar fragmentos inmutables, tablas `sources.extraction` y `sources.fragment` e informe de calidad con paso automático a `in_review` (#16) | Juan | Hecho |
| I1-10 | Destinos piloto (Q-02): UAM (Bergen, Brno, Pázmány y AGH) y URJC (Brno, TU Dresden, Politecnico di Milano, Lodz y Jönköping), con sus fuentes evaluadas en DOMINIO (apdo. 5.2) | Fernán y Juan | Hecho |
| I1-15 | Autorización por recurso y ámbito (`authorize(actor, action, resource)`, #104) | Juan | Hecho |
| I1-16 | Retención de las guías originales (D18, #107); antes de I1-09 | Libre | Listo |
| S-01 | IP real del cliente tras el proxy de Container Apps (`advanced.ipAddress` con `x-envoy-external-address`) para el límite de intentos (#43) | Juan | Hecho |
| S-02 | PostgreSQL con cuentas separadas para aplicación y migración (#44) | Fernán | Hecho |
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
| M0 · M1 | Organizar la fase de marca; nombre | Fernán y Juan | Listos |

**Incorporación de Juan:**
1. Aceptar la invitación a `erasmus-academic` (propietario).
2. Clonar el repositorio y seguir el README («Cómo arrancar»).
3. Registrarse en la web de pruebas y pedir el rol de equipo (I0-01).
4. Dar a su agente el prompt de inicio y empezar por una issue asignada.

## Pendiente de decidir

Las que bloquean paquetes (Q-03 a Q-09) están en PLAN.md, apartado 9. La primera es **Q-04** (herramienta de diseño). Q-01 (FU-01 y FU-02) y Q-02 (destinos piloto) se decidieron el 30/11.

| Qué | Propuesta | Quién |
| --- | --- | --- |
| Tercera persona | Su papel y si ratifica lo decidido | Equipo |

## Últimos cambios

- 01/12/2026 · I1-06 (#16): extracción determinista por reglas de PDF (`unpdf`) y HTML (`node-html-parser`, UTF-8 e ISO-8859-1) con créditos decimales exactos (`1,1`, `4,35`), limpieza de datos personales en tres capas antes de guardar `sources.fragment` inmutables, tablas `sources.extraction` y `sources.fragment` (migración `0004` + permisos `ea_app`), informe de calidad con paso automático a `in_review` y pruebas con guías ficticias.
- 01/12/2026 · I1-05 (#15): esquema `sources` con migración (`source`, `capture`, `capture_review`, `fetch_attempt`), espacio `captures/` en `@ea/files`, descargador respetuoso (robots.txt con caché y *soft-404*, bot, ritmo por host, ETag/304, reintentos, bloqueo de reserva TDM) y doble huella AR-13 con punto de extensión de normalización, probado contra servidor local simulado.
- 01/12/2026 · S-07 (#49): borrado de cuenta a petición desde `/cuenta/seguridad` (exigiendo contraseña y confirmación, eliminando en cascada `user`, `session`, `account`, `two_factor`, `membership` y verificaciones pendientes), trabajo diario `identity.prune_expired` + `pnpm admin:prune-identity` para `session`, `verification` y `rate_limit`, prueba de auditoría sin PII y vía privilegiada + plazo pendiente de `Q-06` documentados en `README.md`.
- 01/12/2026 · S-15 (#105): migración SQL con el disparador `audit_event_append_only` en `audit.event` que rechaza `UPDATE`, `DELETE` y `TRUNCATE` en PostgreSQL (ADR-019), con prueba de integración.
- 01/12/2026 · S-05 (#47): recuperación de contraseña por correo en `/recuperar-contrasena` y `/restablecer-contrasena` (respuesta neutra sin enumeración ni fugas por latencia, enlace de un solo uso de 1 h, revocación de sesiones activas al cambiar contraseña, auditoría `password.reset` sin secretos y pruebas de integración y E2E).
- 01/12/2026 · S-02 (#44, PR #101): `ea_app` para la web y el worker, separado de migraciones y administración, con verificador SCRAM, permisos por operación y pruebas negativas.
- 01/12/2026 · I1-15 (#104): `authorize(actor, action, resource)` con tipo de recurso por acción (`ResourceFor`), ámbito de institución (`membershipCovers`), helper común con MFA para acciones del equipo (`authorizeTeamAction`) y recurso construido siempre con datos de la base.
- 01/12/2026 · Fuentes piloto de destino (`FU-03`–`FU-10`, DECISIONES): aprobadas las 8 fuentes evaluadas en DOMINIO 5.2 para `pruebas` con sus condiciones; Brno FIT (`GPTBot`/`ClaudeBot`) y TU Dresden (Impressum) quedan bloqueadas para producción hasta la consulta legal `Q-06`.
- 01/12/2026 · S-11 (#53): captura de errores de Next.js y del worker con lista cerrada de campos técnicos (sin datos de solicitud ni de usuario), activación opcional mediante `SENTRY_DSN` validado y pruebas del contenido enviado.
- 01/12/2026 · S-09 (#51): creado el presupuesto mensual de Azure `ea-presupuesto-mensual` (20 €/mes, alertas al 50 %, 80 % y 100 % real y 100 % previsto a Fernán y Juan) y el panel de coste `ea-panel-coste` (con gasto real y presupuesto anclados); verificada activa la alerta de Service Health `ea-service-health-r09` (R-09).
