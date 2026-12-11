import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addReviewComment,
  clearReviewComments,
  createReviewSession,
  ensureReviewSession,
  findReviewComment,
  getReviewSession,
  removeReviewComment,
  serializeReviewComments,
  computePopoverPosition,
  updateReviewComment,
  type ReviewComment,
} from "../src/lib/review-comments-logic.ts";

function comment(overrides: Partial<ReviewComment> = {}): ReviewComment {
  return {
    id: "comment-1",
    file: "src/example.ts",
    line: 12,
    side: "new",
    comment: "Please check this line",
    ...overrides,
  };
}

describe("review-comments-logic", () => {
  it("keeps review sessions isolated by worktree", () => {
    const sessions = ensureReviewSession({}, "/repo/main");
    const mainSession = getReviewSession(sessions, "/repo/main");
    assert.ok(mainSession);

    const withComment = addReviewComment(mainSession, comment());
    const otherSessions = ensureReviewSession({ ...sessions, "/repo/main": withComment }, "/repo/feature");

    assert.deepEqual(getReviewSession(otherSessions, "/repo/feature"), createReviewSession("/repo/feature"));
    assert.deepEqual(getReviewSession(otherSessions, "/repo/main")?.comments, [comment()]);
    assert.equal(getReviewSession(otherSessions, "/repo/missing"), null);
  });

  it("retains original references when a worktree diff is refreshed", () => {
    const session = addReviewComment(createReviewSession("/repo"), comment({ side: "old", line: 8 }));
    const sessions = { [session.worktreePath]: session };

    const refreshedSessions = ensureReviewSession(sessions, "/repo");

    assert.equal(refreshedSessions, sessions);
    assert.deepEqual(getReviewSession(refreshedSessions, "/repo")?.comments, [comment({ side: "old", line: 8 })]);
  });

  it("finds a comment only for the exact file, line, and side", () => {
    const currentLine = comment();
    const deletedLine = comment({ id: "comment-2", side: "old" });
    const otherLine = comment({ id: "comment-3", line: 13 });
    const comments = [currentLine, deletedLine, otherLine];

    assert.equal(findReviewComment(comments, "src/example.ts", 12, "new"), currentLine);
    assert.equal(findReviewComment(comments, "src/example.ts", 12, "old"), deletedLine);
    assert.equal(findReviewComment(comments, "src/example.ts", 13, "new"), otherLine);
    assert.equal(findReviewComment(comments, "src/other.ts", 12, "new"), undefined);
    assert.equal(findReviewComment(comments, "src/example.ts", 14, "new"), undefined);
    assert.equal(findReviewComment(comments, undefined, 12, "new"), undefined);
  });

  it("removes a comment by id without changing other comments", () => {
    const session = addReviewComment(
      addReviewComment(createReviewSession("/repo"), comment()),
      comment({ id: "comment-2", file: "src/other.ts", line: 4 }),
    );

    const updated = removeReviewComment(session, "comment-1");

    assert.deepEqual(updated.comments, [comment({ id: "comment-2", file: "src/other.ts", line: 4 })]);
    assert.equal(removeReviewComment(updated, "missing"), updated);
  });

  it("updates a comment in place without adding a duplicate", () => {
    const original = comment();
    const other = comment({ id: "comment-2", file: "src/other.ts", line: 4 });
    const session = addReviewComment(addReviewComment(createReviewSession("/repo"), original), other);

    const updated = updateReviewComment(session, original.id, "Use a clearer name");

    assert.deepEqual(updated.comments, [
      { ...original, comment: "Use a clearer name" },
      other,
    ]);
    assert.equal(updated.comments.length, session.comments.length);
    assert.deepEqual(session.comments, [original, other]);
    assert.equal(updateReviewComment(updated, "missing", "Ignored"), updated);
    assert.equal(updateReviewComment(updated, original.id, "Use a clearer name"), updated);
  });

  it("clears all comments while preserving the review session", () => {
    const session = addReviewComment(
      addReviewComment(createReviewSession("/repo"), comment()),
      comment({ id: "comment-2", file: "src/other.ts", line: 4 }),
    );

    const updated = clearReviewComments(session);

    assert.deepEqual(updated, { worktreePath: "/repo", comments: [] });
    assert.deepEqual(session.comments, [comment(), comment({ id: "comment-2", file: "src/other.ts", line: 4 })]);
    assert.equal(clearReviewComments(updated), updated);
  });

  it("serializes comments as a YAML list", () => {
    const session = addReviewComment(
      addReviewComment(createReviewSession("/repo"), comment({ file: "src/a.ts", line: 3, side: "new", comment: "Rename this" })),
      comment({ id: "comment-2", file: "src/b.ts", line: 9, side: "old", comment: "Why removed?" }),
    );

    assert.equal(
      serializeReviewComments(session),
      [
        '- file: "src/a.ts"',
        "  line: 3",
        "  side: new",
        '  comment: "Rename this"',
        '- file: "src/b.ts"',
        "  line: 9",
        "  side: old",
        '  comment: "Why removed?"',
      ].join("\n"),
    );
  });

  it("uses a block literal for multiline comments", () => {
    const session = addReviewComment(createReviewSession("/repo"), comment({ comment: "First: line\n  indented\nlast" }));

    assert.equal(
      serializeReviewComments(session),
      ['- file: "src/example.ts"', "  line: 12", "  side: new", "  comment: |-", "    First: line", "      indented", "    last"]
        .join("\n"),
    );
  });

  it("falls back to a quoted scalar when a block literal would be ambiguous", () => {
    const special = comment({ file: 'src/a:b\n".ts', comment: "\n leading blank\n\nwith empty line" });
    const out = serializeReviewComments(addReviewComment(createReviewSession("/repo"), special));

    assert.ok(out.includes(`file: ${JSON.stringify(special.file)}`));
    assert.ok(out.includes(`comment: ${JSON.stringify(special.comment)}`));
  });

  describe("computePopoverPosition", () => {
    const bounds = { left: 0, top: 0, right: 1000, bottom: 600 };
    const size = { width: 400, height: 200 };
    const anchor = (left: number, top: number) => ({ left, top, right: left + 20, bottom: top + 20 });

    it("places the popover just below the anchor when it fits", () => {
      assert.deepEqual(computePopoverPosition(anchor(100, 100), size, bounds), { left: 100, top: 126 });
    });

    it("flips above the anchor when there is no room below", () => {
      assert.deepEqual(computePopoverPosition(anchor(100, 500), size, bounds), { left: 100, top: 294 });
    });

    it("clamps vertically when it fits neither below nor above", () => {
      const short = { left: 0, top: 0, right: 1000, bottom: 300 };
      assert.deepEqual(computePopoverPosition(anchor(100, 140), size, short), { left: 100, top: 92 });
    });

    it("shifts left so the popover does not overflow the right edge", () => {
      assert.equal(computePopoverPosition(anchor(900, 100), size, bounds).left, 592);
    });

    it("keeps a margin from the left edge", () => {
      assert.equal(computePopoverPosition(anchor(-50, 100), size, bounds).left, 8);
    });

    it("pins to the top-left margin when the popover is larger than the bounds", () => {
      const tiny = { left: 0, top: 0, right: 300, bottom: 150 };
      assert.deepEqual(computePopoverPosition(anchor(100, 100), size, tiny), { left: 8, top: 8 });
    });
  });
});
