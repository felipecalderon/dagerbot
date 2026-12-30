// Note: self-check for documentation structure, references, and required files; runs via `pnpm docs:check`.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, posix, relative, resolve } from "node:path";

const root = process.cwd();
const docsRoot = resolve(root, "docs");
const failures: string[] = [];

const requiredFiles = [
  "README.rst",
  "code_of_conduct.rst",
  "docs/index.rst",
  "docs/ai-policy.rst",
  "docs/legal/privacy.txt",
  "docs/legal/terms.txt",
];

for (const file of requiredFiles) {
  if (!existsSync(resolve(root, file))) {
    failures.push(`missing required file: ${file}`);
  }
}

for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith(".md")) {
    failures.push(`unexpected Markdown file at repository root: ${entry.name}`);
  }
}

function collectDocs(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (["_build", "_static", "_templates", "images"].includes(entry.name)) continue;
    if (entry.name === "conf.py") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectDocs(full));
    } else if (entry.isFile() && extname(full) === ".rst") {
      files.push(full);
    }
  }
  return files;
}

const docs = collectDocs(docsRoot);

for (const file of docs) {
  const rel = relative(root, file).replace(/\\/g, "/");
  if (extname(file) !== ".rst") failures.push(`unexpected source extension: ${rel}`);
  if (rel !== "docs/index.rst" && posix.basename(rel.replace(/^docs\//, "")) === "index.rst") {
    failures.push(`unexpected folder index: ${rel}`);
  }
}

const docNames = new Set(docs.map((file) => relative(docsRoot, file).replace(/\\/g, "/").replace(/\.rst$/, "")));

function toctreeEntries(file: string): string[] {
  const entries: string[] = [];
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  let directiveIndent = -1;

  for (const line of lines) {
    if (directiveIndent < 0) {
      if (/^\s*\.\. toctree::/.test(line)) directiveIndent = line.length - line.trimStart().length;
      continue;
    }
    if (!line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    if (indent <= directiveIndent) {
      directiveIndent = /^\s*\.\. toctree::/.test(line) ? indent : -1;
      continue;
    }
    const value = line.trim();
    if (value.startsWith(":")) continue;
    entries.push(value.replace(/\s*<[^>]+>$/, "").trim());
  }
  return entries;
}

const indexEntries = toctreeEntries(resolve(docsRoot, "index.rst"));
const indexed = new Set(indexEntries);
const indexFile = resolve(docsRoot, "index.rst");

if (!existsSync(indexFile)) {
  failures.push("missing docs/index.rst");
} else {
  for (const entry of indexEntries) {
    if (!docNames.has(entry)) failures.push(`docs/index: toctree references missing page "${entry}"`);
  }
  for (const name of docNames) {
    if (name !== "index" && !indexed.has(name)) failures.push(`page not listed in docs/index.rst: ${name}`);
  }
}

const labels = new Set<string>();
for (const file of docs) {
  for (const match of readFileSync(file, "utf8").matchAll(/^\.\. _([A-Za-z0-9][\w.-]*):/gm)) {
    if (labels.has(match[1])) failures.push(`duplicate label "${match[1]}" in ${relative(root, file)}`);
    labels.add(match[1]);
  }
}

function targetOf(role: string): string {
  const angle = /<([^>]+)>/.exec(role);
  return (angle ? angle[1] : role).trim();
}

for (const file of docs) {
  const content = readFileSync(file, "utf8");
  const rel = relative(root, file).replace(/\\/g, "/");
  const current = relative(docsRoot, file).replace(/\\/g, "/");

  for (const match of content.matchAll(/:doc:`([^`]+)`/g)) {
    const target = targetOf(match[1]);
    const resolved = target.startsWith("/")
      ? target.slice(1)
      : posix.normalize(posix.join(dirname(current), target));
    if (!docNames.has(resolved)) failures.push(`${rel}: broken doc reference "${target}"`);
  }

  for (const match of content.matchAll(/:ref:`([^`]+)`/g)) {
    const target = targetOf(match[1]);
    if (!labels.has(target)) failures.push(`${rel}: broken ref "${target}"`);
  }
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log(`docs checks passed (${docs.length} files)`);
