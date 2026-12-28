import type { GitStatusEntry } from "#lib/git.ts";

export interface FileTreeStatus {
  label: string;
  kind: "added" | "modified" | "conflicted";
  title: string;
}

const isNone = (status: string) => status === "." || status === " " || status === "";
const statusPriority: Record<FileTreeStatus["kind"], number> = {
  added: 1,
  modified: 2,
  conflicted: 3,
};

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

export function getFileTreeDirectoryStatuses(entries: GitStatusEntry[]): Map<string, FileTreeStatus> {
  const statuses = new Map<string, FileTreeStatus>();

  for (const entry of entries) {
    const fileStatus = getFileTreeStatus(entry);
    if (!fileStatus) continue;

    let separator = entry.path.lastIndexOf("/");
    while (separator >= 0) {
      const directoryPath = entry.path.slice(0, separator);
      const currentStatus = statuses.get(directoryPath);
      if (!currentStatus || statusPriority[fileStatus.kind] > statusPriority[currentStatus.kind]) {
        statuses.set(directoryPath, fileStatus);
      }
      separator = directoryPath.lastIndexOf("/");
    }
  }

  return statuses;
}
