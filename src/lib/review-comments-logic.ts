export type ReviewCommentSide = "old" | "new";

export type ReviewComment = {
  id: string;
  file: string;
  line: number;
  side: ReviewCommentSide;
  comment: string;
};

export type ReviewSession = {
  worktreePath: string;
  comments: ReviewComment[];
};

export type ReviewSessions = Record<string, ReviewSession>;

export function createReviewSession(worktreePath: string): ReviewSession {
  return { worktreePath, comments: [] };
}

export function ensureReviewSession(sessions: ReviewSessions, worktreePath: string): ReviewSessions {
  if (sessions[worktreePath]) return sessions;
  return { ...sessions, [worktreePath]: createReviewSession(worktreePath) };
}

export function getReviewSession(sessions: ReviewSessions, worktreePath: string): ReviewSession | null {
  return sessions[worktreePath] ?? null;
}

export function addReviewComment(session: ReviewSession, comment: ReviewComment): ReviewSession {
  return { ...session, comments: [...session.comments, comment] };
}

export function findReviewComment(
  comments: readonly ReviewComment[],
  file: string | undefined,
  line: number,
  side: ReviewCommentSide,
): ReviewComment | undefined {
  if (file === undefined) return undefined;
  return comments.find((comment) => comment.file === file && comment.line === line && comment.side === side);
}

export function updateReviewComment(session: ReviewSession, commentId: string, text: string): ReviewSession {
  const index = session.comments.findIndex(({ id }) => id === commentId);
  if (index === -1 || session.comments[index].comment === text) return session;
  const comments = [...session.comments];
  comments[index] = { ...comments[index], comment: text };
  return { ...session, comments };
}

export function removeReviewComment(session: ReviewSession, commentId: string): ReviewSession {
  const comments = session.comments.filter(({ id }) => id !== commentId);
  return comments.length === session.comments.length ? session : { ...session, comments };
}

export function clearReviewComments(session: ReviewSession): ReviewSession {
  return session.comments.length === 0 ? session : { ...session, comments: [] };
}

function yamlComment(text: string, indent: string): string {
  // Block literals are only safe when no line needs escaping; otherwise fall back to a
  // double-quoted scalar (JSON strings are valid YAML).
  const blockSafe = text.includes("\n") && !/\r|^\s|\s$|\n[ \t]*\n|[^\S\n]\n/.test(text) && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(text);
  if (!blockSafe) return JSON.stringify(text);
  return "|-\n" + text.split("\n").map((line) => `${indent}${line}`).join("\n");
}

export function serializeReviewComments(session: ReviewSession): string {
  return session.comments
    .map(({ file, line, side, comment }) =>
      [
        `- file: ${JSON.stringify(file)}`,
        `  line: ${line}`,
        `  side: ${side}`,
        `  comment: ${yamlComment(comment, "    ")}`,
      ].join("\n"))
    .join("\n");
}


export type PopoverRect = { left: number; top: number; right: number; bottom: number };
export type PopoverSize = { width: number; height: number };

const clampRange = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/**
 * Places a popover just below the anchor row (or above it when there is no room below),
 * left-aligned to the anchor, then nudges it so it stays inside `bounds` with `margin` to spare.
 */
export function computePopoverPosition(
  anchor: PopoverRect,
  size: PopoverSize,
  bounds: PopoverRect,
  gap = 6,
  margin = 8,
): { left: number; top: number } {
  const minTop = bounds.top + margin;
  const maxTop = bounds.bottom - margin - size.height;
  const below = anchor.bottom + gap;
  const above = anchor.top - gap - size.height;
  let top: number;
  if (below <= maxTop) top = below;
  else if (above >= minTop) top = above;
  else top = clampRange(below, minTop, Math.max(minTop, maxTop));

  const minLeft = bounds.left + margin;
  const maxLeft = bounds.right - margin - size.width;
  const left = clampRange(anchor.left, minLeft, Math.max(minLeft, maxLeft));
  return { left, top };
}
