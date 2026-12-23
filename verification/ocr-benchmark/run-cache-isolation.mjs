// No third-party imports or shell. Run optimized Python in formal CI to
// ensure verdicts never depend on Python assert bytecode.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const windows = process.platform === "win32";
const [python, ...launcher] = windows ? ["py", "-3"] : ["python3"];
const blockedLauncherVariables = new Set([
  "PYLAUNCHER_ALLOW_INSTALL", "PYLAUNCHER_ALWAYS_INSTALL", "PYLAUNCHER_DRYRUN",
  "PYTHON_MANAGER_AUTOMATIC_INSTALL",
]);
const env = windows
  ? {
      ...Object.fromEntries(Object.entries(process.env)
        .filter(([key]) => !blockedLauncherVariables.has(key.toUpperCase()))),
      PYTHON_MANAGER_AUTOMATIC_INSTALL: "false",
    }
  : process.env;
const script = fileURLToPath(new URL("./check-cache-isolation.py", import.meta.url));
const result = spawnSync(python, [...launcher, "-I", "-S", "-B", "-O", script, "--node", process.execPath],
  { encoding: "utf8", env, timeout: 45_000 });
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
const receipt = result.stdout?.trimEnd().split(/\r?\n/u).at(-1);
if (result.error || result.status !== 0 || receipt !== "OCR cache isolation: PASS (optimize=1)") {
  console.error("OCR cache isolation verification failed:", result.error?.message
    ?? (result.signal ? `terminated by ${result.signal}`
      : result.status !== 0 ? `exit ${result.status}` : "missing optimized verification receipt"));
  process.exitCode = 1;
}
