# Guía de estilos de Finanzas Lit

Consulta esta guía antes de crear una vista o modificar un componente. El tema es oscuro, con superficies neutras y color para comunicar datos y estados. Mantén esta guía y las variables sincronizadas cuando cambie una convención compartida.

## Dónde trabajar

| Archivo | Responsabilidad |
| --- | --- |
| [variables.css](../src/styles/variables.css) | Valores compartidos de color, tipografía, espacio, bordes, radios, foco y sombras. |
| [index.css](../src/index.css) | Base del documento, fuente, desplazamiento y foco de teclado. |
| [App.css](../src/App.css) | Estructura general y clases compartidas para secciones, tablas, controles y estados. |
| [Componentes](../src/components/) y [secciones](../src/components/sections/) | Reglas específicas en el CSS del componente, importado desde su archivo TSX. |

1. Busca primero un componente o clase que ya resuelva el caso.
2. Usa CSS nativo y nombres BEM en inglés. Por ejemplo, `.card-picker`, `.card-picker__item` y `.button--secondary`. Para un estado accesible, usa el atributo que ya lo expresa, como `[aria-current="true"]`.
3. Modifica la regla que define el estilo. Evita añadir una segunda versión al final de la hoja. Reserva los estilos en línea para valores realmente dinámicos, como el ancho de una barra de progreso.
4. Si varias vistas necesitan un valor nuevo, define una variable por su función en `variables.css` y documenta su uso aquí. Los alias de compatibilidad se conservan para estilos existentes.

## Bordes, esquinas y elevación

Elige la variable por la función del elemento. Las variables `--border-*` incluyen grosor, estilo y color. Aplícalas a `border` o a un lado concreto. Para cambiar solo el color de un estado usa `border-color` con una variable `--color-*`.

| Uso | Borde | Radio |
| --- | --- | --- |
| Sección principal o grupo de métricas | `--border-card` · secundario | `--radius-card` · 10 px |
| Panel interior, resumen de instrumento o grupo de filtros | `--border-panel` · sutil | `--radius-panel` · 8 px |
| Botón, buscador, campo, selector o día del calendario | `--border-control` · secundario | `--radius-control` · 8 px |
| Menú lateral y selector de tarjetas de crédito y débito | Indicador izquierdo en la opción activa y borde primario en ambos buscadores | `--radius-nav` · 4 px |
| Botón de movimiento rápido del menú | Mismo color que el fondo del botón | `--radius-nav-action` · 9 px |
| Modal o panel desplegable | `--border-overlay` · primario | `--radius-card` · 10 px |
| Separación entre filas, columnas o bloques | `--border-divider` | Sin redondeo |
| Estado vacío enmarcado | `--border-empty` · discontinuo | `--radius-panel` |
| Etiqueta o barra de progreso | Según el estado | `--radius-pill` |
| Punto, indicador de carga o botón circular | Según su función | `--radius-circle` |

- Los bordes estructurales miden 1 px. Para secciones contiguas usa un solo separador. Si un grupo ya tiene marco exterior, deja sus celdas interiores sin borde ni radio y usa divisores, como en las métricas de Resumen.
- Aplica `--shadow-card` a contenedores principales y superficies flotantes. Deja los paneles interiores sin sombra. Los modales usan `--color-overlay` en `::backdrop`.
- El menú y el selector de tarjetas comparten las reglas de [App.css](../src/App.css). Cada opción reserva un borde izquierdo real de 3 px. La opción activa usa `--color-nav-indicator` sobre `--color-nav-active`, con los demás bordes transparentes. Evita simular la franja con una sombra interior porque cambia la curva de las esquinas.
- Las opciones de ambas listas y el botón de movimiento rápido muestran un borde claro y un halo de foco con `--color-nav-focus`. Deja espacio para el halo dentro de las listas desplazables.
- Los botones de texto, las pestañas y los segmentos pueden compartir un marco o prescindir de él. Conserva el subrayado activo de las pestañas. Los trazos de iconos, la rueda de carga y la barra de desplazamiento tienen geometría propia.

## Color y significado

| Contexto | Variables y criterio |
| --- | --- |
| Fondo y navegación | `--color-bg-app`, `--color-bg-sidebar` y la familia `--color-nav-*`. |
| Superficies | `--color-bg-panel` para la sección, `--color-bg-section` o `--color-bg-subtle` para el interior y `--color-bg-panel-2` para un bloque destacado. |
| Texto | `--color-text-primary` para contenido, `--color-text-secondary` para etiquetas, `--color-text-muted` para ayuda y `--color-text-inverse` sobre acciones claras. |
| Controles | `--color-input-bg`, `--color-control-bg`, `--color-control-hover`, `--color-control-pressed` y `--color-control-disabled`. |
| Estados | Familias `--color-positive`, `--color-negative`, `--color-warning` y `--color-info`. Combina el color de texto con sus variantes `-soft` de fondo y `-border` de borde. |
| Importes | `--color-income`, `--color-expense`, `--color-debt`, `--color-savings` y `--color-credit` según el dato. Acompaña el color con texto, signo o etiqueta. |
| Gráficas | Usa Recharts y la familia `--color-chart-*` para series, ejes, cuadrícula y ayudas emergentes. Reutiliza el estilo global de `.recharts-default-tooltip`. |

## Tipografía y espaciado

- La interfaz hereda `--font-base`. Reutiliza `.card__title` para títulos de sección (24 px, peso 600), `.mini-card__title` para subtítulos de panel (18 px, peso 600) y `.card__subtitle` para descripciones (14 px). Usa 12 px para metadatos breves.
- Formatea los importes con `formatCurrency` de [appHelpers.ts](../src/app/appHelpers.ts) y las fechas con `formatIsoDate`. Alinea las columnas numéricas y aplica `font-variant-numeric: tabular-nums` a los importes. El proceso principal entrega los cálculos financieros.
- Usa los textos del catálogo con `t()` y mantén las traducciones en español e inglés. Permite que los textos largos se ajusten sin tapar importes ni acciones.

| Variable | Tamaño | Uso habitual |
| --- | --- | --- |
| `--space-1` | 8 px | Texto e icono, controles relacionados |
| `--space-2` | 16 px | Separación de campos y relleno compacto |
| `--space-3` | 24 px | Bloques de contenido y paneles interiores |
| `--space-4` | 32 px | Márgenes de la vista y secciones amplias |
| `--space-5` | 48 px | Estados de carga o vacíos |

## Componentes e interacción

- **Acciones.** Usa [ActionButton](../src/components/ActionButton.tsx) con iconos Lucide y una etiqueta traducida, también en modo `iconOnly`. Combina `.button` con `.button--primary`, `.button--secondary` o `.button--danger`. Reserva el último para acciones destructivas.
- **Formularios.** Reutiliza [FormModal](../src/components/FormModal.tsx), `.form-grid`, `.form-grid__field`, `.form-grid__input` y `.form-grid__actions`. Asocia cada etiqueta al campo mediante `htmlFor` e `id`. Usa `NumberInput` para valores numéricos.
- **Tablas y filtros.** Envuelve `.table` en `.table-wrap` para contener el desplazamiento horizontal. Usa `.table__amount` para importes y `.table__actions` para acciones. Reutiliza `FilterOptions` y `FilterChips` para selección y filtros aplicados.
- **Estados.** Usa `.message` y su modificador para mensajes, `.badge` o `.status-pill` para etiquetas y `Loader` para la carga. Expón errores con `role="alert"` y confirmaciones con `role="status"`.
- **Foco.** El foco de teclado se define en `index.css` mediante `--focus-outline`. Mantén el contorno visible al navegar con Tab y Mayús+Tab. Si el desplazamiento lo recorta, ajusta localmente `outline-offset`, como en las pestañas de crédito. Distingue el foco temporal de la selección persistente.
- **Puntero.** Para destacar un control al pasar el puntero usa `--color-border-primary` y el fondo de interacción correspondiente. Mantén el grosor del borde para evitar saltos. Respeta los estados deshabilitados.

## Ejemplo de un panel interior

Reutiliza `.mini-card` cuando su estructura sea suficiente. Si necesitas un componente propio, sigue el mismo patrón.

```css
.payment-preview {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-2);
  border: var(--border-panel);
  border-radius: var(--radius-panel);
  background: var(--color-bg-subtle);
  color: var(--color-text-primary);
}

.payment-preview__total {
  padding-top: var(--space-1);
  border-top: var(--border-divider);
  font-variant-numeric: tabular-nums;
}
```

## Adaptación y verificación

- Usa Grid o Flexbox y `minmax(0, 1fr)` o `min-width: 0` para contenido flexible. Prefiere `@container` cuando el ancho del panel determine la distribución. Usa `@media` para cambios de la ventana completa.
- En [CardPicker](../src/components/CardPicker.css), el selector lateral de 240 a 280 px pasa a desplegable a 1220 px o menos. El buscador se mantiene separado de la lista desplazable.
- Prueba la ventana inicial de 1366 × 840 y la mínima de 900 × 620. Revisa nombres largos, importes grandes, listas vacías y llenas, estados activos, errores, teclado y cierre de modales. Usa datos ficticios y una base temporal.
- Ejecuta `pnpm run check` y comprueba visualmente las vistas afectadas. Si cambias una regla global, incluye Resumen, tarjetas, formularios, tablas y calendario en la revisión.
