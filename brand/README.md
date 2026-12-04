# Guía de marca

Esta carpeta es la **única fuente de verdad** de marca e identidad visual del proyecto ([PR-15](../docs/DECISIONES.md), [MA-01](../docs/DECISIONES.md)).

> **Estado actual (04/12/2026):** la identidad visual y los tokens están aprobados ([MA-03](../docs/DECISIONES.md)) y se aplican en `apps/web` sección a sección ([PLAN.md](../docs/PLAN.md), apartado 7.3). El nombre del producto sigue pendiente (M1, Q-05 y consulta legal Q-06): «Erasmus Academic» es el nombre temporal de la interfaz y «erasmust» es la palabra del logotipo.

## Reglas de gobierno

- **Quién decide:** Fernán y Juan, en la issue de cada paquete de la fase M (`#57`–`#63`).
- **Papel de los agentes:** ayudan a investigar, documentar y aplicar tokens ya aprobados, pero nunca deciden marca ni inventan nombres, logos, colores o tipografías.
- **Registro:** cada decisión de marca se anota en [docs/DECISIONES.md](../docs/DECISIONES.md) (sección «Marca», `MA-xx`) y los entregables aprobados se versionan aquí.
- **Repositorio público (PR-11):** no se guardan aquí enlaces de invitación, credenciales ni capturas de fuentes externas.

## Contenido de `brand/`

| Ruta | Qué contiene | Paquete |
| --- | --- | --- |
| `brand/README.md` | Esta guía | M0 · M2 · M3 |
| `brand/logo/isotipo.svg` | Marcapáginas sin birrete. Favicon e iconos de menos de 24 px | M3 |
| `brand/logo/isotipo-birrete.svg` | Marcapáginas con birrete (variante A). Desde 24 px | M3 |
| `brand/logo/logotipo.svg` | Isotipo con birrete y palabra «erasmust» en horizontal | M3 |
| `brand/tokens.json` | Tokens de diseño en formato DTCG: color, estados académicos, tipos, escala, radios, espaciado y bordes | M4 |

Los SVG están **trazados** (las letras son curvas), así que no dependen de tener la fuente instalada.

## Identidad visual (MA-03)

### Logo

- **Isotipo:** marcapáginas burdeos con la esquina doblada en oro y una «e» blanca en Space Grotesk Bold.
- **Con birrete desde 24 px.** Por debajo, y siempre en el favicon, el isotipo sin birrete, que se lee limpio a 16 px.
- **Logotipo:** «eras» en Space Grotesk 400 y «must» en 700, con una barra dorada sobre «must».
- Pendiente: versiones en negativo (sobre fondo oscuro) y área de respeto.

### Color

| Token | Valor | Uso | Contraste |
| --- | --- | --- | --- |
| `neutral.alabaster` | `#F7F4EE` | Fondo de la aplicación | — |
| `neutral.surface` | `#FFFDF9` | Tarjetas, paneles y campos | — |
| `neutral.stone` | `#EFECE4` | Superficie secundaria | — |
| `neutral.border` | `#E2DDD2` | Bordes decorativos | 1,33:1 (nunca como único límite de un control) |
| `neutral.border-control` | `#8F897E` | Borde de campos y controles | 3,42:1 sobre superficie |
| `neutral.charcoal` | `#161618` | Texto principal | 16,46:1 sobre alabastro |
| `neutral.ink-2` | `#3C3935` | Texto de apoyo | 11,30:1 sobre superficie |
| `neutral.ink-muted` | `#585450` | Texto secundario | 6,83:1 sobre alabastro |
| `brand.burgundy` | `#6B1D2F` | Color principal: marca, acciones y foco | 10,39:1 sobre alabastro |
| `brand.gold` | `#B58943` | **Solo decorativo**, nunca texto | 2,89:1 |
| `brand.gold-text` | `#7C5715` | Texto dorado pequeño | 5,92:1 sobre alabastro |
| `brand.gold-accent` | `#C9A256` | Acentos y oro sobre fondo oscuro | — |
| `feedback.error` | `#B3261E` | Errores y acciones destructivas | 5,95:1 sobre alabastro |

### Estados académicos

Siempre **icono + texto + color**; el color nunca va solo. Los colores son apagados para que el burdeos siga siendo el único acento.

| Estado | Texto | Fondo | Barra | Contraste del texto |
| --- | --- | --- | --- | --- |
| Recomendada | `#2F5D46` | `#EAF1EC` | `#5A8A6E` | 7,45:1 sobre superficie |
| Condicional | `#7A5310` | `#F8EFDC` | `#A57627` | 6,73:1 sobre superficie |
| Sin evaluar | `#57534C` | `#F1EEE7` | `#857F74` (rayada) | 6,60:1 sobre su fondo |
| A revisar | `#2B4C7E` | `#EEF2F9` | — | 8,48:1 sobre superficie |
| No confirmado | `#57534C` | — | borde discontinuo `#A39C8E` | gris: lo desconocido no es incompatible |

Las barras superan 3:1 sobre la superficie (WCAG 1.4.11).

### Tipografía

Todas con licencia abierta (OFL), cargadas con `next/font`.

| Familia | Uso |
| --- | --- |
| Vollkorn | Titulares y títulos de bloque |
| Lexend | Interfaz y texto |
| JetBrains Mono | Códigos de asignatura, créditos y fechas |
| Space Grotesk | Solo en el logotipo |

**Escala:** 12, 13, 14, 16 y 20 px, más el titular de página (`clamp(30px, 3.4vw, 42px)`). Nada por debajo de 12 px.

### Forma

- **Radios:** 6 px (insignias), 10 px (botones, campos y celdas) y 14 px (tarjetas y paneles).
- **Espaciado:** base de 4 px.
- **Bordes en lugar de sombras.** El foco es un contorno burdeos de 2 px.
- **Sin modo oscuro** por ahora.

### Lo que no se hace

Degradados, emojis, destellos, mascotas, etiquetas «IA», rejillas de tarjetas iguales y colores fuera de esta guía.

## Cómo se usan los tokens en la web

`apps/web/src/app/globals.css` declara los tokens como variables CSS y los expone a Tailwind (`bg-surface`, `text-burgundy`, `text-status-recommended`, `bg-status-conditional-bg`, `font-serif`, `rounded-lg`…). Las variables de shadcn/ui (`--primary`, `--muted`…) apuntan a estos tokens, así que los componentes existentes heredan la marca. Si cambia un valor, se cambia aquí y en `tokens.json` en la misma PR.

## Organización del espacio de trabajo en Figma

El trabajo de diseño se realiza en un equipo compartido de **Figma Education** (MA-01), separado de la fuente de verdad en Git. Los archivos siguen la convención `M<n>-<tema>` y contienen dos páginas base: `Exploración` (borradores y pruebas) y `Aprobado` (propuestas cerradas listas para exportar a `brand/`).

| Proyecto | Contenido |
| --- | --- |
| `00 · Base y tokens` | Fundamentos, variables, librería de componentes y tokens |
| `01 · Identidad` | Exploración de marca, logotipo, paleta, tipografía e iconografía |
| `02 · Flujos y pantallas` | Recorridos de usuario, bocetos y pantallas clave |

Pendiente: llevar a `Aprobado` el logo con birrete para que Figma y `brand/` coincidan.

## Índice de la guía

1. **Nombre** (M1 · `#58`): pendiente (Q-05 y Q-06).
2. **Estrategia y voz** (M2 · `#59`): pendiente. Palabras prohibidas ya vigentes: «aprobado», «convalidado», «reconocido» y «garantizado». Aviso fijo: «Esto es una recomendación. Decide tu universidad.»
3. **Identidad visual** (M3 · `#60`): logo, color y tipografía aprobados (MA-03). Pendiente: iconografía, versiones en negativo y área de respeto.
4. **Sistema de diseño** (M4 · `#61`): tokens en `brand/tokens.json` y estados académicos (MA-03). Pendiente: inventario de componentes.
5. **Experiencia de usuario** (M5 · `#62`): en curso con la propuesta de UI y UX (#148).
6. **Acabado visual** (M6 · `#63`): en curso, sección a sección (PLAN.md, apartado 7.3).
