# Estado del proyecto

**Actualizado:** 29/11/2026
**Fase:** incremento 0, el esqueleto. Decisiones técnicas aprobadas (AR-02 a AR-05).

## Siguiente paso

El incremento 0 se entrega en tres PR (ARQUITECTURA, apartado 12):
1. **Esqueleto del monorepo y CI.** Hecho (PR #2): pnpm, Next.js, proceso en segundo plano, 15 módulos vacíos con sus límites comprobados por dependency-cruiser, y CI.
2. **Identidad y permisos.** Siguiente. Es un cambio crítico: necesita la aprobación de Fernán o de Juan.
3. **Despliegue en Azure.** Es un cambio crítico. Antes, Fernán consulta qué regiones permite su suscripción de Azure for Students.

Además:
- Activar la protección de `main`: exigir PR y la CI en verde, y no permitir force push. Es configuración del repositorio, así que necesita permiso explícito.
- Invitar a Juan a la organización `erasmus-academic` como propietario (D15).

## Pendiente de decidir

| Qué | Propuesta | Quién |
| --- | --- | --- |
| Proveedor de IA (AR-04) | Se decide con la evaluación del motor, en el incremento 2 | Fernán y Juan |
| Tercera persona | Su papel y si ratifica lo decidido | Equipo |

## Últimos cambios

- 29/11/2026 · Esqueleto del monorepo con CI en GitHub Actions (lint, tipos, límites entre módulos, pruebas y compilación).
- 29/11/2026 · Repositorio público creado en `erasmus-academic/plataforma` con el primer commit. Se aprobaron las decisiones técnicas (AR-02 a AR-05) y las reglas de repositorio público, autoría y commits (PR-11 a PR-13).
- 29/11/2026 · Documentación unificada en este repositorio, con `AGENTS.md` como punto de entrada común. Se decidieron los pilotos (D14), la organización de GitHub (D15) y el uso de créditos de estudiante (D16).
- 29/11/2026 · Arquitectura v0: se aprobó la división en tres capas (AR-01), construir la plataforma completa (D12) y que la plataforma obtenga las guías (D13).
- 29/11/2026 · Se cerró la sesión 1 de visión (D01–D10) y se adoptó el nombre temporal «Erasmus Academic».
