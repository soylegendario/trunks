<script lang="ts">
  import { onDestroy } from "svelte";
  import { writeText } from "@tauri-apps/plugin-clipboard-manager";
  import { serializeReviewComments, type ReviewSession } from "#lib/review-comments-logic.ts";

  let { session, onRemoveComment, onClearAllComments }: {
    session: ReviewSession | null;
    onRemoveComment: (commentId: string) => void;
    onClearAllComments: () => void;
  } = $props();

  let collapsed = $state(true);
  let copyError = $state("");
  let copied = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  let comments = $derived(session?.comments ?? []);

  onDestroy(() => clearTimeout(copiedTimer));

  function fileName(path: string) {
    return path.split(/[\\/]/).pop() ?? path;
  }

  async function copyComments() {
    if (!session || session.comments.length === 0) return;
    copyError = "";
    clearTimeout(copiedTimer);
    copied = false;
    try {
      await writeText(serializeReviewComments(session));
      copied = true;
      copiedTimer = setTimeout(() => (copied = false), 2000);
    } catch (error) {
      copyError = `Couldn't copy comments: ${String(error)}`;
    }
  }
</script>

<aside class={['review-panel', { collapsed }]} aria-label="Review comments">
  {#if collapsed}
    <button
      class="icon rail-toggle"
      type="button"
      aria-label={`Show review comments (${comments.length})`}
      title="Show review comments"
      onclick={() => (collapsed = false)}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>
    </button>
    <span class="count rail-count">{comments.length}</span>
  {:else}
    <header>
      <span class="title">Comments</span>
      <span class="count">{comments.length}</span>
      <span class="spacer"></span>
      <button
        class={['icon', { copied }]}
        type="button"
        aria-label="Copy review comments to clipboard"
        title={copied ? "Copied!" : "Copy to clipboard"}
        onclick={copyComments}
        disabled={comments.length === 0}
      >
        {#if copied}
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8.5 3.2 3.2L13 4.8" /></svg>
        {:else}
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" /></svg>
        {/if}
      </button>
      <button
        class="icon danger"
        type="button"
        aria-label="Delete all review comments"
        title="Delete all comments"
        onclick={onClearAllComments}
        disabled={comments.length === 0}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.7 9h6.6l.7-9M6.5 7v4M9.5 7v4" />
        </svg>
      </button>
      <button class="icon" type="button" aria-label="Hide review comments" title="Hide panel" onclick={() => (collapsed = true)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
      </button>
    </header>
    <span class="sr-only" role="status">{copied ? "Review comments copied to clipboard" : ""}</span>
    {#if copyError}
      <p class="note error" role="alert">{copyError}</p>
    {/if}
    {#if comments.length === 0}
      <p class="note">No comments yet. Hover a line and click + to add one.</p>
    {:else}
      <ul>
        {#each comments as comment (comment.id)}
          <li>
            <div class="location" title={`${comment.file}:${comment.line}`}>
              <span class="file">{fileName(comment.file)}</span>
              <span class="line">:{comment.line}{comment.side === "old" ? " (removed)" : ""}</span>
              <button
                class="remove"
                type="button"
                aria-label={`Remove comment from ${comment.file}, line ${comment.line}`}
                title="Remove"
                onclick={() => onRemoveComment(comment.id)}
              >×</button>
            </div>
            <p class="comment">{comment.comment}</p>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</aside>

<style>
  .review-panel {
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
    width: 240px;
    min-height: 0;
    border-left: 1px solid #30363d;
    background: #181825;
    color: #cdd6f4;
    font-size: 11px;
    user-select: text;
  }
  .review-panel.collapsed { align-items: center; width: 34px; gap: 6px; padding-top: 6px; }
  header { display: flex; align-items: center; gap: 4px; padding: 6px 8px; border-bottom: 1px solid #30363d; }
  .title { font-size: 12px; font-weight: 600; }
  .spacer { flex: 1; }
  .count {
    min-width: 16px;
    padding: 1px 5px;
    border-radius: 8px;
    background: #313244;
    text-align: center;
    font-size: 10px;
  }
  .icon {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: #a6adc8;
    cursor: pointer;
  }
  .icon svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
  .icon:hover:not(:disabled) { background: #313244; color: #cdd6f4; }
  .icon:disabled { opacity: 0.35; cursor: default; }
  .icon.copied { color: #a6e3a1; background: rgb(166 227 161 / 15%); }
  .icon.danger:hover:not(:disabled) { color: #f38ba8; }
  .icon:focus-visible, .remove:focus-visible { outline: 2px solid var(--accent-primary, #9161d4); outline-offset: 1px; }
  .note { margin: 0; padding: 10px 12px; color: #a6adc8; line-height: 1.4; }
  .note.error { color: #ffa198; }
  ul { flex: 1; min-height: 0; margin: 0; padding: 6px; overflow-y: auto; list-style: none; display: flex; flex-direction: column; gap: 4px; }
  li { padding: 6px 8px; border-radius: 5px; background: #1e1e2e; }
  li:hover { background: #262637; }
  .location { display: flex; align-items: center; min-width: 0; color: #a6adc8; font-size: 10px; }
  .file { min-width: 0; overflow: hidden; color: #cdd6f4; text-overflow: ellipsis; white-space: nowrap; }
  .line { flex-shrink: 0; }
  .remove {
    margin-left: auto;
    padding: 0 4px;
    border: 0;
    background: transparent;
    color: #7f849c;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    opacity: 0;
  }
  li:hover .remove, .remove:focus-visible { opacity: 1; }
  .remove:hover { color: #f38ba8; }
  .comment {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    margin: 3px 0 0;
    overflow: hidden;
    font-size: 11px;
    line-height: 1.4;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
