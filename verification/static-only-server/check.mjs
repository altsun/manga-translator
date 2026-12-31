import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = new URL("../../", import.meta.url);
const serverFile = new URL("scripts/serve.mjs", root);
const serverSource = fs.readFileSync(serverFile, "utf8");
const appSource = fs.readFileSync(new URL("src/main.js", root), "utf8");
const target = "https://image.invalid/synthetic.png";
const proxy = "https://images.weserv.nl/?url=" + encodeURIComponent(target);

// Prevent runtime use of fetch even if the old server route is reintroduced.
// The only real sockets in this test are loopback requests to the static server.
let outbound = 0;
const previousFetch = globalThis.fetch;
globalThis.fetch = async () => { outbound++; throw new Error("outbound disabled by fixture"); };
const originalListen = http.Server.prototype.listen;
let server;
http.Server.prototype.listen = function (_port, callback) {
  server = this;
  return originalListen.call(this, 0, "127.0.0.1", callback);
};

function request(port, method, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: pathname }, res => {
      const parts = [];
      res.on("data", chunk => parts.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers,
        body: Buffer.concat(parts) }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function actualHttp() {
  try {
    await import(serverFile.href);
    assert.ok(server, "actual server created");
    if (!server.listening) await once(server, "listening");
    const port = server.address().port;
    const refused = [
      "/proxy", "/proxy?url=" + encodeURIComponent(target),
      "/proxy?url=not-a-url", "/%70roxy?url=" + encodeURIComponent(target),
      "/proxy?url=" + encodeURIComponent(target) + "&url=other",
    ];
    const worlds = [];
    for (const method of ["GET", "HEAD", "POST"]) {
      for (const path of refused) {
        worlds.push(request(port, method, path).then(result => {
          assert.equal(result.status, 410);
          assert.equal(result.headers["cache-control"], "no-store");
          assert.equal(result.headers["access-control-allow-origin"], undefined);
          assert.equal(result.body.toString(), method === "HEAD" ? "" : "Local image proxy is disabled.");
        }));
      }
    }
    await Promise.all(worlds);
    const home = await request(port, "GET", "/");
    assert.equal(home.status, 200);
    assert.deepEqual(home.body, fs.readFileSync(new URL("index.html", root)));
    assert.match(home.headers["content-type"], /^text\/html/);
    assert.equal(home.headers["cross-origin-opener-policy"], "same-origin");
    assert.equal(home.headers["cross-origin-embedder-policy"], "require-corp");
    const source = await request(port, "GET", "/scripts/serve.mjs");
    assert.equal(source.status, 200);
    assert.deepEqual(source.body, fs.readFileSync(serverFile));
    const missing = await request(port, "GET", "/__synthetic_missing__.png");
    assert.equal(missing.status, 404);
    const vendor = await request(port, "GET", "/vendor/jszip-3.10.2-jszip.min.js");
    assert.equal(vendor.status, 200);
    assert.deepEqual(vendor.body, fs.readFileSync(new URL("node_modules/jszip/dist/jszip.min.js", root)));
    assert.match(vendor.headers["content-type"], /^text\/javascript/);
    const directory = await request(port, "GET", "/scripts/");
    assert.equal(directory.status, 404);
    assert.equal(directory.body.toString(), "Not found");
    const unknownVendor = await request(port, "GET", "/vendor/__synthetic_unknown__.js");
    assert.equal(unknownVendor.status, 404);
    assert.equal(unknownVendor.body.toString(), "Not found");
    assert.equal(outbound, 0);
    return worlds.length + 6;
  } finally {
    http.Server.prototype.listen = originalListen;
    globalThis.fetch = previousFetch;
    if (server?.listening) await new Promise(resolve => server.close(resolve));
  }
}

function frontend(source) {
  const start = source.indexOf("const weservUrl =");
  const end = source.indexOf("function openUrlModal()", start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}

async function trace(program, enabled, successAt, retry = false) {
  const calls = [];
  const delays = [];
  function stub(kind, url) {
    const token = kind + ":" + url;
    calls.push(token);
    if (calls.length === successAt) return Promise.resolve("synthetic-image");
    return Promise.reject(Object.assign(new Error("synthetic failure"), { retryable: retry }));
  }
  const context = vm.createContext({
    fetchDirect: url => stub("fetch", url),
    imgToBlob: url => stub("img", url),
    isRetryableImageError: err => err.retryable,
    retryDelayMs: () => 0,
    imageFetchError: () => new Error("all failed"),
    imageFailureMessage: () => "all failed",
    setTimeout: callback => { delays.push(1); callback(); },
    // A retired local-helper mutant can be evaluated with harmless values.
    location: { hostname: "localhost", origin: "http://localhost:5173" },
  });
  vm.runInContext(program + "\nglobalThis.run = fetchImageBlob;", context);
  let result = false;
  try { result = (await context.run(target, enabled)) === "synthetic-image"; }
  catch { /* expected all-strategies failure */ }
  return { calls, result, delays: delays.length };
}

async function frontendEvidence(program) {
  // Independent literal contract, not derived from implementation.
  const ordinary = ["fetch:" + target, "img:" + target];
  const optIn = ["fetch:" + target, "fetch:" + proxy, "img:" + proxy, "img:" + target];
  let worlds = 0;
  for (const enabled of [false, true]) {
    const expected = enabled ? optIn : ordinary;
    for (let stop = 1; stop <= expected.length + 1; stop++) {
      const result = await trace(program, enabled, stop);
      assert.deepEqual(result.calls, expected.slice(0, stop));
      assert.equal(result.result, stop <= expected.length);
      assert.equal(result.delays, 0);
      worlds++;
    }
  }
  const retry = await trace(program, false, 2, true);
  assert.deepEqual(retry.calls, [ordinary[0], ordinary[0]]);
  assert.equal(retry.delays, 1);
  assert.equal(retry.result, true);
  const exhausted = await trace(program, false, 5, true);
  assert.deepEqual(exhausted.calls, [ordinary[0], ordinary[0], ordinary[1], ordinary[1]]);
  assert.equal(exhausted.result, false);
  assert.equal(exhausted.delays, 2);
  return worlds + 2;
}

function routeGuard(source) {
  const start = source.indexOf('  if (urlPath === "/proxy")');
  const end = source.indexOf("  const rel =", start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}

function routeWitness(program) {
  const context = vm.createContext({ urlPath: "/proxy" });
  let status, body, calls = 0;
  context.res = { writeHead(value) { status = value; return this; }, end(value) { body = value; } };
  context.fetch = () => { calls++; };
  vm.runInContext("(() => {" + program + "})()", context);
  assert.equal(status, 410);
  assert.equal(body, "Local image proxy is disabled.");
  assert.equal(calls, 0);
}

const httpWorlds = await actualHttp();
const program = frontend(appSource);
const frontWorlds = await frontendEvidence(program);
routeWitness(routeGuard(serverSource));
const routeMutants = [
  routeGuard(serverSource).replace("410", "200"),
  routeGuard(serverSource).replace("    return;", '    fetch("https://image.invalid/synthetic.png"); return;'),
  routeGuard(serverSource).replace('urlPath === "/proxy"', 'urlPath === "/other"'),
];
for (const mutant of routeMutants) assert.throws(() => routeWitness(mutant), assert.AssertionError);
const frontMutants = [
  program.replace("  strategies.push(() => fetchDirect(url));", ""),
  program.replace("if (useProxy)", "if (true)"),
  program.replace("  strategies.push(() => fetchDirect(url));",
    '  strategies.push(() => fetchDirect(location.origin + "/proxy?url=" + encodeURIComponent(url)));\n  strategies.push(() => fetchDirect(url));'),
];
for (const mutant of frontMutants) {
  await assert.rejects(frontendEvidence(mutant), assert.AssertionError);
}
// Fixed source boundary: no outbound request sink or retired local client helper.
assert.doesNotMatch(serverSource, /\bfetch\s*\(|\bhttp\.request\s*\(|\bhttp\.get\s*\(|node:https|node:dns/);
assert.doesNotMatch(program, /localProxyUrl|isLocalDev|\/proxy\?/);
console.log(JSON.stringify({ httpWorlds, frontWorlds, routeMutants: 3, frontMutants: 3,
  outbound, FP: 0, FN: 0 }));
