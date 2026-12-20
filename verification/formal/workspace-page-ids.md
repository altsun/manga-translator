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

Run `node verification/formal/check-workspace-refusal-ui.mjs`. Risk L3:
a failed local identity check is not a successful restore or an expired remote
link. The harness executes the real startup, activity, and transfer entry
points with predeclared storage/UI traces and an inert injected transport.
On startup the old selection/row remain unchanged and the editor explains
how to choose another workspace or open a known-good backup. The successful
restore still records its selection. The duplicate guard remains unchanged.

Transfer cannot identify the local destination until the verified manifest is
returned. The original launch fragment is still scrubbed before redeeming.
While the same modal stays open, its Retry button can recheck the same local
destination using only the already-redeemed session in memory. It does not
redeem again, persist the session, choose a different destination, or bypass
the local identity guard. Closing the modal drops the retry button and makes
outstanding results stale. Reports distinguish a bad/expired link from an
unavailable or ambiguous local project. No production APIs, real login,
private archives, or live transfers are used; real browser/IndexedDB behavior
is tested separately by the existing Chrome fixture, and app routing here
only uses isolated storage/UI doubles.

### Recovery patience and automatic saves

Reader build `490ed344047988b895f3b3640b856ef48dd813b2`: `src/app/api/transfer/redeem/route.ts` emits hard
and idle limits from `src/lib/transfer-store.ts`: epoch milliseconds based
on `Date.now()`. Reader requires both known deadlines to be strictly greater
than server time; this client checks the timestamp inclusively at expiry as a
conservative UX guard, not an authorization control. The server still enforces
session validity; if an older manifest omits metadata, no lifetime is invented.
Initial idle expiry is checked before the first use; later accepted requests
may renew idle time on the server, so this client does not enforce a stale
initial idle value after import traffic starts. Before and after the local read,
check generation and known deadlines, including when the local lookup rejects.
A delayed initial import is checked again before any save. Expiry removes the
retry/picker without re-redeeming or touching the stored workspace.

The refused startup draft is transient. Non-content metadata autosaves cannot
persist it while it is unnamed and has no real pages. Deliberate naming, adding
pages, or pressing Save adopts it normally; explicit open/create still uses its
intentional selection. The verifier executes the real startup UI, async model
refresh, debounce callback and app persistence guard against a gold trace from
an inert transport. It also checks 98 synthetic deadline/classification inputs,
expiry before and during both outcomes of a retry, and an expired picker click.
Mutations for the direct pointer write, the deferred write, stale publication,
blanket remote-error classification and ignored deadlines must be rejected.
No live auth transports, real clock waits or browser profile are used.
