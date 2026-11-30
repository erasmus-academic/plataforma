# Estado del proyecto

**Actualizado:** 30/11/2026
**Fase:** incremento 0 desplegado en `pruebas`; falta su comprobación de punta a punta (I0-01). El incremento 1, «Datos», está especificado y listo para empezar.
**Web de pruebas:** https://ea-pruebas-web.agreeabledesert-6e0f563e.spaincentral.azurecontainerapps.io

## Siguiente paso

Todo el trabajo está en [PLAN.md](PLAN.md), con una issue por paquete en GitHub (milestones «I0», «I1», «I2», «I3», «S» y «M»). **Asígnate la issue antes de empezar.**

| Paquete | Qué | Quién | Estado |
| --- | --- | --- | --- |
| I0-01 | Comprobación de punta a punta en la nube | Fernán, luego Juan | Pendiente |
| I1-01 | Cola de trabajos y worker desplegable: el `system.ping` se ejecuta en `pruebas`, en el entorno propio del worker (AR-11) | Juan | Hecho |
| I1-02 | Archivos: almacenamiento por contenido, disco local y Blob privado en Azure. En `pruebas`, `system.files_check` guarda y relee un archivo y el contenedor rechaza el acceso anónimo (HTTP 409) | Juan | Hecho |
| I1-03 | Textos de la web en `messages/es.json` (next-intl), con claves comprobadas al compilar y una prueba que impide texto fijo | Juan | Hecho |
| I1-04 | Evaluación de las fuentes de URJC y UAM: las dos se pueden conectar (Q-01 decidida, FU-01 y FU-02, #67) | Juan | Hecho |
| I1-10 | Elegir 3–5 destinos piloto por titulación (decisión Q-02) | Fernán y Juan | UAM decidida: Bergen, Brno (FIT), Pázmány (ITK) y AGH (Juan y Fernán). URJC pendiente: Fernán dirá 3–5 nombres |
| I1-05 | Fuentes: modelo y descarga respetuosa, con huella del texto (AR-13) | Libre | Listo |
| I1-16 | Retención de las guías originales (D18); antes de I1-09 | Libre | Listo tras I1-06 |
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

- 30/11/2026 · #15 y #75 al plan (Fernán y Juan): I1-05 detecta cambios por la huella del texto (AR-13) e I1-16 borra las guías originales a los 30 días de revisarlas y como máximo a los 90 (D18, Q-09). I1-05 queda listo para empezar.
- 30/11/2026 · AR-12 / ADR-020 (#77): motor en dos capas medidas por separado. Capa base reproducible (filtros solo con norma, similitud multilingüe, top-K) y el LLM solo para el juicio con cita. Afecta a I2-01, I2-03, I2-05, I2-06, I2-07 e I2-11.
- 30/11/2026 · I1-02 hecho en Azure: tras registrar Fernán el proveedor `Microsoft.Storage`, el despliegue creó el Blob Storage privado, `system.files_check` pasó y el contenedor rechaza el acceso anónimo.
- 30/11/2026 · I1-10 (Q-02, parte UAM): Juan y Fernán eligen Bergen, Brno (FIT), Pázmány (ITK) y AGH, a partir del Excel de la EPS 2026/27 y de sus catálogos. La URJC no publica sus destinos; los indicará Fernán.
- 30/11/2026 · I1-03: los textos de la web pasan a `apps/web/messages/es.json` con next-intl (solo español). Las claves se comprueban al compilar y una prueba impide escribir texto visible en los componentes.
- 30/11/2026 · I1-02: `@ea/files` (clave SHA-256, una sola escritura, comprobación al leer), adaptadores de disco local y Azure Blob privado, cuenta de almacenamiento en Bicep y prueba `system.files_check` en el despliegue.
- 30/11/2026 · I1-01 hecho: el worker corre en Azure en su entorno estándar `ea-pruebas-jobs-env` y el `system.ping` del despliegue consta como hecho. Vigilar R-09 (migración automática a *express*); aviso diario propuesto en #72.
- 30/11/2026 · AR-11: el worker tendrá su propio entorno de Container Apps estándar (*workload profiles*, solo Consumption, sin coste fijo), porque el de la web es *express* y no admite Jobs.
- 30/11/2026 · El despliegue del worker falló: Azure creó el entorno de Container Apps como *express*, que no admite Jobs. Se desactiva ese paso (variable `DEPLOY_WORKER`) hasta tener un entorno estándar aparte para el worker; la web sigue desplegándose.
- 30/11/2026 · I1-01: cola de trabajos (`@ea/jobs`, pg-boss en el esquema `jobs`) con cargas útiles solo de identificadores, sin duplicados y con reintentos de espera creciente. Worker que hace lo pendiente y termina, como Container Apps Job diario, con prueba `system.ping` en el despliegue.
