<script lang="ts">
  import { onMount } from "svelte";
  import type { DiffLineAnnotation } from "@pierre/diffs";
  import type { WorkerPoolManager } from "@pierre/diffs/worker";
  import { PIERRE_THEME, PIERRE_THEME_BACKGROUND } from "#lib/pierre-theme.ts";
  import type { FileScrollOffset } from "#lib/file-view-logic.ts";
  import { findReviewComment, type ReviewComment, type ReviewCommentSide } from "#lib/review-comments-logic.ts";

  type ReviewAnnotationMetadata = { comments: ReviewComment[] };
  type RenderedSurfaceInstance = {
    cleanUp: (recycle?: boolean) => void;
  };

  let {
    diff,
    path,
    reviewComments = [],
    onRequestComment,
    file,
    editFile = false,
    onFileChange,
    scrollPosition = { top: 0, left: 0 },
    onScrollPositionChange,
  }: {
    diff?: string;
    path?: string;
    reviewComments?: ReviewComment[];
    onRequestComment?: (line: number, side: ReviewCommentSide, anchor: DOMRect) => void;
    file?: { name: string; contents: string };
    editFile?: boolean;
    onFileChange?: (content: string) => void;
    scrollPosition?: FileScrollOffset;
    onScrollPositionChange?: (position: FileScrollOffset) => void;
  } = $props();

  let host: HTMLDivElement;
  let scrollContainer = $state<HTMLDivElement | null>(null);
  let ready = $state(false);
  let fallbackText = $state<string | null>(null);
  let FileDiffClass: typeof import("@pierre/diffs").FileDiff | undefined;
  let FileClass: typeof import("@pierre/diffs").File | undefined;
  let parsePatch: typeof import("#lib/pierre-diff-logic.ts").parseUnifiedPatch | undefined;
  let fileInstance: import("@pierre/diffs").File | undefined;
  let renderedFile: { name: string; contents: string } | undefined;
  let surfaceActive = false;
  let detachEditor: (() => void) | undefined;
  let editorRequest = 0;
  let editorStarting = false;
  let editError = $state<string | null>(null);
  let workerPool: WorkerPoolManager | undefined;
  let instances: RenderedSurfaceInstance[] = [];
  let refreshGutterActions: Array<() => void> = [];
  let diffInstances: Array<{
    setLineAnnotations: (annotations: DiffLineAnnotation<ReviewAnnotationMetadata>[]) => void;
  }> = [];
  let renderedDiff: string | undefined;
  let renderedCanComment: boolean | undefined;

  function reviewLineAnnotations(): DiffLineAnnotation<ReviewAnnotationMetadata>[] {
    const byLocation = new Map<string, {
      lineNumber: number;
      side: "deletions" | "additions";
      comments: ReviewComment[];
    }>();
    for (const comment of reviewComments) {
      if (comment.file !== path || comment.line < 1) continue;
      const side = comment.side === "old" ? "deletions" : "additions";
      const key = `${side}:${comment.line}`;
      const group = byLocation.get(key) ?? { lineNumber: comment.line, side, comments: [] };
      group.comments.push(comment);
      byLocation.set(key, group);
    }
    return [...byLocation.values()].map(({ lineNumber, side, comments }) => ({
      lineNumber,
      side,
      metadata: { comments },
    }));
  }

  function updateReviewAnnotations() {
    const annotations = reviewLineAnnotations();
    for (const instance of diffInstances) instance.setLineAnnotations(annotations);
    for (const refresh of refreshGutterActions) refresh();
  }

  function clearRenderedSurface() {
    finishEditing();
    for (const instance of instances) instance.cleanUp();
    instances = [];
    refreshGutterActions = [];
    diffInstances = [];
    fileInstance = undefined;
    renderedFile = undefined;
    renderedDiff = undefined;
    renderedCanComment = undefined;
    host?.replaceChildren();
  }

  function finishEditing() {
    editorRequest += 1;
    const detach = detachEditor;
    detachEditor = undefined;
    detach?.();
  }

  async function startEditing() {
    if (detachEditor || editorStarting || !fileInstance) return;
    editorStarting = true;
    const request = ++editorRequest;
    const instance = fileInstance;
    try {
      const { Editor } = await import("@pierre/diffs/edit");
      await instance.prepareForEditing();
      if (!surfaceActive || request !== editorRequest || !editFile || instance !== fileInstance) return;
      const editor = new Editor("file");
      detachEditor = editor.edit(instance);
      editError = null;
    } catch (error) {
      if (request === editorRequest) editError = `Could not start editing: ${String(error)}`;
    } finally {
      editorStarting = false;
      if (editFile && !detachEditor && request !== editorRequest) void startEditing();
    }
  }

  function renderPatch(patch: string) {
    clearRenderedSurface();
    fallbackText = null;
    renderedDiff = patch;
    renderedCanComment = !!onRequestComment;

    if (!patch) return;

    const Diff = FileDiffClass;
    const parse = parsePatch;
    const pool = workerPool;
    if (!Diff || !parse || !pool) {
      fallbackText = patch;
      return;
    }

    try {
      const fileDiffs = parse(patch);
      if (fileDiffs.length === 0) {
        fallbackText = patch;
        return;
      }

      for (const fileDiff of fileDiffs) {
        const container = document.createElement("div");
        container.className = "file-diff";
        host.appendChild(container);
        let hoveredRow: { lineNumber: number; side: ReviewCommentSide } | null = null;
        let refreshGutterAction = () => {};
        let gutterButton: HTMLButtonElement | undefined;

        const instance = new Diff<ReviewAnnotationMetadata>(
          {
            theme: PIERRE_THEME,
            diffStyle: "unified",
            enableGutterUtility: !!onRequestComment,
            renderGutterUtility: onRequestComment
              ? (getHoveredRow) => {
                  // Pierre calls this on every render but keeps only the first element it
                  // receives. Reuse one button so refreshGutterAction always targets the live one.
                  if (gutterButton) return gutterButton;
                  const button = document.createElement("button");
                  gutterButton = button;
                  button.className = "trunks-review-comment-action";
                  button.type = "button";
                  button.setAttribute("data-utility-button", "");
                  const getCurrentRow = () => {
                    const row = getHoveredRow();
                    if (row) {
                      hoveredRow = {
                        lineNumber: row.lineNumber,
                        side: row.side === "deletions" ? "old" : "new",
                      };
                    }
                    return hoveredRow;
                  };
                  refreshGutterAction = () => {
                    const row = getCurrentRow();
                    const hasComment = row !== null &&
                      findReviewComment(reviewComments, path, row.lineNumber, row.side) !== undefined;
                    button.replaceChildren();
                    if (hasComment) {
                      const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                      icon.setAttribute("viewBox", "0 0 16 16");
                      icon.setAttribute("aria-hidden", "true");
                      const pencil = document.createElementNS("http://www.w3.org/2000/svg", "path");
                      pencil.setAttribute("d", "m11.5 2.5 2 2M3 13l1.1-3.7 7.3-7.3a1.4 1.4 0 0 1 2 2l-7.3 7.3L3 13z");
                      icon.appendChild(pencil);
                      button.appendChild(icon);
                    } else {
                      button.textContent = "+";
                    }
                    const label = hasComment ? "Edit review comment" : "Add review comment";
                    button.title = label;
                    button.setAttribute("aria-label", label);
                  };
                  refreshGutterActions.push(refreshGutterAction);
                  refreshGutterAction();
                  button.addEventListener("pointerenter", refreshGutterAction);
                  button.addEventListener("pointermove", refreshGutterAction);
                  button.addEventListener("focus", refreshGutterAction);
                  button.addEventListener("click", (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const row = getCurrentRow();
                    if (!row) return;
                    onRequestComment(row.lineNumber, row.side, button.getBoundingClientRect());
                  });
                  return button;
                }
              : undefined,
            onLineEnter: ({ lineNumber, annotationSide }) => {
              restoreScrollAfterGutterMove();
              hoveredRow = { lineNumber, side: annotationSide === "deletions" ? "old" : "new" };
              refreshGutterAction();
            },
            onLineLeave: () => {
              refreshGutterAction();
            },
            renderAnnotation: (annotation) => {
              const wrapper = document.createElement("div");
              wrapper.className = "trunks-review-comment-annotation";
              for (const comment of annotation.metadata.comments) {
                const entry = document.createElement("p");
                entry.className = "trunks-review-comment-entry";
                entry.textContent = comment.comment;
                wrapper.appendChild(entry);
              }
              return wrapper;
            },
          },
          pool
        );
        instances.push(instance);
        diffInstances.push(instance);
        instance.render({
          fileDiff,
          containerWrapper: container,
          lineAnnotations: reviewLineAnnotations(),
        });
      }
    } catch (error) {
      console.error("Failed to render Git patch with Pierre:", error);
      clearRenderedSurface();
      fallbackText = patch;
    }
  }

  function renderFile(fileContents: { name: string; contents: string }) {
    clearRenderedSurface();
    fallbackText = null;

    const File = FileClass;
    const pool = workerPool;
    if (!File || !pool) {
      fallbackText = fileContents.contents;
      return;
    }

    try {
      const container = document.createElement("div");
      container.className = "file-surface";
      host.appendChild(container);

      const instance = new File(
        {
          theme: PIERRE_THEME,
          disableFileHeader: true,
          unsafeCSS: `::selection {
            background-color: color-mix(in srgb, var(--accent-primary, #9161d4) 45%, transparent) !important;
            color: #fff !important;
          }`,
          onEditChange: (event) => onFileChange?.(event.file.contents),
          onEditComplete: (event) => {
            event.file.cacheKey = `trunks-file-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            onFileChange?.(event.file.contents);
            return "accept";
          },
        },
        pool
      );
      instances.push(instance);
      fileInstance = instance;
      renderedFile = fileContents;
      editError = null;
      instance.render({ file: fileContents, containerWrapper: container });
    } catch (error) {
      console.error("Failed to render file with Pierre:", error);
      clearRenderedSurface();
      fallbackText = fileContents.contents;
    }
  }

  onMount(() => {
    surfaceActive = true;

    void Promise.all([
      import("@pierre/diffs"),
      import("#lib/pierre-diff-logic.ts"),
      import("#lib/pierre-diff-worker.ts"),
    ])
      .then(([diffs, parser, worker]) => {
        if (!surfaceActive) return;
        FileDiffClass = diffs.FileDiff;
        FileClass = diffs.File;
        parsePatch = parser.parseUnifiedPatch;
        workerPool = worker.getPierreDiffWorkerPool();
        ready = true;
      })
      .catch((error: unknown) => {
        console.error("Failed to initialize Pierre diff viewer:", error);
        if (surfaceActive) ready = true;
      });

    return () => {
      surfaceActive = false;
      ready = false;
      finishEditing();
      clearRenderedSurface();
      workerPool = undefined;
      FileDiffClass = undefined;
      FileClass = undefined;
      parsePatch = undefined;
    };
  });

  $effect(() => {
    const currentDiff = diff;
    const currentFile = file;
    const currentCanComment = !!onRequestComment;
    void reviewComments;
    void path;
    if (!ready) return;
    if (currentFile) {
      if (editFile) return;
      if (
        renderedFile?.name === currentFile.name &&
        renderedFile.contents === currentFile.contents
      ) return;
      renderFile(currentFile);
    } else if (currentDiff !== undefined) {
      if (renderedDiff === currentDiff && renderedCanComment === currentCanComment) updateReviewAnnotations();
      else renderPatch(currentDiff);
    } else {
      clearRenderedSurface();
      fallbackText = null;
    }
  });

  $effect(() => {
    const shouldEdit = editFile;
    void ready;
    if (!shouldEdit) {
      finishEditing();
    } else if (ready && fileInstance) {
      void startEditing();
    }
  });

  $effect(() => {
    const container = scrollContainer;
    const position = scrollPosition;
    if (!container) return;
    if (container.scrollTop !== position.top) container.scrollTop = position.top;
    if (container.scrollLeft !== position.left) container.scrollLeft = position.left;
  });

  // Pierre moves its gutter-utility container into the hovered line's number cell right before
  // calling onLineEnter. On WebKit (Tauri on macOS) that DOM move clamps the scroller to 0
  // (https://bugs.webkit.org/show_bug.cgi?id=308027), so remember the real offset before Pierre
  // handles the pointer event and put it back once the button has moved.
  let pointerScrollTop = 0;

  function rememberScrollBeforeHover() {
    if (scrollContainer) pointerScrollTop = scrollContainer.scrollTop;
  }

  function restoreScrollAfterGutterMove() {
    if (scrollContainer && scrollContainer.scrollTop !== pointerScrollTop) {
      scrollContainer.scrollTop = pointerScrollTop;
    }
  }

  function handleScroll() {
    if (scrollContainer) {
      onScrollPositionChange?.({ top: scrollContainer.scrollTop, left: scrollContainer.scrollLeft });
    }
  }
</script>

<div class="diff" style:background={PIERRE_THEME_BACKGROUND} bind:this={scrollContainer} onscroll={handleScroll} onpointermovecapture={rememberScrollBeforeHover}>
  <div class="surface" bind:this={host}></div>
  {#if editError}
    <div class="edit-error" role="alert">{editError}</div>
  {/if}
  {#if fallbackText !== null}
    <pre class="fallback">{fallbackText}</pre>
  {/if}
</div>

<style>
  .diff {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow: auto;
    user-select: text;
  }
  .surface { flex: 1; min-height: 0; }
  .edit-error { flex-shrink: 0; padding: 8px 12px; color: #ffa198; font-size: 12px; }
  :global(.file-diff) { min-width: 0; }
  :global(.file-surface) { min-width: 0; }
  :global(.trunks-review-comment-action) {
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
    width: 1lh;
    height: 1lh;
    margin-right: calc(-1lh + 1ch);
    border: 1px solid var(--accent-primary, #9161d4);
    border-radius: 4px;
    background: #1e1e2e;
    color: #cdd6f4;
    font-size: var(--diffs-font-size, 13px);
    line-height: var(--diffs-line-height, 20px);
    z-index: 4;
    touch-action: none;
    cursor: pointer;
  }
  :global(.trunks-review-comment-action:hover) { background: var(--accent-primary, #9161d4); color: #fff; }
  :global(.trunks-review-comment-action svg) {
    width: 0.9em;
    height: 0.9em;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  :global(.trunks-review-comment-annotation) {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px 10px;
    border-left: 2px solid var(--accent-primary, #9161d4);
    background: rgb(145 97 212 / 10%);
    color: #cdd6f4;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 12px;
    white-space: pre-wrap;
  }
  :global(.trunks-review-comment-entry) { margin: 0; }
  .fallback {
    flex: 1;
    min-height: 0;
    margin: 0;
    min-width: max-content;
    overflow: auto;
    font-family: "SF Mono", Menlo, Consolas, monospace;
    font-size: 11px;
    line-height: 1.45;
    white-space: pre;
  }
</style>
