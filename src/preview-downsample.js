import { uiTemplate } from "./ui-locale.js";
// Preview-only minification. The native-resolution canvas remains the source
// for export; this module only prepares the bitmap shown in the compare pane.

function requirePositiveInteger(value, name) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive safe integer.`);
  }
}

function normalizedDevicePixelRatio(value) {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export function previewRasterSize(width, height, scale, devicePixelRatio = 1) {
  requirePositiveInteger(width, "width");
  requirePositiveInteger(height, "height");
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new TypeError("scale must be a positive finite number.");
  }
  const dpr = normalizedDevicePixelRatio(devicePixelRatio);
  // Never allocate more pixels than the decoded page itself. When the inferred
  // device raster is at least native size, the browser can present the native
  // canvas exactly as it presents the source <img>.
  const ratio = Math.min(1, scale * dpr);
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

export function progressivePreviewSizes(width, height, targetWidth, targetHeight) {
  requirePositiveInteger(width, "width");
  requirePositiveInteger(height, "height");
  requirePositiveInteger(targetWidth, "targetWidth");
  requirePositiveInteger(targetHeight, "targetHeight");
  if (targetWidth > width || targetHeight > height) {
    throw new RangeError("Preview dimensions cannot exceed the source dimensions.");
  }

  const sizes = [[width, height]];
  let currentWidth = width;
  let currentHeight = height;
  while (Math.max(currentWidth / targetWidth, currentHeight / targetHeight) > 2) {
    const nextWidth = Math.max(targetWidth, Math.ceil(currentWidth / 2));
    const nextHeight = Math.max(targetHeight, Math.ceil(currentHeight / 2));
    if (nextWidth === currentWidth && nextHeight === currentHeight) break;
    sizes.push([nextWidth, nextHeight]);
    currentWidth = nextWidth;
    currentHeight = nextHeight;
  }
  if (currentWidth !== targetWidth || currentHeight !== targetHeight) {
    sizes.push([targetWidth, targetHeight]);
  }
  return sizes;
}

function createHighQualityCanvas(documentImpl, width, height) {
  const canvas = documentImpl.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(uiTemplate("cannot-allocate-preview-canvas-0-1-px", undefined, width, height));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

function boxDownsample(source, width, height, targetWidth, targetHeight, documentImpl) {
  const input = documentImpl.createElement("canvas");
  input.width = width;
  input.height = height;
  const inputContext = input.getContext("2d", { willReadFrequently: true });
  if (!inputContext) throw new Error(uiTemplate("cannot-allocate-preview-canvas-0-1-px-2", undefined, width, height));
  inputContext.drawImage(source, 0, 0);
  const sourcePixels = inputContext.getImageData(0, 0, width, height).data;

  const { canvas, ctx } = createHighQualityCanvas(documentImpl, targetWidth, targetHeight);
  const output = ctx.createImageData(targetWidth, targetHeight);
  const targetPixels = output.data;
  for (let targetY = 0; targetY < targetHeight; targetY++) {
    const y0 = Math.floor((targetY * height) / targetHeight);
    const y1 = Math.max(y0 + 1, Math.floor(((targetY + 1) * height) / targetHeight));
    for (let targetX = 0; targetX < targetWidth; targetX++) {
      const x0 = Math.floor((targetX * width) / targetWidth);
      const x1 = Math.max(x0 + 1, Math.floor(((targetX + 1) * width) / targetWidth));
      let sumAlpha = 0;
      let sumRed = 0;
      let sumGreen = 0;
      let sumBlue = 0;
      let count = 0;
      for (let sourceY = y0; sourceY < y1; sourceY++) {
        let offset = (sourceY * width + x0) * 4;
        for (let sourceX = x0; sourceX < x1; sourceX++, offset += 4) {
          const alpha = sourcePixels[offset + 3];
          sumAlpha += alpha;
          sumRed += sourcePixels[offset] * alpha;
          sumGreen += sourcePixels[offset + 1] * alpha;
          sumBlue += sourcePixels[offset + 2] * alpha;
          count++;
        }
      }
      const outputOffset = (targetY * targetWidth + targetX) * 4;
      targetPixels[outputOffset] = sumAlpha ? Math.round(sumRed / sumAlpha) : 0;
      targetPixels[outputOffset + 1] = sumAlpha ? Math.round(sumGreen / sumAlpha) : 0;
      targetPixels[outputOffset + 2] = sumAlpha ? Math.round(sumBlue / sumAlpha) : 0;
      targetPixels[outputOffset + 3] = Math.round(sumAlpha / count);
    }
  }
  ctx.putImageData(output, 0, 0);
  return canvas;
}

async function bitmapDownsample(source, targetWidth, targetHeight,
  width, height, createImageBitmapImpl, documentImpl) {
  const sizes = progressivePreviewSizes(width, height, targetWidth, targetHeight);
  let current = source;
  let ownsCurrent = false;
  try {
    for (let index = 1; index < sizes.length; index++) {
      const [nextWidth, nextHeight] = sizes[index];
      let next;
      try {
        next = await createImageBitmapImpl(current, {
          resizeWidth: nextWidth,
          resizeHeight: nextHeight,
          resizeQuality: "high",
        });
      } catch {
        // Older engines or constrained GPU paths can reject resize options.
        // The deterministic area filter below remains available.
        return null;
      }
      const previous = current;
      const previousWasOwned = ownsCurrent;
      current = next;
      ownsCurrent = true;
      if (previousWasOwned) previous?.close?.();
    }
    const { canvas, ctx } = createHighQualityCanvas(documentImpl, targetWidth, targetHeight);
    ctx.drawImage(current, 0, 0, targetWidth, targetHeight);
    return canvas;
  } finally {
    if (ownsCurrent) current?.close?.();
  }
}

export async function downsamplePreview(source, targetWidth, targetHeight, {
  createImageBitmapImpl = globalThis.createImageBitmap,
  documentImpl = globalThis.document,
} = {}) {
  const width = source.naturalWidth || source.width;
  const height = source.naturalHeight || source.height;
  requirePositiveInteger(width, "source width");
  requirePositiveInteger(height, "source height");
  requirePositiveInteger(targetWidth, "targetWidth");
  requirePositiveInteger(targetHeight, "targetHeight");
  if (targetWidth > width || targetHeight > height) {
    throw new RangeError("Preview dimensions cannot exceed the source dimensions.");
  }
  if (targetWidth === width && targetHeight === height) return source;
  if (!documentImpl) throw new Error("A document is required to allocate preview canvases.");

  if (typeof createImageBitmapImpl === "function") {
    const bitmapCanvas = await bitmapDownsample(
      source, targetWidth, targetHeight, width, height, createImageBitmapImpl, documentImpl,
    );
    if (bitmapCanvas) return bitmapCanvas;
  }
  return boxDownsample(source, width, height, targetWidth, targetHeight, documentImpl);
}
