<script lang="ts">
  import { onDestroy } from "svelte";
  import { ratioFromPointer, type DividerRect } from "$lib/layout-logic";

  let {
    dividers,
    onResize,
  }: { dividers: DividerRect[]; onResize: (splitId: string, ratio: number) => void } = $props();

  let rootEl = $state<HTMLElement | null>(null);
  let dragging = $state<string | null>(null);
  let stopDrag: (() => void) | null = null;

  function startDrag(splitId: string, e: PointerEvent) {
    if (!rootEl || e.button !== 0) return;
    e.preventDefault();
    stopDrag?.();
    const onMove = (ev: PointerEvent) => {
      if (!rootEl) return;
      // Read the divider at move time so the bounds follow window/panel resizes mid-drag.
      const divider = dividers.find((d) => d.splitId === splitId);
      if (!divider) return;
      const origin = rootEl.getBoundingClientRect();
      onResize(splitId, ratioFromPointer(divider, { x: ev.clientX - origin.left, y: ev.clientY - origin.top }));
    };
    const end = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      document.body.classList.remove("resizing", "resizing-row", "resizing-col");
      dragging = null;
      stopDrag = null;
    };
    stopDrag = end;
    dragging = splitId;
    const dir = dividers.find((d) => d.splitId === splitId)?.dir;
    document.body.classList.add("resizing", dir === "row" ? "resizing-row" : "resizing-col");
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
  }

  onDestroy(() => stopDrag?.());
</script>

<div class="dividers" bind:this={rootEl}>
  {#each dividers as d (d.splitId)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="divider {d.dir}"
      class:active={dragging === d.splitId}
      style:left="{d.rect.x}px"
      style:top="{d.rect.y}px"
      style:width="{d.rect.w}px"
      style:height="{d.rect.h}px"
      onpointerdown={(e) => startDrag(d.splitId, e)}
    ></div>
  {/each}
</div>

<style>
  .dividers {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 3;
  }

  .divider {
    position: absolute;
    pointer-events: auto;
    background: transparent;
    touch-action: none;
  }

  .divider.row {
    cursor: col-resize;
  }

  .divider.col {
    cursor: row-resize;
  }

  /* Wider invisible hit area than the 4px gap, without changing layout. */
  .divider::before {
    content: "";
    position: absolute;
  }

  .divider.row::before {
    inset: 0 -3px;
  }

  .divider.col::before {
    inset: -3px 0;
  }

  .divider:hover,
  .divider.active {
    background: var(--accent-subtle, rgba(148, 72, 248, 0.4));
  }

  :global(body.resizing.resizing-row) {
    cursor: col-resize;
  }

  :global(body.resizing.resizing-col) {
    cursor: row-resize;
  }
</style>
