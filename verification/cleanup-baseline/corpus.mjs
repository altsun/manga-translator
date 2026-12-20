// P0 synthetic fixtures, not application code. All coordinates are lossless pixels.
// Background/line-art layers and glyph stamps never depend on cleanup output.
export const CORPUS_VERSION = 1;
export const CATEGORIES = Object.freeze(['plain', 'reversed', 'screentone', 'adjacent-art', 'overlap']);
const W = 96;
const H = 72;
const FONT = Object.freeze({
  A: [14,17,17,31,17,17,17], B: [30,17,17,30,17,17,30],
  E: [31,16,16,30,16,16,31], H: [17,17,17,31,17,17,17],
  I: [14,4,4,4,4,4,14], L: [16,16,16,16,16,16,31],
  N: [17,25,21,19,17,17,17], O: [14,17,17,17,17,17,14],
  R: [30,17,17,30,20,18,17], S: [15,16,16,14,1,1,30],
  T: [31,4,4,4,4,4,4], U: [17,17,17,17,17,17,14],
});
const DEV_WORDS = ['HELLO', 'THERE', 'ALONE', 'LISTEN'];
const HOLDOUT_WORDS = ['BATTLE', 'NORTH', 'HEART', 'SOUTH'];
const PATTERNS = Object.freeze({
  plain: [255, 252, 248, 250],
  reversed: [24, 35, 49, 59],
  screentone: [240, 244, 235, 251],
  'adjacent-art': [253, 249, 254, 251],
  overlap: [255, 248, 251, 253],
});

function setPixel(bytes, i, r, g = r, b = r) {
  bytes[4 * i] = r;
  bytes[4 * i + 1] = g;
  bytes[4 * i + 2] = b;
  bytes[4 * i + 3] = 255;
}

function region(id, x, y, word, scale, padX, padY) {
  return {
    id,
    x: x - padX,
    y: y - padY,
    width: (word.length * 6 - 1) * scale + 2 * padX,
    height: 7 * scale + 2 * padY,
  };
}

function crop(category, index) {
  const split = index < 16 ? 'dev' : 'holdout';
  const local = split === 'dev' ? index : index - 16;
  const words = split === 'dev' ? DEV_WORDS : HOLDOUT_WORDS;
  const id = `${category}-${split}-${String(local + 1).padStart(2, '0')}`;
  const cx = 47 + (index % 3) - 1;
  const cy = 36 + ((index * 7) % 3) - 1;
  const rx = 44 - (index % 2);
  const ry = 31 - (index % 3);
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const outside = rx2 * ry2;
  const inside = outside - rx2 * 112;
  const clean = new Uint8Array(W * H * 4);
  const protectedMask = new Uint8Array(W * H);
  const glyphMask = new Uint8Array(W * H);

  // Paint the pre-lettered artwork and its labels first. The ellipse exterior
  // is protected, including its outline. Nearby hatching is protected by its
  // own independent geometric predicate, not by looking for dark pixels.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = W * y + x;
      const dx = x - cx;
      const dy = y - cy;
      const ell = dx * dx * ry2 + dy * dy * rx2;
      let paper = PATTERNS[category][index % 4];
      if (category === 'screentone') {
        const phase = (x + 2 * y + index) % (index % 2 === 0 ? 5 : 7);
        if (phase === 0) paper = 110 + (index % 5) * 15;
        else if (phase === 1 && (y + index) % 3 === 0) paper -= 33;
      }
      if (ell >= inside) {
        protectedMask[i] = 1;
        paper = ell < outside ? 21 + index % 11 : 94 + (x * 7 + y * 3 + index) % 112;
      } else if (category === 'adjacent-art' && (
        (x >= 70 && x <= 77 && y >= 18 && y <= 53 && (x + 2 * y + index) % 7 <= 1) ||
        (y >= 47 && y <= 51 && x >= 21 && x <= 67 && (x + y + index) % 7 <= 1)
      )) {
        protectedMask[i] = 1;
        paper = 10 + ((x + y) % 12);
      }
      setPixel(clean, i, paper);
    }
  }

  const word = words[local % 4];
  const y = category === 'overlap' ? 22 + (index % 4) : 26 + (index % 5);
  const scale = category === 'adjacent-art' ? 1 : 1 + (Math.floor(index / 4) % 2);
  const x = category === 'adjacent-art' ? 24 + index % 3
    : Math.floor((W - (word.length * 6 - 1) * scale) / 2) + index % 5 - 2;
  const stamps = category === 'overlap'
    ? [{ x: 23 + index % 4, y, word, scale: 1, padX: 5, padY: 9 },
      { x: 38 - index % 3, y: y + 12, word: words[(local + 2) % 4], scale: 1, padX: 8, padY: 9 }]
    : [{ x, y, word, scale, padX: category === 'adjacent-art' ? 19 : 4 + index % 3,
      padY: category === 'adjacent-art' ? 20 : 4 + index % 4 }];
  const source = clean.slice();
  const ink = category === 'reversed' ? 247 - index % 9 : 16 + index % 6;
  const regions = [];
  for (const [n, stamp] of stamps.entries()) {
    regions.push(region(`${id}-r${n + 1}`, stamp.x, stamp.y, stamp.word,
      stamp.scale, stamp.padX, stamp.padY));
    for (let letter = 0; letter < stamp.word.length; letter++) {
      const rows = FONT[stamp.word[letter]];
      for (let j = 0; j < 7; j++) {
        for (let k = 0; k < 5; k++) {
          if ((rows[j] & (1 << (4 - k))) === 0) continue;
          for (let sy = 0; sy < stamp.scale; sy++) {
            for (let sx = 0; sx < stamp.scale; sx++) {
              const px = stamp.x + (letter * 6 + k) * stamp.scale + sx;
              const py = stamp.y + j * stamp.scale + sy;
              const i = W * py + px;
              // Fail instead of silently discarding labels that cover artwork.
              if (px < 0 || px >= W || py < 0 || py >= H || protectedMask[i] || clean[4 * i] === ink) {
                throw new Error(`Invalid fixture stamp: ${id} (${px},${py})`);
              }
              glyphMask[i] = 1;
              setPixel(source, i, ink);
            }
          }
        }
      }
    }
  }
  return { id, category, split, width: W, height: H, source, clean, glyphMask, protectedMask, regions };
}

// Return fresh arrays. Pass { split: 'dev' } for tuning only.
export function createCorpus({ split = 'all' } = {}) {
  if (!['all', 'dev', 'holdout'].includes(split)) throw new Error(`Invalid corpus split: ${split}`);
  const start = split === 'holdout' ? 16 : 0;
  const end = split === 'dev' ? 16 : 20;
  return CATEGORIES.flatMap((category) =>
    Array.from({ length: end - start }, (_, i) => crop(category, start + i)));
}
