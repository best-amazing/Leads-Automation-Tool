// src/utils/node-script.ts
// ─────────────────────────────────────────────────────────────────────────────
// Arguments for running one of the server's scripts in a child Node process.
//
// When this process runs compiled code (dist/), the child runs the compiled
// .js too: loading the deals scripts through ts-node costs about 100 MB more
// per process, enough to push the 512 MB Render instance over its limit while
// the server itself is running. From source (ts-node, local runs) the child
// uses ts-node as before.
//
// Children get their own heap limit (CHILD_MAX_OLD_SPACE_MB, default 192), so
// a run that grows too large fails on its own instead of taking the whole
// instance down.
// ─────────────────────────────────────────────────────────────────────────────
import * as fs from "fs";
import * as path from "path";
import { SERVER_ROOT } from "./server-root";

const runningCompiled = __filename.endsWith(".js");

/**
 * Node arguments for the script at `rel` (path from the server root, without
 * extension, e.g. "scripts/deals/run"), followed by `args`.
 */
export function nodeScriptArgs(rel: string, args: string[] = []): string[] {
  const heapMb = Number(process.env.CHILD_MAX_OLD_SPACE_MB) || 192;
  const heap = `--max-old-space-size=${heapMb}`;
  const js = path.join(SERVER_ROOT, "dist", `${rel}.js`);
  if (runningCompiled && fs.existsSync(js)) return [heap, js, ...args];
  return [heap, "-r", "ts-node/register/transpile-only", path.join(SERVER_ROOT, `${rel}.ts`), ...args];
}
