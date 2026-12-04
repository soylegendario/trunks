<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { TerminalSession } from "./terminal";
  import type { Rect } from "./layout-logic";

  interface Props {
    session: TerminalSession;
    /** Active tab of its pane. */
    isActive: boolean;
    /** Its pane is the focused pane. */
    focused: boolean;
    /** Body rectangle of its pane in px, or null when the tab is outside the current layout. */
    rect: Rect | null;
    /** Keyboard focus entered this terminal (click or programmatic; xterm's textarea bubbles focusin). */
    onFocusIn?: () => void;
  }

  let { session, isActive, focused, rect, onFocusIn }: Props = $props();
  let container: HTMLDivElement | null = $state(null);

  let shown = $derived(isActive && rect !== null);
  // Primitive key: the rect object is rebuilt on every layout pass, its size is not.
  let size = $derived(rect ? `${rect.w}x${rect.h}` : "");

  onMount(() => {
    if (!container) return;

    const stopXtermContextMenu = (event: MouseEvent) => {
      event.stopPropagation();
    };
    const isWindows = /Windows/i.test(navigator.userAgent);

    if (isWindows) container.addEventListener("contextmenu", stopXtermContextMenu, true);
    void session.mount(container);

    return () => {
      if (isWindows) container?.removeEventListener("contextmenu", stopXtermContextMenu, true);
    };
  });

  // Becoming visible (or its pane gaining focus): fit once laid out, take focus only in the focused pane.
  $effect(() => {
    if (!shown) return;
    const takeFocus = focused;
    requestAnimationFrame(() => {
      session.fit();
      if (takeFocus) session.terminal.focus();
    });
  });

  // Resizes (window, side panels, splits): debounced so only the settled size reaches the PTY.
  $effect(() => {
    if (!size) return;
    if (untrack(() => shown)) session.scheduleFit();
  });
</script>

<div
  class="terminal-wrapper"
  class:active={shown}
  style:display={shown ? "block" : "none"}
  style:left={rect ? `${rect.x}px` : null}
  style:top={rect ? `${rect.y}px` : null}
  style:width={rect ? `${rect.w}px` : null}
  style:height={rect ? `${rect.h}px` : null}
  onfocusin={onFocusIn}
>
  <div class="terminal-container" bind:this={container}></div>
</div>

<style>
  .terminal-wrapper {
    position: absolute;
    /* xterm's internal z-indexed layers stay below the dividers (3) and the drop highlight (4). */
    isolation: isolate;
    overflow: hidden;
    background-color: #11111b;
    scrollbar-width: none;
  }

  .terminal-container {
    width: 100%;
    height: 100%;
    scrollbar-width: none;
  }

  :global(.terminal-container .xterm) {
    padding: 6px;
    height: 100%;
  }

  :global(.terminal-container .xterm-viewport) {
    background-color: #11111b !important;
    scrollbar-width: none;
    -ms-overflow-style: none;
  }

  :global(.terminal-container .xterm-viewport::-webkit-scrollbar),
  :global(.terminal-container ::-webkit-scrollbar),
  :global(.terminal-wrapper ::-webkit-scrollbar) {
    display: none;
    width: 0;
    height: 0;
  }
</style>
