import { rectCorners, regionBounds } from "./regions.js";

// Pixel-level primitive for applying one reviewed cleanup candidate without
// replacing unrelated pixels. Callers supply page-sized RGBA arrays and masks;
// this module never reads or writes project, canvas or model state.
export function mergeCleanupReviewPixels(base, candidate, mask, protect = null) {
  const pixels = Math.trunc((base?.length ?? 0) / 4);
  if (!pixels || !Number.isInteger(pixels) ||
      base.length !== candidate?.length || base.length % 4 !== 0 ||
      mask?.length !== pixels || (protect != null && protect.length !== pixels)) {
    throw new TypeError("invalid cleanup review pixels");
  }
  const output = new Uint8ClampedArray(base);
  for (let p = 0; p < pixels; p++) {
    if (!mask[p] || (protect && protect[p])) continue;
    const k = p * 4;
    output[k] = candidate[k];
    output[k + 1] = candidate[k + 1];
    output[k + 2] = candidate[k + 2];
    output[k + 3] = candidate[k + 3];
  }
  return output;
}

// Store one pending review marker per uncertain region. A user's keep-original
// decision is intentionally sticky across later cleanup passes.
export function recordCleanupReviewOutcomes(page, outcomes, { applied = true } = {}) {
  if (!Array.isArray(outcomes) || outcomes.length !== page?.regions?.length) return 0;
  let pending = 0;
  for (const [index, outcome] of outcomes.entries()) {
    const region = page.regions[index];
    if (!region || !outcome) continue;
    if (outcome.review) {
      region.cleanupReview = {
        status: "pending",
        reason: outcome.reason || "needs-review",
        geometry: cleanupReviewRegionGeometry(region),
        applied: Boolean(applied && outcome.status === "fallback" && outcome.applied !== false),
        shape: outcome.status === "fallback" && outcome.shape ? structuredClone(outcome.shape) : null,
      };
      pending++;
    } else if (outcome.status === "ignored" && region.cleanupReview?.status === "kept") {
      // Preserve the explicit keep-original decision.
    } else if (outcome.status !== "ignored" || region.cleanupReview) {
      delete region.cleanupReview;
    }
  }
  return pending;
}

export function cleanupReviewRegionGeometry(region) {
  return JSON.stringify([
    region?.x, region?.y, region?.w, region?.h,
    region?.shape, region?.rot, region?.quad,
  ]);
}

function cleanupReviewCropFromBounds(page, bounds) {
  if (![page?.width, page?.height].every((value) => Number.isFinite(value) && value > 0)) return null;
  if (!bounds || ![bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite)) return null;
  const pad = 12;
  const x = Math.max(0, Math.floor(bounds.x - pad));
  const y = Math.max(0, Math.floor(bounds.y - pad));
  const right = Math.min(page.width, Math.ceil(bounds.x + bounds.w + pad));
  const bottom = Math.min(page.height, Math.ceil(bounds.y + bounds.h + pad));
  if (right - x < 1 || bottom - y < 1) return null;
  return { x, y, w: right - x, h: bottom - y };
}

export function cleanupReviewShapeBounds(shape) {
  if (!shape || typeof shape !== "object") return null;
  if (shape.kind === "poly" && Array.isArray(shape.pts) && shape.pts.length) {
    if (!shape.pts.every((point) => Array.isArray(point) && point.length >= 2 &&
        Number.isFinite(point[0]) && Number.isFinite(point[1]))) return null;
    const xs = shape.pts.map((point) => point[0]);
    const ys = shape.pts.map((point) => point[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  if (shape.kind === "runs") {
    return [shape.x, shape.y, shape.w, shape.h].every(Number.isFinite)
      ? { x: shape.x, y: shape.y, w: shape.w, h: shape.h } : null;
  }
  if (shape.kind !== "rect") return null;
  if ([shape.x, shape.y, shape.w, shape.h].every(Number.isFinite)) {
    if (!shape.rot) return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
    const corners = rectCorners(shape);
    const xs = corners.map((point) => point[0]);
    const ys = corners.map((point) => point[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  if ([shape.cx, shape.cy, shape.w, shape.h].every(Number.isFinite)) {
    return cleanupReviewShapeBounds({
      kind: "rect", x: shape.cx - shape.w / 2, y: shape.cy - shape.h / 2,
      w: shape.w, h: shape.h, rot: shape.rot,
    });
  }
  return null;
}

export function cleanupReviewShapeCrop(page, shape) {
  return cleanupReviewCropFromBounds(page, cleanupReviewShapeBounds(shape));
}

export function cleanupReviewCrop(page, region) {
  if (!region) return null;
  return cleanupReviewCropFromBounds(page, regionBounds(region));
}

export function cleanupReviewShapesOverlap(a, b) {
  const first = cleanupReviewShapeBounds(a);
  const second = cleanupReviewShapeBounds(b);
  if (!first || !second) return false;
  return first.x < second.x + second.w && first.x + first.w > second.x &&
    first.y < second.y + second.h && first.y + first.h > second.y;
}

export function invalidateOverlappingCleanupReviews(page, changedRegion, shape) {
  if (!shape) return 0;
  let invalidated = 0;
  for (const region of page?.regions || []) {
    if (region === changedRegion) continue;
    const review = region.cleanupReview;
    if (!cleanupReviewShapesOverlap(shape, review?.shape)) continue;
    if (review.status === "accepted") {
      region.cleanupReview = { ...review, status: "pending", applied: false };
      invalidated++;
    } else if (review.status === "pending" && review.applied === true) {
      region.cleanupReview = { ...review, applied: false };
      invalidated++;
    }
  }
  return invalidated;
}

// Archive metadata is untrusted input: an applied marker alone cannot prove a
// candidate is bound to the raster being imported.
export function distrustImportedCleanupReview(project) {
  for (const chapter of project?.chapters || []) {
    for (const page of chapter.pages || []) {
      if (Array.isArray(page.cleanManualStrokes) && page.cleanManualStrokes.length) {
        page.cleanupReviewHistoryLost = true;
      }
      delete page.cleanManualStrokes;
      for (const region of page.regions || []) {
        const review = region?.cleanupReview;
        if (review?.status === "pending") {
          region.cleanupReview = {
            ...review,
            applied: false,
            shape: null,
            geometry: null,
            archivedGeometry: review.archivedGeometry ?? review.geometry ?? null,
            imported: true,
          };
        } else if (review?.status === "accepted") {
          region.cleanupReview = {
            ...review,
            status: "pending",
            applied: false,
            shape: null,
            geometry: null,
            archivedGeometry: review.archivedGeometry ?? review.geometry ?? null,
            imported: true,
          };
        } else if (review?.status === "kept") {
          region.cleanupReview = {
            ...review,
            status: "pending",
            applied: false,
            shape: null,
            geometry: null,
            archivedGeometry: review.archivedGeometry ?? review.geometry ?? null,
            imported: true,
          };
        }
      }
    }
  }
  return project;
}
