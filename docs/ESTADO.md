# Estado del proyecto

**Actualizado:** 09/12/2026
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
| I1-14 | Verificación de la primera edición publicada en pruebas ([#24](https://github.com/erasmust/plataforma/issues/24)) | Fernán | [Registro y encolado de una guía UAM](../infra/README.md#primera-guía-uam-en-pruebas-i1-14) ensayados en local. Falta acreditar el día de vigencia del plan 771, curar y revisar el piloto en pruebas con 2FA y verificar la edición como visitante. Juan tiene pendiente su comprobación de acceso en #10. |
| I1-15 | Autorización por recurso y ámbito (`authorize(actor, action, resource)`, #104) | Juan | Hecho |
| I1-16 | Retención de las guías originales (D18, #107). Depende de I1-05 y precede a I1-09 e I1-11 | Fernán | Hecho |
| I2-02a | Puerto de IA agnóstico de proveedor (`@ea/ai-port`, migración `0014`, `ai_run` append-only, `ai_cache`, interruptor `AI_ENABLED=false`, techo mensual en micro-euros, *framing* anti *prompt-injection*, guardia PII, `FakeAiAdapter`, `team.ai.cost.read` y `/equipo/coste`, AR-15, #26) | Fernán | Hecho (`I2-02b`, adaptador de proveedor real, bloqueado hasta `Q-03` en #25) |
| I2-04 | Curación y evaluación de normas con vigencia, versiones y cita literal (#28) | Fernán | Hecho. Falta verificar las fuentes vigentes y curar las normas piloto en `/equipo/normas` |
| I2-05a | Capa base híbrida multilingüe y vectores versionados (`catalog.course_edition_embedding`, migración `0016`, disparador `course_edition_embedding_append_only`, permisos `SELECT, INSERT` para `ea_app`, indexación idempotente vía `@ea/ai-port` y trabajo `engine.index_edition_embedding`, y ranking híbrido BM25 + n-gramas + coseno en `@ea/engine` conectado al análisis con degradación `lexical_only` sin IA, AR-17, #29) | Juan | En revisión (PR abierta, D09; `I2-05b` con proveedor real de embeddings y `recall@K` real bloqueado hasta `Q-03` e `I2-03`) |
| I2-06a | Núcleo determinista de Análisis (`engine.analysis*`, migración `0015`, verificación literal de citas, bloques N:M disjuntos sin doble conteo de créditos, normas `I2-04`, estados honestos y abstención, `@ea/memory` `I2-07`, `@ea/ai-port` `I2-02a` con `FakeAiAdapter`, modo parcial con IA apagada, `student.analysis.manage` y trabajo idempotente `engine.analyze_destination`, AR-16, #30) | Fernán | En revisión (PR abierta, D09); `I2-06b` (LLM real, `I2-05` e `I2-11`) bloqueado hasta `Q-03` e `I2-03` |
| I2-07 | Memoria mínima (`memory.analysis_memory`, `analysis_dependency` e `invalidation_event`, migración `0013`), huella SHA-256 con versiones de similitud/LLM y marca parcial (AR-12), bloqueo parcial→completo, invalidación idempotente a `needs_review` y permisos mínimos de `ea_app` (#31) | Fernán | Hecho |
| I2-08 | Contexto académico del estudiante (`mobility.student_context`, migración `0010`), acción `student.context.manage` (`UserResource`), rutas `/api/estudiante/contexto` y autoborrado (#32) | Fernán | Hecho |
| I2-09 | Pantallas del análisis (`apps/web`, #33): rutas `/api/estudiante/analisis` y `/api/estudiante/analisis/[analysisId]` (`private, no-store`, `403` homogéneo), pantallas `/estudiante/analisis` y `/estudiante/analisis/[analysisId]` con selector de destino, progreso «Analizando destino…», bloques N:M con estados accesibles (icono + etiqueta), citas literales con enlace al original, dudas, aviso fijo «Esto es una recomendación. Decide tu universidad.», guardia de palabras prohibidas y pruebas Playwright/axe con casos negativos | Juan | Integrado (PR #140); validar textos junto con M5 `#62` |
| I2-10 | Propuesta: borrador con conflictos optimistas, versión inmutable idempotente con instantánea autocontenida (`proposal_version_immutable`, migración `0012`) y exportación PDF «NO OFICIAL» en `exports/` (Q-07/D19, `student.proposals.manage`, rutas `/api/estudiante/propuestas/*`, #34); pantallas `/estudiante/propuestas` y `/estudiante/propuestas/[draftId]` en `apps/web` | Fernán (pantallas: Juan) | Hecho; pantallas en revisión (validar textos junto con M5 `#62`) |
| I2-11 | Puerta de evaluación del motor (`@ea/engine` y `pnpm eval:engine`, fuera de la CI de cada PR, #35): métrica común `recall@K`, exactitud, F1 macro y delta de capa base frente a base+LLM (ADR-020), auditoría de los 6 códigos de error crítico (`PERIODO`, `IDIOMA`, `CREDITOS`, `EVIDENCIA`, `ESTADO`, `DATOS`), validador estricto del CSV público de `I2-03` sin PII y batería sintética determinista | Juan | Integrado (PR #139); pendiente ejecutar contra el banco real congelado de `I2-03` |
| I2-13 | Indicadores de valor para la universidad (D17, #106): informe agregado y k-anónimo (`minGroupSize >= 5`) en `@ea/mobility` desde `student_context`, `proposal_draft` y `proposal_version` (0 migraciones, 0 eventos nuevos en `@ea/audit`), trabajo `mobility.value_indicators_report` en `apps/worker` y comando `pnpm jobs:value-indicators` | Fernán | Hecho |
| I3-01 | Oferta: modelo `programme`, `call`, `agreement` y `offer` en `institutions` con plazos, fuente obligatoria, migración `0009` y permisos mínimos de `ea_app` (#37) | Fernán | Hecho (PR #124) |
| I3-02 | Fuentes de oferta: aprobación `FU-11` (XLSX UAM EPS 2027/28) y conector `uam-eps-offer-xlsx` en `@ea/sources` (lector ZIP/XML puro sin `docProps/core.xml`, parser `GII`/`GITT`/`GIB`/`GCID` `A:K`, descubrimiento HTML, normalizador AR-13, 0 migraciones); oferta URJC 2027/28 en curación manual (#38) | Fernán | En revisión (PR abierta, D09); pendiente ejecutar captura real en `pruebas` y curación manual de URJC por `/equipo/instituciones` |
| I3-03 | Destinos en estudio del estudiante (`mobility.destination_interest`, migración `0011`), acción `student.destinations.manage` (`UserResource`), rutas `/api/estudiante/destinos` y autoborrado auditado sin PII (#39) | Fernán | Hecho |
| I3-04 | Cribado determinista de todos los destinos en `@ea/engine` (0 IA, 0 migraciones), acción `student.screening.read` (`UserResource`) y ruta `GET /api/estudiante/cribado` (#40) | Fernán | Hecho |
| I3-05 | Comparación de destinos en estudio (`apps/web`, #41): pantalla `/estudiante/comparar` con tabla de destinos en estudio, viabilidad orientativa con icono + etiqueta (sin depender del color), cobertura de guías y candidatas, compatibilidad de periodo e idioma (`No confirmado` sin descartar desconocidos), dudas, plazos con fuente, alta/baja en estudio, aviso fijo sin palabras prohibidas y pruebas Playwright/axe con casos negativos | Juan | Integrado (PR #141); validar textos junto con M5 `#62` |
| S-01 | IP real del cliente tras el proxy de Container Apps (`advanced.ipAddress` con `x-envoy-external-address`) para el límite de intentos (#43) | Juan | Hecho |
| S-02 | PostgreSQL con cuentas separadas para aplicación y migración (#44) | Fernán | Hecho |
| S-03 | Cortafuegos de PostgreSQL en `pruebas` según AR-14 (#45). Red privada en S-13 antes de I2-12 y de cualquier dato de estudiantes reales | Fernán | En `pruebas`, AR-14 verificado en Azure. Red privada pendiente en S-13 ([despliegue verificado](https://github.com/erasmust/plataforma/actions/runs/46735239985)) |
| S-04 | Método `otp` de la verificación en dos pasos desactivado explícitamente (solo TOTP y códigos de respaldo, con prueba) (#46) | Juan | Hecho |
| S-05 | Recuperación de contraseña por correo (`/recuperar-contrasena` y `/restablecer-contrasena`, sin enumeración de cuentas, revocación de sesiones y auditoría `password.reset`) (#47) | Juan | Hecho |
| S-06 | Regeneración de códigos de respaldo en `/cuenta/seguridad` (invalida los anteriores, exige contraseña y audita `mfa.backup_codes_regenerated` sin secretos) (#48) | Juan | Hecho |
| S-07 | Retención y borrado: borrado de cuenta a petición en `/cuenta/seguridad` (con contraseña y confirmación, en cascada), limpieza periódica de `session`, `verification` y `rate_limit` (`identity.prune_expired` y `pnpm admin:prune-identity`), auditoría verificada sin datos personales (plazo pendiente de `Q-06`) y vía privilegiada documentada en la [guía de operación](../infra/README.md#retención-y-borrado-de-cuentas-s-07) (#49) | Juan | Hecho |
| S-08 | Alta atómica y reparación de usuarios sin membresía: transacción en alta, autorreparación segura al crear sesión (sin resucitar membresías revocadas ni caducadas) y comando `pnpm admin:repair-memberships` (#50) | Juan | Hecho |
| S-09 | Presupuesto mensual de Azure (`ea-presupuesto-mensual`, 20 €/mes con alertas al 50 %, 80 % y 100 % real y 100 % previsto para Fernán y Juan) y panel de coste (`ea-panel-coste`) (#51) | Fernán | Hecho |
| S-10 | Prueba de restauración de copias (RPO de 24 h, #52): scripts `infra/postgres-restore-drill.mjs` e `infra/verify-restored-db.mjs`, flujo manual `backup-restore-drill` sobre servidor temporal aislado con limpieza garantizada, comprobación de esquemas, migraciones, disparadores de inmutabilidad y rol `ea_app` sobre TLS, y pruebas unitarias y de integración | Juan | Hecho ([simulacro verificado en pruebas](https://github.com/erasmust/plataforma/actions/runs/46973692625): RPO 15 min, RTO 513 s, servidor temporal borrado) |
| S-11 | Sentry para errores del servidor web y del worker con sanitización común y validación del DSN opcional (#53) | Fernán | Hecho |
| S-12 | Acciones de GitHub fijadas por SHA (con prueba automática) y Dependabot semanal para Actions, npm y Docker (#54) | Juan (#54), Fernán (#199) | #54 hecho. Corrección de la alerta 1 preparada (#199). |
| S-15 | Auditoría protegida en la base de datos: disparador `audit_event_append_only` en PostgreSQL que rechaza `UPDATE`, `DELETE` y `TRUNCATE` sobre `audit.event` (ADR-019) (#105) | Juan | Hecho |
| S-16 | Aviso diario del worker (#72): flujo `worker-watch`, cada día a las 05:30 UTC | Juan | Hecho |
| S-17 | Borrado de datos mutables de movilidad y endurecimiento de privacidad (#129): limpieza atómica e idempotente de `student_context`, `destination_interest` y `proposal_draft` al borrar la cuenta (S-07) mediante registro en `@ea/identity`, `GET /api/estudiante/propuestas/versiones/[versionId]/exportar` solo lectura (`404` si no existe), `403` homogéneo sin fuga de existencia en destinos, borradores, versiones y exportaciones, y aviso actualizado en `/cuenta/seguridad` | Fernán | Primera fase hecha (versiones inmutables, exportaciones y `proposal_version_immutable` pendientes de `Q-06`) |
| M0 | Organizar la fase de marca (#57): Figma Education, `MA-01` y `brand/README.md` | Fernán | Hecho |
| M1 | Nombre definitivo (#58) | Fernán y Juan | Erasmust ratificado (MA-02). Pendiente verificar la reserva del dominio. Seguimiento del identificador de GitHub ([#193](https://github.com/erasmust/plataforma/issues/193)). |
| M6-01 | Marca en la web (MA-03, #60, #61): logo con birrete, paleta en claro y oscuro, tipos y estados en `brand/`, aplicados en `apps/web` | Juan | Hecho (#149) |
| M6-02 | Marco de `/estudiante`: barra lateral con logo, cajón en el móvil, «Tu contexto» con datos reales y selector de tema | Juan | Hecho (#150) |
| M6-03 | Datos del Inicio: contrato `StudentHome`, `getStudentHome` y modelo puro (próximo paso, totales por destino, matriz N:M, evidencia con el lado de cada cita, plazos y avisos) | Juan | Hecho (#151) |
| M6-03b | Datos de demostración del Inicio: `pnpm seed:demo` con capturas sintéticas por `@ea/sources` (solo en local, nunca en producción) | Juan | Hecho (#156) |
| M6-04 | Interfaz del Inicio, por bloques revisados uno a uno: 1 titular y próximo paso · 2 avisos · 3 destinos y balanza · 4 matriz y evidencia · 5 propuesta y plazos · 6 primera visita y móvil | Juan | Hecho: bloques 1 (#159), 2 (#162), 3 (#163), 4 (#164), 5 (#166) y 6 (#170), con el aspecto del artboard «Inicio» (`Main.dc.html`) del canvas (#165), y pulido (#167) |
| M6-05 | «Añadir a mi propuesta» desde la evidencia (PLAN.md, apartado 7.3) | Juan | Hecho (#171) |
| M6-06 | Portada pública editorial en `/` (#152, #180, PLAN.md apartado 7.3): estética en papel crema con tokens `MA-03`, cabecera fotográfica de campus europeos a sangre sin banda crema ni paneles, marco propio en `SiteChrome`, vista previa interactiva genérica y demostración ficticia en `/#presentacion` (#185), animaciones editoriales universales con controles de pausa (`WCAG 2.2 Nivel A`), diseño responsive a medida para escritorio, tablet y móvil y fotografías europeas con licencia libre verificada (`ATTRIBUTION.md`) | Fernán | Portada base hecha (PR #153 / #158); cabecera de campus integrada (#182). Titular en el tercio superior con entrada de telón (#183). Presentación integrada (#187). Foco, movimiento reducido y ritmo del carrusel verificados en pruebas (#188). Recorrido del estudiante en cuatro pasos (#196). Portada en pausa tras el recorrido. Los dos bloques de Plataforma (vista del espacio del estudiante y explicación de sus funciones) quedan pendientes del dashboard de Juan y Fernán. Después se revisarán «Rigor y método» y «Guías y accesos» junto con el cierre ([estudio de la portada](https://github.com/erasmust/plataforma/issues/197)). |
| M6-07 | Paleta de órdenes ⌘K local en el área del estudiante (#168, PLAN.md apartado 7.3) | Juan | Hecho (#172) |
| M6-08 | «Desde tu última visita» en el Inicio (#169, PLAN.md apartado 7.3; cambio crítico D09) | Juan | Hecho (#173); migración `0017` aplicada en «pruebas» por el despliegue automático |
| M6-09 | Motor con el aspecto del canvas (#175, PLAN.md apartado 7.3), por bloques según su ficha | Juan | Bloque 1 (cabecera, #176) hecho · bloque 2 («Cómo ha llegado el motor») en revisión (PR abierta) |
| M6-10 | Explorador con el aspecto del canvas (#175) | Juan | Aprobado · después de M6-11 |
| M6-11 | Mis propuestas con el aspecto del canvas (#175) | Juan | Aprobado · después de M6-09 |

El titular histórico del bloque 1 quedó corregido (#181). Juan continúa con el bloque 2 (#179).

**Incorporación de Juan:**
1. Aceptar la invitación a `erasmus-academic` (propietario).
2. Clonar el repositorio y seguir la [guía de arranque local](../CONTRIBUTING.md#cómo-arrancar).
3. Registrarse en la web de pruebas y pedir el rol de equipo (I0-01).
4. Dar a su agente el prompt de inicio y empezar por una issue asignada.

## Pendiente de decidir

Las que bloquean paquetes están en PLAN.md, apartado 9. Q-05 está decidida (Erasmust). Quedan abiertas Q-03, Q-06 para los asuntos legales distintos del nombre y Q-08; Q-07 (formato de exportación PDF, D19) se decidió el 02/12, Q-04 (herramienta de diseño, MA-01) el 01/12, y Q-01 (FU-01 y FU-02), Q-02 (destinos piloto) y Q-09 (D18) el 30/11.

| Qué | Propuesta | Quién |
| --- | --- | --- |
| Tercera persona | Su papel y si ratifica lo decidido | Equipo |

## Últimos cambios

- 09/12/2026 · I1-14 (#24). Se ensayó la [receta de una guía UAM](../infra/README.md#primera-guía-uam-en-pruebas-i1-14) en PostgreSQL aislado. Dos ejecuciones simultáneas registraron una fuente y encolaron un trabajo.
- 09/12/2026 · S-12 (#199). Se elimina `esbuild@0.18.20` del lockfile al excluir el cargador obsoleto solo de `drizzle-kit@0.31.11`, que ya usa `tsx`. Al actualizar Drizzle Kit se volverá a comprobar el árbol para retirar la excepción cuando desaparezca la cadena afectada.
- 09/12/2026 · M6-06 (#196). El recorrido presenta el perfil, la comparación de destinos, el borrador del Learning Agreement y una maqueta del futuro chat. En escritorio, el rótulo cambia de lado al pasar de un paso a otro. En móvil y con movimiento reducido, cada captura conserva su explicación junto a ella.

- 08/12/2026 · Migración de la organización (#193). Los enlaces públicos y las referencias de las imágenes de pruebas pasan a `erasmust`.
- 08/12/2026 · M1 (#58). Erasmust es el nombre ratificado. El perfil público de GitHub ya lo muestra; [#193](https://github.com/erasmust/plataforma/issues/193) recoge la preparación del cambio de identificador.
- 08/12/2026 · Licencia del software propio (#191). PolyForm Shield 1.0.0 para admitir contribuciones y restringir usos competitivos.
- 08/12/2026 · Presentación del repositorio (#189). El README muestra el Inicio y la evidencia en móvil con datos ficticios. El arranque local y la operación tienen guías propias.
- 08/12/2026 · M6-06 (#186). El carrusel respeta los cambios de preferencia de movimiento y permite elegir campus con el teclado. Se amplía la lectura inicial, se adelanta el barrido y se encuadra la fachada de París en móvil. El cajón mantiene el foco en controles visibles y Escape lo devuelve al botón de menú.
- 08/12/2026 · M6-06 (#185): «De muchas pestañas a una propuesta de asignaturas» presenta en la portada el caso ficticio de Bases de datos. El vídeo mudo de 8 s arranca una sola vez cuando entra en pantalla en escritorio, permite pausa y repetición y se detiene al salir de vista u ocultar la pestaña. Cartel y descripción HTML con los 6 ECTS de origen, los 5 de destino y la duda para coordinación. Playwright y axe en claro y oscuro.
- 08/12/2026 · M6-06 (#183). El titular de la portada se centra sobre el cielo en el tercio superior. Una entrada de telón descubre la foto de arriba abajo y las dos líneas caen con un breve desfase. Con la preferencia de movimiento reducido se muestra la composición final de inmediato. Se mantienen los tres campus, los créditos y las acciones.
