# Estado del proyecto

**Actualizado:** 30/11/2026
**Fase:** incremento 0 desplegado en `pruebas`; falta su comprobación de punta a punta (I0-01). El incremento 1, «Datos», está especificado y listo para empezar.
**Web de pruebas:** https://ea-pruebas-web.agreeabledesert-6e0f563e.spaincentral.azurecontainerapps.io

## Siguiente paso

Todo el trabajo está en [PLAN.md](PLAN.md), con una issue por paquete en GitHub (milestones «I0», «I1», «I2», «I3», «S» y «M»). **Asígnate la issue antes de empezar.**

| Paquete | Qué | Quién | Estado |
| --- | --- | --- | --- |
| I0-01 | Comprobación de punta a punta en la nube | Fernán, luego Juan | Pendiente |
| I1-01 · I1-02 · I1-03 | Cola de trabajos y worker; archivos; textos en catálogos | Libre | Listos, en paralelo |
| I1-04 | Evaluación de las fuentes de URJC y UAM (decisión Q-01) | Libre, con decisión de Fernán o Juan | Listo |
| I1-10 | Elegir 3–5 destinos piloto por titulación (decisión Q-02). Candidatos de la UAM evaluados en DOMINIO; la URJC no publica sus destinos | Fernán y Juan | UAM elegida: Bergen, Brno, Pázmány y AGH (Juan; falta que Fernán lo confirme). URJC pendiente: Fernán dirá 3–5 nombres |
| S-09 · S-12 | Presupuesto de Azure con alertas; acciones fijadas y Dependabot | Libre | Listos |
| M0 · M1 | Organizar la fase de marca; nombre | Fernán y Juan | Listos |

**Incorporación de Juan:**
1. Aceptar la invitación a `erasmus-academic` (propietario).
2. Clonar el repositorio y seguir el README («Cómo arrancar»).
3. Registrarse en la web de pruebas y pedir el rol de equipo (I0-01).
4. Dar a su agente el prompt de inicio y empezar por una issue asignada.

## Pendiente de decidir

Las que bloquean paquetes (Q-01 a Q-08) están en PLAN.md, apartado 9. Las primeras son **Q-01** (fuentes de los pilotos), **Q-02** (destinos piloto) y **Q-04** (herramienta de diseño).

| Qué | Propuesta | Quién |
| --- | --- | --- |
| Tercera persona | Su papel y si ratifica lo decidido | Equipo |

## Últimos cambios

- 30/11/2026 · I1-10 preparada: 16 destinos de la UAM para Ciencia e Ingeniería de Datos (Excel de la EPS 2026/27) y catálogos de 5 revisados. La URJC no publica destinos de Ingeniería del Software, así que dependen de lo que sepan Fernán y Juan.
- 30/11/2026 · Especificación completa: `docs/PLAN.md` (paquetes por incremento, línea S de seguridad y fase M de marca); ARQUITECTURA v1 con el código tal como está, el modelo de datos y las recetas; issues de GitHub por paquete (PR-14, PR-15, PR-16, AR-07).
- 29/11/2026 · Primera versión desplegada en Azure (`pruebas`, España Central), con pantallas de cuenta y áreas protegidas (#5). Flujo `admin-team-role` para dar el rol de equipo en la nube.
- 29/11/2026 · Identidad y permisos (#3) y despliegue en Azure `spaincentral` (#4) integrados. `main` protegida por regla (PR y CI obligatorias, sin *squash*). Concreción del despliegue (AR-06).
- 29/11/2026 · Esqueleto del monorepo con CI en GitHub Actions (lint, tipos, límites entre módulos, pruebas y compilación).
- 29/11/2026 · Repositorio público creado en `erasmus-academic/plataforma` con el primer commit. Se aprobaron las decisiones técnicas (AR-02 a AR-05) y las reglas de repositorio público, autoría y commits (PR-11 a PR-13).
- 29/11/2026 · Documentación unificada en este repositorio, con `AGENTS.md` como punto de entrada común. Se decidieron los pilotos (D14), la organización de GitHub (D15) y el uso de créditos de estudiante (D16).
- 29/11/2026 · Arquitectura v0: se aprobó la división en tres capas (AR-01), construir la plataforma completa (D12) y que la plataforma obtenga las guías (D13).
- 29/11/2026 · Se cerró la sesión 1 de visión (D01–D10) y se adoptó el nombre temporal «Erasmus Academic».
