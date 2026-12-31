import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isStaticDescendant, resolveStaticFile } from "../../scripts/static-file-policy.mjs";

const policySource = fs.readFileSync(new URL("../../scripts/static-file-policy.mjs", import.meta.url), "utf8");

// Literal path topology oracle: no paths are used as HTTP requests.
const lexical = [
  [path.posix, "/fixture/project", "/fixture/project/a.txt", true],
  [path.posix, "/fixture/project", "/fixture/project/sub/a.txt", true],
  [path.posix, "/fixture/project", "/fixture/project", false],
  [path.posix, "/fixture/project", "/fixture/project-other/a.txt", false],
  [path.posix, "/fixture/project", "/fixture/other/a.txt", false],
  [path.posix, "/fixture/project", "/fixture/project/sub/../../other/a.txt", false],
  [path.win32, "C:\\fixture\\project", "C:\\fixture\\project\\a.txt", true],
  [path.win32, "C:\\fixture\\project", "C:\\fixture\\project\\sub\\a.txt", true],
  [path.win32, "C:\\fixture\\project", "C:\\fixture\\project", false],
  [path.win32, "C:\\fixture\\project", "C:\\fixture\\project-other\\a.txt", false],
  [path.win32, "C:\\fixture\\project", "D:\\fixture\\project\\a.txt", false],
  [path.win32, "C:\\fixture\\project", "C:\\fixture\\project\\sub\\..\\..\\other\\a.txt", false],
];
function lexicalCheck(predicate) {
  for (const [flavor, root, candidate, expected] of lexical) {
    assert.equal(predicate(root, candidate, flavor), expected);
  }
}

const base = fs.mkdtempSync(path.join(os.tmpdir(), "mt-static-confinement-"));
const root = path.join(base, "project");
const sibling = path.join(base, "project-other");
let linkControls = 0;
let linkSkips = 0;
const physical = [];
function record(candidate, status, expectedFile) { physical.push({ candidate, status, expectedFile }); }
function mklink(name, destination, type) {
  try {
    fs.symlinkSync(destination, name, type);
    return true;
  } catch (err) {
    if (!["EPERM", "EACCES", "ENOTSUP", "ENOSYS"].includes(err.code)) throw err;
    linkSkips++;
    return false;
  }
}
function checkPhysical(resolve) {
  for (const row of physical) {
    const actual = resolve(root, row.candidate);
    assert.equal(actual.status, row.status);
    if (row.status === 200) assert.equal(actual.filePath, fs.realpathSync(row.expectedFile));
    else assert.deepEqual(actual, { status: row.status }); // no disclosure
  }
}
async function mutated(old, replacement, label) {
  assert.ok(policySource.includes(old), "actual mutation site must exist");
  return import("data:text/javascript;base64," + Buffer.from(
    policySource.replace(old, replacement) + "\n// " + label).toString("base64"));
}

try {
  fs.mkdirSync(root);
  fs.mkdirSync(sibling);
  fs.mkdirSync(path.join(root, "nested"));
  const regular = path.join(root, "normal.txt");
  const nested = path.join(root, "nested", "data.txt");
  const other = path.join(sibling, "synthetic.txt");
  fs.writeFileSync(regular, "synthetic inside");
  fs.writeFileSync(nested, "synthetic nested");
  fs.writeFileSync(other, "synthetic sibling");
  record(regular, 200, regular);
  record(nested, 200, nested);
  record(other, 403);
  record(root, 403);
  record(path.join(root, "nested"), 404);
  record(path.join(root, "absent.txt"), 404);
  record(path.join(root, "normal.txt", "child"), 404);
  const dirType = process.platform === "win32" ? "junction" : "dir";
  const outerLink = path.join(root, "outer-link");
  if (mklink(outerLink, sibling, dirType)) {
    record(path.join(outerLink, "synthetic.txt"), 403);
    linkControls++;
  }
  const innerLink = path.join(root, "inner-link");
  if (mklink(innerLink, path.join(root, "nested"), dirType)) {
    record(path.join(innerLink, "data.txt"), 403);
    linkControls++;
  }
  const fileLink = path.join(root, "file-link");
  if (mklink(fileLink, regular, "file")) {
    record(fileLink, 403);
    linkControls++;
  }
  lexicalCheck(isStaticDescendant);
  checkPhysical(resolveStaticFile);
  // Mutation controls affect the actual policy source, not the oracle.
  const prefix = await mutated(
    'return relative !== "" && relative !== ".." &&\n    !relative.startsWith(".." + paths.sep) && !paths.isAbsolute(relative);',
    "return candidate.startsWith(root);", "legacy prefix");
  assert.throws(() => lexicalCheck(prefix.isStaticDescendant), assert.AssertionError);
  const directory = await mutated(
    'index === components.length - 1 ? !info.isFile() : !info.isDirectory()',
    'index !== components.length - 1 && !info.isDirectory()', "directory");
  // This mutant still fails final physical regular-file proof; observe
  // its independently distinct 403 instead of expected 404.
  assert.throws(() => checkPhysical(directory.resolveStaticFile), assert.AssertionError);
  const missing = await mutated(
    'error.code === "ENOENT" || error.code === "ENOTDIR" ? 404 : 403',
    '403', "missing");
  assert.throws(() => checkPhysical(missing.resolveStaticFile), assert.AssertionError);
  let killed = 3;
  if (linkControls >= 2) {
    const follow = await mutated('if (info.isSymbolicLink()) return { status: 403 };',
      'if (false) return { status: 403 };', "follow internal directory links");
    assert.throws(() => checkPhysical(follow.resolveStaticFile), assert.AssertionError);
    killed++;
  }
  console.log(JSON.stringify({ lexical: lexical.length, physical: physical.length,
    linkControls, linkSkips, mutantsKilled: killed, FP: 0, FN: 0 }));
} finally {
  // All link targets are inside this own disposable fixture; no user data.
  const resolved = fs.realpathSync(base);
  assert.equal(path.dirname(resolved), fs.realpathSync(os.tmpdir()));
  assert.ok(path.basename(resolved).startsWith("mt-static-confinement-"));
  fs.rmSync(base, { recursive: true, force: true });
}
