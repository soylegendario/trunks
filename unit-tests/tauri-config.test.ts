import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"));
const security = config.app.security;

function directives(csp: unknown): Map<string, string[]> {
  assert.equal(typeof csp, "string");
  return new Map(
    (csp as string)
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...values]) => [name, values]),
  );
}

test("csp is defined", () => {
  assert.equal(typeof security.csp, "string");
  assert.deepEqual(directives(security.csp).get("default-src"), ["'self'"]);
});

test("script-src forbids inline and eval", () => {
  const scripts = directives(security.csp).get("script-src");
  assert.deepEqual(scripts, ["'self'"]);
});

test("img-src allows no remote origins", () => {
  assert.deepEqual(directives(security.csp).get("img-src"), ["'self'", "data:"]);
});

test("connect-src allows only IPC", () => {
  assert.deepEqual(directives(security.csp).get("connect-src"), ["ipc:", "http://ipc.localhost"]);
});

test("Tauri only leaves style-src unmodified so inline styles stay allowed", () => {
  assert.deepEqual(security.dangerousDisableAssetCspModification, ["style-src"]);
});

test("devCsp adds only the dev server", () => {
  const expected = directives(security.csp);
  expected.get("connect-src")!.push("ws://localhost:1420", "ws://localhost:1421", "http://localhost:1420");
  assert.deepEqual(directives(security.devCsp), expected);
});
