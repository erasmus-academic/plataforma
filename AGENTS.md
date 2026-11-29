# Erasmus Academic · Guía para agentes

Plataforma web para estudiantes universitarios que preparan una movilidad internacional saliente. Les dice qué podrían cursar en cada destino y qué se les podría reconocer, con recomendaciones basadas en las guías docentes, y prepara su propuesta de asignaturas. Empezamos por Madrid. «Erasmus Academic» es un nombre temporal.

Deciden Fernán y Juan; los agentes proponen y ejecutan.

## Empieza aquí

1. Lee **[docs/ESTADO.md](docs/ESTADO.md)**: en qué fase estamos, qué toca ahora y qué falta por decidir. Es la única lectura obligatoria.
2. Lee después solo lo que necesite tu tarea:

| Si necesitas… | Lee |
| --- | --- |
| Qué es el producto y qué no hace | [docs/VISION.md](docs/VISION.md) |
| Qué está decidido y qué sigue abierto | [docs/DECISIONES.md](docs/DECISIONES.md) |
| Módulos, reglas entre módulos, permisos, tecnología y plan | [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) |
| Cómo funciona cada universidad, fuentes y lecciones del proyecto anterior | [docs/DOMINIO.md](docs/DOMINIO.md) |

3. Si una petición contradice algo de DECISIONES.md, avisa y pregunta antes de seguir.

## Reglas del producto (no negociables)

- **Recomendar no es aprobar.** La plataforma recomienda y la universidad decide. Nunca muestres «aprobado», «convalidado» o «reconocido», salvo un hecho oficial constatado.
- **Nada de una institución fijo en el código.** Créditos, plazos, periodos, vocabulario y normas son datos con ámbito, vigencia y fuente. Sin una norma con fuente, la respuesta es «no se puede comprobar». Lo desconocido no es incompatible.
- **Toda afirmación lleva cita literal de su fuente.** Si no hay cita, no se afirma.
- **Lo versionado no se modifica:** se crea una versión nueva.
- **El estudiante no sube nada.** La plataforma obtiene los datos y él solo selecciona.
- **Fuentes:** solo de acceso público lícito, respetando sus reservas (robots.txt, avisos legales). No se republican guías completas y los datos personales se eliminan al extraer (ARQUITECTURA, apartado 10).
- **Datos personales:** los mínimos. Nunca datos reales de estudiantes en pruebas, demos, registros ni en el repositorio.
- **Permisos:** una única decisión de autorización central. Poder leer algo no da permiso para revisarlo.

## Cómo se trabaja

- **Idioma.** Documentación, mensajes al equipo y textos de interfaz, en español. Código, identificadores, commits y ramas, en inglés.
- **Ramas y PR.** Ramas cortas y PR pequeñas contra `main`. Nunca se trabaja directamente en `main`, y nada se integra con la CI en rojo.
- **Commits.** Cada PR se divide en varios commits, uno por cambio lógico (PR-13). No se hace un único commit gigante.
- **Autoría.** Commits y PR van a nombre de la persona del equipo que encarga el trabajo. Los agentes nunca se añaden como autores, coautores ni colaboradores, ni con líneas `Co-Authored-By` ni con firmas del tipo «Generated with…» (PR-12).
- **Repositorio público** (PR-11). Nunca entran secretos, datos reales ni capturas de fuentes.
- **Cambios críticos.** Necesitan la aprobación de Fernán o de Juan antes de integrarse (D09):
  - permisos y visibilidad;
  - datos personales y su retención;
  - fuentes nuevas o cambios en la ingesta;
  - el motor de recomendación y su evaluación;
  - textos que afirman estados académicos;
  - migraciones de base de datos;
  - dependencias o servicios con coste;
  - despliegue y secretos.
- **Resto de cambios.** Se integran con la CI en verde; quien encargó la tarea decide si quiere revisarlos.
- **Pruebas.** Cada cambio llega con las suyas, y los permisos se prueban con casos negativos para cada actor.
- **Necesita permiso explícito:** publicar, desplegar a producción, contactar a personas, pagar o crear recursos con coste, o cambiar la configuración del repositorio.
- **Nunca** debilites pruebas para que la CI pase ni subas secretos.

## Al terminar cada tarea (obligatorio)

1. **Estado.** Actualiza [docs/ESTADO.md](docs/ESTADO.md): deja «Siguiente paso» al día y añade una línea con fecha en «Últimos cambios». Esa lista tiene como máximo 10 líneas; borra las más antiguas, Git conserva el historial.
2. **Decisiones.** Si se tomó alguna, regístrala en [docs/DECISIONES.md](docs/DECISIONES.md).
3. **Documentos.** Si tu cambio deja alguno desfasado, corrígelo en el mismo PR. Si ya no sirve, bórralo.
4. **Resumen.** Cuenta a la persona qué hiciste, cómo comprobarlo y qué queda pendiente.

## Repositorio limpio

- `docs/` tiene cinco documentos vivos. Antes de crear uno nuevo, actualiza los que existen.
- No van al repositorio informes de sesión, borradores, copias ni material histórico.
- Si el código y un documento no coinciden, manda el código y se corrige el documento.
