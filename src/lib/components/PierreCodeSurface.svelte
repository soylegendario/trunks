<script lang="ts">
  import { onMount } from "svelte";
  import type { WorkerPoolManager } from "@pierre/diffs/worker";
  import type { FileScrollOffset } from "$lib/file-view-logic";

  let {
    diff,
    file,
    editFile = false,
    onFileChange,
    scrollPosition = { top: 0, left: 0 },
    onScrollPositionChange,
  }: {
    diff?: string;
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
  let parsePatch: typeof import("$lib/pierre-diff-logic").parseUnifiedPatch | undefined;
  let fileInstance: import("@pierre/diffs").File | undefined;
  let renderedFile: { name: string; contents: string } | undefined;
  let surfaceActive = false;
  let detachEditor: (() => void) | undefined;
  let editorRequest = 0;
  let editorStarting = false;
  let editError = $state<string | null>(null);
  let workerPool: WorkerPoolManager | undefined;
  let releaseWorkerPool: (() => void) | undefined;
  let instances: Array<{ cleanUp: (recycle?: boolean) => void }> = [];

  function clearRenderedSurface() {
    finishEditing();
    for (const instance of instances) instance.cleanUp();
    instances = [];
    fileInstance = undefined;
    renderedFile = undefined;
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

        const instance = new Diff(
          {
            theme: "trunks-diff",
            diffStyle: "unified",
          },
          pool
        );
        instances.push(instance);
        instance.render({ fileDiff, containerWrapper: container });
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
          theme: "trunks-diff",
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
      import("$lib/pierre-diff-logic"),
      import("$lib/pierre-diff-worker"),
    ])
      .then(([diffs, parser, worker]) => {
        if (!surfaceActive) return;
        FileDiffClass = diffs.FileDiff;
        FileClass = diffs.File;
        parsePatch = parser.parseUnifiedPatch;
        const lease = worker.acquirePierreDiffWorkerPool();
        workerPool = lease.pool;
        releaseWorkerPool = lease.release;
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
      releaseWorkerPool?.();
      releaseWorkerPool = undefined;
      workerPool = undefined;
      FileDiffClass = undefined;
      FileClass = undefined;
      parsePatch = undefined;
    };
  });

  $effect(() => {
    const currentDiff = diff;
    const currentFile = file;
    if (!ready) return;
    if (currentFile) {
      if (editFile) return;
      if (
        renderedFile?.name === currentFile.name &&
        renderedFile.contents === currentFile.contents
      ) return;
      renderFile(currentFile);
    } else if (currentDiff !== undefined) {
      renderPatch(currentDiff);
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

  function handleScroll() {
    if (scrollContainer) {
      onScrollPositionChange?.({ top: scrollContainer.scrollTop, left: scrollContainer.scrollLeft });
    }
  }
</script>

<div class="diff" bind:this={scrollContainer} onscroll={handleScroll}>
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
    background: #11111b;
    color: #c9d1d9;
    --diffs-background: #11111b;
    --diffs-foreground: #c9d1d9;
    --diffs-token-keyword: var(--accent-primary, #ff7b72);
    --diffs-token-function: var(--accent-primary, #d2a8ff);
    user-select: text;
  }
  .surface { flex: 1; min-height: 0; }
  .edit-error { flex-shrink: 0; padding: 8px 12px; color: #ffa198; font-size: 12px; }
  :global(.file-diff) { min-width: 0; }
  :global(.file-surface) { min-width: 0; }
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