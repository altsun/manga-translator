"""Run the cleanup benchmark through production inpaintImage in offline Chromium."""
import argparse
import json
import platform
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", help="Native Chromium executable override")
    parser.add_argument("--split", choices=("dev", "holdout", "all"), default="dev")
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[2]
    origin = "https://cleanup-benchmark.invalid"
    failures = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium, headless=True)
        page = browser.new_page(service_workers="block")
        page.on("pageerror", lambda error: failures.append(str(error)))

        def asset(route):
            url = urlsplit(route.request.url)
            if url.scheme == "https" and url.netloc == "cleanup-benchmark.invalid" and url.path == "/":
                return route.fulfill(content_type="text/html", body="<!doctype html><title>Cleanup baseline</title>",
                    headers={"Content-Security-Policy": "default-src 'none'; script-src 'self'"})
            parts = url.path.removeprefix("/").split("/")
            source = repo.joinpath(*parts).resolve()
            permitted = (source.is_relative_to(repo / "src")
                         or source.is_relative_to(repo / "verification" / "cleanup-baseline"))
            if (url.scheme != "https" or url.netloc != "cleanup-benchmark.invalid" or len(parts) < 2
                    or not permitted or source.suffix not in {".js", ".mjs"} or not source.is_file()):
                failures.append(f"unexpected request to {url.scheme}://{url.netloc}{url.path}")
                return route.abort()
            return route.fulfill(content_type="text/javascript", body=source.read_bytes())

        page.route("**/*", asset)
        page.goto(origin)
        result = page.evaluate(
            """split => import('/verification/cleanup-baseline/browser-probe.mjs')
                .then(module => module.runBenchmark(split))""", args.split)
        browser.close()
    if failures:
        raise SystemExit("\n".join(failures))
    expected = {"dev": 80, "holdout": 20, "all": 100}[args.split]
    if len(result["rows"]) != expected or len(result["byCategory"]) != 5:
        raise SystemExit("unexpected fixture count or category count")
    if any(sum(d[k] for k in ("accepted", "flagged", "missed")) != expected // 5
           for d in result["byCategory"].values()):
        raise SystemExit("category counts do not reconcile")
    result["environment"].update({
        "os": platform.system(),
        "machineArchitecture": platform.machine(),
        "sourceHead": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip(),
        "sourceDiff": subprocess.check_output(["git", "status", "--porcelain", "--", "src"], cwd=repo, text=True).strip(),
    })
    print(json.dumps(result, sort_keys=True, indent=2))


if __name__ == "__main__":
    run()
