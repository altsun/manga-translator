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

export function isValidCleanupReviewShape(shape) {
  if (!shape || typeof shape !== "object") return false;
  const finite = (value) => Number.isFinite(value);
  if (shape.kind === "poly") {
    return Array.isArray(shape.pts) && shape.pts.length >= 3 &&
      shape.pts.every((point) => Array.isArray(point) && point.length >= 2 &&
        finite(point[0]) && finite(point[1]));
  }
  if (shape.kind === "runs") {
    return finite(shape.x) && finite(shape.y) && Array.isArray(shape.runs) &&
      shape.runs.every((run) => Array.isArray(run) && run.length >= 3 &&
        finite(run[0]) && finite(run[1]) && finite(run[2]) && run[2] > 0);
  }
  if (shape.kind === "rect") {
    if (!finite(shape.w) || shape.w <= 0 || !finite(shape.h) || shape.h <= 0) return false;
    if (shape.rot !== undefined && !finite(shape.rot)) return false;
    return shape.rot
      ? finite(shape.cx) && finite(shape.cy) && finite(shape.rot)
      : finite(shape.x) && finite(shape.y);
  }
  return false;
}

function shapePolygons(shape) {
  if (!shape) return [];
  if (shape.kind === "runs") return shape.runs.map(([x, y, w]) => [
    [shape.x + x, shape.y + y], [shape.x + x + w, shape.y + y],
    [shape.x + x + w, shape.y + y + 1], [shape.x + x, shape.y + y + 1],
  ]);
  if (shape.kind === "poly") return [shape.pts];
  if (shape.rot) return [rectCorners({
    x: shape.cx - shape.w / 2, y: shape.cy - shape.h / 2,
    w: shape.w, h: shape.h, rot: shape.rot,
  })];
  return [[
    [shape.x, shape.y], [shape.x + shape.w, shape.y],
    [shape.x + shape.w, shape.y + shape.h], [shape.x, shape.y + shape.h],
  ]];
}

function polygonsOverlap(a, b) {
  for (const polygon of [a, b]) {
    for (let index = 0; index < polygon.length; index++) {
      const p = polygon[index], q = polygon[(index + 1) % polygon.length];
      const nx = -(q[1] - p[1]), ny = q[0] - p[0];
      if (nx === 0 && ny === 0) continue;
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const point of a) {
        const value = point[0] * nx + point[1] * ny;
        minA = Math.min(minA, value); maxA = Math.max(maxA, value);
      }
      for (const point of b) {
        const value = point[0] * nx + point[1] * ny;
        minB = Math.min(minB, value); maxB = Math.max(maxB, value);
      }
      if (maxA <= minB || maxB <= minA) return false;
    }
  }
  return true;
}

export function cleanupReviewShapesOverlap(a, b) {
  const first = cleanupReviewShapeBounds(a);
  const second = cleanupReviewShapeBounds(b);
  if (!first || !second) return false;
  if (!(first.x < second.x + second.w && first.x + first.w > second.x &&
      first.y < second.y + second.h && first.y + first.h > second.y)) return false;
  const left = shapePolygons(a), right = shapePolygons(b);
  for (const p of left) for (const q of right) if (polygonsOverlap(p, q)) return true;
  return false;
}

export function invalidateOverlappingCleanupReviews(page, changedRegion, shape) {
  if (!shape) return 0;
  let invalidated = 0;
  for (const region of page?.regions || []) {
    if (region === changedRegion) continue;
    const review = region.cleanupReview;
    if (!cleanupReviewShapesOverlap(shape, review?.shape)) continue;
    if (review.status === "accepted") {
      region.cleanupReview = { ...review, status: "pending", applied: false, unverifiedRaster: true };
      invalidated++;
    } else if (review.status === "pending" && review.applied === true) {
      region.cleanupReview = { ...review, applied: false, unverifiedRaster: true };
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
      delete page.cleanupRetryPending;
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
            archivedShape: review.shape ?? review.archivedShape ?? null,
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
            archivedShape: review.shape ?? review.archivedShape ?? null,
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
            archivedShape: review.shape ?? review.archivedShape ?? null,
            imported: true,
          };
        }
      }
    }
  }
  return project;
}
