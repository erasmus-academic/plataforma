# Erasmus Academic · Arquitectura

**v0 · 29/11/2026 · Documento vivo.** La división en tres capas está aprobada (AR-01 en [DECISIONES.md](DECISIONES.md)) y también las decisiones técnicas del apartado 9 (AR-02 a AR-05), salvo el proveedor de IA, que se aplaza al incremento 2. Las decisiones técnicas se resumen como ADR en el apartado 9. Pilotos: Ingeniería del Software (URJC) y Ciencia e Ingeniería de Datos (UAM), D14. El conocimiento de cada universidad está en [DOMINIO.md](DOMINIO.md).

## 1. Qué tiene que cumplir

**Objetivo:** la plataforma completa (D12), construida por incrementos. Habrá interfaz funcional desde el primero y el acabado visual llegará al final de la primera iteración, como pidió el equipo.

| Condición | De dónde sale | Qué implica |
| --- | --- | --- |
| Útil sin integración con las universidades | D01 | El núcleo funciona con datos públicos. Las integraciones serán adaptadores opcionales |
| La IA recomienda y la universidad decide | D05, CV-02 | El motor está separado de cualquier «aprobación». Los actos oficiales ocurren fuera y aquí, como mucho, se constatan |
| Memoria desde el inicio | D04 | Todo análisis queda ligado a versiones inmutables de sus fuentes |
| Gratis para estudiantes | D06 | Coste bajo y medido: los análisis se reutilizan y la operación es sencilla |
| Reglas propias de cada institución | CV-01 | Vocabulario, normas, créditos y periodos son datos con ámbito y vigencia, nunca constantes en el código |
| Datos con permiso y mínimos datos personales | PR-04, D13 | Cada fuente registra sus condiciones de uso, y las fuentes no guardan datos personales |
| Revisión humana de los cambios críticos | D09 | Los módulos críticos son identificables: permisos, motor y fuentes |
| Equipo pequeño que trabaja con agentes | Lecciones del proyecto anterior | Una aplicación, un lenguaje, un entorno que funcione en Windows y una CI rápida |

## 2. Contexto

```mermaid
flowchart LR
  V[Visitante] --> EA
  E[Estudiante] --> EA
  C[Coordinación] --> EA
  U["Universidad / ORI"] --> EA
  T[Equipo] --> EA
  EA[[Erasmus Academic]]
  EA -->|lee| W["Webs universitarias:<br/>guías, planes, oferta, convocatorias"]
  EA -->|analiza, sin datos personales| IA[Proveedor de IA]
  EA -->|avisa| M[Correo]
  EA -.->|más adelante| X["OLA / EWP · SIGMA / MoveON · SSO institucional"]
```

**Límite del sistema.** Adjudicar, firmar, matricular y reconocer ocurren en los sistemas oficiales. La plataforma prepara, recomienda y guarda versiones. Como mucho, constata que un acto oficial ocurrió, con el sistema, la fecha y el autor.

## 3. División (aprobada)

```mermaid
flowchart TB
  subgraph P["Puertas · una por actor, sin reglas de negocio"]
    P1[Pública] ~~~ P2[Estudiante] ~~~ P3[Coordinación] ~~~ P4[Universidad] ~~~ P5[Equipo]
  end
  subgraph N["Núcleo · por capacidades, compartido"]
    N1[Instituciones y oferta] ~~~ N2[Catálogo académico] ~~~ N3[Fuentes y evidencia]
    N4[Motor académico] ~~~ N5[Memoria] ~~~ N6[Movilidad del estudiante]
    N7[Colaboración y revisión] ~~~ N8[Seguimiento] ~~~ N9[Servicios y comunidad]
  end
  subgraph B["Base común"]
    B1[Identidad y permisos] ~~~ B2[Auditoría] ~~~ B3[Notificaciones] ~~~ B4[Puerto de IA] ~~~ B5[Archivos] ~~~ B6[Cola de trabajos]
  end
  P --> N --> B
  W[["Proceso en segundo plano:<br/>ingesta, extracción, análisis"]] --> N
```

| Módulo | Responsabilidad | Incremento |
| --- | --- | --- |
| Instituciones y oferta | Instituciones, centros, titulaciones y planes por cohorte. Programas, convocatorias, convenios y plazas. Normas con ámbito, vigencia y fuente. Vocabulario de cada institución | 1 (mínimo), 3 |
| Catálogo académico | Un único modelo para asignaturas de origen y de destino: identidad por el código del emisor, ediciones por curso, créditos como valor exacto más su sistema, periodo e idiomas del emisor, contenidos y resultados de aprendizaje | 1 |
| Fuentes y evidencia | Localizar, capturar, versionar y extraer fuentes. Registrar sus condiciones de uso. Fragmentos citables, calidad y cobertura | 1 |
| Motor académico | Asignaturas candidatas, comparación con evidencia, normas aplicables, bloques N:M sin contar créditos dos veces, estados (recomendada, condicional, sin evaluar) y abstención | 2 |
| Memoria | Reutilizar análisis por versión, detectar cambios y marcar lo afectado. Precedentes declarados o institucionales | 2 (mínima), 4 |
| Movilidad del estudiante | Contexto del estudiante, destinos en estudio, preparación de la candidatura (orden de preferencias y documentos), propuestas (borrador → versión → exportación) y espacio personal | 2, 3, 6 |
| Colaboración y revisión | Compartir una versión exacta, invitar a coordinación con ámbito y vigencia, comentarios y revisión | 5 |
| Seguimiento | Hitos y plazos con fuente, tareas, hechos externos constatados e indicadores agregados | 6, 7 |
| Servicios y comunidad | Información práctica y comunidad (D10) | 8 |
| Base común | Cuentas, membresías y roles con ámbito y vigencia, con **una única decisión de autorización**. Auditoría, avisos y correo, archivos, cola de trabajos y puerto de IA, que registra ejecuciones y coste sin datos personales | 0 |

**Reglas de convivencia entre módulos**
1. **Cada módulo es dueño de sus datos.** Nadie lee las tablas de otro: le pide lo que necesita a través de su interfaz.
2. **Las puertas muestran y piden;** las reglas viven en el núcleo.
3. **Una sola decisión de autorización.** Cada operación pregunta si este actor puede hacer esto sobre esto. Poder leer algo no da permiso para revisarlo.
4. **Lo versionado no cambia.** Los análisis y las propuestas guardadas apuntan a versiones exactas de fuentes y normas.
5. **La IA está detrás de un puerto.** Se puede cambiar de proveedor o apagarla, y el resto sigue funcionando.
6. **Las dependencias van en un solo sentido:** puertas → núcleo → base. Dentro del núcleo no hay ciclos, y la CI comprueba los límites.

**¿Escala?** Sí, a corto y a medio plazo.
- **Volumen.** En Madrid hablamos de miles a decenas de miles de estudiantes al año, con picos estacionales. Una aplicación y una base de datos bien diseñadas lo atienden con holgura.
- **Carga pesada.** Descargar guías, extraer y analizar con IA va en el proceso en segundo plano. Si hace falta más capacidad, se añaden procesos sin tocar la web.
- **Coste de IA.** Más estudiantes no significa más gasto en proporción: el análisis de un par de guías se hace una vez por versión y se reutiliza.
- **Web.** No guarda estado, así que se pueden ejecutar varias copias.
- **Crecimiento.** Si algún módulo llega a necesitar escalar por separado, por ejemplo la ingesta, sus límites permiten sacarlo como servicio sin reescribir.
- **Límites reales.** No son técnicos: son la cobertura de datos (un conector por universidad) y el coste de IA. Ambos se miden desde el principio.

## 4. Modelo de dominio

| Concepto | Qué es |
| --- | --- |
| Institución, centro, titulación | La estructura de cada universidad, con su propio vocabulario |
| Plan y cohorte | Versión del plan de estudios. La cohorte (año de ingreso) determina el plan aplicable |
| Programa, convocatoria | Erasmus+ KA131, Munde, etc. La convocatoria es programa × institución × curso, con plazos y fuente |
| Convenio, oferta | El convenio une la institución de origen y la de destino. La oferta son las plazas de un convenio para una titulación en una convocatoria: meses, nivel e idioma requerido |
| Asignatura → edición | La identidad es emisor + código. La edición es por curso: créditos (valor, sistema), periodo, idiomas, contenidos y resultados |
| Fuente → captura → fragmento | Documento o URL con sus condiciones de uso. La captura es una versión inmutable con huella y fecha. El fragmento es un texto citable con su localizador |
| Norma → veredicto | Regla con ámbito, vigencia y fuente. El veredicto es «cumple», «no cumple» o «no se puede comprobar» |
| Contexto del estudiante | Institución, titulación, plan, asignaturas que quiere cursar fuera, periodo e idiomas. No incluye el expediente oficial |
| Análisis → recomendación | Las entradas son el contexto, el destino y las versiones exactas de ediciones y normas. La salida son bloques N:M con estado, evidencias y dudas, y el modelo usado |
| Propuesta → borrador → versión | El borrador es privado y editable. La versión es inmutable y se exporta o se comparte. Más adelante habrá revisión, que nunca equivale a «aprobada» |
| Precedente | Decisión real, positiva o negativa, declarada por un estudiante o institucional con autoridad y fecha. Nunca es una regla |
| Hecho externo | Acto oficial constatado: sistema, fecha, autor y versión a la que se refiere |

**Invariantes**
1. Los créditos son un par: valor decimal exacto y sistema. No se convierten entre sistemas sin una norma que lo diga.
2. Periodo e idioma son los del emisor. Si están vacíos, cuentan como no confirmados. Lo desconocido no es incompatible.
3. Capturas, ediciones publicadas, análisis y versiones de propuesta son inmutables.
4. Un análisis se identifica por la huella de sus entradas. Mismas entradas, mismo análisis reutilizado.
5. Una asignatura de destino no aparece en dos bloques de la misma propuesta, ni se cuentan créditos dos veces.
6. Toda afirmación de una recomendación cita un fragmento que la contiene literalmente. Si no hay cita, no se afirma.
7. Nada se muestra como «aprobado» o «reconocido» salvo que haya un hecho externo constatado.
8. El borrador es privado. Solo se ve lo que el estudiante comparte, y solo en la versión que compartió.

## 5. Flujos clave y sus errores

**5.1 Obtener una guía (proceso en segundo plano)**
1. El conector de la universidad lista las guías de un plan y curso.
2. Antes de descargar, comprueba las condiciones de la fuente: robots.txt, reservas y aviso legal. Si hay reserva, no descarga: guarda solo el enlace y lo registra.
3. Descarga a un ritmo moderado e identificándose como bot.
4. Calcula la huella. Si no ha cambiado, termina.
5. Guarda la captura y extrae el texto, los campos y los fragmentos. **Elimina los datos personales**: nombres y correos del profesorado.
6. Control de calidad. Si faltan campos críticos o son dudosos, la guía pasa a la cola de revisión del equipo.
7. Publica la nueva edición. Los análisis que dependían de la versión anterior pasan a «a revisar».

*Si algo falla:*
- **Caída o tiempo agotado:** reintentos con espera creciente. Si persiste, la fuente pasa a «no disponible» y se conserva su última versión.
- **Formato desconocido:** revisión manual.
- **Cambio sospechoso,** por ejemplo una guía vacía: no se publica.

**5.2 Pedir un análisis para un destino**
1. El estudiante elige destino. La autorización comprueba que el contexto es suyo.
2. Se calcula la huella de las entradas. Si ya existe un análisis con esa huella, se devuelve al momento.
3. Si no existe, se encola un trabajo y la interfaz muestra «analizando».
4. El proceso en segundo plano:
   - busca asignaturas candidatas por texto y por significado;
   - la IA devuelve afirmaciones con citas, y **cada cita se verifica literalmente**; la que no aparece en la fuente se descarta;
   - aplica las normas;
   - forma los bloques N:M;
   - asigna un estado a cada bloque.
5. Guarda el análisis y avisa a la interfaz.

*Si algo falla:*
- **El proveedor de IA no responde:** reintentos. Si persiste, «no se pudo analizar ahora», y el estudiante puede trabajar a mano con las guías.
- **Faltan guías:** el bloque queda «sin evaluar», nunca una suposición.
- **Se supera el techo de coste:** cola con prioridad y aviso al equipo.

**5.3 Preparar la propuesta**
1. El borrador se guarda solo. Si dos ventanas editan a la vez, se detecta el conflicto y el estudiante elige qué conservar.
2. «Guardar versión» crea una versión inmutable. La operación lleva un identificador único para que un reintento no la duplique.
3. Al exportar se genera el documento a partir de esa versión, con fuentes y dudas, y marcado como «no oficial».

*Si algo falla:*
- **La sesión caduca:** no se pierde lo escrito.
- **Respuesta incierta:** se consulta el estado antes de repetir.

## 6. Estados

| Objeto | Estados |
| --- | --- |
| Captura de fuente | descubierta → descargada → extraída → en revisión → publicada · no disponible · reservada (no se descarga) |
| Análisis | en cola → en curso → completado · fallido · a revisar (cambió una fuente) |
| Propuesta | borrador → versión guardada → exportada o compartida → en revisión, cuando haya colaboración → cambios solicitados · sin observaciones |
| Hecho externo | declarado por el estudiante → constatado (sistema, fecha, autor) · anulado |
| Trabajo en segundo plano | en cola → en curso → hecho · reintentando · fallido definitivo |

## 7. Permisos

| Operación | Visitante | Estudiante | Coordinación* | Universidad u ORI* | Equipo |
| --- | --- | --- | --- | --- | --- |
| Ver la oferta y el catálogo públicos | ✔ | ✔ | ✔ | ✔ | ✔ |
| Contexto, lista y análisis propios | — | ✔ solo los suyos | — | — | Soporte con consentimiento, registrado |
| Borrador, versión, exportar y compartir | — | ✔ | — | — | — |
| Ver una versión compartida | — | ✔ | ✔ si se le compartió | — | — |
| Comentar o pedir cambios (revisión) | — | — | ✔ asignada, con ámbito y vigencia | — | — |
| Hechos externos | — | Declarar | Constatar en su ámbito | Constatar en su ámbito | — |
| Indicadores agregados | — | — | Su ámbito | Su ámbito, sin datos individuales salvo permiso | Globales |
| Roles de su institución | — | — | — | Administración institucional | Alta de instituciones |
| Fuentes, catálogo y normas | — | Avisar de un error (opcional) | Proponer correcciones | Proponer correcciones | ✔ curar y publicar |

*Coordinación y universidad llegan con la colaboración (incrementos 5–7).

**Reglas:**
- Poder leer algo no da permiso para revisarlo.
- La administración nunca revisa.
- El equipo nunca revisa ni aprueba académicamente.
- Todo pasa por la decisión de autorización central.
- Cada fila se prueba con casos negativos para cada actor.

## 8. Requisitos no funcionales

| Área | Requisito | Cómo se comprueba |
| --- | --- | --- |
| Privacidad | Datos personales mínimos, alojados en la UE; borrado a petición; nada personal al proveedor de IA | Revisión del esquema, pruebas y contratos con proveedores |
| Seguridad | Autorización central, pruebas negativas por actor, MFA para equipo y coordinación, secretos fuera del código | Suite de permisos en la CI |
| Coste | Techo mensual que fija el equipo; coste por análisis medido; reutilización por versión | Panel de coste |
| Rendimiento | Páginas en menos de 2 s (p95); análisis asíncrono con progreso, con objetivo de menos de 2 min | Métricas |
| Disponibilidad | Sin SLA al principio; copias diarias; restauración probada (RPO de 24 h) | Prueba periódica de restauración |
| Accesibilidad | WCAG 2.2 AA como objetivo | Revisión automática y manual |
| Idiomas | Interfaz en español e inglés; contenidos en cualquier idioma; vocabulario por institución | Pruebas de interfaz |
| Mantenibilidad | Límites de módulos verificados; CI por PR de menos de 10 min; entorno que funciona en Windows sin scripts POSIX; un solo lugar para las instrucciones de los agentes | CI |
| Observabilidad | Registros estructurados sin datos personales; errores, trabajos y coste de IA | Paneles |
| Calidad de datos | Procedencia, fecha y cobertura visibles en cada dato académico | Panel del equipo |

## 9. Decisiones técnicas (ADR resumidos)

| ADR | Propuesta | Alternativas | Por qué | Estado |
| --- | --- | --- | --- | --- |
| 001 | Tres capas en un monolito modular, con un proceso en segundo plano | Por actor; microservicios; por etapas del ciclo | Apartado 3 | **Aceptada (AR-01)** |
| 002 | TypeScript en todo: Next.js para la web y la API, Node para el proceso en segundo plano | Python con Django; Next.js con FastAPI | Un solo lenguaje para un equipo pequeño y sus agentes, experiencia previa y tipos compartidos entre web y núcleo | **Aceptada (AR-02)** |
| 003 | PostgreSQL gestionado (proveedor según ADR-008) como única base: datos, búsqueda de texto y vectores (pgvector). ORM con migraciones versionadas (Drizzle). La autorización vive en la aplicación | Supabase con RLS como frontera principal; base vectorial aparte; NoSQL | Integridad relacional para versiones y permisos, una sola pieza que operar y menos complejidad que la RLS del proyecto anterior | **Aceptada (AR-02)** |
| 004 | Cola de trabajos sobre PostgreSQL (pg-boss) | Redis con BullMQ; un servicio gestionado | Sin infraestructura extra y transaccional con los datos | **Aceptada (AR-02)** |
| 005 | Autenticación con Better Auth sobre nuestra base: correo con enlace o contraseña e invitaciones. SSO institucional más adelante | Auth.js; Supabase Auth; Clerk | Sin coste por usuario, datos propios y ampliable | **Aceptada (AR-02)** |
| 006 | Puerto de IA propio. Proveedor y modelos se eligen con la evaluación del motor, valorando los que se puedan pagar con créditos de estudiante (D16). Caché por versiones y registro de coste | Atarse a un SDK desde el inicio | Cambiar de proveedor o de modelo sin tocar el núcleo | Puerto aceptado; proveedor aplazado al incremento 2 (AR-04) |
| 007 | Ingesta propia: conectores por tipo de fuente (HTML, PDF, formularios con navegador automatizado) y extracción con IA y reglas. El estudiante no aporta nada: solo selecciona (D13) | Solo subida por estudiantes; comprar datos | Cobertura y actualidad; condiciones legales en el apartado 10 | **Aceptada como principio (AR-02)**; se concreta en el incremento 1 |
| 008 | Despliegue gestionado de la web, el proceso en segundo plano y PostgreSQL, en la UE y con copias automáticas. Entornos de desarrollo, pruebas y producción. Antes de elegir proveedor se revisan los créditos y planes gratuitos de estudiante (D16): Azure for Students, Google Cloud, GitHub Student Developer Pack | VPS propio; todo serverless | Poca operación, bajo coste y datos en la UE | **Aceptada: Azure for Students en la UE, Neon como alternativa (AR-03)** |
| 009 | Un único repositorio en la organización de GitHub (D15), organizado como monorepo con pnpm: `apps/web`, `apps/worker` y `packages/*` por módulo. Límites comprobados en la CI, PR pequeñas, `main` protegida y revisión humana de los cambios críticos | Varios repositorios; sin límites automáticos | Un solo lugar y contexto completo para los agentes (D09) | **Aceptada (AR-02)** |
| 010 | Pruebas unitarias (Vitest), de integración contra PostgreSQL real y de extremo a extremo de los flujos críticos (Playwright). Matriz de permisos con casos negativos. La evaluación del motor es una suite aparte | Solo extremo a extremo; sin integración real | Las pruebas de permisos con sesiones reales fueron lo que más protegió en el proyecto anterior | **Aceptada (AR-02)** |
| 011 | Componentes accesibles (Tailwind y shadcn/ui), sin identidad visual definitiva hasta el final de la primera iteración | Diseño propio desde cero | Funcional desde el primer día y acabado al final, como pidió el equipo | **Aceptada (AR-02)** |

## 10. Guías docentes: cómo las obtenemos (D13)

**Las obtiene la plataforma; el estudiante no sube nada y solo selecciona (D13).** Que las subieran los estudiantes sería más fácil de programar, pero dejaría huecos y versiones equivocadas, y plantearía el mismo problema legal.

**Condiciones para hacerlo de forma legítima.** Es una lectura preliminar, no asesoramiento jurídico; hay que consultar a un profesional antes del lanzamiento público.
1. **Minería de textos.** El artículo 67 de la Ley de Propiedad Intelectual (TRLPI), que traspone la Directiva europea 2019/790, permite reproducir y extraer obras de acceso lícito para analizarlas sin pedir permiso. La excepción no se aplica si el titular se lo ha reservado expresamente; en internet, la reserva debe ser legible por máquina. Las copias se pueden conservar el tiempo necesario para ese fin.
2. **Solo acceso lícito:** páginas públicas. Nada que exija iniciar sesión ni que obligue a saltarse protecciones.
3. **Respetar las reservas.** Se revisan robots.txt, los metadatos y las condiciones de cada web. Si hay reserva, solo se guarda el enlace.
4. **No republicar.** Guardamos y analizamos; al estudiante se le muestran citas breves como evidencia y el enlace al original, no la guía completa.
5. **Sin datos personales.** Al extraer se eliminan los nombres y correos del profesorado.
6. **Buen comportamiento técnico:** ritmo moderado, bot identificado y descarga solo si la guía cambió.
7. **La ley de reutilización del sector público no ampara este uso.** Excluye los documentos de las universidades que no sean datos de investigación.

**Dificultad técnica.** Cada universidad publica de una forma distinta: PDF, HTML, formularios y varios idiomas. Por eso habrá conectores por tipo de fuente y se priorizará por demanda: primero las dos universidades piloto y los destinos de sus titulaciones.

## 11. Plan de construcción hasta la plataforma completa

| Incremento | Entrega, siempre con interfaz funcional | Listo cuando |
| --- | --- | --- |
| 0 · Esqueleto | Repositorio, CI, despliegue, identidad y módulos vacíos con sus límites. Puertas mínimas de estudiante y de equipo | Un estudiante crea su cuenta y entra; el equipo entra en el back-office; la CI está en verde |
| 1 · Datos | Conectores de las dos universidades piloto (URJC y UAM) y de 3–5 destinos de cada titulación. Captura, extracción, revisión y catálogo con versiones | Hay guías reales con procedencia, revisadas en el back-office |
| 2 · Motor y propuesta | Análisis para un destino con citas verificadas. Propuesta con borrador, versión y exportación. Memoria mínima y puerta de evaluación | La evaluación no da errores críticos y un estudiante real exporta una propuesta |
| 3 · Oferta y comparación | Convocatorias y plazas, cribado de todos los destinos de la titulación, destinos en estudio y comparación | El estudiante compara su oferta real |
| — | **Fin de la primera iteración: acabado visual** | — |
| 4 · Escala de datos | Más universidades de Madrid y más destinos, detección de cambios y panel de cobertura | Se conoce el coste de incorporar una titulación |
| 5 · Colaboración | Compartir versiones, invitar a coordinación, comentarios, revisión y correo | Una coordinación revisa una versión exacta |
| 6 · Seguimiento | Plazos con fuente, tareas, hechos externos y espacio personal | — |
| 7 · Universidad | Administración institucional, panel de la ORI, indicadores agregados y SSO si hace falta | — |
| 8 · Integraciones y servicios | OLA y EWP según admisión; servicios y comunidad (D10) | — |

## 12. Incremento 0: cómo se entrega

Se entrega en PR pequeñas, cada una con varios commits:
1. **Esqueleto del monorepo y CI:** módulos vacíos con sus límites comprobados.
2. **Identidad y permisos:** cuentas, roles con ámbito y vigencia, la decisión de autorización central y las puertas mínimas de estudiante y de equipo. Es un cambio crítico.
3. **Despliegue en Azure:** el entorno de pruebas, con sus secretos. Es un cambio crítico y necesita conocer las regiones permitidas de la suscripción.
