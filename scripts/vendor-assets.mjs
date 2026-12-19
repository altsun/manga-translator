import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { browserAssetName, browserPackages } from "../src/browser-deps.js";

// Copy only browser entrypoints and the Tesseract worker. No automatic
// directory traversal, platform-dependent binaries, ONNX models, or WASM.
const localSpecs = Object.values(browserPackages).filter(spec => !spec.cdn);
const entries = localSpecs.flatMap(spec => {
  const names = [spec.file];
  if (spec === browserPackages.Tesseract) names.push("worker.min.js");
  return names.map(file => [browserAssetName(spec, file), { spec, file }]);
});

const byName = new Map(entries);
export function vendorFile(root, name) {
  const entry = byName.get(name);
  if (!entry) return null;
  const { spec, file } = entry;
  const dependencyRoot = join(root, "node_modules");
  const pkgDir = join(dependencyRoot, spec.packageName);
  for (const dir of [dependencyRoot, pkgDir, join(pkgDir, "dist")]) {
    if (!lstatSync(dir).isDirectory()) throw new Error("Expected real browser dependency directory");
  }
  const actual = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  if (actual.name !== spec.packageName || actual.version !== spec.version) {
    throw new Error("Mismatched browser dependency; run npm ci: " + spec.packageName);
  }
  const source = join(pkgDir, "dist", file);
  if (!lstatSync(source).isFile()) throw new Error("Expected regular browser asset: " + file);
  return source;
}

export const vendorAssets = () => [...byName.keys()];

export function vendorNotices(root) {
  const files = [];
  for (const spec of localSpecs) {
    const pkgDir = join(root, "node_modules", spec.packageName);
    const license = join(pkgDir, spec === browserPackages.JSZip ? "LICENSE.markdown" : "LICENSE.md");
    if (!lstatSync(license).isFile()) throw new Error("Expected regular license notice: " + spec.packageName);
    files.push([browserAssetName(spec, "LICENSE.txt"), license]);
  }
  for (const [name, { spec, file }] of byName) {
    const companion = join(root, "node_modules", spec.packageName, "dist", file + ".LICENSE.txt");
    try {
      if (!lstatSync(companion).isFile()) throw new Error("Expected regular bundled license notice");
      files.push([name + ".LICENSE.txt", companion]);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  return files;
}
