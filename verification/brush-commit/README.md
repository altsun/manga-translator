# Brush raster commit verification

**Risk: L4.** Losing a prior cleanup or pending strokes can destroy unsaved work.
The change is confined to the PNG commit boundary in `applyBrush`; no project
format, model, permission or storage policy changes. Rollback is the old handler,
which reintroduces the null-encoder defect, not a recovery strategy. On an
encoding error retry the brush action; a project already saved without the old
raster cannot be reconstructed by this fix.

## Model and evidence

Run `node --test test/brush-commit.test.js` offline. The executable bounded
refinement check loads the actual handler and `canvasToBlob` adapter, injecting
synthetic decoder, model, canvas callback, cache, render and persistence ports.
A page starts with one stroke set and either an existing clean raster or none.
No additional edits, concurrent operations, or page changes occur. Each apply
settles; its outcome is one of null blob, empty PNG, JPEG, encoder exception,
no inpainting output, model rejection or usable PNG. Successful output is a
distinct, nonempty PNG-typed Blob per step; pixels are not modeled.

The independent specification uses first occurrence, not the encoder guard:
for every prefix of a history, let k be the index of its first usable PNG or
infinity. Until k, raster and mask retain identity and contents, with zero
commit effects. Starting at k the raster must be exactly output k, the mask
absent, and cache invalidation, redraws, persistence request and success
notification each observed once. A later apply without fresh strokes is a
no-op on this state. Busy and spinner must be off after every attempt. This
oracle assumes the injected outcomes are correctly labeled. It is independent
of the handler's branching, not of the synthetic ports.

At base `9d70076` the targeted regression failed on raster identity (null
instead of prior Blob). With this patch, Node 24.24.0:

- PASS (exit 0), 3/3 tests. Exhaustive 2 × 7³ = 686 histories of length 3
  including all shorter prefixes (2,058 observed steps). Reachable witnesses:
  PNG at step one; null then PNG; three failures. Positive valid retry also
  survives a separate stress sequence of 500 consecutive encoder exceptions.
- PASS, 2/2 deliberate handler mutants rejected on their intended assertions:
  discarding the old raster, scheduling a save from the error path. No survivors.
- PASS (exit 0), `node --check src/main.js` and `node --test` (104/104 in the
  isolated brush patch, including the three checks above; no skips).

This is a bounded result, not an unbounded proof of the application. It does
not establish native codec fidelity, real model quality, IndexedDB durability,
recovery after a render/cache failure following a successful encode, or
concurrent editor behavior. No paid API, model download or production data.

The integrated release adds a separate deferred-encoder witness: the project
is replaced before PNG completion with a different page object that has the
same ID. The late PNG must not mutate the detached page, clear its strokes,
request a save, or signal success. Removing the final commit guard fails the
raster identity assertion. The predicate also checks the active workspace
handoff, original and clean raster identity, pending/Keep state, and stroke
identity and contents. This witness does not exhaust concurrent editor events.
