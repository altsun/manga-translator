# Optional experiments decision record

Roadmap item: **Optional experiments** — evaluate PDF/CBZ import if chapter
preparation dominates editing time; consider a local language model only after
measuring device capacity and translation quality against the existing offline
path.

## Decision

**Defer both experiments.** Neither condition has been measured yet, and this
repository currently has no PDF/CBZ importer or local-language-model path. No
new parser, model runtime, download, or dependency is introduced by this
record. Existing image import, manga-reader import, `.mtproj` restore, and the
Transformers.js offline opus-mt English↔Vietnamese path remain unchanged.

## PDF / CBZ gate

Before evaluating an importer, collect a chapter-preparation time breakdown on
real editing sessions: image acquisition/import, ordering and chapter split,
OCR setup, and other non-translation preparation versus translation, cleanup,
typesetting and proofreading. Pre-register the dominance threshold (for
example, preparation median at least 50% of total editing time across at least
10 chapters, with the per-session counts recorded) and review the distribution,
not just a mean. If preparation does not dominate, leave PDF/CBZ deferred.

If the gate is met, the next step is a separate evaluation proposal covering
sample PDFs/CBZs with their licenses/privacy status, page rendering and text
extraction needs, dependency and bundle cost, and comparison against the
current image-folder flow. No parser choice is made here.

## Local language model gate

The current offline path is Transformers.js opus-mt English↔Vietnamese. Its
first-use download is per model, per direction (the README describes
approximately 100 MB for a model; this record has not measured it), and a
session that uses both directions downloads a model for each direction.

An approved, bounded trial may run an external/dev-only candidate before the
full evaluation is proposed, so capacity and quality can actually be
collected. Maintainer approval is required for that trial, and the trial must
stay outside app dependencies/runtime configuration and artifacts. It should
measure representative supported devices: available RAM/VRAM/storage, browser
and GPU/backend, cold model load time, per-chapter latency, peak memory, battery
or thermal throttling. It should also compare translation quality against the
existing offline path on an editor-labelled set (same language pairs, domain and
page crops), reporting accuracy/adequacy and failure examples rather than
download size alone. Keep private pages and credentials out of artifacts.

Only if a representative device can run the candidate and quality improves
enough to justify the resource cost should a full model evaluation be proposed.
Adding a new local runtime/model to the app still requires explicit approval
before implementation or configuration; approval for a bounded measurement
trial is not approval to ship it.

## Revisit checklist

- baseline commit and date;
- measured preparation-time breakdown (or device-capacity and translation
  quality evidence);
- fixture manifest, independent labels and licenses/privacy review;
- browser/hardware and raw counts;
- decision: adopt, revise, or defer, linked from `ROADMAP.md`.

This record is documentation only and is not wired into runtime checks.
