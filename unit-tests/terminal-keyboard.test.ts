import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getWindowsTerminalShortcut } from "../src/lib/terminal-keyboard-logic.ts";

describe("Windows terminal shortcuts", () => {
  const windowsCtrl = { isWindows: true, ctrlKey: true, metaKey: false, altKey: false };

  it("maps Ctrl+V to paste", () => {
    assert.equal(getWindowsTerminalShortcut("v", windowsCtrl, false), "paste");
    assert.equal(getWindowsTerminalShortcut("V", windowsCtrl, false), "paste");
  });

  it("copies a selection with Ctrl+C and interrupts when nothing is selected", () => {
    assert.equal(getWindowsTerminalShortcut("c", windowsCtrl, true), "copy");
    assert.equal(getWindowsTerminalShortcut("c", windowsCtrl, false), "interrupt");
  });

  it("does not reinterpret other platforms or modified keys", () => {
    assert.equal(
      getWindowsTerminalShortcut("v", { ...windowsCtrl, isWindows: false }, false),
      null
    );
    assert.equal(
      getWindowsTerminalShortcut("v", { ...windowsCtrl, ctrlKey: false, metaKey: true }, false),
      null
    );
    assert.equal(
      getWindowsTerminalShortcut("v", { ...windowsCtrl, altKey: true }, false),
      null
    );
    assert.equal(getWindowsTerminalShortcut("x", windowsCtrl, false), null);
  });
});