import PierreWorker from "@pierre/diffs/worker/worker.js?worker";
import { registerCustomCSSVariableTheme } from "@pierre/diffs";
import {
  getOrCreateWorkerPoolSingleton,
  terminateWorkerPoolSingleton,
  type WorkerPoolManager,
} from "@pierre/diffs/worker";

let workerPool: WorkerPoolManager | undefined;
let references = 0;
let themeRegistered = false;

const themeName = "trunks-diff";

function registerTrunksTheme() {
  if (themeRegistered) return;
  registerCustomCSSVariableTheme(themeName, {
    background: "#11111b",
    foreground: "#c9d1d9",
    "token-comment": "#8b949e",
    "token-string-expression": "#a5d6ff",
    "token-constant": "#79c0ff",
    "token-string": "#a5d6ff",
    "token-keyword": "#ff7b72",
    "token-parameter": "#ffa657",
    "token-function": "#d2a8ff",
    "token-punctuation": "#c9d1d9",
    "token-link": "#a5d6ff",
    "token-inserted": "#7ee787",
    "token-deleted": "#ffa198",
  });
  themeRegistered = true;
}

export function acquirePierreDiffWorkerPool(): { pool: WorkerPoolManager; release: () => void } {
  registerTrunksTheme();
  workerPool ??= getOrCreateWorkerPoolSingleton({
    poolOptions: {
      workerFactory: () => new PierreWorker(),
      poolSize: 1,
    },
    highlighterOptions: {
      theme: themeName,
    },
  });

  const pool = workerPool;
  references += 1;
  let released = false;

  return {
    pool,
    release() {
      if (released) return;
      released = true;
      references -= 1;
      if (references === 0) {
        terminateWorkerPoolSingleton();
        workerPool = undefined;
      }
    },
  };
}