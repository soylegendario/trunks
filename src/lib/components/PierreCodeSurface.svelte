<script lang="ts">
  import { onMount } from "svelte";
  import type { WorkerPoolManager } from "@pierre/diffs/worker";

  let {
    diff,
    file,
  }: {
    diff?: string;
    file?: { name: string; contents: string };
  } = $props();

  let host: HTMLDivElement;
  let ready = $state(false);
  let fallbackText = $state<string | null>(null);
  let FileDiffClass: typeof import("@pierre/diffs").FileDiff | undefined;
  let FileClass: typeof import("@pierre/diffs").File | undefined;
  let parsePatch: typeof import("$lib/pierre-diff-logic").parseUnifiedPatch | undefined;
  let workerPool: WorkerPoolManager | undefined;
  let releaseWorkerPool: (() => void) | undefined;
  let instances: Array<{ cleanUp: (recycle?: boolean) => void }> = [];

  function clearRenderedSurface() {
    for (const instance of instances) instance.cleanUp();
    instances = [];
    host?.replaceChildren();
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
        },
        pool
      );
      instances.push(instance);
      instance.render({ file: fileContents, containerWrapper: container });
    } catch (error) {
      console.error("Failed to render file with Pierre:", error);
      clearRenderedSurface();
      fallbackText = fileContents.contents;
    }
  }

  onMount(() => {
    let active = true;

    void Promise.all([
      import("@pierre/diffs"),
      import("$lib/pierre-diff-logic"),
      import("$lib/pierre-diff-worker"),
    ])
      .then(([diffs, parser, worker]) => {
        if (!active) return;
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
        if (active) ready = true;
      });

    return () => {
      active = false;
      ready = false;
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
      renderFile(currentFile);
    } else if (currentDiff !== undefined) {
      renderPatch(currentDiff);
    } else {
      clearRenderedSurface();
      fallbackText = null;
    }
  });
</script>

<div class="diff">
  <div class="surface" bind:this={host}></div>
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