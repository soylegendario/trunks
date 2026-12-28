import { test } from "node:test";
import assert from "node:assert/strict";
import DOMPurify from "dompurify";
import { JSDOM } from "jsdom";
import { isMarkdownPath, renderMarkdown } from "../src/lib/markdown-logic.ts";

test("isMarkdownPath detects markdown extensions", () => {
  assert.equal(isMarkdownPath("README.md"), true);
  assert.equal(isMarkdownPath("docs/a.MD"), true);
  assert.equal(isMarkdownPath("x.markdown"), true);
  assert.equal(isMarkdownPath("x.mdx"), true);
});

test("isMarkdownPath rejects other files", () => {
  assert.equal(isMarkdownPath("a.txt"), false);
  assert.equal(isMarkdownPath("Makefile"), false);
  assert.equal(isMarkdownPath("md"), false);
  assert.equal(isMarkdownPath("a.md.bak"), false);
});

const purifier = DOMPurify(new JSDOM("").window);
const render = (src: string) => renderMarkdown(src, purifier);

// Spelled out here, not imported, so dropping an entry from the sanitiser fails a test.
const forbiddenTags = [
  "style", "form", "button", "textarea", "select", "option",
  "area", "map", "iframe", "video", "audio", "source", "image",
];
const forbiddenAttrs = ["style", "srcset", "action", "formaction", "background", "poster"];

test("renderMarkdown removes style elements and attributes", () => {
  assert.doesNotMatch(render("x <style>body{display:none}</style>"), /<style|display:none/);
  assert.doesNotMatch(render('<p style="background:url(https://e.x/a)">x</p>'), /e\.x|style=/);
});

test("renderMarkdown removes every forbidden tag", () => {
  for (const tag of forbiddenTags) {
    const html = tag === "option" ? "<option>o</option>" : `<${tag}>t</${tag}>`;
    const source = tag === "image" ? `<svg>${html}</svg>` : html;
    assert.doesNotMatch(render(source), new RegExp(`<${tag}[\\s/>]`, "i"), tag);
  }
});

test("renderMarkdown removes every forbidden attribute", () => {
  for (const attr of forbiddenAttrs) {
    assert.doesNotMatch(render(`<div ${attr}="x">t</div>`), new RegExp(`${attr}=`), attr);
  }
});

test("renderMarkdown removes forms and image maps", () => {
  const out = render(
    '<form action="https://e.x"><button>go</button><input></form>' +
      '<img src="x.png" usemap="#m"><map name="m"><area shape="rect" coords="0,0,1,1" href="https://e.x"></map>',
  );
  assert.doesNotMatch(out, /<form|<button|<input|<area|<map|e\.x/);
});

test("renderMarkdown drops remote and relative image sources", () => {
  assert.doesNotMatch(render("![a](https://e.x/p.png)"), /e\.x|src=/);
  assert.doesNotMatch(render("![a](p.png)"), /src=/);
  assert.doesNotMatch(render('<img src="https://e.x/data:image/png">'), /src=/);
  assert.doesNotMatch(render('<img src="data:text/html,x">'), /src=/);
  assert.doesNotMatch(render('<svg><image href="https://e.x/a"/></svg>'), /e\.x/);
});

test("renderMarkdown keeps task list checkboxes and their state", () => {
  const out = render("- [x] done\n- [ ] pending\n");
  const boxes = [...new JSDOM(out).window.document.querySelectorAll("input")];
  assert.deepEqual(boxes.map((b) => [b.type, b.checked, b.disabled]), [
    ["checkbox", true, true],
    ["checkbox", false, true],
  ]);
});

test("renderMarkdown removes inputs that are not checkboxes", () => {
  for (const src of ["<input>", '<input type="text">', '<input type="image" src="https://e.x/a">', '<input type="submit">']) {
    assert.doesNotMatch(render(src), /<input/, src);
  }
});

test("renderMarkdown makes raw checkboxes inert", () => {
  const out = render('<input type="CHECKBOX" name="n" value="v" id="i" form="f">');
  const box = new JSDOM(out).window.document.querySelector("input")!;
  assert.deepEqual(box.getAttributeNames().sort(), ["disabled", "type"]);
});

test("renderMarkdown keeps data image sources", () => {
  assert.match(render("![a](data:image/png;base64,AAAA)"), /src="data:image\/png;base64,AAAA"/);
  assert.match(render('<img src="data:IMAGE/PNG;base64,AAAA">'), /src=/);
});

test("renderMarkdown keeps links with safe rel", () => {
  const out = render("[t](https://e.x)");
  assert.match(out, /href="https:\/\/e\.x"/);
  assert.match(out, /target="_blank"/);
  assert.match(out, /rel="noopener noreferrer"/);
});

test("renderMarkdown keeps ordinary markdown", () => {
  const out = render("# h\n\n- i\n\n```\nc\n```\n\n|a|\n|-|\n|1|\n");
  for (const tag of ["<h1>", "<li>", "<code>", "<table>"]) assert.ok(out.includes(tag), tag);
});

test("renderMarkdown installs its hook once per purifier", () => {
  const own = DOMPurify(new JSDOM("").window);
  let installed = 0;
  const addHook = own.addHook.bind(own);
  own.addHook = ((...args: Parameters<typeof addHook>) => {
    installed++;
    addHook(...args);
  }) as typeof own.addHook;
  renderMarkdown("a", own);
  renderMarkdown("b", own);
  assert.equal(installed, 1);
});
