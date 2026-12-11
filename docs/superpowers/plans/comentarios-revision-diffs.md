# Requirements

### Objetivo
Permitir anotar líneas durante la revisión de los diffs de archivos del worktree activo y consultar/copiar un resumen global de sus comentarios.

### Documentación de la iniciativa
La versión definitiva de este plan debe quedar en `docs/superpowers/plans/comentarios-revision-diffs.md`, dentro de la documentación del repositorio, y no depender de `.junie/plans` como ubicación final.

### Alcance funcional
- Añadir comentarios desde una línea del diff; cada comentario identifica el archivo, número de línea, lado (`old`/`new`) y texto.
- Mantener comentarios solo en memoria, agrupados por sesión de revisión del worktree, mientras la aplicación esté abierta.
- Mostrar un resumen global del worktree en un panel lateral derecho (colapsado por defecto) de la vista de diffs de archivos, con contador, eliminación individual, borrado total y copia.
- Copiar el resumen como lista YAML (un elemento por comentario) con campos `file`, `line`, `side` y `comment`.
- Si el diff se actualiza, conservar las referencias originales y no reanclar comentarios automáticamente. La aplicación no debe modificar los archivos ni el diff.
- Admitir comentarios en líneas eliminadas si la API de anotaciones ya permite referenciarlas sin una complejidad desproporcionada; no es requisito bloquear el resto de la feature por ello.

### Exclusiones
- Sin persistencia después de cerrar la aplicación, backend, base de datos ni cambios a Git.
- Sin comentarios en diffs de commits (`CommitDiffViewer.svelte`).
- Sin reanclaje automático de comentarios cuando cambian líneas o archivos.

# Technical Design

### Implementación actual relevante
- `src/routes/+page.svelte` mantiene estado temporal relacionado con pestañas; también coordina qué archivos y diffs se muestran.
- `src/lib/components/FileViewer.svelte` presenta el diff de un archivo del worktree; `CommitDiffViewer.svelte` es un flujo separado para diffs de commits.
- `src/lib/components/DiffViewer.svelte` usa `PierreCodeSurface.svelte` para renderizar el diff. `src/lib/pierre-diff-logic.ts` y `unit-tests/pierre-diff-logic.test.ts` son referencias para lógica aislada y testeable.
- `src/lib/terminal.ts` contiene el patrón de uso del portapapeles de Tauri.

### Decisiones y flujo
Crear una sesión temporal por worktree. La página mantiene las sesiones y entrega la sesión correspondiente al `FileViewer`; el resumen global usa esa misma sesión. El diff emite la acción de comentar y la ubicación, y la sesión conserva los comentarios aunque el visor recargue el diff.

```mermaid
graph LR
P[+page.svelte] --> W[Worktree review session]
W --> F[FileViewer]
F --> D[DiffViewer]
D --> S[PierreCodeSurface]
W --> U[Review summary]
U --> C[Tauri clipboard]
```

La ubicación conserva ruta relativa al worktree, número y lado original. Si cambia el diff no se intenta moverla a otra línea; el resumen sigue representando la ubicación anotada. Las líneas eliminadas se incorporan usando las anotaciones/lado antiguo que ofrezca `@pierre/diffs`; si el API no lo permite de forma directa, se conserva como mejora opcional en lugar de añadir lógica de anclaje propia.

### Cambios propuestos y ubicación
- Registrar la versión definitiva del plan en `docs/superpowers/plans/comentarios-revision-diffs.md`, conforme a la organización documental del repositorio.
- Añadir lógica/modelo temporal de sesión de revisión en `src/lib/review-comments-logic.ts`, siguiendo el patrón de lógica pura de `pierre-diff-logic.ts`; cubrir creación, eliminación, agrupación por worktree y serialización YAML.
- Añadir la interfaz del resumen global en `src/lib/components/ReviewCommentsSummary.svelte`.
- Actualizar `src/routes/+page.svelte` para crear y mantener sesiones por worktree, mostrar el resumen y conectar la sesión con el visor de archivos.
- Actualizar `src/lib/components/FileViewer.svelte` y `src/lib/components/DiffViewer.svelte` para entregar la ubicación seleccionada y mostrar/anotar comentarios en líneas.
- Extender `src/lib/components/PierreCodeSurface.svelte` solo si hace falta para conectar la API de anotaciones de Pierre; mantenerlo sin capacidad de editar el contenido.
- Añadir pruebas en `unit-tests/review-comments-logic.test.ts`. `CommitDiffViewer.svelte` queda fuera del flujo y no recibe la sesión.

# Testing

### Validación
- Pruebas unitarias de aislamiento entre worktrees, retención de comentarios al actualizar el diff, ubicación y lado de líneas, eliminación, serialización YAML (incluidos comentarios multilínea y casos de respaldo con comillas), cálculo de posición del popover con rutas/textos que contengan caracteres especiales o saltos de línea.
- Verificar que la vista de diffs de archivos permite añadir y consultar comentarios y que el resumen muestra comentarios de varios archivos del mismo worktree.
- Verificar que cambiar de worktree no mezcla sesiones, que cerrar/reabrir la aplicación no restaura comentarios y que los diffs de commits siguen sin ofrecer comentarios.
- Ejecutar `npm run check`, `npm run test:unit` y `npm run build`.

# Delivery Steps

### ✓ Step 1: Dejar el plan definitivo en la documentación del repositorio
La versión mantenible del plan de comentarios de revisión está disponible en `docs/superpowers/plans/comentarios-revision-diffs.md`.
- Registrar allí el plan aprobado, siguiendo la estructura de `docs/superpowers/plans/`.
- Conservar en el documento el alcance acordado: comentarios temporales por worktree, resumen global y exportación (inicialmente JSONL, ahora YAML; ver Step 11).

### ✓ Step 2: Crear sesiones temporales de revisión por worktree
La aplicación mantiene comentarios aislados por worktree y puede exportar una sesión (JSONL en este paso; YAML desde el Step 11).
- Añadir `src/lib/review-comments-logic.ts` con las operaciones de añadir, eliminar, consultar por worktree y serializar comentarios con archivo, línea, lado y texto.
- Crear y conservar las sesiones en memoria desde `src/routes/+page.svelte`, asociadas a la ruta del worktree y no al tab de diff reutilizable.
- Añadir `unit-tests/review-comments-logic.test.ts` para aislamiento entre worktrees, retención al actualizar datos del diff y serialización con caracteres especiales.

### ✓ Step 3: Conectar anotaciones a los diffs de archivos
El revisor puede asociar un comentario a una línea del diff de archivo sin habilitar edición ni alterar diffs de commits.
- Pasar la sesión del worktree desde `src/routes/+page.svelte` por `src/lib/components/FileViewer.svelte` hasta `src/lib/components/DiffViewer.svelte`.
- Usar las anotaciones/acciones de línea de `@pierre/diffs` mediante `DiffViewer.svelte` y, si es necesario, `PierreCodeSurface.svelte` para capturar número de línea y lado.
- Conservar la referencia original al refrescar el diff; admitir el lado eliminado si la API de anotaciones existente lo soporta directamente.
- Mantener `CommitDiffViewer.svelte` fuera de la integración y comprobar que el visor permanece de solo lectura.

### ✓ Step 4: Añadir resumen global y copia (JSONL, ver Step 11)
Desde la revisión del worktree se pueden consultar y copiar los comentarios de todos sus archivos.
- Añadir `src/lib/components/ReviewCommentsSummary.svelte` y conectarlo a la sesión activa desde `src/routes/+page.svelte`.
- Mostrar el total y la lista de comentarios con archivo, línea, lado y texto, con opción de eliminar comentarios.
- Copiar todos los comentarios (como JSONL en este paso) reutilizando el patrón del portapapeles de `src/lib/terminal.ts`.
- Verificar los flujos principales y ejecutar `npm run check`, `npm run test:unit` y `npm run build`.

### ✓ Step 5: Hacer visible el flujo de comentarios y corregir el resumen
La acción para añadir comentarios y la lista global resultan claras y legibles dentro de la vista del diff.
- Revisar el acceso actual para comentar líneas sin habilitar edición del diff.
- Corregir el contenedor y los estilos del resumen global para evitar que su contenido se recorte o se desborde.
- Validar con `npm run check`, `npm run test:unit` y `npm run build`.

### ✓ Step 6: Corregir la acción de comentario en el gutter
El botón `+` aparece de forma consistente en los diffs de archivos y no se confunde con los números de línea.
- Quitar la aclaración visible que explica el uso del botón `+`.
- Revisar cómo se generan acciones de línea en diffs de archivos nuevos y modificados, y corregir su visibilidad y posicionamiento.
- Validar los cambios con `npm run check`, `npm run test:unit` y `npm run build`.

### ✓ Step 7: Traducir las etiquetas y completar las acciones del resumen
El resumen de comentarios ofrece etiquetas en inglés, una acción clara para copiar y una forma de borrar toda la revisión.
- Cambiar a inglés las etiquetas añadidas para los comentarios de revisión.
- Rotular la acción de copia `Copy to clipboard`, sin mencionar el formato en el botón.
- Añadir un botón con icono de papelera para eliminar todos los comentarios del worktree activo.
- Validar con `npm run check`, `npm run test:unit`, `npm run build` y `git diff --check`.

### ✓ Step 8: Indicar y editar líneas ya comentadas
Las líneas con un comentario muestran un lápiz en lugar del botón `+` y permiten editar el comentario existente.
- Detectar comentarios existentes por archivo, número de línea y lado del diff.
- Cambiar el icono/acción del gutter a editar cuando la línea ya tenga comentario, precargar el formulario y conservar el ID al guardar; mantener `+` para líneas sin comentar.
- Validar que la actualización no duplica el comentario y que el diff permanece de solo lectura.
- `npm run check`, `npm run test:unit`, `npm run build` y `git diff --check` completados correctamente.

### ✓ Step 9: Corregir el icono de edición según la línea comentada
El lápiz solo aparece en la línea que tiene un comentario, tanto en ficheros nuevos como modificados.
- Usar la fila reportada por `onLineEnter` para determinar el número de línea y lado del gutter, y compartir la búsqueda exacta por archivo/línea/lado con el formulario.
- Probar la coincidencia del comentario para la línea, archivo y lado; el botón de edición abre la misma referencia que muestra el lápiz.
- `npm run check`, `npm run test:unit` (179), `npm run build` y `git diff --check` completados correctamente; aceptación visual manual verificada por el usuario.

### ✓ Step 10: Corregir la visibilidad del lápiz y simplificar el resumen
El resumen omite el aviso de temporalidad y no muestra un mensaje después de copiar; las líneas comentadas muestran el lápiz de forma consistente.
- Eliminar el texto de temporalidad y el feedback de copia exitosa del resumen; se conserva un mensaje solo cuando falla la copia.
- Consultar la fila activa con `getHoveredRow` y conservar la última referencia válida al salir de la línea para que el lápiz no cambie al interactuar con el gutter.
- `npm run check` (0 errores ni avisos), `npm run test:unit`, `npm run build` y `git diff --check` completados correctamente; la aceptación visual manual sigue pendiente.

### ✓ Step 11: Pulido de la experiencia de comentarios
Icono fiable, exportación YAML, popover anclado y panel lateral compacto.
- Icono del gutter: Pierre llama a `renderGutterUtility` en cada render pero conserva solo el primer elemento; se reutiliza un único botón por instancia para que el refresco del icono (`+`/lápiz) actúe siempre sobre el botón visible.
- Exportación: `serializeReviewComments` genera una lista YAML (`- file/line/side/comment`); escalares entre comillas dobles (JSON) y bloque `|-` para comentarios multilínea, con respaldo a comillas cuando el bloque sería ambiguo.
- Popover: sustituye al modal; aparece justo debajo de la línea (encima si no cabe) y se ajusta a los bordes con `computePopoverPosition` (función pura con tests). Foco automático en el `textarea` una vez posicionado, Esc cierra y Ctrl/⌘+Enter guarda; un clic fuera cierra solo si no hay cambios.
- Resumen: panel lateral derecho de 240 px, colapsado por defecto, con contador, iconos de copiar (con confirmación visual de 2 s), borrar todo y ocultar; lista compacta con eliminación individual al pasar el ratón.
- `npm run check` (0 errores ni avisos), `npm run test:unit` (187) y `npm run build` completados correctamente; la aceptación visual manual sigue pendiente.
