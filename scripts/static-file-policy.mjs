import fs from "node:fs";
import path from "node:path";

// A string prefix is not a directory boundary. Only a strict descendant is
// eligible; reject a different drive, root itself and sibling prefixes.
export function isStaticDescendant(root, candidate, paths = path) {
  const relative = paths.relative(root, candidate);
  return relative !== "" && relative !== ".." &&
    !relative.startsWith(".." + paths.sep) && !paths.isAbsolute(relative);
}

// Static development files must be regular files inside the actual root.
// Check every path component so a local link/junction is not transparently
// followed. This is a pre-read containment check, not an atomic traversal
// against concurrent local filesystem mutation.
export function resolveStaticFile(root, candidate) {
  if (!isStaticDescendant(root, candidate)) return { status: 403 };
  try {
    const rootInfo = fs.lstatSync(root);
    if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) return { status: 403 };
    const actualRoot = fs.realpathSync(root);
    const components = path.relative(root, candidate).split(path.sep);
    let current = root;
    for (const [index, component] of components.entries()) {
      // Windows alternate data streams are not regular static asset paths.
      if (process.platform === "win32" && component.includes(":")) return { status: 403 };
      current = path.join(current, component);
      const info = fs.lstatSync(current);
      if (info.isSymbolicLink()) return { status: 403 };
      if (index === components.length - 1 ? !info.isFile() : !info.isDirectory()) {
        return { status: 404 };
      }
    }
    const resolved = fs.realpathSync(candidate);
    if (!isStaticDescendant(actualRoot, resolved)) return { status: 403 };
    if (!fs.lstatSync(resolved).isFile()) return { status: 403 };
    return { status: 200, filePath: resolved };
  } catch (error) {
    return { status: error.code === "ENOENT" || error.code === "ENOTDIR" ? 404 : 403 };
  }
}
