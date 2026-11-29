# Erasmus Academic · Registro de decisiones

Documento vivo: qué está decidido, por qué, quién lo decidió, cuándo, y qué sigue abierto. Si una decisión cambia, se añade la nueva y la anterior pasa a «Sustituidas»; el detalle histórico queda en Git.

**Estados:** decidida · decidida con condición · propuesta · sustituida.

**Quién decide:** Fernán y Juan. La tercera persona aún no ha ratificado nada. Fable y los agentes proponen y registran.

## Decisiones vigentes

### Proceso

| ID | Decisión | Quién y cuándo |
| --- | --- | --- |
| PR-01 | Proyecto nuevo desde cero. El repositorio del proyecto anterior (`fernanrama/erasmus-academic`) es solo de consulta. Reutilizar código, datos o diseño concretos exige una decisión explícita | Fernán y Juan, 29/11/2026 |
| PR-04 | Separar siempre las instituciones (las reglas de la URJC no valen para la UAM), los datos reales de los ficticios y lo decidido de lo hipotético. Ningún dato real ni personal entra en demos ni en el repositorio sin permiso | Fernán y Juan, 29/11 |
| PR-05 | Pocos documentos vivos (los cinco de `docs/`) y este registro | Fernán y Juan, 29/11 |
| PR-06 | Fable lidera el proceso y puede cuestionar lo hecho; el equipo decide | Fernán, 29/11 |
| PR-07 | Nombre temporal: Erasmus Academic | Fernán, 29/11 |
| PR-09 | Se pasa directamente a arquitectura y desarrollo. Las decisiones de producto se toman dentro de la arquitectura | Fernán, 29/11 |
| PR-10 | Repositorio limpio, sin documentación antigua ni desactualizada, con un punto de entrada común para los agentes de Fernán y Juan: `AGENTS.md` | Fernán, 29/11 |

### Producto

D01–D10 salen de la sesión 1 de visión; el texto entre comillas es literal.

| ID | Decisión | Qué implica | Estado |
| --- | --- | --- | --- |
| D01 | «Estrategia híbrida en paralelo» | Producto útil sin integración con las universidades; la colaboración institucional se explora en paralelo | Decidida |
| D02 | «MVP académico y lanzamiento ampliado» | El primer hito demuestra el valor académico (incrementos 0–2) | Decidida; enmarcada por D12 |
| D03 | «Outgoing de Madrid» | Primero, estudiantes de universidades madrileñas que salen al extranjero; incoming más adelante | Decidida |
| D04 | «Memoria académica: pilar estratégico desde el inicio» | Todo análisis queda ligado a las versiones de sus fuentes, se reutiliza y detecta cambios | Decidida |
| D05 | «Recomendaciones fundamentadas y autoridad oficial humana» | La IA analiza, ordena y recomienda con evidencia; aprueba la universidad | Decidida |
| D06 | «Gratuito inicialmente, futuro abierto» | Coste bajo y controlado | Decidida |
| D07 | «Validación principalmente durante el desarrollo» | Cada incremento se prueba con usuarios reales (R-01) | Decidida |
| D08 | «Madrid como objetivo aspiracional y avance condicionado» | Se amplía según resultados y viabilidad, sin fechas comprometidas | Decidida |
| D09 | «Delegación con revisión humana de cambios críticos» | La lista de cambios críticos está en `AGENTS.md` | Decidida |
| D10 | «Comunidad y servicios a largo plazo» | Incremento 8 del plan | Decidida |
| D11 | Seguimos con nuestra idea: lo que ya existe en el mercado no condiciona el rumbo | — | Decidida (Fernán, 29/11) |
| D12 | Se construye la plataforma completa, por incrementos | ARQUITECTURA, apartado 11 | Decidida (Fernán, 29/11) |
| D13 | La plataforma obtiene automáticamente las guías docentes, de origen y de destino. El estudiante no sube nada: solo selecciona | Condiciones en ARQUITECTURA, apartado 10 | Decidida con condición: consulta profesional antes del lanzamiento público (Fernán, 29/11) |
| D14 | Pilotos: Ingeniería del Software (URJC, Móstoles) y Ciencia e Ingeniería de Datos (UAM, Escuela Politécnica Superior) | Dos instituciones desde el principio, lo que obliga a separar reglas y vocabulario | Decidida (Fernán, 29/11) |
| D15 | Un único repositorio en una organización de GitHub, con propiedad compartida entre Fernán y Juan | Falta decidir su visibilidad (ver «Pendiente de decidir») | Decidida (Fernán, 29/11) |
| D16 | Aprovechar los créditos y planes gratuitos de estudiante (Azure, Google Cloud, GitHub Education…) para la infraestructura y la IA | Se revisan antes de ADR-003, ADR-006 y ADR-008 | Decidida como criterio; proveedores pendientes (Fernán, 29/11) |
| AR-01 | Tres capas (puertas por actor, núcleo por capacidades y base común) en un monolito modular con un proceso en segundo plano | ARQUITECTURA, apartado 3 | Decidida (Fernán y Juan, 29/11) |

### Principios aplicados, pendientes de ratificar formalmente

Ambos fundadores los sostuvieron por separado y ya rigen en `AGENTS.md` y en la arquitectura:
- reglas y vocabulario por institución;
- revisar no es aprobar;
- datos académicos reales y legítimos, nunca expedientes personales;
- del proyecto anterior se recuperan conceptos, no código;
- la plataforma no adjudica, no matricula, no firma y no reconoce.

## Abierto

### Pendiente de decidir

- **Visibilidad del repositorio.** En una organización gratuita, un repositorio privado no permite proteger `main`. Las opciones son:
  - público, con protección y CI gratuitas;
  - privado con GitHub Team, que es de pago;
  - privado sin protección forzada.
- **Decisiones técnicas ADR-002 a 011** (ARQUITECTURA, apartado 9), después de revisar los créditos (D16).
- **Techo de gasto.** Propuesta: 0 € de bolsillo mientras haya créditos y planes gratuitos.
- **Tercera persona:** su papel y si ratifica lo decidido.
- **Cuándo y cómo contactar con coordinación y universidades** (D01).
- **No urgentes:** la relación futura con los sistemas oficiales (complementar, integrar o sustituir) y la forma jurídica o el modelo para sostener el proyecto.

### Incógnitas

| ID | Qué no sabemos | Estado a 29/11/2026 |
| --- | --- | --- |
| I-01 | Calendario 2027/28 de cada piloto | UAM: solicitud del 1 al 17/12/2026. URJC: convocatoria aún sin localizar (ver DOMINIO) |
| I-02 | Oferta de destinos de cada titulación piloto | URJC: solo tras iniciar sesión. UAM EPS: Excel público por área |
| I-03 | Plan que sigue la cohorte de URJC Software | El plan se modificó (BOE-A-2026-5710); falta su implantación curso a curso |
| I-04 | Formatos y campos de las guías de destino | Se resuelve en el incremento 1 |
| I-05 | Precedentes accesibles | La UAM EPS los publica (orientativos, posible PII); la URJC no |
| I-06 | Confirmación legal de la ingesta y del nombre | Antes del lanzamiento público |
| I-08 | Presupuesto | Créditos de estudiante (D16); techo por fijar |
| I-09 | Tercera persona | No consta |
| I-11 | Quién decide o autoriza el uso de datos en cada universidad | Sin investigar |
| I-12 | Un caso real reconstruido de principio a fin | No existe |

### Hipótesis que se comprueban durante el desarrollo (D07)

| ID | Hipótesis | Cómo se comprueba |
| --- | --- | --- |
| H-01 | Los estudiantes eligen destino sin saber qué podrán cursar y descubren las restricciones tarde | Casos reales y observación en su ventana de elección (octubre a diciembre) |
| H-02 | Ver la viabilidad académica antes de elegir mejora la decisión | La misma tarea con la plataforma y sin ella |
| H-03 | Hay fuentes legítimas suficientes para los destinos de una titulación, con un coste asumible | Incremento 1 |
| H-04 | Las recomendaciones con evidencia superan a la búsqueda manual sin cometer errores críticos | Evaluación del motor (incremento 2) |
| H-05 | La propuesta exportada sirve en el canal oficial sin tener que rehacerla | Estudiantes reales con su coordinación |
| H-06 | Una propuesta con evidencia no añade trabajo a la coordinación | 1–2 coordinadores |
| H-07 | Reutilizar análisis entre estudiantes aporta valor | Coincidencias reales de titulación y destino |
| H-08 | Los estudiantes la usan por su cuenta, terminan una propuesta y la recomiendan | Primera cohorte |
| H-09 | La gratuidad es sostenible | Coste medido por propuesta |
| H-10 | Hay una vía institucional alcanzable | Contactos durante el desarrollo |
| H-11 | Reducir la incertidumbre académica aumenta las solicitudes de movilidad | Datos de oferta y demanda, e intención de solicitar |

### Riesgos vigilados

| ID | Riesgo | Respuesta |
| --- | --- | --- |
| R-01 | Construir sin usuarios | Cada incremento se cierra observando a usuarios reales |
| R-02 | Dispersión: abrir módulos antes de cerrar el núcleo | Seguir el orden del plan, un incremento cada vez |
| R-03 | Datos insuficientes o sin derecho de uso | Condiciones de ingesta y consulta legal antes de publicar |
| R-04 | Que una recomendación se tome como una garantía | Puerta de evaluación, estados honestos y abstención |
| R-05 | Perder la ventana estacional de los estudiantes | Calendario de cada piloto |
| R-07 | Coste de operar gratis | Techo de gasto y reutilización de análisis por versión |
| R-08 | Ambición por encima de la capacidad del equipo | Un frente cada vez; agentes con revisión de los cambios críticos |

## Sustituidas

| ID | Decisión | Sustituida por |
| --- | --- | --- |
| PR-02 | Orden visión → producto y negocio → arquitectura → repositorio | PR-09 |
| PR-03 | Sin stack ni código hasta cerrar visión, alcance y dominio | PR-09 y AR-01 |
| PR-08 | Carpetas `plataforma\` para el código y `documentacion\` para la documentación | PR-10: la documentación viva está en el repositorio, en `docs/`, y `documentacion\` queda para material local que no va al repositorio |
