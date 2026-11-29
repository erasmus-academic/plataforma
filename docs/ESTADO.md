# Estado del proyecto

**Actualizado:** 29/11/2026
**Fase:** incremento 0, el esqueleto, casi terminado.

## Siguiente paso

**Incremento 0.** Ya están integrados el esqueleto con CI (#2), identidad y permisos (#3) y el despliegue en Azure (#4). Falta:
1. **Pantallas de identidad (#5)**: registro, entrada, verificación en dos pasos y áreas de estudiante y de equipo, con pruebas de extremo a extremo. Es un cambio crítico.
2. **Primer despliegue en `pruebas`**: comprobarlo y dar de alta al primer miembro del equipo.
3. **Cerrar el incremento**: un estudiante crea su cuenta y entra, el equipo entra en el back-office y la CI está en verde.

**Endurecimiento antes de tener usuarios reales:**
- IP real tras el proxy de Container Apps para el límite de intentos.
- Usuario de base de datos con permisos mínimos.
- Firewall de PostgreSQL más restringido.
- Comprobar el método `otp` de la verificación en dos pasos.
- Recuperación de contraseña.
- Auditoría protegida en la base, diseñada junto con el borrado a petición.

Después llega el **incremento 1, Datos**: los conectores de URJC y UAM (ARQUITECTURA, apartado 11).

## Pendiente de decidir

| Qué | Propuesta | Quién |
| --- | --- | --- |
| Proveedor de IA (AR-04) | Se decide con la evaluación del motor, en el incremento 2 | Fernán y Juan |
| Tercera persona | Su papel y si ratifica lo decidido | Equipo |

## Últimos cambios

- 29/11/2026 · Identidad y permisos (#3) y despliegue en Azure `spaincentral` (#4) integrados. `main` protegida por regla (PR y CI obligatorias, sin *squash*). Concreción del despliegue (AR-06).
- 29/11/2026 · Esqueleto del monorepo con CI en GitHub Actions (lint, tipos, límites entre módulos, pruebas y compilación).
- 29/11/2026 · Repositorio público creado en `erasmus-academic/plataforma` con el primer commit. Se aprobaron las decisiones técnicas (AR-02 a AR-05) y las reglas de repositorio público, autoría y commits (PR-11 a PR-13).
- 29/11/2026 · Documentación unificada en este repositorio, con `AGENTS.md` como punto de entrada común. Se decidieron los pilotos (D14), la organización de GitHub (D15) y el uso de créditos de estudiante (D16).
- 29/11/2026 · Arquitectura v0: se aprobó la división en tres capas (AR-01), construir la plataforma completa (D12) y que la plataforma obtenga las guías (D13).
- 29/11/2026 · Se cerró la sesión 1 de visión (D01–D10) y se adoptó el nombre temporal «Erasmus Academic».
