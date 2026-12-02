<script lang="ts">
  import { onMount } from "svelte";
  import type { WorkerPoolManager } from "@pierre/diffs/worker";

  let { diff }: { diff: string } = $props();

  let host: HTMLDivElement;
  let ready = $state(false);
  let fallbackPatch = $state<string | null>(null);
  let FileDiffClass: typeof import("@pierre/diffs").FileDiff | undefined;
  let parsePatch: typeof import("$lib/pierre-diff-logic").parseUnifiedPatch | undefined;
  let workerPool: WorkerPoolManager | undefined;
  let releaseWorkerPool: (() => void) | undefined;
  let instances: Array<{ cleanUp: () => void }> = [];

  function clearRenderedDiffs() {
    for (const instance of instances) instance.cleanUp();
    instances = [];
    host?.replaceChildren();
  }

  function renderPatch(patch: string) {
    clearRenderedDiffs();
    fallbackPatch = null;

    if (!patch) return;

    const Diff = FileDiffClass;
    const parse = parsePatch;
    const pool = workerPool;
    if (!Diff || !parse || !pool) {
      fallbackPatch = patch;
      return;
    }

    try {
      const fileDiffs = parse(patch);
      if (fileDiffs.length === 0) {
        fallbackPatch = patch;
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
      clearRenderedDiffs();
      fallbackPatch = patch;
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
      clearRenderedDiffs();
      releaseWorkerPool?.();
      releaseWorkerPool = undefined;
      workerPool = undefined;
      FileDiffClass = undefined;
      parsePatch = undefined;
    };
  });

  $effect(() => {
    const patch = diff;
    if (ready) renderPatch(patch);
  });
</script>

<div class="diff">
  <div class="surface" bind:this={host}></div>
  {#if fallbackPatch !== null}
    <pre class="fallback">{fallbackPatch}</pre>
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
  .surface { min-height: 0; }
  :global(.file-diff) { min-width: 0; }
  .fallback {
    margin: 0;
    min-width: max-content;
    overflow: auto;
    font-family: "SF Mono", Menlo, Consolas, monospace;
    font-size: 11px;
    line-height: 1.45;
    white-space: pre;
  }
</style>