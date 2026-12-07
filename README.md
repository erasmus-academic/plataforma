# Erasmus Academic

Plataforma para estudiantes universitarios que preparan una movilidad internacional. Muestra qué podrían cursar en cada destino y qué se les podría reconocer, y prepara una propuesta de asignaturas lista para su coordinación. El nombre es temporal.

- **Estado y siguiente paso:** [docs/ESTADO.md](docs/ESTADO.md).
- **Agentes de IA:** empiezan por [AGENTS.md](AGENTS.md).
- **Qué se construye y en qué orden:** [docs/PLAN.md](docs/PLAN.md).
- **Equipo:** Fernán y Juan.

## Cómo arrancar

Requisitos: Node 24 (ver `.nvmrc`), Docker (para PostgreSQL en local) y pnpm (la versión exacta está fijada en `packageManager` de `package.json`; con `corepack enable` o `npm install -g pnpm`). Funciona en Windows, macOS y Linux.

```bash
pnpm install
cp .env.example .env
cp .env.admin.example .env.admin
pnpm db:up             # PostgreSQL local en el puerto 5433
pnpm db:migrate        # aplica las migraciones y prepara los permisos de ea_app
pnpm dev      # web en http://localhost:3000 y proceso en segundo plano (revisa la cola cada 5 s)
```

Scripts principales:

- `pnpm check`: lint, tipos, límites entre módulos y pruebas (lo que exige la CI).
- `pnpm lint`, `pnpm format`, `pnpm typecheck`, `pnpm test`, `pnpm check:boundaries`.
- `pnpm build`: compila la web y el proceso en segundo plano.
- `pnpm check` no incluye las pruebas de integración: `pnpm test:integration` las ejecuta contra PostgreSQL y recrea siempre la base `ea_test`, nunca toca la de desarrollo.
- `pnpm test:e2e`: pruebas de extremo a extremo con Playwright (solo Chromium). Compilan y arrancan la web y usan una base propia, `ea_e2e`, que recrean en cada ejecución; necesitan `pnpm db:up`. La primera vez, `pnpm exec playwright install chromium`. Los correos van a un archivo y las direcciones son ficticias (`@example.test`).
- `pnpm seed:demo -- --email <correo>`: datos de demostración del Inicio del estudiante (M6-03b) para una cuenta **local** ya registrada y verificada, sin contexto académico. Crea instituciones, guías, normas, plazos, análisis y una propuesta ficticias (todo bajo el dominio reservado `.test`, sin descargas ni llamadas a la IA). Se niega en producción, con una base que no esté en esta máquina y con una cuenta que ya tenga contexto; para repetirlo, usa otra cuenta local.
- `pnpm eval:engine [-- --suite <archivo.json> | --validate-csv <pares.csv>] [--k 5,10,15,20] [--primary-k 15] [--min-recall 0.9] [--ai-disabled] [--json]`: puerta manual de evaluación del motor (`I2-11`, fuera de la CI de cada PR). Mide `recall@K`, exactitud, F1 macro y aporte del LLM frente a la capa base (`ADR-020`), y devuelve código de salida `1` ante cualquier error crítico (`PERIODO`, `IDIOMA`, `CREDITOS`, `EVIDENCIA`, `ESTADO`, `DATOS`) o incumplimiento de umbral. Sin `--suite`, ejecuta una batería sintética determinista con `FakeAiAdapter` a coste `0 €`.

Base de datos y cuentas:

- `DATABASE_URL` (en `.env`) conecta la web, el worker y los comandos `jobs:*` como `ea_app`. `DATABASE_ADMIN_URL` (en `.env.admin`) conecta al propietario `ea` para migraciones y comandos `admin:*`. Ambos destinos señalan a la misma base y usan contraseñas distintas. Conserva los dos archivos fuera de Git.
- Si ya tienes un volumen y un `.env` anterior, conserva la URL de propietario como `DATABASE_ADMIN_URL` en `.env.admin` y sustituye `DATABASE_URL` por la de `ea_app` de `.env.example`. Si personalizaste el destino local, aplica el mismo host, puerto y base en ambas URLs. Ejecuta `pnpm db:migrate` sobre el volumen existente antes de arrancar la aplicación.
- Cola de trabajos: `pnpm jobs:smoke` encola los trabajos de prueba (`system.ping` y `system.files_check`, que guarda y relee un archivo), `pnpm jobs:status -- --job <nombre> --id <id>` dice si ya se hizo y `pnpm jobs:value-indicators [-- --academic-year <AAAA-AA> --min-group-size <n>=5 --enqueue]` calcula o encola el informe agregado y k-anónimo de indicadores de valor sin datos personales (I2-13). Fuera de `pnpm dev`, el worker se ejecuta con `node apps/worker/dist/main.js` (tras `pnpm build`): hace lo pendiente y termina.
- `pnpm db:up` / `pnpm db:down`: arranca y para PostgreSQL (Docker). `pnpm db:migrate` aplica Drizzle y pg-boss, configura los permisos de `ea_app`, envía a PostgreSQL un verificador `SCRAM-SHA-256` calculado en Node y comprueba la conexión del rol. `pnpm db:generate` genera las migraciones a partir de los `schema.ts` de cada módulo.
- El rol de equipo nunca se pide desde la web: `pnpm admin:grant-team -- --email <correo>` y `pnpm admin:revoke-team -- --email <correo>`. Para reparar cuentas que quedaran sin membresía tras un alta interrumpida (S-08): `pnpm admin:repair-memberships`. Para limpiar a mano sesiones, tokens de verificación y cubetas de límite de intentos caducados (S-07): `pnpm admin:prune-identity`.

Primer miembro del equipo:

- Crea una cuenta normal en `/registro` y confirma el correo con el enlace (en desarrollo, `EMAIL_TRANSPORT=console` lo imprime en el log de la web).
- Dale el rol desde el servidor: `pnpm admin:grant-team -- --email <correo>`.
- Al entrar en `/equipo`, la web lleva a `/cuenta/seguridad` para activar la verificación en dos pasos, obligatoria para el equipo. Después ya se puede entrar.

Las variables de entorno están documentadas en `.env.example`. En producción solo se admite el transporte de correo `azure` (`console` y `file` se rechazan).

## Despliegue

Entorno de pruebas en Azure (suscripción Azure for Students a nombre de Fernán, región `spaincentral`, grupo de recursos `ea-pruebas`, que se crea a mano). La suscripción necesita registrados los proveedores de recursos que se usan, entre ellos `Microsoft.Storage`. Lo hace una vez un propietario de la suscripción, porque la identidad del despliegue solo tiene permisos sobre `ea-pruebas`. La suscripción está en el directorio de la URJC, que **no admite invitados externos**: no se pueden dar permisos a Juan (ni a nadie de fuera de la URJC), así que **los cambios de suscripción los hace Fernán**, como registrar proveedores, los permisos y las alertas. La alerta de Azure Service Health `ea-service-health-r09` (R-09) y el presupuesto mensual `ea-presupuesto-mensual` (S-09: 20 €/mes con alertas al 50 %, 80 % y 100 % de gasto real y 100 % previsto, más el panel de coste `ea-panel-coste`) avisan por correo a los dos. Todo se define en `infra/` (Bicep) y lo despliega `.github/workflows/deploy.yml`.

- **Imágenes:** `ghcr.io/erasmus-academic/plataforma-web:<sha del commit>` (`apps/web/Dockerfile`) y `ghcr.io/erasmus-academic/plataforma-worker:<sha del commit>` (`apps/worker/Dockerfile`). Los paquetes de GHCR deben ser públicos para que Azure pueda descargarlos (se ajusta una vez por paquete, en su configuración).
- **Web:** Azure Container Apps (0,25 vCPU, 0,5 GiB, de 0 a 2 réplicas; la primera petición tras un rato inactiva tarda unos segundos).
- **Proceso en segundo plano:** Azure Container Apps Job `ea-pruebas-worker` (0,25 vCPU, 0,5 GiB), en su propio entorno estándar `ea-pruebas-jobs-env`, porque el de la web es *express* y no admite Jobs (AR-11). Se ejecuta una vez al día (`cronExpression` en `infra/worker.parameters.json`, en UTC) y se puede lanzar a mano con `az containerapp job start --name ea-pruebas-worker --resource-group ea-pruebas`. Cada ejecución hace los trabajos pendientes y termina, así que no cuesta nada en reposo.
- **Archivos:** Azure Blob Storage (Standard LRS, `spaincentral`), contenedor privado `files`, sin acceso anónimo y con 7 días de borrado reversible. El worker lo usa con una cadena de conexión guardada como secreto del job. En local, `FILES_DRIVER=local` guarda en disco.
- **Base de datos:** PostgreSQL Flexible Server 17 (`Standard_B1ms`), base `erasmus`. En `pruebas` el cortafuegos admite conexiones desde Azure y desde los runners con aperturas temporales `/32` (AR-14).
- **Correo:** Azure Communication Services con dominio gestionado por Azure; la cadena de conexión no sale de Azure.
- **Registros:** Log Analytics, 30 días y tope de 1 GB al día.
- **Errores (S-11):** Sentry captura errores del servidor de Next.js y del worker. El evento lleva la clase de error permitida, el componente y las posiciones del código que se pueden conservar. Se descartan los mensajes libres, las peticiones, los datos de usuario, los breadcrumbs y los adjuntos. La captura funciona sin replay, trazas ni perfiles.

El despliegue automático se lanza cuando la CI termina en verde sobre `main`. Publica las imágenes, despliega `infra/platform.bicep`, aplica las migraciones y despliega `infra/web.bicep`. Tras comprobar las reglas del cortafuegos, verifica `/api/health` y que la web puede consultar PostgreSQL mediante un intento de acceso con una cuenta ficticia e inexistente. Si `DEPLOY_WORKER` vale `true`, un trabajo aparte despliega `infra/worker.bicep`, vuelve a comprobar las reglas, ejecuta el worker y comprueba que completó `system.ping` y `system.files_check`. También comprueba que el contenedor de archivos rechaza el listado anónimo. La URL y las comprobaciones quedan en el resumen de la ejecución.

### Cortafuegos de PostgreSQL (S-03)

- **Pruebas (AR-14).** Bicep declara `AllowAllAzureServicesAndResourcesWithinAzureIps` (`0.0.0.0`–`0.0.0.0`) y exige TLS. Antes de las pruebas de humo, `node infra/postgres-firewall.mjs check` comprueba la regla para Azure, borra las antiguas `ea-outbound-*` y espera la propagación si borró alguna. La comprobación falla si otra regla permite más de una IP. [Decisión AR-14](docs/DECISIONES.md#cortafuegos-de-postgresql-en-pruebas-ar-14), [propagación del cortafuegos](https://learn.microsoft.com/en-us/azure/postgresql/security/security-firewall-rules).
- **Aperturas de runners.** `deploy` y `admin-team-role` comparten el grupo de concurrencia `deploy-pruebas` para usar el cortafuegos de forma exclusiva. Cada apertura borra las reglas de ambos flujos que quedaron huérfanas, identificadas por sus nombres generados, y al terminar se elimina la regla de la ejecución.
- **Red privada.** S-13 entrega PostgreSQL privado y entornos en red privada desde su creación. La red privada debe estar operativa antes de I2-12 y antes de incorporar datos de estudiantes reales en cualquier entorno. [Plan de seguridad y operación](docs/PLAN.md#71-línea-s--seguridad-y-operación).

Comprobación diaria del worker (S-16): el flujo `worker-watch` corre cada día a las 05:30 UTC, y también a mano desde Actions. Comprueba que `ea-pruebas-jobs-env` sigue en modo `WorkloadProfiles` y que la última ejecución del worker es de las últimas 26 h y terminó bien. Si no, abre o comenta la issue «Aviso: el worker o su entorno de Azure no están bien», que llega a quien vigile el repositorio. Solo lee Azure.

### Copias de seguridad y prueba de restauración (S-10)

- **Política y objetivo (RPO ≤ 24 h):** PostgreSQL Flexible Server 17 conserva copias automáticas durante 7 días (`backupRetentionDays: 7` en `infra/platform.bicep`) con archivado continuo de WAL para restauración a un momento dado (*Point-in-Time Restore*, PITR). Blob Storage mantiene 7 días de borrado reversible (`deleteRetentionPolicy.days: 7`) para archivos inmutables.
- **Cómo lanzar la prueba de restauración:** pestaña Actions → flujo `backup-restore-drill` → «Run workflow» sobre `main`. Es siempre manual para no crear recursos de pago de forma desatendida. Admite dos modos:
  - `check-only` (sin coste): valida la retención de PostgreSQL (≥ 7 días), la frescura de la última copia diaria (≤ 30 h), una ventana PITR dentro del RPO de 24 h, el borrado reversible de Blob Storage (≥ 7 días) y la ausencia de servidores temporales huérfanos.
  - `restore-drill` (simulacro completo): ejecuta `infra/postgres-restore-drill.mjs` para restaurar un servidor temporal aislado (`ea-pruebas-pg-restore-<runId>-<attempt>`) a hace 15 minutos (o a un instante UTC concreto dentro de las últimas 24 h), activa `require_secure_transport=on`, abre una única regla `/32` solo en el servidor temporal, ejecuta `infra/verify-restored-db.mjs` sobre TLS (`sslmode=verify-full`) y borra siempre el servidor temporal al terminar en un paso `always()`.
- **Qué comprueba la verificación (sin datos personales):** presencia de los 10 esquemas de la aplicación, migraciones de Drizzle y `jobs.version`, disparadores de inmutabilidad y solo inserción activos (`audit_event_append_only`, `rule_append_only`, `course_edition_guard`, `proposal_version_immutable`, `analysis_memory_guard`, `ai_run_append_only`), acceso del rol `ea_app` sin privilegios elevados y rechazo (`42501`) al intentar borrar de `audit.event`. El servidor vivo y su cortafuegos nunca se modifican.
- **Recuperación ante un incidente real:** Azure **no copia** en un servidor restaurado ni los parámetros personalizados (`require_secure_transport=on`) ni las reglas de cortafuegos ni la red privada (`S-13`). Tras restaurar, hay que volver a aplicar esos parámetros y el acceso de red, comprobar `ea_app` con `infra/verify-restored-db.mjs` y actualizar después la conexión de web y worker.

Configuración del entorno de GitHub `pruebas` (solo nombres):

- Variables: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` (identidad gestionada federada, con Contributor solo sobre `ea-pruebas`). Variable del repositorio `DEPLOY_WORKER` (`true` para desplegar el worker).
- Secretos: `PG_ADMIN_PASSWORD` (la contraseña existente de `eaadmin`, para infraestructura, migraciones y administración), `PG_APP_PASSWORD` (contraseña de `ea_app`, nueva e independiente de la anterior) y `BETTER_AUTH_SECRET` (al menos 32 caracteres, `openssl rand -base64 32`). `ADMIN_TARGET_EMAIL` se configura al usar `admin-team-role`.
- Secreto opcional: `SENTRY_DSN`. Para activarlo, crea el proyecto de Sentry en una organización con residencia de datos **UE (Fráncfort)** y plan gratuito **Developer**. Activa «Prevent Storing of IP Addresses» en la configuración de privacidad del proyecto y guarda el DSN con `gh secret set SENTRY_DSN --env pruebas`. El siguiente despliegue lo pasa a la web y al worker como secreto de ejecución. Si está vacío, ausente o tiene un formato inválido, la captura queda desactivada sin enviar tráfico ni registrar el valor. [Residencia de datos de Sentry](https://sentry.io/changelog/data-storage-location-in-germany-is-generally-available/), [ajustes de privacidad del proyecto](https://docs.sentry.io/api/projects/update-a-project/).

Antes de integrar S-02, guarda una contraseña aleatoria para `PG_APP_PASSWORD` en el entorno de GitHub `pruebas` con `gh secret set PG_APP_PASSWORD --env pruebas`. Si falta, el flujo `deploy` falla antes de modificar Azure y las revisiones en servicio siguen usando su configuración actual. Tras guardar el secreto, vuelve a lanzar `deploy` sobre `main`. El flujo construye `DATABASE_ADMIN_URL` para migrar y `DATABASE_URL` para aprovisionar y comprobar `ea_app`. Bicep configura solo `DATABASE_URL` en la web y el worker, y los smoke tests de la cola usan ese mismo rol. Para una rotación posterior de `PG_APP_PASSWORD`, actualiza el secreto y ejecuta el despliegue completo. La contraseña de PostgreSQL cambia al migrar, por lo que las revisiones previas pueden perder nuevas conexiones hasta que se actualicen.

Lanzamiento manual: pestaña Actions, flujo `deploy`, «Run workflow» sobre `main`.

Dar o quitar el rol de equipo en la nube: la persona se registra antes en la web y confirma su correo. Un propietario guarda su correo en el secreto `ADMIN_TARGET_EMAIL` del entorno `pruebas` (`gh secret set ADMIN_TARGET_EMAIL --env pruebas`) y lanza el flujo `admin-team-role` (Actions → «Run workflow», operación `grant` o `revoke`). El correo nunca aparece en el registro, que es público, y el flujo abre y cierra una regla temporal del cortafuegos para llegar a la base de datos.

## Retención de originales de fuentes (I1-16)

- Para descargar originales desde `/equipo/revision`, configura en la web el mismo almacenamiento privado que en el worker. En local, usa una ruta absoluta común en `FILES_LOCAL_DIR`. En Azure, la web necesita el adaptador `azure` y acceso al contenedor privado. Si la web carece de almacenamiento configurado, el detalle sigue mostrando la URL pública y los fragmentos limpios.

- Cada arranque diario del worker encola `sources.purge_originals`. La fecha de vencimiento es la primera entre 30 días tras publicar o rechazar y 90 días desde la captura. Una captura sin decisión final vence a los 90 días.
- Los bytes compartidos se conservan mientras alguna captura vigente los referencie. Cuando se eliminan, el worker conserva las filas de captura y registra una marca por captura en `sources.capture_purge` y un evento de auditoría con el identificador de captura y el motivo.
- Azure aplica una red de seguridad a los blobs bajo `files/captures/` con más de 120 días desde su creación. El *soft delete* retrasa siete días el borrado definitivo tras la eliminación en Azure, tanto si la inicia el worker como si la inicia la política. [Ciclo de vida de Azure Blob Storage](https://learn.microsoft.com/azure/storage/blobs/lifecycle-management-policy-delete).

## Retención y borrado de cuentas (S-07)

- **Borrado de cuenta a petición:** desde `/cuenta/seguridad`, exigiendo contraseña actual y confirmación explícita. Elimina `identity.user` (y en cascada `session`, `account`, `two_factor` y `membership`) además de los tokens pendientes en `identity.verification`.
- **Limpieza periódica:** cada ejecución diaria del worker encola y drena `identity.prune_expired` (también ejecutable a mano con `pnpm admin:prune-identity`), borrando filas caducadas de `identity.session` y `identity.verification` y cubetas de `identity.rate_limit` con más de 24 h.
- **Auditoría (`audit.event`):** no se toca al borrar una cuenta porque solo guarda identificadores opacos (sin correos, nombres ni secretos), de modo que al eliminar `identity.user` se rompe el vínculo con la persona. El **plazo de conservación de la auditoría** queda pendiente de la consulta legal (`Q-06`).
- **Vía privilegiada por obligación legal:** nunca existe borrado de auditoría desde la web ni con cuentas sin privilegios (`ea_app`). Si una obligación legal exige suprimir filas de `audit.event` de un `user_id` concreto:
  1. Verificar que la cuenta ya ha sido eliminada de `identity.user` y anotar la referencia del requerimiento legal (sin datos personales).
  2. Conectarse con la cuenta propietaria de PostgreSQL (`eaadmin`, abriendo y cerrando una regla temporal del cortafuegos si es en Azure).
  3. Ejecutar en una única transacción (desactivando el disparador `audit_event_append_only` de `S-15` únicamente dentro de esta transacción y volviendo a activarlo antes del `COMMIT`):
     ```sql
     BEGIN;
     ALTER TABLE audit.event DISABLE TRIGGER audit_event_append_only;
     DELETE FROM audit.event
      WHERE actor_user_id = '<user_id>'
         OR subject_id = '<user_id>'
         OR metadata->>'userId' = '<user_id>';
     INSERT INTO audit.event (actor_user_id, action, subject_type, subject_id, metadata)
     VALUES (NULL, 'audit.legal_erasure', 'legal_order', '<referencia-sin-pii>', '{}'::jsonb);
     ALTER TABLE audit.event ENABLE TRIGGER audit_event_append_only;
     COMMIT;
     ```
