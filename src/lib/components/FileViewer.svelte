<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { gitGetDiff, gitReadFile, gitWriteFile, type GitReadFileResult } from "#lib/git.ts";
  import DiffViewer from "./DiffViewer.svelte";
  import PierreCodeSurface from "./PierreCodeSurface.svelte";
  import type { FileScrollArea, FileScrollOffset, FileScrollPositions } from "#lib/file-view-logic.ts";
  import ReviewCommentsSummary from "./ReviewCommentsSummary.svelte";
  import { isMarkdownPath, renderMarkdown } from "#lib/markdown-logic.ts";
  import type { ReviewCommentSide, ReviewSession } from "#lib/review-comments-logic.ts";
  import {
    createFileDraft,
    editFileDraft,
    acceptExternalFileVersion,
    isFileDraftConflicted,
    isFileDraftDirty,
    markFileDraftSaved,
    observeExternalFile,
    rebaseFileDraftOntoExternal,
    type FileDraft,
  } from "#lib/file-draft-logic.ts";

  let {
    worktreePath,
    path,
    mode,
    cached = false,
    reviewSession = null,
    onAddReviewComment,
    onUpdateReviewComment,
    onRemoveReviewComment,
    onClearAllReviewComments,
    draft = null,
    onDraftChange,
    scrollPositions = {},
    onScrollPositionChange,
  }: {
    worktreePath: string;
    path: string;
    mode: "file" | "diff";
    cached?: boolean;
    reviewSession: ReviewSession | null;
    onAddReviewComment: (line: number, side: ReviewCommentSide, comment: string) => void;
    onUpdateReviewComment: (commentId: string, comment: string) => void;
    onRemoveReviewComment: (commentId: string) => void;
    onClearAllReviewComments: () => void;
    draft: FileDraft | null;
    onDraftChange: (draft: FileDraft | null) => void;
    scrollPositions: FileScrollPositions;
    onScrollPositionChange: (area: FileScrollArea, position: FileScrollOffset) => void;
  } = $props();

  const POLL_MS = 2500;

  let content = $state("");
  let fileRead = $state<GitReadFileResult | null>(null);
  let error = $state<string | null>(null);
  let loaded = $state(false);
  let editing = $state(false);
  let saving = $state(false);
  let resolvingConflict = $state(false);
  let saveError = $state<string | null>(null);

  let displayedContent = $derived(mode === "file" ? (draft?.content ?? content) : content);
  let draftDirty = $derived(!!draft && isFileDraftDirty(draft));
  let draftConflicted = $derived(!!draft && isFileDraftConflicted(draft));

  async function load() {
    const key = `${worktreePath}|${path}|${mode}|${cached}`;
    try {
      const readResult = mode === "file" ? await gitReadFile(worktreePath, path) : null;
      const text = mode === "diff" ? await gitGetDiff(worktreePath, path, cached) : null;
      if (key !== `${worktreePath}|${path}|${mode}|${cached}`) return;
      if (readResult) {
        fileRead = readResult;
        const currentDraft = untrack(() => draft);
        const observedDraft = currentDraft
          ? observeExternalFile(currentDraft, readResult.content, readResult.revision)
          : null;
        if (currentDraft && observedDraft !== currentDraft) onDraftChange(observedDraft);
        const nextContent = observedDraft?.content ?? readResult.content;
        if (nextContent !== content) content = nextContent;
      } else {
        fileRead = null;
        if (text !== content) content = text ?? "";
      }
      error = null;
    } catch (e) {
      if (key !== `${worktreePath}|${path}|${mode}|${cached}`) return;
      error = String(e);
      content = "";
      fileRead = null;
    }
    loaded = true;
  }

  $effect(() => {
    void worktreePath;
    void path;
    void mode;
    void cached;
    loaded = false;
    content = "";
    fileRead = null;
    error = null;
    editing = false;
    load();
  });

  onMount(() => {
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, POLL_MS);
    return () => clearInterval(timer);
  });

  let view = $state<"preview" | "code" | "split">("preview");
  let markdownScrollContainer = $state<HTMLDivElement | null>(null);
  let isMd = $derived(mode === "file" && isMarkdownPath(path));
  let html = $derived(isMd && view !== "code" ? renderMarkdown(displayedContent) : "");

  $effect(() => {
    void path;
    view = "preview";
  });

  $effect(() => {
    const position = scrollPositions.markdown ?? { top: 0, left: 0 };
    if (!loaded || !isMd || view === "code") return;
    void tick().then(() => {
      const container = markdownScrollContainer;
      if (!container) return;
      if (container.scrollTop !== position.top) container.scrollTop = position.top;
      if (container.scrollLeft !== position.left) container.scrollLeft = position.left;
    });
  });

  function onMarkdownScroll(event: Event) {
    const container = event.currentTarget;
    if (container instanceof HTMLElement) {
      onScrollPositionChange("markdown", { top: container.scrollTop, left: container.scrollLeft });
    }
  }

  function onCodeScroll(position: FileScrollOffset) {
    onScrollPositionChange("code", position);
  }

  function onMdClick(e: MouseEvent) {
    if ((e.target as HTMLElement | null)?.closest("a")) e.preventDefault();
  }

  function setMarkdownView(next: "preview" | "code" | "split") {
    view = next;
    if (next === "preview") editing = false;
  }

  function startEditing() {
    if (mode !== "file" || (!draft && !fileRead?.editable)) return;
    if (!draft && fileRead) onDraftChange(createFileDraft(content, fileRead.revision));
    if (isMd && view === "preview") view = "code";
    editing = true;
  }

  function onEditorChange(nextContent: string) {
    if (mode !== "file" || (!draft && !fileRead?.editable)) return;
    const currentDraft = draft ?? (fileRead ? createFileDraft(content, fileRead.revision) : null);
    if (!currentDraft) return;
    onDraftChange(editFileDraft(currentDraft, nextContent));
  }

  function fileErrorCode(error: unknown): string | null {
    if (typeof error === "object" && error !== null && "code" in error) {
      return String((error as { code: unknown }).code);
    }
    if (typeof error === "string") {
      try {
        const parsed: unknown = JSON.parse(error);
        if (typeof parsed === "object" && parsed !== null && "code" in parsed) {
          return String((parsed as { code: unknown }).code);
        }
      } catch {}
    }
    return null;
  }

  async function saveDraft() {
    const currentDraft = draft;
    if (
      mode !== "file" ||
      !currentDraft ||
      !isFileDraftDirty(currentDraft) ||
      isFileDraftConflicted(currentDraft) ||
      saving
    ) return;

    saving = true;
    saveError = null;
    try {
      const result = await gitWriteFile(
        worktreePath,
        path,
        currentDraft.content,
        currentDraft.baseRevision
      );
      const latestDraft = untrack(() => draft);
      const savedDraft = markFileDraftSaved(currentDraft, result.revision);
      const nextDraft = latestDraft
        ? editFileDraft(savedDraft, latestDraft.content)
        : savedDraft;
      onDraftChange(nextDraft);
      content = nextDraft.content;
      fileRead = { content: currentDraft.content, revision: result.revision, editable: true };
    } catch (writeError) {
      if (fileErrorCode(writeError) === "conflict") {
        await load();
        saveError = "El archivo cambió durante el guardado. Revisa las dos versiones antes de continuar.";
      } else {
        saveError = String(writeError);
      }
    } finally {
      saving = false;
    }
  }

  async function useExternalVersion() {
    if (!draft || !isFileDraftConflicted(draft)) return;
    const conflictedDraft = draft;
    resolvingConflict = true;
    editing = false;
    await tick();
    onDraftChange(acceptExternalFileVersion(untrack(() => draft) ?? conflictedDraft));
    saveError = null;
    resolvingConflict = false;
  }

  async function keepDraftVersion() {
    if (!draft || !isFileDraftConflicted(draft)) return;
    const conflictedDraft = draft;
    resolvingConflict = true;
    editing = false;
    await tick();
    onDraftChange(rebaseFileDraftOntoExternal(untrack(() => draft) ?? conflictedDraft));
    saveError = null;
    resolvingConflict = false;
  }
</script>

<div class="viewer">
  <div class="title">
    <span class="p">{path}</span>
    {#if isMd}
      <div class="seg" role="group" aria-label="Vista">
        <button class={{ on: view === "code" }} onclick={() => setMarkdownView("code")} title="Código" aria-label="Código" aria-pressed={view === "code"}>
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2 3.5h12M2 6.5h12M2 9.5h12M2 12.5h12" /></svg>
        </button>
        <button class={{ on: view === "split" }} onclick={() => setMarkdownView("split")} title="Vista dividida" aria-label="Vista dividida" aria-pressed={view === "split"}>
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M8 2.5v11" /></svg>
        </button>
        <button class={{ on: view === "preview" }} onclick={() => setMarkdownView("preview")} title="Vista previa" aria-label="Vista previa" aria-pressed={view === "preview"}>
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M3 12l3.5-4 2.5 2.5 2-2L13 12" /></svg>
        </button>
      </div>
    {/if}
    {#if mode === "file" && loaded && (fileRead?.editable || draft)}
      <button class="editor-button" onclick={editing ? () => (editing = false) : startEditing}>
        {editing ? "Listo" : "Editar"}
      </button>
    {/if}
    {#if mode === "file" && draftDirty && !draftConflicted}
      <button class="editor-button" onclick={saveDraft} disabled={saving || !draft?.baseRevision}>
        {saving ? "Guardando…" : "Guardar"}
      </button>
    {/if}
    <span class={['tag', { first: !isMd }]}>
      {#if mode === "diff"}
        {cached ? "staged diff" : "diff"}
      {:else if draftConflicted}
        conflicto
      {:else if draftDirty}
        sin guardar
      {:else if editing}
        editando
      {:else}
        read-only
      {/if}
    </span>
  </div>
  {#if error && !(mode === "file" && draftDirty)}
    <div class="err">{error}</div>
  {:else if !loaded && !draftDirty}
    <div class="hint">Loading…</div>
  {:else if mode === "diff"}
    {#if content}
      <div class="diff-layout">
        <DiffViewer
          diff={content}
          {path}
          {reviewSession}
          onAddComment={onAddReviewComment}
          onUpdateComment={onUpdateReviewComment}
          scrollPosition={scrollPositions.code ?? { top: 0, left: 0 }}
          onScrollPositionChange={onCodeScroll}
        />
        <ReviewCommentsSummary
          session={reviewSession}
          onRemoveComment={onRemoveReviewComment}
          onClearAllComments={onClearAllReviewComments}
        />
      </div>
    {:else}
      <div class="hint">No textual changes.</div>
    {/if}
  {:else if isMd && view === "split"}
    {#if error}<div class="err">{error}</div>{/if}
    {#if saveError}<div class="err">{saveError}</div>{/if}
    {#if draftConflicted && draft}
      <div class="conflict" role="alert">
        <span>El archivo cambió fuera de Trunks. El borrador local se conserva.</span>
        <button class="editor-button" onclick={useExternalVersion} disabled={resolvingConflict}>Usar versión externa</button>
        <button class="editor-button" onclick={keepDraftVersion} disabled={resolvingConflict}>Conservar borrador</button>
      </div>
    {/if}
    <div class="split">
      <div class="code">
        <PierreCodeSurface
          file={{ name: path, contents: displayedContent }}
          editFile={editing}
          onFileChange={onEditorChange}
          scrollPosition={scrollPositions.code ?? { top: 0, left: 0 }}
          onScrollPositionChange={onCodeScroll}
        />
      </div>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div
        class="md"
        bind:this={markdownScrollContainer}
        onscroll={onMarkdownScroll}
        onclick={onMdClick}
      >{@html html}</div>
    </div>
  {:else if isMd && view === "preview"}
    {#if error}<div class="err">{error}</div>{/if}
    {#if saveError}<div class="err">{saveError}</div>{/if}
    {#if draftConflicted && draft}
      <div class="conflict" role="alert">
        <span>El archivo cambió fuera de Trunks. El borrador local se conserva.</span>
        <button class="editor-button" onclick={useExternalVersion} disabled={resolvingConflict}>Usar versión externa</button>
        <button class="editor-button" onclick={keepDraftVersion} disabled={resolvingConflict}>Conservar borrador</button>
      </div>
    {/if}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div
      class="md"
      bind:this={markdownScrollContainer}
      onscroll={onMarkdownScroll}
      onclick={onMdClick}
    >{@html html}</div>
  {:else}
    {#if error}<div class="err">{error}</div>{/if}
    {#if saveError}<div class="err">{saveError}</div>{/if}
    {#if draftConflicted && draft}
      <div class="conflict" role="alert">
        <span>El archivo cambió fuera de Trunks. El borrador local se conserva.</span>
        <button class="editor-button" onclick={useExternalVersion} disabled={resolvingConflict}>Usar versión externa</button>
        <button class="editor-button" onclick={keepDraftVersion} disabled={resolvingConflict}>Conservar borrador</button>
      </div>
    {/if}
    <PierreCodeSurface
      file={{ name: path, contents: displayedContent }}
      editFile={editing}
      onFileChange={onEditorChange}
      scrollPosition={scrollPositions.code ?? { top: 0, left: 0 }}
      onScrollPositionChange={onCodeScroll}
    />
  {/if}
</div>

<style>
  .viewer {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: #11111b;
    user-select: text;
  }
  .title {
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 4px 12px;
    font-size: 11px;
    color: #8b949e;
    border-bottom: 1px solid #30363d;
    flex-shrink: 0;
  }
  .tag {
    margin-left: auto;
    font-size: 10px;
    text-transform: uppercase;
    color: #6e7681;
  }
  .viewer :global(.diff) { flex: 1; min-height: 0; }
  .diff-layout { display: flex; flex: 1; min-width: 0; min-height: 0; }
  .diff-layout > :global(.diff-viewer) { min-width: 0; }
  .seg { display: flex; margin-left: auto; border: 1px solid #30363d; border-radius: 4px; overflow: hidden; }
  .seg button { display: flex; align-items: center; background: none; border: none; color: #8b949e; padding: 3px 8px; cursor: pointer; }
  .seg button:hover { color: #c9d1d9; }
  .seg button.on { background: #30363d; color: #c9d1d9; }
  .seg + .tag { margin-left: 0; }
  .editor-button { border: 1px solid #45475a; border-radius: 4px; background: #1e1e2e; color: #cdd6f4; padding: 3px 8px; font-size: 11px; cursor: pointer; }
  .editor-button:hover { background: #313244; }
  .editor-button:disabled { opacity: 0.6; cursor: default; }
  .split { flex: 1; min-height: 0; display: flex; }
  .split > .code, .split > .md { flex: 1 1 0; min-width: 0; }
  .split > .md { border-left: 1px solid #30363d; }
  .md { flex: 1; min-height: 0; overflow: auto; padding: 12px 20px; color: #c9d1d9; font-size: 13px; line-height: 1.6; }
  .md :global(h1), .md :global(h2) { border-bottom: 1px solid #30363d; padding-bottom: 4px; }
  .md :global(h1), .md :global(h2), .md :global(h3), .md :global(h4) { color: #e6edf3; margin: 16px 0 8px; }
  .md :global(a) { color: #58a6ff; }
  .md :global(code) { background: #1e1e2e; padding: 1px 4px; border-radius: 3px; font-family: "SF Mono", Menlo, Consolas, monospace; font-size: 12px; }
  .md :global(pre) { background: #1e1e2e; padding: 10px; border-radius: 4px; overflow: auto; }
  .md :global(pre code) { background: none; padding: 0; }
  .md :global(blockquote) { margin: 8px 0; padding: 0 12px; border-left: 3px solid #30363d; color: #8b949e; }
  .md :global(table) { border-collapse: collapse; }
  .md :global(th), .md :global(td) { border: 1px solid #30363d; padding: 4px 8px; }
  .md :global(img) { max-width: 100%; }
  .md :global(hr) { border: none; border-top: 1px solid #30363d; }
  .code { flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; }
  .conflict { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; background: #332b1f; color: #f9e2af; font-size: 12px; }
  .hint { padding: 10px 12px; font-size: 12px; color: #8b949e; }
  .err { padding: 10px 12px; font-size: 12px; color: #ffa198; }
</style>
