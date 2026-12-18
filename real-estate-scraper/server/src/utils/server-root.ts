// src/utils/server-root.ts
// The server folder (the one holding package.json). Code under src/ runs either
// from source (ts-node) or compiled into dist/src/, which is one level deeper,
// so a fixed "../.." from __dirname points at different folders in the two
// cases. Walking up to package.json gives the same folder in both.
import * as fs from "fs";
import * as path from "path";

function findServerRoot(): string {
  let dir = __dirname;
  for (;;) {
    if (fs.existsSync(path.join(dir, "package.json")) && path.basename(dir) !== "dist") return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(__dirname, "../.."); // not found: the source layout
    dir = parent;
  }
}

export const SERVER_ROOT = findServerRoot();
