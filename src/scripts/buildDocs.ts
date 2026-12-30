// Note: builds HTML docs from the reST sources; runs via `pnpm docs:build`.
// Uses docs/conf.py and writes output to docs/_build/html.

import { rmSync } from "node:fs";
import { relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const docsDir = resolve(root, "docs");
const outDir = resolve(root, "docs/_build/html");

rmSync(outDir, { recursive: true, force: true });

const sphinxArgs = ["-W", "--keep-going", "-b", "html", docsDir, outDir];
let result = spawnSync("sphinx-build", sphinxArgs, { cwd: root, stdio: "inherit" });

if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
  // Fall back to an ephemeral Sphinx install via uvx when sphinx-build is not on PATH.
  result = spawnSync("uvx", ["--from", "sphinx", "sphinx-build", ...sphinxArgs], {
    cwd: root,
    stdio: "inherit",
  });
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
    console.error("sphinx-build not found. Install Sphinx with: pip install sphinx (or uvx --from sphinx sphinx-build)");
  }
}

if (result.error || result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(`docs built: ${relative(root, outDir)}`);
