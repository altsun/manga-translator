# Contributing to Manga Translator

Contributions are welcome: bug reports, reproducible synthetic fixtures,
accessibility and translation improvements, documentation, and focused fixes.
You do not need an assignment, an AI tool subscription, or a paid model/API
to contribute. See the [roadmap](ROADMAP.md) for priorities and known limits.

This is the [altsun fork](https://github.com/altsun/manga-translator) of
the original Manga Translator by Vu Huynh,
licensed under [MIT](LICENSE). Keep the upstream copyright/license notice
and identify separately licensed code, fonts, models or other material.
Do not assume a software license also licenses manga images or datasets.

## Getting started

1. Search [existing issues](https://github.com/altsun/manga-translator/issues)
   and [open pull requests](https://github.com/altsun/manga-translator/pulls)
   first. Small fixes and documentation can go straight to a PR. For a broad
   change (new runtime/model/provider, project format or API), discuss the
   approach and acceptance criteria before implementing it. No mandatory
   issue assignment or claim process.
2. Fork on GitHub, clone your fork, and branch from this project's current
   `fork-main` (not the upstream-sync `main` branch). Replace
   `YOUR_FORK_URL` with the clone URL copied from your GitHub fork:

   ```sh
   git clone YOUR_FORK_URL manga-translator
   cd manga-translator
   git remote add upstream https://github.com/altsun/manga-translator
   git fetch upstream fork-main
   git switch -c fix/short-description upstream/fork-main
   ```

   If the remote name already exists, inspect it rather than overwriting it.
   Open your PR against `altsun/manga-translator:fork-main`. Never push to
   the project's base branch, force-push, bypass checks or rewrite history.
3. Use the exact Node version in [`.node-version`](.node-version) and its
   compatible npm. Install locked dependencies, start the local static server,
   and open the localhost address reported by the server:

   ```sh
   npm ci --ignore-scripts --no-audit --no-fund
   npm run serve
   ```

   The app is browser-based; routine verification works with synthetic
   inputs and local tools. First-use model downloads are separate from the
   build. Do not enable Gemini, Jina, external proxy or paid API calls for
   contribution verification. If a model/browser is unavailable, record
   what was not run rather than downloading additional models or claiming PASS.

## Reproduction and privacy

Use generated synthetic assets or openly licensed material with provenance
and the license recorded; prefer synthetic exact labels for regression tests.
Never upload private manga, real `.mtproj` files, browser storage, tokens,
credentials, or personal data to issues, PRs, CI or artifacts. For a real-page
problem, share the version, browser/OS, expected/actual behavior and minimal
synthetic text/geometry that reproduces it. Redact logs and screenshots;
do not use unlicensed images. Keep actual project and manual edits untouched.

If you suspect a security problem, do not include secrets, exploit details or
private content in a public issue. Use GitHub private vulnerability reporting
if offered, otherwise contact a maintainer privately before public disclosure.

### Reproduce a layout problem offline / Tái hiện lỗi dàn chữ ngoại tuyến

After [local setup](#getting-started), use a fresh browser profile and keep
only the local server reachable. Skip OCR, translation services and model
downloads. After each step, record what you did differently, if anything.

1. Make a white 400 × 240 px PNG with a thin 200 × 100 px rectangle in the
   center. Import it with **Ảnh**. Use **Vùng** to draw a region just inside
   the rectangle.
2. Type `Mây tím`, press Enter, then type `Đồi nhỏ`. Choose an installed font
   at 24 px and turn off **Tự co chữ cho vừa**. Compare the preview with the
   exported PNG. Repeat with `May tim` and `Doi nho`, changing only the accents.
3. Report the [app version](src/version.js), commit, browser/OS, installed
   font and weight, zoom and steps. Give expected and actual results for both
   strings (e.g. should both lines fit, and where was an accent clipped?).
   A result on this synthetic image alone cannot verify a defect on a real page.

Sau khi [cài đặt](#getting-started), dùng hồ sơ trình duyệt mới và chỉ cho
phép kết nối tới máy chủ cục bộ. Bỏ qua OCR, dịch tự động và tải mô hình.

1. Tạo ảnh PNG trắng 400 × 240 px, vẽ khung nét mảnh 200 × 100 px ở giữa.
   Chọn **Ảnh** để nhập, rồi dùng **Vùng** vẽ sát mép trong của khung.
2. Nhập `Mây tím`, nhấn Enter rồi nhập `Đồi nhỏ`. Chọn phông đã cài, cỡ
   24 px và tắt **Tự co chữ cho vừa**. So sánh bản xem trước với ảnh PNG
   xuất ra. Lặp lại với `May tim` và `Doi nho`, chỉ thay đổi dấu.
3. Ghi [phiên bản ứng dụng](src/version.js), mã commit, trình duyệt, hệ điều
   hành, phông chữ, độ đậm, mức thu phóng và các bước đã làm. Với mỗi lần
   thử, nêu kết quả mong đợi và thực tế, kể cả vị trí dấu bị cắt nếu có.
   Kết quả trên ảnh tự tạo chưa xác nhận lỗi trên trang truyện thật.

Run these checks from the repository root and include the results.
Chạy các lệnh sau ở thư mục gốc của dự án và ghi lại kết quả.

```sh
node --test test/typography-policy.test.js test/balloon-contour-layout.test.js
npm run verify:contour-layout
```

## Tests and review

Keep changes small and focused. Add a regression test for changed behavior,
preserve existing fixtures/receipts, and run the relevant checks:

```sh
npm test
npm run verify:formal
npm run verify:pages
npm run build
```

Use targeted commands from the affected `verification/` directory first.
For meaningful behavior or important invariants, follow the repository's
[shared verification policy](.agents/rules/shared/verification.md). Include
the property, independent expected result/oracle, positive and negative
controls, applicable bounded checks and mutations, reproduction command,
result and limits in versioned PR evidence. Scale this to risk: for a
documentation-only change, verify paths, links and preserved content;
CI green alone does not replace behavior-specific verification. Use an
actual local browser for relevant Canvas/DOM/export or IndexedDB changes
with synthetic inputs, or state why that check was not run.

Explain the problem, smallest change, tests and limitations in the PR.
Human-written and AI-assisted contributions are welcome; authors remain
responsible for correctness, licenses and review. Maintainers coordinate
the required independent exact-HEAD reviewer (including the designated
reviewer model where policy requires), GitHub CI and any applicable
scanner/review gates; contributors need not buy or invoke a reviewer bot.
Do not request extra paid reviews/scanners or change CI to get a green check.
Respond to findings and let maintainers determine merge eligibility.

Read [AGENTS.md](AGENTS.md) and the [release runbook](docs/release-version.md).
Normal PRs must not bump the application version. A passing PR is not
permission to merge/deploy, access production, change permissions or
release settings. Maintainers coordinate signed protected integration,
exact post-merge CI and a separately gated version-only release; do not
deploy from a contribution branch.

Be respectful and constructive: review changes, not people; explain the
evidence behind disagreement and welcome newcomers.
