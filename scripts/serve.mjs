import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { vendorFile } from "./vendor-assets.mjs";
import { resolveStaticFile } from "./static-file-policy.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 5173);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".onnx": "application/octet-stream",
};

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, `http://localhost:${PORT}`);
  const urlPath = decodeURIComponent(parsed.pathname);

  // The development server is static-only. Never forward a caller's URL
  // from this process, even when the browser cannot load an image via CORS.
  if (urlPath === "/proxy") {
    res.writeHead(410, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" })
      .end("Local image proxy is disabled.");
    return;
  }

  const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  let filePath = path.join(ROOT, rel);
  if (rel.startsWith("vendor/")) {
    try {
      filePath = vendorFile(ROOT, rel.slice("vendor/".length));
    } catch {
      res.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end("Run npm ci to install browser dependencies.");
      return;
    }
    if (!filePath) {
      res.writeHead(404).end("Not found");
      return;
    }
  }

  const resolved = resolveStaticFile(ROOT, filePath);
  if (resolved.status !== 200) {
    res.writeHead(resolved.status).end(resolved.status === 404 ? "Not found" : "Forbidden");
    return;
  }
  filePath = resolved.filePath;

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found");
      return;
    }
    const type = MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, {
      "content-type": type,
      "cache-control": "no-cache",
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-embedder-policy": "require-corp",
      "cross-origin-resource-policy": "cross-origin",
    });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`Manga Translator đang chạy tại http://localhost:${PORT}`);
});
