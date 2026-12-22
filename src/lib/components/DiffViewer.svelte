<script lang="ts">
  import PierreCodeSurface from "./PierreCodeSurface.svelte";
  import type { FileScrollOffset } from "#lib/file-view-logic.ts";
  import {
    computePopoverPosition,
    findReviewComment,
    type PopoverRect,
    type ReviewCommentSide,
    type ReviewSession,
  } from "#lib/review-comments-logic.ts";

  let {
    diff,
    path,
    reviewSession = null,
    onAddComment,
    onUpdateComment,
    scrollPosition = { top: 0, left: 0 },
    onScrollPositionChange,
  }: {
    diff: string;
    path?: string;
    reviewSession?: ReviewSession | null;
    onAddComment?: (line: number, side: ReviewCommentSide, comment: string) => void;
    onUpdateComment?: (commentId: string, comment: string) => void;
    scrollPosition?: FileScrollOffset;
    onScrollPositionChange?: (position: FileScrollOffset) => void;
  } = $props();

  let commentTarget = $state<{
    line: number;
    side: ReviewCommentSide;
    commentId: string | null;
    anchor: PopoverRect;
    bounds: PopoverRect;
    initialText: string;
  } | null>(null);
  let commentText = $state("");
  let commentTextarea = $state<HTMLTextAreaElement | null>(null);
  let viewerEl = $state<HTMLDivElement | null>(null);
  let popoverWidth = $state(0);
  let popoverHeight = $state(0);
  let canComment = $derived(!!reviewSession && !!onAddComment);
  let popoverPosition = $derived(
    commentTarget && popoverWidth > 0
      ? computePopoverPosition(
          commentTarget.anchor,
          { width: popoverWidth, height: popoverHeight },
          commentTarget.bounds,
        )
      : null,
  );

  $effect(() => {
    // The popover stays visibility:hidden until it is measured and positioned, and hidden
    // elements cannot take focus, so wait for the position before focusing.
    if (commentTarget && popoverPosition) commentTextarea?.focus();
  });

  function requestComment(line: number, side: ReviewCommentSide, anchor: DOMRect) {
    const existing = findReviewComment(reviewSession?.comments ?? [], path, line, side);
    const viewer = viewerEl?.getBoundingClientRect();
    const initialText = existing?.comment ?? "";
    commentTarget = {
      line,
      side,
      commentId: existing?.id ?? null,
      anchor: { left: anchor.left, top: anchor.top, right: anchor.right, bottom: anchor.bottom },
      bounds: viewer
        ? { left: viewer.left, top: viewer.top, right: viewer.right, bottom: viewer.bottom }
        : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
      initialText,
    };
    commentText = initialText;
  }

  function closeCommentForm() {
    commentTarget = null;
    commentText = "";
  }

  function submitComment(event?: SubmitEvent) {
    event?.preventDefault();
    const text = commentText.trim();
    if (!commentTarget || !text) return;
    if (commentTarget.commentId) {
      if (!onUpdateComment) return;
      onUpdateComment(commentTarget.commentId, text);
    } else {
      onAddComment?.(commentTarget.line, commentTarget.side, text);
    }
    closeCommentForm();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeCommentForm();
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submitComment();
    }
  }

  function handleBackdropPointerDown() {
    // Do not throw away typed text on a stray click outside the popover.
    if (commentText === commentTarget?.initialText) closeCommentForm();
  }
</script>

<div class="diff-viewer" bind:this={viewerEl}>
  <PierreCodeSurface
    {diff}
    {path}
    reviewComments={reviewSession?.comments ?? []}
    onRequestComment={canComment ? requestComment : undefined}
    {scrollPosition}
    {onScrollPositionChange}
  />
  {#if commentTarget}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="comment-backdrop" onpointerdown={handleBackdropPointerDown}></div>
    <form
      class="comment-popover"
      aria-label={commentTarget.commentId ? "Edit review comment" : "Add review comment"}
      style:left={popoverPosition ? `${popoverPosition.left}px` : "0"}
      style:top={popoverPosition ? `${popoverPosition.top}px` : "0"}
      style:visibility={popoverPosition ? "visible" : "hidden"}
      bind:clientWidth={popoverWidth}
      bind:clientHeight={popoverHeight}
      onsubmit={submitComment}
    >
      <header>
        <span class="title">{commentTarget.commentId ? "Edit comment" : "New comment"}</span>
        <span class="chip">
          Line {commentTarget.line} · {commentTarget.side === "old" ? "removed" : "current"}
        </span>
        <button type="button" class="close" aria-label="Close" title="Close (Esc)" onclick={closeCommentForm}>×</button>
      </header>
      <textarea
        bind:this={commentTextarea}
        bind:value={commentText}
        rows="4"
        placeholder="Leave a note for this line…"
        aria-label="Comment"
        onkeydown={handleKeydown}
      ></textarea>
      <footer>
        <span class="hint"><kbd>Ctrl/⌘</kbd> + <kbd>Enter</kbd> to save</span>
        <button type="button" class="ghost" onclick={closeCommentForm}>Cancel</button>
        <button class="primary" type="submit" disabled={!commentText.trim()}>
          {commentTarget.commentId ? "Save" : "Add comment"}
        </button>
      </footer>
    </form>
  {/if}
</div>

<style>
  .diff-viewer { position: relative; min-width: 0; display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .diff-viewer :global(.diff) { flex: 1; min-height: 0; }
  .comment-backdrop { position: fixed; inset: 0; z-index: 30; background: transparent; }
  .comment-popover {
    position: fixed;
    z-index: 31;
    display: flex;
    flex-direction: column;
    gap: 10px;
    box-sizing: border-box;
    width: 420px;
    max-width: calc(100vw - 16px);
    padding: 12px;
    border: 1px solid #45475a;
    border-radius: 10px;
    background: #1e1e2e;
    color: #cdd6f4;
    box-shadow: 0 10px 30px rgb(0 0 0 / 45%), 0 0 0 1px rgb(145 97 212 / 25%);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  .comment-popover header { display: flex; align-items: center; gap: 8px; }
  .title { font-size: 13px; font-weight: 600; }
  .chip {
    padding: 2px 8px;
    border-radius: 999px;
    background: rgb(145 97 212 / 18%);
    color: #cba6f7;
    font-size: 11px;
  }
  .close {
    margin-left: auto;
    width: 22px;
    height: 22px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: #a6adc8;
    font-size: 16px;
    line-height: 1;
    cursor: pointer;
  }
  .close:hover { background: #313244; color: #cdd6f4; }
  .comment-popover textarea {
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
    min-height: 84px;
    border: 1px solid #45475a;
    border-radius: 6px;
    padding: 8px 10px;
    background: #11111b;
    color: #cdd6f4;
    font: inherit;
    font-size: 13px;
    line-height: 1.4;
  }
  .comment-popover textarea:focus {
    outline: none;
    border-color: var(--accent-primary, #9161d4);
    box-shadow: 0 0 0 2px rgb(145 97 212 / 30%);
  }
  .comment-popover footer { display: flex; align-items: center; gap: 8px; }
  .hint { margin-right: auto; color: #7f849c; font-size: 11px; }
  kbd {
    padding: 1px 4px;
    border: 1px solid #45475a;
    border-radius: 4px;
    background: #181825;
    font: inherit;
    font-size: 10px;
  }
  footer button {
    border: 1px solid #45475a;
    border-radius: 6px;
    padding: 5px 12px;
    background: #313244;
    color: #cdd6f4;
    font-size: 12px;
    cursor: pointer;
  }
  footer button.ghost { background: transparent; }
  footer button.ghost:hover { background: #313244; }
  footer button.primary { border-color: var(--accent-primary, #9161d4); background: var(--accent-primary, #9161d4); color: #fff; }
  footer button.primary:hover:not(:disabled) { filter: brightness(1.1); }
  footer button:disabled { opacity: 0.45; cursor: default; }
</style>
