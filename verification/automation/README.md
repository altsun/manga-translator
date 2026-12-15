# Automatic page outcomes and retry

L3 (retry and cleanup), for the change based on `9d70076`. A page being
translated (the existing badge) is not proof that an automatic pass finished.
A completed pass needs nonblank replacements for **every** active region and,
when erasure applies, a successful page raster with no skipped masks. A kept
page or region is exempt. Missing OCR blocks offline translation; Gemini
accepts the image directly. No new automatic provider retries were added.

- **Tự động trang** resumes from the regions on that page. It only requests
  missing OCR and translation. A failed cleanup with all translations present
  does not require an API key. An existing clean raster might contain brush
  work: automatic mode preserves it, reporting that it did not redo cleanup.
  Use **Xoá chữ AI** explicitly to replace it.
- **Tự động cả bộ** reports completions separately from attempts and notes
  unfinished page numbers/stages. Running it again queues untranslated pages
  and unsuccessful cleanups without a stored raster. The cleanup retry marker
  is per in-memory page, not a project format change. After reloading the project
  or replacing pages (e.g. undo), use **Tự động trang** on a translated page
  that still needs cleanup. Partial masks on an existing raster require manual
  attention, not a blind destructive batch rerun.

## Reproduce from the repository root (Node 24, offline)

1. `node verification/automation/check.mjs` — **PASS**, exit 0. Exhaustive
   bounded check of the production coordinator against an independent
   two-bit set specification. Each of two slots has six initial states
   (kept, unread, source only, translated, unread without erasure, translated
   without erasure). Cross these with provider type, prior raster, page keep,
   every subset of OCR and translation successes and four cleanup outcomes:
   6² × 2³ × 4³ = 18,432 cases. The eligibility oracle uses the alphabet's
   fixed obligations, not the application's selection functions. Let R, T, E
   be required OCR, translation and erasure slots, and O, D the provider
   outputs. Cleanup is permitted iff the page is active, R ⊆ O, T ⊆ D, E
   is nonempty and no prior raster exists. A pass then succeeds only with
   completed cleanup, or when all text obligations hold and E is empty.
   Reachability witnesses include every stage, kept, preserved and done.
   Four injected mutations expose missing OCR, erasure on blank translation,
   false success after cleanup failure and prior-raster overwrite (0 survivors).
   The abstract providers assume stable inputs and well-formed regions. This
   bounds the coordinator, not recognition quality, arbitrary interleavings,
   pixel effects or an unbounded chapter.
2. `node --test test/automation.test.js` — **PASS**, exit 0, 10/10. Real
   auto/queue, detection, OCR and translation handlers with synthetic I/O:
   rejected, blank and partial output, retry call traces including chapter
   recovery, manual text, Keep, detached/pending pages and missing key.
   Deferred inference adds four checks: changed direction or provider, edited
   region geometry, and regions added during detection. None may publish stale
   results, store them in TM, or proceed to cleanup. The snapshots compare
   current inputs at publish time; they do not cancel the model call itself.
   No real model inference, Gemini traffic, browser UI or storage in this suite.
3. `node verification/translation-display/check.mjs` — **PASS**, exit 0.
   Terminal status/spinner and historical spinner mutation retained.
   Live providers and production end-to-end checks **NOT RUN** (offline scope).
   No new dependencies, credential paths, persisted fields or background jobs.

The integrated release also exercises a project handoff that starts while the
old page is still attached and an offline translation is in flight. The
provider and translation-memory results cannot publish, persist, or start
cleanup. On the reconciled baseline `425aec0`, the exact handler suite also uses the
real bounded Gemini batch coordinator. A 25-region fixture crosses the
24-region batch boundary: changing direction while the second response is
pending must discard both responses, while a current page keeps the first
accepted batch if the second request fails without starting cleanup.
The reconciled targeted handler suite is 13/13.
