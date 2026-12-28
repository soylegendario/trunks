<script lang="ts">
  import FileTree from "./FileTree.svelte";
  import { gitListFiles, type GitFileInfo, type GitStatusEntry } from "#lib/git.ts";
  import { getFileTreeDirectoryStatuses, getFileTreeStatus } from "#lib/file-tree-logic.ts";

  let {
    worktreePath,
    subpath = "",
    depth = 0,
    statusEntries = [],
    refreshKey = 0,
    onOpenFile,
  }: {
    worktreePath: string;
    subpath?: string;
    depth?: number;
    statusEntries?: GitStatusEntry[];
    refreshKey?: number;
    onOpenFile?: (path: string, mode: "file" | "diff", cached: boolean) => void;
  } = $props();

  let entries = $state<GitFileInfo[]>([]);
  let error = $state<string | null>(null);
  let expanded = $state<Record<string, boolean>>({});
  let statusByPath = $derived(new Map(statusEntries.map((entry) => [entry.path, entry] as const)));
  let directoryStatuses = $derived(getFileTreeDirectoryStatuses(statusEntries));

  async function load() {
    try {
      entries = await gitListFiles(worktreePath, subpath || undefined);
      error = null;
    } catch (e) {
      error = String(e);
      entries = [];
    }
  }

  $effect(() => {
    // Reload when the worktree, folder or refresh key changes.
    void worktreePath;
    void subpath;
    void refreshKey;
    load();
  });

  function sorted(list: GitFileInfo[]) {
    return [...list].sort((a, b) => Number(b.is_dir) - Number(a.is_dir));
  }
</script>

{#if error}
  <div class="err">{error}</div>
{:else}
  <ul>
    {#each sorted(entries) as entry (entry.path)}
      <li>
        {#if entry.is_dir}
          {const directoryStatus = $derived(directoryStatuses.get(entry.path))}
          <button
            class="row {directoryStatus?.kind ?? ''}"
            style:padding-left={`${6 + depth * 12}px`}
            onclick={() => (expanded[entry.path] = !expanded[entry.path])}
            aria-expanded={expanded[entry.path] ?? false}
          >
            <span class="chev">{expanded[entry.path] ? "▾" : "▸"}</span>
            <svg class="folder-icon" viewBox="0 0 16 16" aria-hidden="true">
              {#if expanded[entry.path]}
                <path d="M1.75 4.25h4.5l1.5 1.5h6.5l-1.5 6.75h-11z" />
              {:else}
                <path d="M1.75 4.25h4.5l1.5 1.5h6.5v7.5h-12.5z" />
              {/if}
            </svg>
            <span class="name">{entry.name}</span>
          </button>
          {#if expanded[entry.path]}
            <FileTree
              {worktreePath}
              subpath={entry.path}
              depth={depth + 1}
              {statusEntries}
              {refreshKey}
              {onOpenFile}
            />
          {/if}
        {:else}
          {const fileStatus = $derived(getFileTreeStatus(statusByPath.get(entry.path)))}
          <button
            class="row file {fileStatus?.kind ?? ''}"
            style:padding-left={`${6 + depth * 12 + 12}px`}
            onclick={() => onOpenFile?.(entry.path, "file", false)}
          >
            {#if fileStatus}
              <span class="status {fileStatus.kind}" title={fileStatus.title} aria-label={fileStatus.title}>
                {fileStatus.label}
              </span>
            {:else}
              <span class="status-placeholder" aria-hidden="true"></span>
            {/if}
            <span class="name">{entry.name}{entry.is_symlink ? " →" : ""}</span>
          </button>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    padding: 2px 6px;
    background: none;
    border: none;
    color: #8b949e;
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;
  }
  .row:hover { background: rgba(255, 255, 255, 0.05); }
  .row:not(.added):not(.modified):not(.conflicted):hover { color: #c9d1d9; }
  .chev { width: 10px; color: #8b949e; font-size: 10px; }
  .folder-icon { width: 13px; height: 13px; flex-shrink: 0; fill: none; stroke: currentColor; stroke-width: 1.25; stroke-linecap: round; stroke-linejoin: round; }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .status, .status-placeholder { width: 14px; flex-shrink: 0; text-align: center; }
  .status { font-family: monospace; font-size: 11px; font-weight: 700; }
  .row.added { color: #3fb950; }
  .row.modified { color: #d29922; }
  .row.conflicted { color: #f0883e; }
  .status.added { color: #3fb950; }
  .status.modified { color: #d29922; }
  .status.conflicted { color: #f0883e; }
  .err { color: #ffa198; font-size: 11px; padding: 6px 10px; }
</style>
