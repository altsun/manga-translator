# Workspace page identity at the local storage boundary

Risk L3. Baseline: `96973d8103906e2ca3071bff27c10a439962cca4` (Manga Translator #32).
A portable workspace v2 ZIP nests v1 chapters separately. Different original
images with the same explicit page ID in different chapters survive the ZIP
codec, but local storage uses `project.id::page.id`. Later writes to that
key replace earlier bytes. The local reader also looks up assets by page ID,
so it can hydrate the same surviving bytes as both originals. This check does
not assume this caused any particular person's archive issue.

## Invariant and boundary proof

For a fixed valid project ID and each canonical page ID (a nonempty string),
concatenation with the same project prefix is injective in the page ID.
The guarded project's page-ID set is therefore enough to prevent the
demonstrated alias for explicit identities. On visiting a row, the map
contains exactly the first location of each explicit ID in the preceding
prefix; a repeated key is detected, and otherwise inserting it maintains
the invariant. Filtering only nonempty strings preserves historical
ID-less pending placeholders. Existing per-chapter image and explicit
identity validation remains unchanged.

- On a direct save, the preflight rejects without opening IndexedDB. A
  second identical check after asynchronous DB opening runs immediately
  before the synchronous metadata/asset preparation; a newly introduced
  duplicate therefore cannot reach the read-write transaction either.
- The editor selects local-storage admission during import. After reading
  the outer v2 manifest, the duplicate check runs before nested chapter
  decoding. Rejection prevents `prepareSavedProject` from invoking its
  previous-project checkpoint, candidate persistence or publication.
- A read of already ambiguous workspace metadata rejects before hydration,
  without writing anything. The change does not attempt to recover an
  original previously overwritten.
- Detached ZIP import/export remains lossless, including where a portable
  archive has distinct files but colliding IDs in separate chapters. It is
  not an admission to IndexedDB. No format, DB schema, version migration,
  rekeying, or automatic recovery is introduced. Valid old ZIPs and the
  #32 treatment of ID-less pending slots stay compatible.

## Independent evidence

With the pinned JSZip already installed, run:

```sh
node verification/formal/check-workspace-page-ids.mjs
MANGA_PAGE_ID_REFERENCE=/path/to/exact-96973d8   node verification/formal/check-workspace-page-ids.mjs
node verification/formal/check-workspace-archive.mjs
node --test test/workspace-archive.test.js
python3 verification/ci-policy/check.py
```

The finite oracle finds equal explicit strings pairwise, not via the
implementation's map. It checks 1,296 two-chapter, four-row layouts:
801 admitted and 495 blocked. The chapter-only negative control disagrees
on 288 layouts. Fixed known-answer image bytes, SHA-256 and a separate
Map-backed key-path transaction double verify the actual archive/save/load
functions. Baseline import/export retains two distinct originals and a
clean image; baseline persistence collapses the two records and loads
the second original twice, losing the first clean sidecar. The patched
operations leave the prior project, revision, asset bytes and last
pointer unchanged when refused; both before-open and in-flight open
controls are checked. Positive controls exercise two distinct originals,
valid historical round trips through the unchanged reader, raw portable
same-ID round trips, and three ID-less pending forms. A Node VM runs the exact `loadProjectFile` body with the real project-open
gate, the pinned JSZip importer, and isolated UI/persistence stubs. A valid ZIP
forwards `forLocalStorage: true`, decodes all three assets and enters checkpoint
and candidate save. A duplicate ZIP forwards the same option but rejects with
the specific duplicate-ID error before any of those operations. Removing only
the actual option (not replacing a callback) is a targeted mutant: it decodes
and reaches both storage callbacks. A deliberate save sentinel prevents any
publication in both reachable control paths. This is not a machine-checked
proof of arbitrary ZIPs or a browser execution of the editor UI.

On a machine with Chrome and ChromeDriver installed and before a merge,
run the existing CI launcher in its isolated workspace mode:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run verify:cleanup-browser -- --workspace-page-ids
```

The ordinary public CI runs this command in a fresh Chrome profile. No
new installation step for a browser, GitHub dispatch, hidden fixture, or
remote service is used. The runner serves only local code and the pinned
JSZip script; the positive controls include raw IndexedDB SHA-256 and
sibling-only clean updates, actual Chrome navigation reload and a valid
ZIP round-trip. The negatives cover the storage-admission import pipeline before any
checkpoint, duplicate persistence, pending/complete collisions, and a
seeded formerly ambiguous record before read hydration. This native
step was **NOT RUN locally** because the Chromium wrapper's executable
target was absent; hosted CI results must be recorded separately. Tests
use generated data only, not users' project archives, browser profiles,
or data. Firefox, WebKit and real manga-reader transfers are out of scope.

## Refused workspace recovery at startup and transfer

Run `node verification/formal/check-workspace-refusal-ui.mjs`. Risk L3.
A refused local identity is neither a valid restore nor a known-expired
remote link. The checker executes the actual editor functions with synthetic
storage, a deterministic clock and a transport that never sends.

- A refused startup still keeps the original workspace and selection. The
  temporary empty draft does not become the saved selection from provider
  metadata autosaves, even when the saved-key model refresh completes.
  A deliberate name, page, glossary, translation-memory, custom style,
  palette, profile-history entry or explicit Save can persist it. Settings
  alone on the empty draft require explicit Save. Switching to a valid backup
  checkpoints that authored work first; it cannot silently suppress the
  glossary write.
- Redeem remains one-shot and scrubs the fragment. Local refusal ends that
  transfer: it cannot expose a retry, retain the redeemed manifest, activate
  an editor, or write. Save/export any open edits and address the local
  conflict before obtaining a fresh link. If a later new link finds the row
  missing while the editor still holds that same ID, refuse rather than
  saving a replacement behind the open editor. Normal valid transfers retain
  their existing path.
- Reader enforces its own session and expiry limits; the browser does not
  infer authority from its local wall clock.

The terminal refusal, stale same-ID admission, and authored glossary
handoff are exercised by the actual entrypoint tests in the normal verifier.
A synthetic write sentinel prevents backup UI publication after proving the
ordered writes. Historical replays and their exact pins are described below.
Existing fixtures still exercise
real JSZip and browser IndexedDB separately. No real media, auth endpoints,
user archives, live time delays, native browser or production are used by
this specific replay.

## Reader handoff and rejected checkpoints

The Reader authorization service remains authoritative. The editor scrubs the
original launch fragment and redeems once as before. It does not reject a
redeemed link from the browser wall clock, which can be wrong. The existing
Reader requests still enforce their actual limits and can refuse a chapter
before any of its data is imported. No new network operation or session
extension is introduced. A local identity refusal remains terminal: no
same-session retry, picker or activation. A missing saved row cannot be
replaced while the editor still holds a stale instance with the same ID.

A pending editor change is saved before switching to a Reader destination.
The existing open-project gate freezes interaction while the previous object
is checkpointed and the destination is reread. An old pre-save snapshot is
not activated even if destination and outgoing project have the same ID.
A refused checkpoint or stale modal generation stops the handoff. The
successful case is not permission to overwrite an independently updated row;
the existing revision check still controls persistence.

Only genuine departures from the seeded chapter metadata adopt a transient
startup draft: the generated default counts as empty, but adding or renaming
a chapter survives a save. Ordinary settings-only refreshes still cannot
silently replace the last saved selection.

The importer constructs append/replacement proposals and verifies the whole
workspace before installing them. On a refused initial checkpoint restore
the original live chapter list or prior chapter fields, including all page
objects, fingerprint, and active page; old image caches are invalidated only
after a successful replacement checkpoint. A failed single-page checkpoint
restores its pending placeholder. Existing per-page partial progress remains
supported. This does not undo a storage commit that already succeeded.

Run `node verification/formal/check-workspace-refusal-ui.mjs` and
`node --test test/reader-chapter-checkpoint.test.js`. For the exact old
controls use `MANGA_READER_HANDOFF_REFERENCE=/path/to/3ebec41/src/main.js`
and `MANGA_READER_CHECKPOINT_REFERENCE=/path/to/3ebec41/src/transfer-import.js`
with a trusted checkout at that commit. The oracle specifies expected
save/lookup/activate order and treats storage, the clock and HTTP responses
as explicit fixtures. It replays ordinary refused writes; no generated
attack inputs, browser profiles, production auth, real media or live
manga-reader requests are used. This is not a proof of multi-tab scheduling
or native IndexedDB. The existing browser workspace fixture covers a
separate set of real IndexedDB operations.

### Deferred work and overlapping Reader links

Reader activation keeps the existing gate in its saving phase until the new
editor finishes rendering. After the outgoing checkpoint and destination
reload, any queued outgoing work aborts the switch and replays only on the
outgoing object. If activation succeeds, the remaining deferrals belong to
the active destination and replay there. Rendering failure does not replay
partially installed destination state. A model-list response that began for
another project is not applied to the current workspace. The normal
backup-open `publish()` still clears outgoing intents; its behavior is
unchanged and is covered by 64 bounded intent combinations.

While the local gate is active, the editor removes a newly supplied Reader
fragment with the existing history replacement, without parsing or redeeming
it or changing the first launch's generation or picker. The status tells the
person to reopen the original link when the handoff finishes. Releasing the
gate does not redeem it automatically. No raw fragment is copied into another
store. Existing server authorization and remote request behavior are unchanged.

For historical replays use the pinned source files from exact checkouts:

```sh
MANGA_READER_HANDOFF_REFERENCE=/path/to/3ebec41/src/main.js \
MANGA_READER_DEFERRED_REFERENCE=/path/to/726b1091/src/main.js \
node verification/formal/check-workspace-refusal-ui.mjs
```

The first reference demonstrates the chapter-metadata, old Reader handoff,
and browser-clock regressions. The second demonstrates a lost destination save
during actual activation/model refresh and a second redeemed launch ending
without a picker. The SHA-256 values are pinned in the verifier. Using
`MANGA_REFUSED_TRANSFER_REFERENCE`, an unreadable file, or the wrong bytes
fails explicitly; an unrequested replay is printed as NOT RUN, not counted
among passing cases. Actual entrypoint replays use inert storage/UI and fake
network responses. No native browser, live service, or user project is needed.
