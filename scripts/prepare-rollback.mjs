// Manual local-only compatibility artifact. Never publishes or changes either input.
import { createHash } from "node:crypto";
import { copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Historical PR #23 browser URLs (fd1eb5e1, release 0.14.34), not the current
// install. Extending support for a future asset generation requires review.
const executables = [
  "jszip-3.10.2-jszip.min.js",
  "tesseract.js-7.0.0-tesseract.min.js",
  "tesseract.js-7.0.0-worker.min.js",
];
const required = [...executables, "jszip-3.10.2-LICENSE.txt", "tesseract.js-7.0.0-LICENSE.txt"];
const optional = executables.map(name => name + ".LICENSE.txt");
const digest = path => createHash("sha256").update(readFileSync(path)).digest("hex");
function directory(path) {
  if (!lstatSync(path).isDirectory()) throw new Error("Expected real directory: " + path);
  return realpathSync(path);
}
function regular(path) {
  if (!lstatSync(path).isFile()) throw new Error("Expected regular file: " + path);
}
function files(root, prefix = "", directories = []) {
  const entries = [];
  for (const name of readdirSync(join(root, prefix))) {
    const path = join(prefix, name);
    const stat = lstatSync(join(root, path));
    if (stat.isDirectory()) {
      directories.push(path);
      entries.push(...files(root, path, directories));
    } else if (stat.isFile()) entries.push(path);
    else throw new Error("Non-regular static asset: " + path);
  }
  return entries;
}
// Preserve one spelling per portable path. Directory prefixes matter even
// when a case-insensitive filesystem would let the wrong spelling open.
function requireDistinctSpellings(paths) {
  const spellings = new Map();
  for (const path of paths) {
    const folded = path.toLowerCase();
    const original = spellings.get(folded);
    if (original !== undefined && original !== path) throw new Error("Case-alias static asset: " + path);
    spellings.set(folded, path);
  }
}
const inside = (parent, child) => {
  const rel = relative(parent, child);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep));
};

export function prepareRollback(older, newer, output, manifest) {
  const base = directory(older), active = directory(newer);
  const dest = join(directory(dirname(resolve(output))), basename(resolve(output)));
  if (inside(base, dest) || inside(active, dest) || inside(dest, base) || inside(dest, active)) {
    throw new Error("Output must be separate from both builds");
  }
  const oldDirectories = [];
  const original = files(base, "", oldDirectories);
  for (const path of ["index.html", "_headers", join("src", "main.js")]) {
    if (!original.includes(path)) throw new Error("Missing exact-case old static asset: " + path);
  }
  if (!readdirSync(active).includes("vendor")) throw new Error("Missing exact-case active vendor directory");
  const vendor = directory(join(active, "vendor"));
  const activeNames = readdirSync(vendor);
  const known = [...required, ...optional];
  requireDistinctSpellings([...known, ...activeNames]);
  const keys = Object.keys(manifest);
  if (required.some(name => !Object.hasOwn(manifest, name)) ||
      keys.some(name => !known.includes(name))) {
    throw new Error("Incomplete or unrecognized vendor manifest");
  }
  // Every staged license companion present in the active artifact must be retained.
  for (const name of optional) {
    if (activeNames.includes(name) && !Object.hasOwn(manifest, name)) {
      throw new Error("Missing companion notice in manifest: " + name);
    }
  }
  const retained = new Map();
  for (const name of keys) {
    if (!activeNames.includes(name)) throw new Error("Missing exact-case active vendor asset: " + name);
    const source = join(vendor, name);
    regular(source);
    if (!/^[0-9a-f]{64}$/.test(manifest[name]) || digest(source) !== manifest[name]) {
      throw new Error("Vendor checksum mismatch: " + name);
    }
    const target = join("vendor", name);
    if (original.includes(target) && digest(join(base, target)) !== manifest[name]) {
      throw new Error("Conflicting versioned vendor bytes: " + name);
    }
    retained.set(target, source);
  }
  requireDistinctSpellings([...oldDirectories, ...original, "vendor", ...retained.keys()]);
  // Exclusive output creation: never overwrite an earlier artifact or either input.
  mkdirSync(dest);
  try {
    const copies = new Map(original.map(path => [path, join(base, path)]));
    for (const [path, source] of retained) if (!copies.has(path)) copies.set(path, source);
    for (const [path, source] of copies) {
      const target = join(dest, path);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
    }
    const written = files(dest);
    if (written.length !== copies.size || written.some(path => !copies.has(path))) {
      throw new Error("Output file paths differ from exact planned paths");
    }
    for (const path of original) {
      if (digest(join(dest, path)) !== digest(join(base, path))) throw new Error("Base bytes changed: " + path);
    }
    for (const name of keys) {
      if (digest(join(dest, "vendor", name)) !== manifest[name]) throw new Error("Copied vendor checksum mismatch: " + name);
    }
  } catch (error) {
    rmSync(dest, { recursive: true, force: true });
    throw error;
  }
  return { output: dest, retained: keys.length };
}

const directEntry = (() => {
  try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); }
  catch { return false; }
})();
if (directEntry) {
  const [older, newer, output, manifestPath, ...rest] = process.argv.slice(2);
  if (!older || !newer || !output || !manifestPath || rest.length) {
    throw new Error("Usage: node scripts/prepare-rollback.mjs OLD_DIST ACTIVE_DIST NEW_DIR TRUSTED_VENDOR_SHA256_JSON");
  }
  console.log(JSON.stringify(prepareRollback(older, newer, output, JSON.parse(readFileSync(manifestPath, "utf8")))));
}
