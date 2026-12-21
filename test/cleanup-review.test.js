import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanupReviewCrop,
  cleanupReviewRegionGeometry,
  cleanupReviewShapeBounds,
  cleanupReviewShapeCrop,
  cleanupReviewShapesOverlap,
  distrustImportedCleanupReview,
  invalidateOverlappingCleanupReviews,
  mergeCleanupReviewPixels,
  recordCleanupReviewOutcomes,
} from "../src/cleanup-review.js";
import {
  hydrateProject,
  makeChapter,
  makeProject,
  projectMetadata,
} from "../src/workspace-model.js";
import { preflightProjectExportPages } from "../src/project.js";

const pixels = (values) => new Uint8ClampedArray(values.flatMap((value) => (
  Array.isArray(value) ? value : [value, value, value, 255]
)));

test("reviewed cleanup replaces only its mask and preserves protected pixels", () => {
  const base = pixels([1, 2, 3, 4, 5]);
  const candidate = pixels([10, 20, 30, 40, 50]);
  const originalBase = base.slice();
  const originalCandidate = candidate.slice();
  assert.deepEqual(Array.from(mergeCleanupReviewPixels(base, candidate, [0, 1, 0, 0, 1], [0, 1, 0, 0, 0])),
    Array.from(pixels([1, 2, 3, 4, 50])));
  assert.deepEqual(Array.from(mergeCleanupReviewPixels(base, candidate, [0, 1, 0, 0, 1], [0, 0, 0, 0, 0])),
    Array.from(pixels([1, 20, 3, 4, 50])));
  assert.deepEqual(Array.from(mergeCleanupReviewPixels(base, candidate, [0, 0, 1, 0, 1])),
    Array.from(pixels([1, 2, 30, 4, 50])));
  assert.deepEqual(base, originalBase, "base input is not mutated");
  assert.deepEqual(candidate, originalCandidate, "candidate input is not mutated");
});

test("a mask only changes complete RGBA pixels and keeps alpha", () => {
  const base = new Uint8ClampedArray([
    1, 2, 3, 4, 5, 6, 7, 8,
    9, 10, 11, 12, 13, 14, 15, 16,
  ]);
  const candidate = new Uint8ClampedArray([
    101, 102, 103, 104, 105, 106, 107, 108,
    109, 110, 111, 112, 113, 114, 115, 116,
  ]);
  const out = mergeCleanupReviewPixels(base, candidate, [1, 0, 0, 1]);
  assert.deepEqual(Array.from(out), [
    101, 102, 103, 104, 5, 6, 7, 8,
    9, 10, 11, 12, 113, 114, 115, 116,
  ]);
  assert.equal(out.constructor, Uint8ClampedArray);
});

test("all finite mask/protect states keep exactly the expected pixel source", () => {
  let states = 0;
  for (let bits = 0; bits < 16; bits++) {
    const mask = [0, 1, 2, 3].map((p) => (bits >> p) & 1);
    for (let guard = 0; guard < 16; guard++) {
      const protect = [0, 1, 2, 3].map((p) => (guard >> p) & 1);
      const base = pixels([10, 11, 12, 13]);
      const candidate = pixels([110, 111, 112, 113]);
      const out = mergeCleanupReviewPixels(base, candidate, mask, protect);
      for (let p = 0; p < 4; p++) {
        const expected = mask[p] && !protect[p] ? candidate : base;
        assert.deepEqual(Array.from(out.subarray(p * 4, p * 4 + 4)),
          Array.from(expected.subarray(p * 4, p * 4 + 4)),
          `mask=${mask} protect=${protect} pixel=${p}`);
      }
      states++;
    }
  }
  assert.equal(states, 256);
});

test("invalid mask dimensions and partial pixels fail closed", () => {
  const base = pixels([1, 2]);
  const candidate = pixels([3, 4]);
  assert.throws(() => mergeCleanupReviewPixels(base, candidate, [1]), /invalid cleanup review pixels/);
  assert.throws(() => mergeCleanupReviewPixels(base, candidate, [1, 0], [1]), /invalid cleanup review pixels/);
  assert.throws(() => mergeCleanupReviewPixels(base, new Uint8ClampedArray(7), [1, 0]),
    /invalid cleanup review pixels/);
  assert.throws(() => mergeCleanupReviewPixels(null, candidate, [1, 0]), /invalid cleanup review pixels/);
  assert.throws(() => mergeCleanupReviewPixels(base, candidate, null), /invalid cleanup review pixels/);
});

test("uncertain outcomes replace stale pending markers and keep explicit keep-original decisions", () => {
  const page = {
    width: 100,
    height: 80,
    regions: [
      { id: "fallback" },
      { id: "kept", cleanupReview: { status: "kept", reason: "no-supported-mask", shape: null } },
      { id: "confident", cleanupReview: { status: "pending", reason: "old", shape: { kind: "runs" } } },
      { id: "ignored", cleanupReview: { status: "accepted", reason: "old", shape: null } },
      { id: "skip" },
    ],
  };
  const shape = { kind: "rect", x: 1, y: 2, w: 3, h: 4, rot: 0 };
  const outcomes = [
    { status: "fallback", review: true, reason: "fallback-mask", shape },
    { status: "ignored", review: false },
    { status: "flat", review: false },
    { status: "ignored", review: false },
    { status: "skipped", review: true, reason: "legacy-conflict", shape: { kind: "runs" } },
  ];
  assert.equal(recordCleanupReviewOutcomes(page, outcomes), 2);
  assert.deepEqual(page.regions[0].cleanupReview,
    { status: "pending", reason: "fallback-mask", geometry: cleanupReviewRegionGeometry(page.regions[0]),
      applied: true, shape });
  assert.notEqual(page.regions[0].cleanupReview.shape, shape, "stored shape is detached from the outcome");
  shape.x = 99;
  assert.equal(page.regions[0].cleanupReview.shape.x, 1);
  assert.deepEqual(page.regions[1].cleanupReview,
    { status: "kept", reason: "no-supported-mask", shape: null });
  assert.equal(page.regions[2].cleanupReview, undefined);
  assert.equal(page.regions[3].cleanupReview, undefined);
  assert.deepEqual(page.regions[4].cleanupReview,
    { status: "pending", reason: "legacy-conflict", geometry: cleanupReviewRegionGeometry(page.regions[4]),
      applied: false, shape: null },
    "skipped outcomes never persist a large sparse shape");
  assert.equal(recordCleanupReviewOutcomes(page, outcomes, { applied: false }), 2);
  assert.equal(page.regions[0].cleanupReview.applied, false,
    "withheld automatic candidates are not marked as applied");
  assert.equal(page.regions[4].cleanupReview.applied, false);
  assert.equal(recordCleanupReviewOutcomes(page, outcomes.slice(0, 2)), 0);
  assert.equal(page.regions[0].cleanupReview.status, "pending", "length mismatch made no changes");
  const invisible = { regions: [{}] };
  assert.equal(recordCleanupReviewOutcomes(invisible, [{
    status: "fallback", review: true, reason: "fallback-mask", shape, applied: false,
  }]), 1);
  assert.equal(invisible.regions[0].cleanupReview.applied, false,
    "a fallback whose pixels were fully restored by a kept mask is not applied");
});

test("review crops pad and clamp to page bounds", () => {
  const page = { width: 100, height: 80 };
  assert.deepEqual(
    cleanupReviewCrop(page, { shape: "rect", rot: 0, x: 40, y: 30, w: 20, h: 10 }),
    { x: 28, y: 18, w: 44, h: 34 },
  );
  assert.deepEqual(
    cleanupReviewCrop(page, { shape: "rect", rot: 0, x: 5, y: 5, w: 10, h: 10 }),
    { x: 0, y: 0, w: 27, h: 27 },
  );
  assert.equal(cleanupReviewCrop({ width: 0, height: 80 }, { x: 1, y: 1, w: 2, h: 2 }), null);
  assert.equal(cleanupReviewCrop(page, { x: 200, y: 10, w: 20, h: 20 }), null);
});

test("proposal crops follow shape bounds after the region is moved", () => {
  const page = { width: 180, height: 64 };
  const shape = { kind: "rect", x: 3, y: 3, w: 54, h: 42, rot: 0 };
  assert.deepEqual(cleanupReviewShapeBounds(shape), { x: 3, y: 3, w: 54, h: 42 });
  assert.deepEqual(cleanupReviewShapeCrop(page, shape), { x: 0, y: 0, w: 69, h: 57 });
  const movedRegionCrop = cleanupReviewCrop(page, { shape: "rect", rot: 0, x: 120, y: 6, w: 48, h: 36 });
  assert.deepEqual(movedRegionCrop, { x: 108, y: 0, w: 72, h: 54 });
  assert.deepEqual(cleanupReviewShapeCrop(page, shape), { x: 0, y: 0, w: 69, h: 57 },
    "the proposal crop does not move with the region");
  const rotated = { kind: "rect", cx: 50, cy: 30, w: 20, h: 10, rot: 90 };
  const bounds = cleanupReviewShapeBounds(rotated);
  assert.ok(Math.abs(bounds.w - 10) < 1e-9 && Math.abs(bounds.h - 20) < 1e-9);
  assert.deepEqual(cleanupReviewShapeBounds({ kind: "poly", pts: [[4, 5], [14, 5], [14, 15]] }),
    { x: 4, y: 5, w: 10, h: 10 });
  assert.equal(cleanupReviewShapeCrop(page, null), null);
  assert.equal(cleanupReviewCrop(page, null), null);
});

test("review decisions and manual-stroke history survive project metadata round trips", () => {
  const review = {
    status: "pending",
    reason: "fallback-mask",
    shape: { kind: "rect", x: 1, y: 2, w: 3, h: 4, rot: 0 },
  };
  const history = [{ size: 8, pts: [[2, 3], [4, 5]] }];
  const chapter = makeChapter({ id: "chapter", number: 1 });
  chapter.pages = [{
    id: "page", name: "page.png", width: 20, height: 20, mime: "image/png", pending: false,
    regions: [{ id: "region", style: {}, cleanupReview: review }],
    cleanManualStrokes: history,
  }];
  chapter.activePageId = "page";
  const project = makeProject({ id: "metadata", chapters: [chapter] });
  const metadata = projectMetadata(project);
  assert.deepEqual(metadata.chapters[0].pages[0].regions[0].cleanupReview, review);
  assert.deepEqual(metadata.chapters[0].pages[0].cleanManualStrokes, history);
  const restored = hydrateProject(metadata, [{
    key: "metadata::page", projectId: "metadata", pageId: "page",
    imageBlob: null, cleanBlob: null, thumb: null,
  }]);
  assert.deepEqual(restored.chapters[0].pages[0].regions[0].cleanupReview, review);
  assert.deepEqual(restored.chapters[0].pages[0].cleanManualStrokes, history);
});

test("archive preflight snapshots mutable review metadata before its async wait", () => {
  const page = {
    id: "page", pending: false, width: 20, height: 20,
    imageBlob: new Blob(["original"], { type: "image/png" }), cleanBlob: null,
    regions: [{
      id: "region", style: {},
      cleanupReview: {
        status: "pending", reason: "fallback-mask", applied: true,
        shape: { kind: "rect", x: 1, y: 1, w: 2, h: 2, rot: 0 },
      },
    }],
    brushMask: { strokes: [{ size: 6, pts: [[1, 2]] }] },
    cleanManualStrokes: [{ size: 6, pts: [[1, 2]], protectBlur: true }],
  };
  const ready = preflightProjectExportPages([page]);
  page.regions[0].cleanupReview.status = "kept";
  page.regions[0].cleanupReview.applied = false;
  page.brushMask.strokes[0].pts[0][0] = 99;
  page.cleanManualStrokes[0].pts[0][0] = 99;
  assert.equal(ready[0].regions[0].cleanupReview.status, "pending");
  assert.equal(ready[0].regions[0].cleanupReview.applied, true);
  assert.equal(ready[0].brushMask.strokes[0].pts[0][0], 1);
  assert.equal(ready[0].cleanManualStrokes[0].pts[0][0], 1);
  assert.equal(ready[0].imageBlob, page.imageBlob, "blob references stay captured");
});

test("raster-changing review actions invalidate overlapping pending proposals", () => {
  const shape = (x) => ({ kind: "rect", x, y: 0, w: 10, h: 10, rot: 0 });
  const page = { regions: [
    { id: "changed", cleanupReview: { status: "kept", shape: shape(0) } },
    { id: "overlap", cleanupReview: { status: "pending", applied: true, shape: shape(5) } },
    { id: "distant", cleanupReview: { status: "pending", applied: true, shape: shape(30) } },
    { id: "already-unapplied", cleanupReview: { status: "pending", applied: false, shape: shape(6) } },
    { id: "accepted-overlap", cleanupReview: { status: "accepted", applied: true, shape: shape(4) } },
  ] };
  assert.equal(invalidateOverlappingCleanupReviews(page, page.regions[0], shape(0)), 2);
  assert.equal(page.regions[1].cleanupReview.applied, false);
  assert.equal(page.regions[1].cleanupReview.unverifiedRaster, true);
  assert.equal(page.regions[2].cleanupReview.applied, true);
  assert.equal(page.regions[3].cleanupReview.applied, false);
  assert.equal(page.regions[4].cleanupReview.status, "pending");
  assert.equal(page.regions[4].cleanupReview.applied, false);
  assert.equal(page.regions[4].cleanupReview.unverifiedRaster, true);
  assert.equal(invalidateOverlappingCleanupReviews(page, page.regions[0], null), 0);
  const left = { kind: "poly", pts: [[0, 0], [10, 0], [0, 10]] };
  const right = { kind: "poly", pts: [[10, 0], [10, 10], [0, 10]] };
  assert.equal(cleanupReviewShapesOverlap(left, right), false,
    "intersecting bounds whose proposal pixels only touch must not invalidate");
  const triangle = { kind: "poly", pts: [[10, 10], [190, 10], [10, 190]] };
  const repeated = { kind: "poly", pts: [[10, 10], [190, 10], [190, 10], [10, 190]] };
  const inside = { kind: "rect", x: 50, y: 20, w: 5, h: 5, rot: 0 };
  assert.equal(cleanupReviewShapesOverlap(repeated, inside), true);
  assert.equal(cleanupReviewShapesOverlap(repeated, inside),
    cleanupReviewShapesOverlap(triangle, inside));
});

test("imported pending proposals are not trusted as applied", () => {
  const project = { chapters: [{ pages: [{ cleanupRetryPending: true, cleanManualStrokes: [
    { size: 4, pts: [[0, 0]], protectWindow: { x: 0, y: 0, w: 50, h: 50 }, protectBlur: true },
  ], regions: [
    { cleanupReview: { status: "pending", applied: true, geometry: "old-geometry",
      shape: { kind: "rect", x: 0, y: 0, w: 1, h: 1 } } },
    { cleanupReview: { status: "kept", applied: true, geometry: "kept-geometry",
      shape: { kind: "rect", x: 100, y: 100, w: 10, h: 10 } } },
    { cleanupReview: { status: "pending", applied: false, shape: { kind: "rect", x: 0, y: 0, w: 1, h: 1 } } },
    { cleanupReview: { status: "accepted", applied: true, geometry: "accepted-geometry",
      shape: { kind: "rect", x: 20, y: 20, w: 5, h: 5 } } },
  ] }] }] };
  distrustImportedCleanupReview(project);
  const regions = project.chapters[0].pages[0].regions;
  assert.equal(regions[0].cleanupReview.applied, false);
  assert.equal(regions[1].cleanupReview.status, "pending", "imported kept decisions require a new decision");
  assert.equal(regions[1].cleanupReview.applied, false);
  assert.equal(regions[1].cleanupReview.imported, true);
  assert.equal(regions[1].cleanupReview.archivedGeometry, "kept-geometry");
  assert.equal(regions[2].cleanupReview.applied, false);
  assert.equal(regions[0].cleanupReview.shape, null, "imported pending masks lose archive shape authority");
  assert.equal(regions[0].cleanupReview.archivedGeometry, "old-geometry");
  assert.equal(regions[0].cleanupReview.imported, true);
  assert.equal(regions[0].cleanupReview.geometry, null);
  assert.equal(regions[1].cleanupReview.shape, null, "imported kept masks fall back to their region geometry");
  assert.equal(regions[2].cleanupReview.shape, null);
  assert.equal(regions[3].cleanupReview.status, "pending", "imported acceptance requires adoption");
  assert.equal(regions[3].cleanupReview.applied, false);
  assert.equal(regions[3].cleanupReview.imported, true);
  assert.equal(regions[3].cleanupReview.shape, null);
  assert.equal(regions[3].cleanupReview.archivedGeometry, "accepted-geometry");
  assert.equal(regions[3].cleanupReview.geometry, null);
  assert.equal(Object.hasOwn(project.chapters[0].pages[0], "cleanManualStrokes"), false,
    "unverified brush history is discarded on import");
  assert.equal(Object.hasOwn(project.chapters[0].pages[0], "cleanupRetryPending"), false,
    "archive producer cannot seed chapter automation retry state");
  assert.equal(project.chapters[0].pages[0].cleanupReviewHistoryLost, true,
    "discarded brush protection is marked for an explicit import-time choice");
  assert.equal(project.chapters[0].pages[0].regions[0].cleanupReview.status, "pending");
  distrustImportedCleanupReview(project);
  assert.equal(regions[0].cleanupReview.archivedGeometry, "old-geometry",
    "repeated backup imports preserve the archived geometry for comparison");
});
