// Native-resolution compositing helpers for AI cleanup. They keep the
// reconstruction bounded to the erased glyph pixels, blend a narrow seam and
// borrow real high-frequency grain from clean nearby background.

const MAX_PIXELS = 4194304;

function validSurface(rgba, width, height) {
  return !!rgba && Number.isInteger(width) && Number.isInteger(height) &&
    width > 0 && height > 0 && width * height <= MAX_PIXELS &&
    rgba.length === width * height * 4;
}

const clampByte = (value) => Math.max(0, Math.min(255, Math.round(value)));

export function runsWindowMask(shape, win) {
  if (shape?.kind !== "runs" || !win ||
      ![shape.x, shape.y, win.x, win.y, win.w, win.h].every(Number.isFinite) ||
      !Number.isInteger(win.w) || !Number.isInteger(win.h) ||
      win.w <= 0 || win.h <= 0 || win.w * win.h > MAX_PIXELS || !Array.isArray(shape.runs)) return null;
  const mask = new Uint8Array(win.w * win.h);
  for (const run of shape.runs) {
    if (!Array.isArray(run) || run.length !== 3 || !run.every(Number.isInteger) || run[2] <= 0) continue;
    const row = shape.y + run[1] - win.y;
    if (row < 0 || row >= win.h) continue;
    const left = Math.max(0, shape.x + run[0] - win.x);
    const right = Math.min(win.w, shape.x + run[0] + run[2] - win.x);
    if (right > left) mask.fill(1, row * win.w + left, row * win.w + right);
  }
  return mask;
}

export function featherAlpha(mask, width, height, { radius = 1 } = {}) {
  if (!mask || !Number.isInteger(width) || !Number.isInteger(height) ||
      width <= 0 || height <= 0 || width * height > MAX_PIXELS ||
      mask.length !== width * height || !Number.isInteger(radius) || radius < 0 || radius > 4) return null;
  const alpha = new Uint8Array(width * height);
  if (radius === 0) {
    for (let p = 0; p < mask.length; p++) if (mask[p]) alpha[p] = 255;
    return alpha;
  }
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    alpha[p] = 255;
    const x = p % width;
    const y = Math.floor(p / width);
    for (let dy = -radius; dy <= radius; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= height) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= width) continue;
        const q = yy * width + xx;
        if (mask[q]) continue;
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        if (!distance || distance > radius) continue;
        const value = Math.round(255 * (radius + 1 - distance) / (radius + 1));
        if (value > alpha[q]) alpha[q] = value;
      }
    }
  }
  return alpha;
}

function guardMask(mask, width, height, radius) {
  if (radius <= 0) return Uint8Array.from(mask);
  const guard = new Uint8Array(mask.length);
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    const x = p % width;
    const y = Math.floor(p / width);
    for (let dy = -radius; dy <= radius; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= height) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const xx = x + dx;
        if (xx >= 0 && xx < width) guard[yy * width + xx] = 1;
      }
    }
  }
  return guard;
}

// Sample the high-pass residual of real background pixels outside the erased
// glyph footprint, then add that zero-mean grain to LaMa's native-resolution
// output inside the tight mask. Unrelated pixels remain byte-identical.
export function restoreInpaintGrain(modeledRgba, originalRgba, mask, width, height, {
  guardRadius = 3,
  maxResidual = 16,
} = {}) {
  if (!validSurface(modeledRgba, width, height) ||
      !validSurface(originalRgba, width, height) ||
      !mask || mask.length !== width * height ||
      !Number.isInteger(guardRadius) || guardRadius < 1 || guardRadius > 8 ||
      !Number.isFinite(maxResidual) || maxResidual <= 0 || maxResidual > 64) return null;
  const result = new Uint8ClampedArray(modeledRgba);
  const size = width * height;
  // The 3×3 high-pass filter reads one pixel beyond each sample, so exclude
  // that extra ring to keep masked pixels and their guard completely out of
  // every sampled residual.
  const guard = guardMask(mask, width, height, guardRadius + 1);
  const residual = new Int16Array(size * 3);
  const sums = [0, 0, 0];
  const globalSamples = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (guard[p]) continue;
      const i = p * 4;
      if (originalRgba[i + 3] < 245) continue;
      const averages = [0, 0, 0];
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.min(height - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(width - 1, Math.max(0, x + dx));
          const j = (yy * width + xx) * 4;
          averages[0] += originalRgba[j];
          averages[1] += originalRgba[j + 1];
          averages[2] += originalRgba[j + 2];
          count++;
        }
      }
      const values = [
        Math.round(originalRgba[i] - averages[0] / count),
        Math.round(originalRgba[i + 1] - averages[1] / count),
        Math.round(originalRgba[i + 2] - averages[2] / count),
      ];
      if (Math.max(Math.abs(values[0]), Math.abs(values[1]), Math.abs(values[2])) > maxResidual) continue;
      residual[p * 3] = values[0];
      residual[p * 3 + 1] = values[1];
      residual[p * 3 + 2] = values[2];
      globalSamples.push(p);
      sums[0] += values[0];
      sums[1] += values[1];
      sums[2] += values[2];
    }
  }
  if (globalSamples.length < 4) return result;
  const means = sums.map((sum) => sum / globalSamples.length);
  const byColumn = Array.from({ length: width }, () => []);
  for (const p of globalSamples) byColumn[p % width].push(p);
  const columns = byColumn.map((_, x) => {
    if (byColumn[x].length >= 4) return byColumn[x];
    const gathered = [];
    for (let distance = 0; distance < width && gathered.length < 4; distance++) {
      for (const side of distance ? [-1, 1] : [0]) {
        const xx = x + side * distance;
        if (xx < 0 || xx >= width) continue;
        for (const p of byColumn[xx]) {
          gathered.push(p);
          if (gathered.length >= 4) break;
        }
      }
    }
    return gathered.length >= 4 ? gathered : globalSamples;
  });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (!mask[p]) continue;
      const samples = columns[x];
      const hash = ((x * 73856093) ^ (y * 19349663) ^ ((x + y) * 83492791)) >>> 0;
      const pick = samples[hash % samples.length];
      const i = p * 4;
      for (let channel = 0; channel < 3; channel++) {
        const grain = Math.max(-maxResidual, Math.min(
          maxResidual,
          residual[pick * 3 + channel] - means[channel],
        ));
        result[i + channel] = clampByte(modeledRgba[i + channel] + grain);
      }
    }
  }
  return result;
}

export function compositeFeathered(originalRgba, modeledRgba, mask, width, height, { feather = 1 } = {}) {
  if (!validSurface(originalRgba, width, height) ||
      !validSurface(modeledRgba, width, height) ||
      !mask || mask.length !== width * height ||
      !Number.isInteger(feather) || feather < 0 || feather > 4) return null;
  const alpha = featherAlpha(mask, width, height, { radius: feather });
  const output = new Uint8ClampedArray(originalRgba);
  for (let p = 0; p < alpha.length; p++) {
    const weight = alpha[p];
    if (!weight) continue;
    const i = p * 4;
    if (weight === 255) {
      output[i] = modeledRgba[i];
      output[i + 1] = modeledRgba[i + 1];
      output[i + 2] = modeledRgba[i + 2];
      output[i + 3] = modeledRgba[i + 3];
      continue;
    }
    const inverse = 255 - weight;
    output[i] = Math.round((modeledRgba[i] * weight + originalRgba[i] * inverse) / 255);
    output[i + 1] = Math.round((modeledRgba[i + 1] * weight + originalRgba[i + 1] * inverse) / 255);
    output[i + 2] = Math.round((modeledRgba[i + 2] * weight + originalRgba[i + 2] * inverse) / 255);
    output[i + 3] = Math.round((modeledRgba[i + 3] * weight + originalRgba[i + 3] * inverse) / 255);
  }
  return output;
}
