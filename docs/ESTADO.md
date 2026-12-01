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
| I1-10 | Destinos piloto (Q-02): UAM (Bergen, Brno, Pázmány y AGH) y URJC (Brno, TU Dresden, Politecnico di Milano, Lodz y Jönköping), con sus fuentes evaluadas en DOMINIO (apdo. 5.2) | Fernán y Juan | Hecho |
| I1-15 · S-15 | Autorización por recurso y ámbito (#104, antes de I1-07); auditoría protegida en la base (#105, antes de cerrar I1) | Juan (#104) / Libre (#105) | En revisión (#88) / Listo |
| I1-16 | Retención de las guías originales (D18, #107); antes de I1-09 | Libre | Listo tras I1-06 |
| S-01 | IP real del cliente tras el proxy de Container Apps (`advanced.ipAddress` con `x-envoy-external-address`) para el límite de intentos (#43) | Juan | Hecho |
| S-04 | Método `otp` de la verificación en dos pasos desactivado explícitamente (solo TOTP y códigos de respaldo, con prueba) (#46) | Juan | Hecho |
| S-06 | Regeneración de códigos de respaldo en `/cuenta/seguridad` (invalida los anteriores, exige contraseña y audita `mfa.backup_codes_regenerated` sin secretos) (#48) | Juan | Hecho |
| S-08 | Alta atómica y reparación de usuarios sin membresía: transacción en alta, autorreparación segura al crear sesión (sin resucitar membresías revocadas ni caducadas) y comando `pnpm admin:repair-memberships` (#50) | Juan | Hecho |
| S-09 | Presupuesto mensual de Azure (`ea-presupuesto-mensual`, 20 €/mes con alertas al 50 %, 80 % y 100 % real y 100 % previsto para Fernán y Juan) y panel de coste (`ea-panel-coste`) (#51) | Fernán | Hecho |
| S-11 | Sentry para errores del servidor web y del worker con sanitización común y validación del DSN opcional (#53) | Fernán | Hecho |
| S-12 | Acciones de GitHub fijadas por SHA (con prueba automática) y Dependabot semanal para Actions, npm y Docker (#54) | Juan | Hecho |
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

- 01/12/2026 · I1-05 (#15): esquema `sources` con migración (`source`, `capture`, `capture_review`, `fetch_attempt`), espacio `captures/` en `@ea/files`, descargador respetuoso (robots.txt con caché y *soft-404*, bot, ritmo por host, ETag/304, reintentos, bloqueo de reserva TDM) y doble huella AR-13 con punto de extensión de normalización, probado contra servidor local simulado.
- 01/12/2026 · S-11 (#53): captura de errores de Next.js y del worker con lista cerrada de campos técnicos (sin datos de solicitud ni de usuario), activación opcional mediante `SENTRY_DSN` validado y pruebas del contenido enviado.
- 01/12/2026 · S-09 (#51): creado el presupuesto mensual de Azure `ea-presupuesto-mensual` (20 €/mes, alertas al 50 %, 80 % y 100 % real y 100 % previsto a Fernán y Juan) y el panel de coste `ea-panel-coste` (con gasto real y presupuesto anclados); verificada activa la alerta de Service Health `ea-service-health-r09` (R-09).
- 01/12/2026 · I0-01 (#10, parte de Fernán): comprobación de punta a punta completada en `pruebas` (registro, verificación por correo, acceso a `/estudiante`, rol `team` vía `admin-team-role`, verificación en dos pasos y entrada en `/equipo`). Falta la parte de Juan para cerrar I0-01.
- 01/12/2026 · I1-10 hecho: destinos de la URJC (Brno, TU Dresden, Politecnico di Milano, Lodz y Jönköping), indicados por Fernán. Brno se comparte con la UAM; las fuentes de los 8 destinos piloto quedan evaluadas en DOMINIO (apdo. 5.2).
- 01/12/2026 · #15 y #75 al plan (Fernán y Juan): I1-05 detecta cambios por la huella del texto (AR-13) e I1-16 borra las guías originales a los 30 días de revisarlas y como máximo a los 90 (D18, Q-09). I1-05 queda listo para empezar.
- 01/12/2026 · Preparación para la universidad sin reescribir (#65): paquetes I1-15, I2-13 y S-15, aclaración de I2-10 y decisiones AR-08 a AR-10 y D17.
- 30/11/2026 · S-06 (#48): regeneración de códigos de respaldo en `/cuenta/seguridad` exigiendo contraseña, con aviso de invalidación de los códigos anteriores, auditoría `mfa.backup_codes_regenerated` (solo identificadores, sin códigos) y pruebas unitarias, de integración y E2E.
- 30/11/2026 · S-08 (#50): alta atómica en `@ea/identity` (auditoría `user.signed_up` y membresía inicial `student` en una transacción), autorreparación idempotente y segura frente a concurrencia al abrir sesión (solo si no existe ninguna fila en `identity.membership`, nunca resucita revocadas ni caducadas) y comando `pnpm admin:repair-memberships`.
- 30/11/2026 · S-04 (#46): bloqueado explícitamente el método `otp` en la verificación en dos pasos (`/two-factor/enable` con `otp`, `/two-factor/send-otp` y `/two-factor/verify-otp`), dejando solo TOTP y códigos de respaldo, con pruebas unitarias y de integración.
