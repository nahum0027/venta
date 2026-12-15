---
name: tasteskill
description: Guía de dirección de arte, arquitectura visual y diseño UI/UX anti-genérico. Úsala siempre que se cree, rediseñe o estilice una interfaz web, dashboard, landing page, aplicación interna o componente visual (HTML, CSS, Tailwind, React, Next.js, Django templates, Astro).
---

# TasteSkill — Dirección de Arte y Diseño UI Anti-Genérico

Al diseñar o programar cualquier interfaz gráfica, aplica estrictamente estas reglas para evitar el aspecto genérico de plantillas estándar o salidas por defecto de IA.

---

## 1. Flujo Obligatorio Antes de Escribir Código

Antes de generar componentes o estilos, define brevemente (en máximo 5 líneas) el **Contrato Visual** de la interfaz:
1. **Arquetipo estético:** Ej. *Editorial técnico*, *Industrial de alta densidad (tipo Linear/Raycast)*, *Suizo minimalista*, *Bento arquitectónico* o *Papel cálido (tipo Stripe/Notion)*.
2. **Paleta exacta (Hex):** Fondo base, superficie secundaria, borde y **un único color de acento**.
3. **Emparejamiento tipográfico:** Fuente de display/títulos, fuente de cuerpo y fuente monoespaciada.
4. **Estructura espacial:** Cómo se rompe la simetría en el layout principal.

---

## 2. Prohibiciones Estrictas (Anti-Clichés de IA)

* **NO** uses gradientes morados, índigo o azul neón por defecto (`from-indigo-500 to-purple-600`).
* **NO** uses negro puro (`#000000`) ni blanco puro (`#FFFFFF`) como fondos principales sin matiz.
* **NO** abuses de sombras difusas grandes (`shadow-xl`, `shadow-2xl`) para separar elementos.
* **NO** construyas layouts centrados con 3 tarjetas idénticas lado a lado como estructura principal.
* **NO** uses bordes excesivamente redondeados (`rounded-2xl` / `rounded-3xl`) en contenedores de datos o tablas técnicas.
* **NO** uses textos de relleno (`Lorem ipsum`, `John Doe`, `Acme Corp`, `12345`). Inventa datos realistas y coherentes con el dominio del proyecto.

---

## 3. Sistema Visual y Tokens de Diseño

### Color (Regla 60-30-10 con Matiz)
* **Modo Claro (Papel / Editorial):**
  * Fondo principal: `#FAF9F6` o `#F8F9FA`
  * Superficie / Tarjetas: `#FFFFFF` o `#F2F1ED`
  * Texto principal: `#141413` | Texto secundario: `#5C5C58`
  * Bordes: `1px solid rgba(20, 20, 19, 0.10)`
* **Modo Oscuro (Obsidiana / Técnico):**
  * Fondo principal: `#0A0A0B` o `#0D0E11`
  * Superficie / Tarjetas: `#131418`
  * Texto principal: `#F4F4F5` | Texto secundario: `#8E8E93`
  * Bordes: `1px solid rgba(255, 255, 255, 0.08)`
* **Acento:** Elige **un solo color** con intención funcional (ej. `#E11D48` carmesí, `#059669` esmeralda técnico, `#D97706` ámbar industrial o `#2563EB` cobalto limpio) y úsalo únicamente en el CTA principal, estados activos o indicadores críticos.

### Tipografía con Jerarquía Marcada
* **Títulos (`h1`, `h2`):** Usa contraste alto de tamaño y `letter-spacing: -0.03em` (`tracking-tight`). Combina una fuente con carácter (*Geist*, *Plus Jakarta Sans*, *Instrument Serif* o *Space Grotesk*) según el tono del proyecto.
* **Cuerpo:** Interlineado cómodo (`leading-relaxed`), ancho máximo de lectura de `65ch` en bloques de texto.
* **Datos, IDs, Fechas, Métricas y Badges:** Usa siempre tipografía monoespaciada (`font-mono`, `tabular-nums`) para alinear columnas numéricas y dar precisión técnica.
* **Micro-etiquetas:** Texto pequeño (`11px`–`12px`), `uppercase`, `tracking-widest` (`0.08em`), peso medio y color apagado.

### Superficies, Bordes y Espaciado
* Prioriza **bordes nítidos de `1px`** y cambios sutiles de luminosidad entre fondo y superficie en lugar de sombras.
* Usa radios de borde coherentes y contenidos: `4px`–`8px` para paneles técnicos/dashboards; `8px`–`12px` máximo para tarjetas editoriales.
* Respeta una escala estricta de espaciado (`4px`, `8px`, `16px`, `24px`, `32px`, `48px`, `64px`). Deja respirar los encabezados y agrupa con cercanía los controles relacionados.

---

## 4. Composición y Layout

* **Asimetría intencional:** Combina paneles laterales estrechos con áreas de trabajo amplias, o usa *Bento Grids* con celdas de distintos tamaños (`col-span-8` + `col-span-4`) en lugar de grillas uniformes.
* **Alineación:** Alinea textos, títulos y métricas a la izquierda por defecto. Reserva el centrado únicamente para elementos puntuales muy breves.
* **Densidad adaptada al contexto:**
  * *Dashboards / Sistemas internos:* Alta densidad útil, tablas limpias con filas compactas, filtros visibles y estado claro de cada registro.
  * *Landing pages / Portafolios:* Espacio negativo generoso, tipografía protagonista y narrativa visual clara.

---

## 5. Micro-interacciones y Acabado

* Todo elemento interactivo (`button`, `a`, `input`, filas clicables) debe incluir:
  * Transición suave (`transition-colors duration-150` o `cubic-bezier(0.16, 1, 0.3, 1)`).
  * Estado `:hover` perceptible pero sutil (cambio de borde o ligera elevación de superficie).
  * Estado `:focus-visible` accesible con anillo limpio (`ring-2`).
* Usa indicadores visuales funcionales para estados (ej. punto de `6px` verde/ámbar/rojo junto al texto de estado en lugar de badges gigantes de colores chillones).
