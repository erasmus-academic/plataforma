# Erasmus Academic

Plataforma para estudiantes universitarios que preparan una movilidad internacional. Muestra qué podrían cursar en cada destino y qué se les podría reconocer, y prepara una propuesta de asignaturas lista para su coordinación. El nombre es temporal.

- **Estado y siguiente paso:** [docs/ESTADO.md](docs/ESTADO.md).
- **Agentes de IA:** empiezan por [AGENTS.md](AGENTS.md).
- **Equipo:** Fernán y Juan.

## Cómo arrancar

Requisitos: Node 24 (ver `.nvmrc`), Docker (para PostgreSQL en local) y pnpm (la versión exacta está fijada en `packageManager` de `package.json`; con `corepack enable` o `npm install -g pnpm`). Funciona en Windows, macOS y Linux.

```bash
pnpm install
cp .env.example .env   # valores solo para desarrollo; nunca subas .env
pnpm db:up             # PostgreSQL local en el puerto 5433
pnpm db:migrate        # aplica las migraciones
pnpm dev      # web en http://localhost:3000 y proceso en segundo plano
```

Scripts principales:

- `pnpm check`: lint, tipos, límites entre módulos y pruebas (lo que exige la CI).
- `pnpm lint`, `pnpm format`, `pnpm typecheck`, `pnpm test`, `pnpm check:boundaries`.
- `pnpm build`: compila la web y el proceso en segundo plano.
- `pnpm check` no incluye las pruebas de integración: `pnpm test:integration` las ejecuta contra PostgreSQL y recrea siempre la base `ea_test`, nunca toca la de desarrollo.
- `pnpm test:e2e`: pruebas de extremo a extremo con Playwright (solo Chromium). Compilan y arrancan la web y usan una base propia, `ea_e2e`, que recrean en cada ejecución; necesitan `pnpm db:up`. La primera vez, `pnpm exec playwright install chromium`. Los correos van a un archivo y las direcciones son ficticias (`@example.test`).

Base de datos y cuentas:

- `pnpm db:up` / `pnpm db:down`: arranca y para PostgreSQL (Docker). `pnpm db:migrate` aplica las migraciones y `pnpm db:generate` las genera a partir de los `schema.ts` de cada módulo.
- El rol de equipo nunca se pide desde la web: `pnpm admin:grant-team -- --email <correo>` y `pnpm admin:revoke-team -- --email <correo>`.
- Las variables de entorno están documentadas en `.env.example`. En producción no se admiten los transportes de correo `console` ni `file`.

Primer miembro del equipo:

- Crea una cuenta normal en `/registro` y confirma el correo con el enlace (en desarrollo, `EMAIL_TRANSPORT=console` lo imprime en el log de la web).
- Dale el rol desde el servidor: `pnpm admin:grant-team -- --email <correo>`.
- Al entrar en `/equipo`, la web lleva a `/cuenta/seguridad` para activar la verificación en dos pasos, obligatoria para el equipo. Después ya se puede entrar.

- Las variables de entorno están documentadas en `.env.example`. En producción solo se admite el transporte de correo `azure` (`console` y `file` se rechazan).

## Despliegue

Entorno de pruebas en Azure (suscripción Azure for Students, región `spaincentral`, grupo de recursos `ea-pruebas`, que se crea a mano). Todo se define en `infra/` (Bicep) y lo despliega `.github/workflows/deploy.yml`.

- **Imagen:** `ghcr.io/erasmus-academic/plataforma-web:<sha del commit>`, construida con `apps/web/Dockerfile`. El paquete de GHCR debe ser público para que Azure pueda descargarla (se ajusta una vez, en la configuración del paquete).
- **Web:** Azure Container Apps (0,25 vCPU, 0,5 GiB, de 0 a 2 réplicas; la primera petición tras un rato inactiva tarda unos segundos). El proceso en segundo plano todavía no se despliega.
- **Base de datos:** PostgreSQL Flexible Server 17 (`Standard_B1ms`), base `erasmus`. Acceso público limitado por cortafuegos: solo servicios de Azure; el despliegue abre y cierra una regla temporal para aplicar las migraciones.
- **Correo:** Azure Communication Services con dominio gestionado por Azure; la cadena de conexión no sale de Azure.
- **Registros:** Log Analytics, 30 días y tope de 1 GB al día.

El flujo se lanza solo cuando la CI termina en verde sobre `main`: construye y publica la imagen, despliega `infra/platform.bicep`, aplica las migraciones, despliega `infra/web.bicep` y comprueba `/api/health`. La URL queda en el resumen de la ejecución.

Configuración del entorno de GitHub `pruebas` (solo nombres):

- Variables: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` (identidad gestionada federada, con Contributor solo sobre `ea-pruebas`).
- Secretos: `PG_ADMIN_PASSWORD` (administrador de PostgreSQL) y `BETTER_AUTH_SECRET` (al menos 32 caracteres; `openssl rand -base64 32`).

Lanzamiento manual: pestaña Actions, flujo `deploy`, «Run workflow» sobre `main`.

Dar el rol de equipo a la primera persona en la nube (pendiente de automatizar): `pnpm admin:grant-team` necesita llegar a la base de datos, que no es accesible desde fuera. Mientras tanto, con `az` y acceso a `ea-pruebas`: crear una regla de cortafuegos con tu IP (`az postgres flexible-server firewall-rule create`), ejecutar el comando con `DATABASE_URL` apuntando al servidor (`postgresql://<usuario>:<contraseña codificada>@<servidor>.postgres.database.azure.com:5432/erasmus?sslmode=verify-full`) y borrar la regla (`firewall-rule delete`) al terminar. El usuario debe haberse registrado antes.
