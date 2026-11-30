<script lang="ts" module>
  import type { TerminalTab } from "$lib/terminal";
  import type { FileTab } from "$lib/center-tab-logic";

  export type PaneBarItem =
    | { kind: "terminal"; tab: TerminalTab }
    | { kind: "file"; file: FileTab }
    | { kind: "ephemeral"; id: string; title: string };

  export function paneBarItemId(item: PaneBarItem): string {
    if (item.kind === "terminal") return item.tab.id;
    if (item.kind === "file") return item.file.id;
    return item.id;
  }
</script>

<script lang="ts">
  interface Props {
    items: PaneBarItem[];
    activeIndex: number;
    focused: boolean;
    onSelect(index: number): void;
    onClose(item: PaneBarItem): void;
    onNewTerminal(): void;
    onStartShell(id: string): void;
    onRestart(id: string): void;
    /** Opens an ephemeral shell beside this pane: row = to the right, col = below. */
    onSplit(dir: "row" | "col"): void;
    /** A press on a draggable tab (terminal or read-only), never from one of its buttons. */
    onTabPointerDown(item: PaneBarItem, e: PointerEvent): void;
  }

  let {
    items,
    activeIndex,
    focused,
    onSelect,
    onClose,
    onNewTerminal,
    onStartShell,
    onRestart,
    onSplit,
    onTabPointerDown,
  }: Props = $props();

  /** Wired on terminal and read-only tabs only (ephemeral shells have no drag handle). Buttons keep their click. */
  function tabPointerDown(item: PaneBarItem, e: PointerEvent) {
    if ((e.target as Element | null)?.closest("button")) return;
    onTabPointerDown(item, e);
  }

  let active = $derived(items[activeIndex]);
  // Split buttons belong to terminals only; a stopped/restored terminal has no live shell to split.
  let showSplit = $derived(active?.kind === "terminal" || active?.kind === "ephemeral");
  let canSplit = $derived(
    active?.kind === "ephemeral" || (active?.kind === "terminal" && active.tab.status === "running")
  );
</script>

<div class="pane-bar">
  <div class="tabs-bar" class:focused>
    {#each items as item, i (paneBarItemId(item))}
      {#if item.kind === "terminal"}
        {@const tab = item.tab}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="tab"
          class:active={i === activeIndex}
          class:is-restored={tab.isRestored}
          class:is-stale={tab.isStale}
          onclick={() => onSelect(i)}
          onpointerdown={(e) => tabPointerDown(item, e)}
        >
          <span
            class="tab-status-dot"
            class:running={tab.status === "running"}
            class:stopped={tab.status === "stopped"}
            class:restored={tab.isRestored}
          ></span>
          <span class="tab-title" title={`${tab.projectName || ""} › ${tab.title} (${tab.cwd})`}>
            {tab.title}
          </span>

          {#if tab.isRestored && tab.status === "stopped"}
            <span class="tab-badge restored" title="Restored workspace identity (No ghost process)">
              restored
            </span>
            <button
              class="tab-start-btn"
              onclick={(e) => {
                e.stopPropagation();
                onStartShell(tab.id);
              }}
              title="Spawn fresh shell in remembered path"
            >
              ▶ Start
            </button>
          {:else}
            <span
              class="tab-badge"
              class:running={tab.status === "running"}
              class:stopped={tab.status === "stopped"}
            >
              {tab.status}
            </span>
            {#if tab.status === "stopped"}
              <button
                class="tab-restart-btn"
                onclick={(e) => {
                  e.stopPropagation();
                  onRestart(tab.id);
                }}
                title="Restart shell in remembered directory"
              >
                ↻
              </button>
            {/if}
          {/if}

          {#if tab.isStale}
            <span class="tab-stale-badge" title={tab.staleReason || "Directory not found"}>⚠️</span>
          {/if}

          <button
            class="tab-close-btn"
            onclick={(e) => {
              e.stopPropagation();
              onClose(item);
            }}
            title="Close terminal"
          >
            ×
          </button>
        </div>
      {:else if item.kind === "file"}
        {@const f = item.file}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="tab"
          class:active={i === activeIndex}
          onclick={() => onSelect(i)}
          onpointerdown={(e) => tabPointerDown(item, e)}
        >
          <span class="file-ico">{f.mode === "commit" ? "●" : f.mode === "diff" ? "±" : "▤"}</span>
          <span class="tab-title" title={f.path}>{f.mode === "commit" ? f.title : f.path.split("/").pop()}</span>
          <button
            class="tab-close-btn"
            onclick={(e) => {
              e.stopPropagation();
              onClose(item);
            }}
            title="Close">×</button
          >
        </div>
      {:else}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="tab" class:active={i === activeIndex} onclick={() => onSelect(i)}>
          <span class="tab-title">{item.title}</span>
          <button
            class="tab-close-btn"
            onclick={(e) => {
              e.stopPropagation();
              onClose(item);
            }}
            title="Close shell">×</button
          >
        </div>
      {/if}
    {/each}
    <button class="new-tab-btn" onclick={onNewTerminal} title="Open a new terminal in the selected worktree">
      +
    </button>
  </div>
  {#if showSplit}
    <div class="split-actions">
      <button
        class="split-btn"
        disabled={!canSplit}
        onclick={() => onSplit("row")}
        title="Split right: open a shell beside this terminal"
        aria-label="Split right"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2">
          <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
          <line x1="8" y1="2.75" x2="8" y2="13.25" />
        </svg>
      </button>
      <button
        class="split-btn"
        disabled={!canSplit}
        onclick={() => onSplit("col")}
        title="Split down: open a shell below this terminal"
        aria-label="Split down"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2">
          <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
          <line x1="1.75" y1="8" x2="14.25" y2="8" />
        </svg>
      </button>
    </div>
  {/if}
</div>

<style>
  .pane-bar {
    height: 38px;
    background-color: #11111b;
    border-bottom: 1px solid #313244;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0;
  }

  .tabs-bar {
    display: flex;
    align-items: center;
    height: 100%;
    overflow-x: auto;
    scrollbar-width: none;
    flex: 1;
  }

  .tabs-bar::-webkit-scrollbar {
    display: none;
  }

  .tab {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 12px;
    height: 100%;
    background-color: #181825;
    border-right: 1px solid #313244;
    color: #a6adc8;
    font-size: 12px;
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.15s ease;
    border-top: 2px solid transparent;
  }

  .tab:hover {
    background-color: #1e1e2e;
    color: #cdd6f4;
  }

  .tab.active {
    background-color: #11111b;
    color: var(--accent-primary, #9448f8);
    border-top: 2px solid var(--accent-primary, #9448f8);
    font-weight: 500;
  }

  /* Only reachable with more than one pane: the active tab of an unfocused pane is muted. */
  .tabs-bar:not(.focused) .tab.active {
    color: #cdd6f4;
    border-top-color: #585b70;
  }

  .tab.is-restored {
    border-left: 2px dashed #f9e2af;
  }

  .tab.is-stale {
    border-top: 2px solid #f9e2af;
  }

  .tab-status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background-color: #6c7086;
  }

  .tab-status-dot.running {
    background-color: #a6e3a1;
    box-shadow: 0 0 6px #a6e3a1;
  }

  .tab-status-dot.stopped {
    background-color: #f38ba8;
  }

  .tab-status-dot.restored {
    background-color: #f9e2af;
  }

  .tab-badge {
    font-size: 9px;
    padding: 1px 4px;
    border-radius: 3px;
    background: #313244;
    color: #a6adc8;
    text-transform: uppercase;
  }

  .tab-badge.running {
    background: rgba(166, 227, 161, 0.15);
    color: #a6e3a1;
  }

  .tab-badge.stopped {
    background: rgba(243, 139, 168, 0.15);
    color: #f38ba8;
  }

  .tab-badge.restored {
    background: rgba(249, 226, 175, 0.2);
    color: #f9e2af;
    border: 1px solid #f9e2af;
  }

  .tab-start-btn,
  .tab-restart-btn {
    background: var(--accent-primary, #9448f8);
    color: #ffffff;
    border: none;
    padding: 1px 5px;
    border-radius: 3px;
    font-size: 10px;
    font-weight: bold;
    cursor: pointer;
  }

  .tab-restart-btn {
    background: #45475a;
    color: #cdd6f4;
  }

  .tab-start-btn:hover {
    background: var(--accent-hover, #aa6dfb);
  }

  .tab-restart-btn:hover {
    background: #585b70;
  }

  .tab-stale-badge {
    font-size: 10px;
  }

  .tab-close-btn {
    background: transparent;
    border: none;
    color: #6c7086;
    font-size: 14px;
    cursor: pointer;
    padding: 0 2px;
    border-radius: 3px;
    line-height: 1;
  }

  .tab-close-btn:hover {
    background: rgba(243, 139, 168, 0.2);
    color: #f38ba8;
  }

  .new-tab-btn {
    background: transparent;
    border: none;
    color: #a6adc8;
    font-size: 16px;
    padding: 0 10px;
    height: 100%;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .new-tab-btn:hover {
    background-color: #181825;
    color: var(--accent-primary, #9448f8);
  }

  .split-actions {
    display: flex;
    align-items: center;
    height: 100%;
    flex-shrink: 0;
    padding: 0 4px;
    gap: 2px;
  }

  .split-btn {
    background: transparent;
    border: none;
    color: #a6adc8;
    padding: 4px;
    border-radius: 4px;
    cursor: pointer;
    display: flex;
    align-items: center;
  }

  .split-btn:hover:not(:disabled) {
    background-color: #181825;
    color: var(--accent-primary, #9448f8);
  }

  .split-btn:disabled {
    color: #45475a;
    cursor: default;
  }

  .file-ico {
    font-size: 11px;
    color: var(--accent-primary, #9448f8);
  }
</style>
