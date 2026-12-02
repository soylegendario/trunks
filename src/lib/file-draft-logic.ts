export interface FileDraft {
  baseContent: string;
  content: string;
  baseRevision: string;
  externalContent?: string;
  externalRevision?: string;
}

export type FileDraftsByTab = Record<string, FileDraft>;

export function createFileDraft(content: string, revision: string): FileDraft {
  return { baseContent: content, content, baseRevision: revision };
}

export function setFileDraft(
  drafts: FileDraftsByTab,
  tabId: string,
  draft: FileDraft
): FileDraftsByTab {
  return { ...drafts, [tabId]: draft };
}

export function removeFileDraft(drafts: FileDraftsByTab, tabId: string): FileDraftsByTab {
  if (!Object.hasOwn(drafts, tabId)) return drafts;
  const next = { ...drafts };
  delete next[tabId];
  return next;
}

export function editFileDraft(draft: FileDraft, content: string): FileDraft {
  return content === draft.content ? draft : { ...draft, content };
}

export function isFileDraftConflicted(draft: FileDraft): boolean {
  return draft.externalRevision !== undefined && draft.externalRevision !== draft.baseRevision;
}

export function isFileDraftDirty(draft: FileDraft): boolean {
  return draft.content !== draft.baseContent || isFileDraftConflicted(draft);
}

export function hasDirtyFileDrafts(drafts: FileDraftsByTab): boolean {
  return Object.values(drafts).some(isFileDraftDirty);
}

export function observeExternalFile(
  draft: FileDraft,
  content: string,
  revision: string
): FileDraft {
  if (revision === draft.baseRevision) {
    if (!isFileDraftConflicted(draft)) return draft;
    return { ...draft, externalContent: undefined, externalRevision: undefined };
  }

  if (content === draft.content || (draft.content === draft.baseContent && !isFileDraftConflicted(draft))) {
    return createFileDraft(content, revision);
  }

  if (draft.externalRevision === revision && draft.externalContent === content) return draft;
  return { ...draft, externalContent: content, externalRevision: revision };
}

export function markFileDraftSaved(draft: FileDraft, revision: string): FileDraft {
  return createFileDraft(draft.content, revision);
}

export function acceptExternalFileVersion(draft: FileDraft): FileDraft {
  if (draft.externalContent === undefined || draft.externalRevision === undefined) return draft;
  return createFileDraft(draft.externalContent, draft.externalRevision);
}

export function rebaseFileDraftOntoExternal(draft: FileDraft): FileDraft {
  if (draft.externalContent === undefined || draft.externalRevision === undefined) return draft;
  return {
    baseContent: draft.externalContent,
    content: draft.content,
    baseRevision: draft.externalRevision,
  };
}