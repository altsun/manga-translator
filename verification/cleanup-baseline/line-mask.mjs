function boxOK(box, width, height) {
  return box && [box.x, box.y, box.width, box.height].every(Number.isInteger) &&
    box.x >= 0 && box.y >= 0 && box.width > 0 && box.height > 0 &&
    box.x + box.width <= width && box.y + box.height <= height;
}

const contains = (b, x, y) => b.x <= x && b.y <= y && x < b.x + b.width && y < b.y + b.height;

function connectedInk(values, w, h, isInk) {
  const seen = new Uint8Array(w * h);
  const components = [];
  for (let p = 0; p < values.length; p++) {
    if (seen[p] || !isInk(values[p])) continue;
    const pixels = [p];
    seen[p] = 1;
    let left = w, right = 0, top = h, bottom = 0;
    for (let i = 0; i < pixels.length; i++) {
      const u = pixels[i] % w, v = Math.floor(pixels[i] / w);
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
      for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) {
        const nx = u + du, ny = v + dv;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const q = ny * w + nx;
        if (!seen[q] && isInk(values[q])) {
          seen[q] = 1;
          pixels.push(q);
        }
      }
    }
    components.push({ left, right, top, bottom, pixels });
    if (components.length > 128) return null;
  }
  return components;
}

function candidateLines(components, w) {
  const eligible = components.filter(c => {
    const cw = c.right - c.left + 1, ch = c.bottom - c.top + 1;
    if (ch < 5 || cw < 2 || cw > 1.2 * ch || ch > 4 * cw) return false;
    const members = new Set(c.pixels);
    return c.pixels.some(p => (members.has(p + w) && members.has(p + w * 2)) ||
      (p % w < w - 2 && members.has(p + 1) && members.has(p + 2)));
  });

  const sets = new Map();
  for (const anchor of eligible) {
    const span = anchor.bottom - anchor.top + 1;
    const slack = Math.max(1, Math.floor(span / 9));
    const peers = eligible.filter(c => Math.abs(c.top - anchor.top) <= slack &&
      Math.abs(c.bottom - anchor.bottom) <= slack).sort((a, b) => a.left - b.left);
    let group = [];
    const add = () => {
      if (group.length >= 3 && group.includes(anchor)) sets.set(group.map(c => c.pixels[0]).join(","), group);
      group = [];
    };
    for (const c of peers) {
      if (group.length && c.left - group.at(-1).right > Math.max(3, Math.ceil(span / 2))) add();
      group.push(c);
    }
    add();
  }
  return sets;
}

export function lineMask({ source, width, height, box, keep = [] }) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
      width * height > 262144 || source?.length !== width * height * 4 ||
      !boxOK(box, width, height) || !keep.every(k => boxOK(k, width, height))) {
    throw new TypeError("invalid line-mask input");
  }
  const { x, y, width: w, height: h } = box;
  const flag = reason => ({ reason, mask: null });
  const values = new Uint8Array(w * h), bins = new Uint32Array(256);
  let mode = 0;
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const p = 4 * ((v + y) * width + u + x);
    const [r, g, b, a] = source.subarray(p, p + 4);
    if (a !== 255 || Math.max(r, g, b) - Math.min(r, g, b) > 12) return flag("non-opaque-or-colored");
    const value = (r * 77 + g * 150 + b * 29 + 128) >> 8;
    values[v * w + u] = value;
    bins[value]++;
    if (bins[value] > bins[mode]) mode = value;
  }
  if (bins[mode] * 5 < w * h * 3 || (mode > 64 && mode < 191)) return flag("non-flat-paper");
  const isInk = value => mode <= 64 ? value >= mode + 95 : value <= mode - 95;
  const components = connectedInk(values, w, h, isInk);
  if (!components) return flag("too-many-components");

  const sets = candidateLines(components, w);
  if (sets.size !== 1) return flag(sets.size ? "competing-lines" : "no-supported-line");
  const line = [...sets.values()][0];
  const left = Math.min(...line.map(c => c.left)), right = Math.max(...line.map(c => c.right));
  const top = Math.min(...line.map(c => c.top)), bottom = Math.max(...line.map(c => c.bottom));
  if (left < 2 || top < 2 || right >= w - 2 || bottom >= h - 2) return flag("near-box-boundary");

  function hasNearbyInk(c) {
    if (line.includes(c) || c.right < left - 2 || c.left > right + 2 ||
        c.bottom < top - 2 || c.top > bottom + 2) return false;
    return c.pixels.some(p => {
      const u = p % w, v = Math.floor(p / w);
      return u >= left - 2 && u <= right + 2 && v >= top - 2 && v <= bottom + 2;
    });
  }
  if (components.some(hasNearbyInk)) return flag("near-line-foreground");

  const mask = new Uint8Array(width * height);
  for (const c of line) for (const p of c.pixels) {
    const px = p % w + x, py = Math.floor(p / w) + y;
    if (keep.some(k => contains(k, px, py))) return flag("manual-keep-conflict");
    mask[py * width + px] = 1;
  }
  return { reason: null, mask };
}
