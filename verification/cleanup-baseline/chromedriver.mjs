// Optional CI entry point using installed Chrome + ChromeDriver (no npm/browser downloads).
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { instrumentInpaint } from "./instrument-inpaint.mjs";

const args = process.argv.slice(2);
const workspace = args.length === 1 && args[0] === "--workspace-page-ids";
const lineCandidate = args.length === 1 && ["--line-mask", "--line-mask-holdout"].includes(args[0]);
const maskCompare = args.length === 1 && args[0] === "--mask-compare";
const instrumented = lineCandidate || maskCompare;
const split = lineCandidate ? (args[0] === "--line-mask" ? "dev" : "holdout")
  : maskCompare ? "dev" : (args[1] ?? "dev");
if ((!workspace && !instrumented && args.length !== 0 && (args.length !== 2 || args[0] !== "--split")) ||
    !["dev", "holdout", "all"].includes(split)) {
  throw new Error("Usage: node verification/cleanup-baseline/chromedriver.mjs [--split dev|holdout|all|--line-mask|--line-mask-holdout|--mask-compare|--workspace-page-ids]");
}
const repo = await realpath(resolve(dirname(fileURLToPath(import.meta.url)), "../.."));
const roots = [resolve(repo, "src"), resolve(repo, "verification", "cleanup-baseline")];
const workspaceProbe = "/verification/formal/workspace-page-id-probe.mjs";
const zipAsset = "/vendor/jszip-3.10.2-jszip.min.js";
const probe = workspace ? workspaceProbe
  : maskCompare ? "/verification/cleanup-baseline/mask-compare-probe.mjs"
    : lineCandidate ? "/verification/cleanup-baseline/line-probe.mjs"
      : "/verification/cleanup-baseline/browser-probe.mjs";
const candidateSource = instrumented &&
  instrumentInpaint(await readFile(resolve(repo, "src/inpaint.js"), "utf8"));
const selectorSha = (lineCandidate || maskCompare) &&
  createHash("sha256").update(await readFile(resolve(repo, "verification/cleanup-baseline/line-mask.mjs"))).digest("hex");
const segmentationSha = maskCompare &&
  createHash("sha256").update(await readFile(resolve(repo, "verification/cleanup-baseline/segmentation-mask.mjs"))).digest("hex");
const rejected = [];
const server = createServer(async (req, res) => {
  const url = req.url ?? "";
  const reject = () => {
    rejected.push(`${req.method} ${url.split("?")[0]}`);
    res.writeHead(404).end();
  };
  if (req.method !== "GET") return reject();
  if (url === "/favicon.ico") return res.writeHead(204).end();
  if (url === "/") {
    return res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; script-src 'self';${workspace ? " img-src blob:;" : ""} base-uri 'none'; frame-ancestors 'none'`,
      "X-Content-Type-Options": "nosniff",
    }).end("<!doctype html><meta charset=utf-8><title>Cleanup baseline</title>");
  }
  if (url === "/src/inpaint-benchmark-variant.js") {
    if (!instrumented) return reject();
    return res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8",
      "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" }).end(candidateSource);
  }
  if (workspace && (url === workspaceProbe || url === zipAsset)) {
    try {
      const local = url === workspaceProbe ? "." + workspaceProbe : "node_modules/jszip/dist/jszip.min.js";
      const file = await realpath(resolve(repo, local));
      if (!file.startsWith(repo + sep)) return reject();
      return res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8",
        "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" }).end(await readFile(file));
    } catch {
      return reject();
    }
  }
  if (!/^\/(?:src|verification\/cleanup-baseline)(?:\/[a-zA-Z0-9_-]+)*\/[a-zA-Z0-9_-]+\.m?js$/.test(url)) {
    return reject();
  }
  try {
    const file = await realpath(resolve(repo, "." + url));
    if (!roots.some(root => file.startsWith(root + sep))) return reject();
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8",
      "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" }).end(body);
  } catch {
    reject();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
const deny = createServer((_req, res) => { res.writeHead(403).end(); });
deny.on("connect", (_req, socket) => socket.destroy());
deny.listen(0, "127.0.0.1");
await once(deny, "listening");
const proxy = `http://127.0.0.1:${deny.address().port}`;
const driver = spawn(process.env.CHROMEDRIVER || "chromedriver", ["--port=0", "--allowed-ips=127.0.0.1"],
  { stdio: ["ignore", "pipe", "pipe"] });
let driverLog = "";
let driverPort;
let sessionId;
async function driverReady() {
  return await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error("ChromeDriver did not open a local port")), 10000);
    const finish = (err, port) => {
      clearTimeout(timer);
      if (err) fail(err);
      else done(port);
    };
    const read = data => {
      driverLog = (driverLog + data.toString()).slice(-16000);
      const port = /ChromeDriver was started successfully on port (\d+)/i.exec(driverLog);
      if (port && Number(port[1]) > 0) finish(null, Number(port[1]));
    };
    driver.stdout.on("data", read);
    driver.stderr.on("data", read);
    driver.once("error", error => finish(error));
    driver.once("exit", code => finish(new Error(`ChromeDriver exited with status ${code}`)));
  });
}
async function command(method, path, body, timeoutMs = 15000) {
  const res = await fetch(`http://127.0.0.1:${driverPort}${path}`, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const { value } = await res.json();
  if (!res.ok || value?.error) {
    throw new Error(`WebDriver ${method} ${path}: ${value?.message ?? res.status}`);
  }
  return value;
}
try {
  driverPort = await driverReady();
  const chrome = process.env.CHROME_BINARY || process.env.GOOGLE_CHROME_BIN || undefined;
  const session = await command("POST", "/session", {
    capabilities: { alwaysMatch: {
      browserName: "chrome",
      "goog:chromeOptions": {
        ...(chrome ? { binary: chrome } : {}),
        args: [
          "--headless=new", "--disable-background-networking", "--disable-component-update",
          "--disable-sync", "--no-first-run", "--disable-dev-shm-usage",
          // Route only the owned fixture server directly; all other requests meet the denying proxy.
          `--proxy-server=${proxy}`,
          `--proxy-bypass-list=<-loopback>;127.0.0.1:${server.address().port}`,
          "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
        ],
      },
    } },
  }, 30000);
  sessionId = session.sessionId;
  assert.match(sessionId, /^[a-zA-Z0-9_-]+$/);
  const s = `/session/${sessionId}`;
  await command("POST", s + "/timeouts", { script: 120000, pageLoad: 15000 });
  await command("POST", s + "/url", { url: origin + "/" });
  const page = await command("GET", s + "/url");
  assert.equal(page, origin + "/", "unexpected navigation");
  const result = await command("POST", s + "/execute/async", {
    script: `
      const [probe, split, candidate, workspace, maskCompare, done] = arguments;
      const violations = [];
      document.addEventListener("securitypolicyviolation", e => violations.push(e.violatedDirective));
      import(probe).then(m => (workspace ? m.runWorkspacePageIdProbe()
        : maskCompare ? m.runMaskComparison(split)
          : candidate ? m.runLineBenchmark(split) : m.runBenchmark(split))).then(
        value => done({ value, violations }),
        error => done({ error: String(error), violations })
      );`,
    args: [probe, split, lineCandidate, workspace, maskCompare],
  }, 125000);
  assert.deepEqual(rejected, [], "unexpected asset requests");
  assert.deepEqual(result.violations, [], "unexpected CSP violation");
  if (result.error) throw new Error(result.error);
  const r = result.value;
  if (workspace) {
    assert.equal(r.positives.length, 4);
    assert.equal(r.negatives.length, 4);
    assert.equal(r.unchanged, true);
    await command("POST", s + "/refresh", {});
    const reload = await command("POST", s + "/execute/async", {
      script: `const [probe, done] = arguments;
        import(probe).then(m => m.verifyWorkspacePageIdReload())
          .then(value => done({ value }), error => done({ error: String(error) }));`,
      args: [probe],
    });
    if (reload.error) throw new Error(reload.error);
    assert.equal(reload.value, "restored both original images after actual page reload");
    assert.deepEqual(rejected, [], "unexpected asset requests after reload");
    console.log(JSON.stringify({ ...r, reload: reload.value,
      chromiumVersion: session.capabilities?.browserVersion ?? null }, null, 2));
  } else {
    const expected = { dev: 80, holdout: 20, all: 100 }[split];
    assert.equal(r.rows.length, expected);
    assert.equal(Object.keys(r.byCategory).length, 5);
    assert.equal(new Set(r.rows.map(row => row.id)).size, expected, "duplicate output fixture IDs");
    if (maskCompare) {
      assert.equal(r.schema, 2);
      assert.equal(r.experiment, "flat-mask-comparison-v1");
      assert.equal(r.split, "dev");
      assert.deepEqual(r.strategies, ["line-aware", "contour-segmentation"]);
      assert.ok(r.rows.every(row => row.id.includes("-dev-")), "case entered wrong comparison split");
      assert.ok(r.rows.every(row =>
        Object.keys(row.strategies).sort().join(",") === [...r.strategies].sort().join(",")));
      for (const outcomes of Object.values(r.byCategory)) {
        const sides = [outcomes.baseline, ...Object.values(outcomes.strategies)];
        for (const side of sides) {
          assert.equal(side.accepted + side.missed + side.flagged, expected / 5);
        }
      }
      const expectedOutcomes = {
        plain: { baseline: [16, 0, 0], candidates: [16, 0, 0] },
        "adjacent-art": { baseline: [0, 16, 0], candidates: [16, 0, 0] },
        overlap: { baseline: [16, 0, 0], candidates: [0, 0, 16] },
        reversed: { baseline: [0, 0, 16], candidates: [0, 0, 16] },
        screentone: { baseline: [0, 0, 16], candidates: [0, 0, 16] },
      };
      for (const [category, wanted] of Object.entries(expectedOutcomes)) {
        const outcomes = r.byCategory[category];
        const fields = ["accepted", "missed", "flagged"];
        assert.deepEqual(fields.map((field) => outcomes.baseline[field]), wanted.baseline,
          `${category} baseline composite outcomes drifted`);
        for (const name of r.strategies) {
          const side = outcomes.strategies[name];
          assert.deepEqual(fields.map((field) => side[field]), wanted.candidates,
            `${category} ${name} composite outcomes drifted`);
        }
      }
      for (const category of ["plain", "adjacent-art"]) {
        assert.equal(r.byCategory[category].baseline.pixels?.damage,
          category === "plain" ? 0 : 1688, `${category} baseline damage drifted`);
        for (const name of r.strategies) {
          const side = r.byCategory[category].strategies[name];
          assert.equal(side.mask?.measured, 16, `${category} ${name} mask count drifted`);
          assert.equal(side.mask?.selectedProtected, 0, `${category} ${name} selected protected pixels`);
          assert.equal(side.mask?.untouchedGlyph, 0, `${category} ${name} left labelled glyph pixels`);
          assert.equal(side.pixels?.measured, 16, `${category} ${name} composite count drifted`);
          assert.equal(side.pixels?.damage, 0, `${category} ${name} changed protected pixels`);
          assert.equal(side.pixels?.residual, 0, `${category} ${name} left source glyph pixels`);
          assert.equal(side.pixels?.glyphNotClean, 0, `${category} ${name} glyph pixels not clean`);
        }
      }
      for (const category of ["plain", "reversed", "screentone", "adjacent-art"]) {
        const contrast = r.byCategory[category].strategies["contour-segmentation"];
        assert.equal(contrast.mask?.measured, 16, `${category} contrast mask count drifted`);
        assert.equal(contrast.mask?.selectedProtected, 0, `${category} contrast selected protected pixels`);
        assert.equal(contrast.mask?.untouchedGlyph, 0, `${category} contrast left labelled glyph pixels`);
      }
      assert.ok(r.byCategory["adjacent-art"].strategies["line-aware"].pixels?.measured > 0,
        "no adjacent-art line-aware composite measured");
      assert.ok(r.byCategory["adjacent-art"].strategies["contour-segmentation"].pixels?.measured > 0,
        "no adjacent-art contour-segmentation composite measured");
      r.environment.selectorSha256 = {
        "line-aware": selectorSha,
        "contour-segmentation": segmentationSha,
      };
    } else if (lineCandidate) {
      assert.equal(r.experiment, "flat-line-mask-v1");
      assert.equal(r.split, split);
      assert.ok(r.rows.every(row => row.id.includes(`-${split}-`)), "case entered wrong comparison split");
      r.environment.selectorSha256 = selectorSha;
      for (const outcomes of Object.values(r.byCategory)) for (const key of ["baseline", "candidate"]) {
        const { accepted, missed, flagged } = outcomes[key];
        assert.equal(accepted + missed + flagged, expected / 5);
      }
      assert.ok(r.byCategory["adjacent-art"].baseline.pixels?.measured > 0,
        "no adjacent-art baseline composites measured");
      assert.ok(r.byCategory["adjacent-art"].candidate.pixels?.measured > 0,
        "no adjacent-art candidate composites measured");
    } else {
      for (const category of Object.values(r.byCategory)) {
        assert.equal(category.accepted + category.flagged + category.missed, expected / 5);
      }
      assert.ok(r.rows.some(row => row.metrics?.glyph > 0), "no real Canvas results reached the measurement oracle");
      const overlap = r.rows.filter(row => row.regionCount > 1);
      assert.equal(overlap.length, expected / 5, "wrong number of overlapping-region cases");
      assert.ok(overlap.every(row => row.reverse !== null && Number.isFinite(row.reverse.pipelineMs)),
        "an overlapping case did not attempt reversed order");
    }
    r.environment.os = os.platform();
    r.environment.machineArchitecture = os.arch();
    r.environment.chromiumVersion = session.capabilities?.browserVersion ?? null;
    const git = (args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
    r.environment.sourceHead = git(["rev-parse", "HEAD"]);
    r.environment.sourceDiff = git(["status", "--porcelain", "--", "src"]);
    console.log(JSON.stringify(r, null, 2));
  }
} catch (error) {
  if (driverLog) console.error(driverLog);
  throw error;
} finally {
  if (sessionId) {
    try {
      await command("DELETE", `/session/${sessionId}`, undefined, 5000);
    } catch {
      // Driver termination below releases transient browser state.
    }
  }
  if (!driver.killed) driver.kill();
  server.closeAllConnections();
  server.close();
  deny.closeAllConnections();
  deny.close();
}
