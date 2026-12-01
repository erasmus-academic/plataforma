# Guía de marca

Esta carpeta es la **única fuente de verdad** de marca e identidad visual del proyecto ([PR-15](../docs/DECISIONES.md), [MA-01](../docs/DECISIONES.md)).

> **Estado actual (M0):** no hay nombre definitivo, logotipo, paleta ni tipografías aprobadas. «Erasmus Academic» sigue siendo un nombre temporal (PR-07). Hasta que M4 entregue los tokens y M6 los integre, `apps/web` usa el estilo neutro de shadcn/ui sin valores visuales inventados.

## Reglas de gobierno

- **Quién decide:** Fernán y Juan, por consenso en la issue de cada paquete de la fase M (`#57`–`#63`).
- **Papel de los agentes:** ayudan a investigar, documentar y aplicar tokens ya aprobados, pero nunca deciden marca ni inventan nombres, logos, colores o tipografías.
- **Registro:** cada decisión de marca se anota en [docs/DECISIONES.md](../docs/DECISIONES.md) (sección «Marca», `MA-xx`) y los entregables aprobados se versionan aquí mediante PRs separadas de los incrementos de producto.
- **Repositorio público (PR-11):** no se guardan aquí enlaces de invitación, credenciales ni capturas de fuentes externas.

## Estructura prevista de `brand/`

| Ruta | Qué contendrá | Paquete |
| --- | --- | --- |
| `brand/README.md` | Guía de marca: estrategia, voz y tono, mensajes clave y palabras prohibidas | M0 (índice) · M2 (primera versión) |
| `brand/logo/` | Logotipo en SVG (versiones, usos mínimos, favicon e icono) | M3 |
| `brand/tokens.json` | Tokens de diseño (color, tipografía, espaciado, radios, sombras y representación de estados académicos) | M4 |

## Organización del espacio de trabajo en Figma

El trabajo de diseño se realiza en un equipo compartido de **Figma Education** (MA-01), separado de la fuente de verdad en Git. Los archivos siguen la convención `M<n>-<tema>` y contienen dos páginas base: `Exploración` (borradores y pruebas) y `Aprobado` (propuestas cerradas listas para exportar a `brand/`).

| Proyecto | Contenido |
| --- | --- |
| `00 · Base y tokens` | Fundamentos, variables, librería de componentes y tokens |
| `01 · Identidad` | Exploración de marca, logotipo, paleta, tipografía e iconografía |
| `02 · Flujos y pantallas` | Recorridos de usuario, bocetos y pantallas clave |

Solo pasa a `brand/` lo que esté en `Aprobado` y consensuado en su issue.

## Índice de la guía (se irá completando en M1–M6)

1. **Nombre** (M1 · `#58`) — pendiente.
2. **Estrategia y voz** (M2 · `#59`) — propósito, público, personalidad, voz y tono en español e inglés, mensajes clave y palabras prohibidas («aprobado», «convalidado», «reconocido», «garantizado»…); pendiente.
3. **Identidad visual** (M3 · `#60`) — logotipo en `brand/logo/`, paleta con contraste AA comprobado, tipografía de licencia abierta e iconografía; pendiente.
4. **Sistema de diseño** (M4 · `#61`) — tokens en `brand/tokens.json`, inventario de componentes y representación de los estados académicos con texto, icono y color (nunca solo color); pendiente.
5. **Experiencia de usuario** (M5 · `#62`) — entrevistas, recorridos, bocetos y glosario de interfaz coherente con cada institución; pendiente.
6. **Acabado visual** (M6 · `#63`) — integración de tokens, componentes y logo en `apps/web`, traducción al inglés y revisión WCAG 2.2 AA; pendiente.
