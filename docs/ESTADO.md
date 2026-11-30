# Estado del proyecto

**Actualizado:** 30/11/2026
**Fase:** incremento 0 desplegado en `pruebas`; falta su comprobación de punta a punta (I0-01). El incremento 1, «Datos», está especificado y listo para empezar.
**Web de pruebas:** https://ea-pruebas-web.agreeabledesert-6e0f563e.spaincentral.azurecontainerapps.io

## Siguiente paso

Todo el trabajo está en [PLAN.md](PLAN.md), con una issue por paquete en GitHub (milestones «I0», «I1», «I2», «I3», «S» y «M»). **Asígnate la issue antes de empezar.**

| Paquete | Qué | Quién | Estado |
| --- | --- | --- | --- |
| I0-01 | Comprobación de punta a punta en la nube | Fernán, luego Juan | Pendiente |
| I1-01 | Cola de trabajos y worker desplegable. Código integrado (#69); el worker no se despliega porque el entorno de Azure es *express* y no admite Jobs. Se crea un entorno estándar aparte para el worker (AR-11, PR abierta) | Juan | En curso |
| I1-02 · I1-03 | Archivos; textos en catálogos | Libre | Listos, en paralelo |
| I1-04 | Evaluación de las fuentes de URJC y UAM: las dos se pueden conectar (Q-01 decidida, FU-01 y FU-02, #67) | Juan | Hecho |
| I1-10 | Elegir 3–5 destinos piloto por titulación (decisión Q-02) | Fernán y Juan | Listo |
| S-09 · S-12 | Presupuesto de Azure con alertas; acciones fijadas y Dependabot | Libre | Listos |
| M0 · M1 | Organizar la fase de marca; nombre | Fernán y Juan | Listos |

**Incorporación de Juan:**
1. Aceptar la invitación a `erasmus-academic` (propietario).
2. Clonar el repositorio y seguir el README («Cómo arrancar»).
3. Registrarse en la web de pruebas y pedir el rol de equipo (I0-01).
4. Dar a su agente el prompt de inicio y empezar por una issue asignada.

## Pendiente de decidir

Las que bloquean paquetes (Q-02 a Q-08) están en PLAN.md, apartado 9. Las primeras son **Q-02** (destinos piloto) y **Q-04** (herramienta de diseño). Q-01 se decidió el 30/11 (FU-01 y FU-02).

| Qué | Propuesta | Quién |
| --- | --- | --- |
| Tercera persona | Su papel y si ratifica lo decidido | Equipo |

## Últimos cambios

- 30/11/2026 · AR-11: el worker tendrá su propio entorno de Container Apps estándar (*workload profiles*, solo Consumption, sin coste fijo), porque el de la web es *express* y no admite Jobs.
- 30/11/2026 · El despliegue del worker falló: Azure creó el entorno de Container Apps como *express*, que no admite Jobs. Se desactiva ese paso (variable `DEPLOY_WORKER`) hasta tener un entorno estándar aparte para el worker; la web sigue desplegándose.
- 30/11/2026 · I1-01: cola de trabajos (`@ea/jobs`, pg-boss en el esquema `jobs`) con cargas útiles solo de identificadores, sin duplicados y con reintentos de espera creciente. Worker que hace lo pendiente y termina, como Container Apps Job diario, con prueba `system.ping` en el despliegue.
- 30/11/2026 · I1-04: evaluadas las guías de URJC y UAM (DOMINIO, apartado 5.1). Las dos se pueden conectar con condiciones (Q-01, FU-01 y FU-02). En la URJC, el PDF cambia de huella en cada descarga, así que I1-05 tiene que detectar cambios por el texto.
- 30/11/2026 · Especificación completa: `docs/PLAN.md` (paquetes por incremento, línea S de seguridad y fase M de marca); ARQUITECTURA v1 con el código tal como está, el modelo de datos y las recetas; issues de GitHub por paquete (PR-14, PR-15, PR-16, AR-07).
- 29/11/2026 · Primera versión desplegada en Azure (`pruebas`, España Central), con pantallas de cuenta y áreas protegidas (#5). Flujo `admin-team-role` para dar el rol de equipo en la nube.
- 29/11/2026 · Identidad y permisos (#3) y despliegue en Azure `spaincentral` (#4) integrados. `main` protegida por regla (PR y CI obligatorias, sin *squash*). Concreción del despliegue (AR-06).
- 29/11/2026 · Esqueleto del monorepo con CI en GitHub Actions (lint, tipos, límites entre módulos, pruebas y compilación).
- 29/11/2026 · Repositorio público creado en `erasmus-academic/plataforma` con el primer commit. Se aprobaron las decisiones técnicas (AR-02 a AR-05) y las reglas de repositorio público, autoría y commits (PR-11 a PR-13).
- 29/11/2026 · Documentación unificada en este repositorio, con `AGENTS.md` como punto de entrada común. Se decidieron los pilotos (D14), la organización de GitHub (D15) y el uso de créditos de estudiante (D16).
- 29/11/2026 · Arquitectura v0: se aprobó la división en tres capas (AR-01), construir la plataforma completa (D12) y que la plataforma obtenga las guías (D13).
- 29/11/2026 · Se cerró la sesión 1 de visión (D01–D10) y se adoptó el nombre temporal «Erasmus Academic».
