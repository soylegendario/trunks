import type { GitStatusEntry } from "$lib/git";

export interface FileTreeStatus {
  label: string;
  kind: "added" | "modified" | "conflicted";
  title: string;
}

const isNone = (status: string) => status === "." || status === " " || status === "";

export function getFileTreeStatus(entry: GitStatusEntry | undefined): FileTreeStatus | null {
  if (!entry) return null;
  if (entry.kind === "conflicted") return { label: "U", kind: "conflicted", title: "Conflicted file" };
  if (entry.kind === "untracked") return { label: "?", kind: "added", title: "Untracked file" };
  if (entry.index_status === "A" || entry.worktree_status === "A") {
    return { label: "A", kind: "added", title: "Added file" };
  }
  if (!isNone(entry.index_status) || !isNone(entry.worktree_status)) {
    return { label: "M", kind: "modified", title: "Modified file" };
  }
  return null;
}