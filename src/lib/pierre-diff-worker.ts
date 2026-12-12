import { PIERRE_THEME } from "./pierre-theme";
import PierreWorker from "@pierre/diffs/worker/worker.js?worker";
import type { SupportedLanguages } from "@pierre/diffs";
import { getOrCreateWorkerPoolSingleton, type WorkerPoolManager } from "@pierre/diffs/worker";

// Languages loaded up front so the first file or diff of a common type is highlighted
// without waiting for its grammar. Others still load on demand.
const WARM_UP_LANGUAGES: SupportedLanguages[] = [
  "typescript",
  "javascript",
  "tsx",
  "svelte",
  "rust",
  "json",
  "markdown",
  "css",
  "html",
  "toml",
  "yaml",
  "bash",
  "csharp",
  "sql",
];

let workerPool: WorkerPoolManager | undefined;

// The pool lives for the whole session: terminating it when the last surface unmounts
// forced a new worker, theme and grammar load every time a file or diff was opened.
export function getPierreDiffWorkerPool(): WorkerPoolManager {
  workerPool ??= getOrCreateWorkerPoolSingleton({
    poolOptions: {
      workerFactory: () => new PierreWorker(),
      poolSize: 1,
    },
    highlighterOptions: {
      theme: PIERRE_THEME,
      langs: WARM_UP_LANGUAGES,
    },
  });
  return workerPool;
}

export function warmUpPierreDiffWorkerPool(): void {
  getPierreDiffWorkerPool()
    .initialize(WARM_UP_LANGUAGES)
    .catch((error: unknown) => console.error("Failed to warm up the Pierre worker pool:", error));
}
