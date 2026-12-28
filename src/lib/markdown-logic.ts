import { marked } from "marked";
import DOMPurify, { type DOMPurify as Purifier } from "dompurify";

const MD_EXT = /\.(md|markdown|mdx)$/i;

export function isMarkdownPath(path: string): boolean {
  return MD_EXT.test(path);
}

export const MARKDOWN_FORBID_TAGS: readonly string[] = [
  "style", "form", "button", "textarea", "select", "option",
  "area", "map", "iframe", "video", "audio", "source", "image",
];
export const MARKDOWN_FORBID_ATTR: readonly string[] = [
  "style", "srcset", "action", "formaction", "background", "poster",
];

const hooked = new WeakSet<Purifier>();
function ensureHook(purifier: Purifier) {
  if (hooked.has(purifier)) return;
  hooked.add(purifier);
  purifier.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A" && node.hasAttribute("href")) {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
    // The only input allowed is the inert checkbox of a GFM task list.
    if (node.tagName === "INPUT") {
      if (node.getAttribute("type")?.toLowerCase() !== "checkbox") {
        node.remove();
        return;
      }
      for (const name of node.getAttributeNames()) {
        if (name !== "type" && name !== "checked") node.removeAttribute(name);
      }
      node.setAttribute("disabled", "");
    }
    // Only inline images: any other source would be a request made by previewing a file.
    const src = node.tagName === "IMG" ? node.getAttribute("src") : null;
    if (src !== null && !/^data:image\//i.test(src)) {
      node.removeAttribute("src");
    }
  });
}

/** Renders Markdown to sanitized HTML. Requires a DOM (browser/webview). */
export function renderMarkdown(src: string, purifier: Purifier = DOMPurify): string {
  if (!purifier.isSupported) return "";
  ensureHook(purifier);
  const raw = marked.parse(src, { async: false, gfm: true }) as string;
  return purifier.sanitize(raw, {
    FORBID_TAGS: [...MARKDOWN_FORBID_TAGS],
    FORBID_ATTR: [...MARKDOWN_FORBID_ATTR],
  });
}
