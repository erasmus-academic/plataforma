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
