# Reader feedback text layer (prototype)

`src/reader-feedback.js` defines a versioned (`version: 1`) one-way text layer
from a reader to the editor:

- `projectId`, `chapterId`/`sourceChapterId`, `pageId`/`sourcePageId` and
  `regionId` are copied from the stable workspace identifiers (reader page ids
  survive page-fill and project JSON round trips).
- every chapter/page names the reader image `imageRevision` (reader chapter
  fingerprint); a link whose revision differs from the open project is rejected
  as `stale-image-revision` before opening a target.
- `readerFeedback=` links carry a versioned payload and `expiresAt`; expired
  links fail with `expired-link`.

The editor boots or receives a `hashchange` for `#readerFeedback=...`, validates
the payload, loads the local project only if present, resolves the stable
target, switches chapter/page and selects the corresponding region. The hash is
removed from the address bar after acquiring the project-open gate and before
loading the project; hashchange handling waits for `bootReady`; a busy editor
leaves the link intact for a later open. The handler owns the project-open gate
through activation, makes the page inert, settles pending translation memory
and persists the outgoing project even for a same-project link, then publishes
the target and activates with `throwOnError` so an image display failure stays
an error instead of being replaced by success. It rechecks project/page/region
identity after rendering before selecting. No network call is required for
this prototype, and reader state is not written back. PNG/ZIP export modules do not
import the feedback module, keeping export independent.

Run:

```sh
node verification/reader-feedback/check.mjs
```

The check covers a link round trip through stable ids, expired links, stale
image revisions, wrong project, missing target region, unsupported version,
and confirms the export modules stay independent. This is a local prototype,
not yet a live reader route/signature service or a multi-editor sync protocol.
