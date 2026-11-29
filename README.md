# Erasmus Academic

Plataforma para estudiantes universitarios que preparan una movilidad internacional. Muestra qué podrían cursar en cada destino y qué se les podría reconocer, y prepara una propuesta de asignaturas lista para su coordinación. El nombre es temporal.

- **Estado y siguiente paso:** [docs/ESTADO.md](docs/ESTADO.md).
- **Agentes de IA:** empiezan por [AGENTS.md](AGENTS.md).
- **Equipo:** Fernán y Juan.

## Cómo arrancar

Requisitos: Node 24 (ver `.nvmrc`) y pnpm (la versión exacta está fijada en `packageManager` de `package.json`; con `corepack enable` o `npm install -g pnpm`). Funciona en Windows, macOS y Linux.

```bash
pnpm install
pnpm dev      # web en http://localhost:3000 y proceso en segundo plano
```

Scripts principales:

- `pnpm check`: lint, tipos, límites entre módulos y pruebas (lo que exige la CI).
- `pnpm lint`, `pnpm format`, `pnpm typecheck`, `pnpm test`, `pnpm check:boundaries`.
- `pnpm build`: compila la web y el proceso en segundo plano.
