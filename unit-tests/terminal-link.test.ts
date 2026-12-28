import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldOpenTerminalLink } from "../src/lib/terminal-link-logic.ts";

const none = { metaKey: false, ctrlKey: false };
const meta = { metaKey: true, ctrlKey: false };
const ctrl = { metaKey: false, ctrlKey: true };

test("opens http and https with the platform modifier", () => {
  for (const uri of ["https://e.x", "http://e.x", "HTTPS://e.x"]) {
    assert.equal(shouldOpenTerminalLink(uri, meta, true), true, uri);
    assert.equal(shouldOpenTerminalLink(uri, ctrl, false), true, uri);
  }
});

test("requires the platform modifier", () => {
  assert.equal(shouldOpenTerminalLink("https://e.x", none, true), false);
  assert.equal(shouldOpenTerminalLink("https://e.x", none, false), false);
  assert.equal(shouldOpenTerminalLink("https://e.x", ctrl, true), false);
  assert.equal(shouldOpenTerminalLink("https://e.x", meta, false), false);
});

test("rejects other schemes", () => {
  for (const uri of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "vbscript:x"]) {
    assert.equal(shouldOpenTerminalLink(uri, meta, true), false, uri);
    assert.equal(shouldOpenTerminalLink(uri, ctrl, false), false, uri);
  }
});

test("rejects unparseable uris", () => {
  assert.equal(shouldOpenTerminalLink("not a url", meta, true), false);
  assert.equal(shouldOpenTerminalLink("", ctrl, false), false);
});
