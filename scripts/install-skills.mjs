import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const destRoot = join(root, ".opencode", "skills");
const manifestPath = join(destRoot, ".installed-skills.json");
const force = process.argv.includes("--force");
const require = createRequire(import.meta.url);

let sourceRoot;
try {
  sourceRoot = join(dirname(require.resolve("@wix/agent-skills/package.json")), "skills");
} catch {
  console.log(
    "install-skills: @wix/agent-skills no está instalado (¿npm i --omit=dev?); se omite.",
  );
  process.exit(0);
}

let managed = [];
try {
  const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (Array.isArray(parsed)) managed = parsed;
} catch {
  managed = [];
}

const managedSet = new Set(managed);
const skills = readdirSync(sourceRoot).filter((name) => {
  const dir = join(sourceRoot, name);
  return statSync(dir).isDirectory() && existsSync(join(dir, "SKILL.md"));
});

let installed = 0;
let skipped = 0;

for (const skill of skills) {
  const dest = join(destRoot, skill);
  const exists = existsSync(dest);
  const isManaged = managedSet.has(skill);

  if (exists && !(force && isManaged)) {
    skipped += 1;
    continue;
  }

  if (exists) rmSync(dest, { recursive: true, force: true });
  cpSync(join(sourceRoot, skill), dest, { recursive: true });
  managedSet.add(skill);
  installed += 1;
}

mkdirSync(destRoot, { recursive: true });
writeFileSync(manifestPath, `${JSON.stringify([...managedSet].sort(), null, 2)}\n`);

console.log(`install-skills: ${installed} instaladas, ${skipped} omitidas en .opencode/skills`);
if (skipped > 0 && !force) {
  console.log(
    "install-skills: las existentes no se pisan (skills locales personalizadas a salvo).",
  );
}
