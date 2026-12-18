// Shared policy for the eraser brush in the original and translated panes.
// Pointer positions are converted to page pixels; both panes edit the same
// page-coordinate stroke list, and committing always targets the page raster.

export const BRUSH_SURFACES = Object.freeze(["original", "translation"]);

export function isBrushSurface(surface) {
  return surface === "original" || surface === "translation";
}

export function brushPointFromClient(clientX, clientY, rect, scale) {
  return {
    x: (clientX - rect.left) / scale,
    y: (clientY - rect.top) / scale,
  };
}

export function brushPreviewVisible({ surface, active, compare, pageReady }) {
  if (!active || !pageReady || !isBrushSurface(surface)) return false;
  return surface === "original" || !!compare;
}

export function brushCommitSource(hasCleanLayer) {
  return hasCleanLayer ? "clean" : "original";
}
