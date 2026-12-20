import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CATEGORIES, createCorpus } from './corpus.mjs';

const expectedDigest = 'ff9bff3aede1144d41438cd9ae11d60ee9008dc0ef1a979def0ad37ad1091b9b';

function validate(c) {
  const { width, height, source, clean, glyphMask, protectedMask, regions } = c;
  const pixels = width * height;
  assert.equal(source.length, 4 * pixels);
  assert.equal(clean.length, 4 * pixels);
  assert.equal(glyphMask.length, pixels);
  assert.equal(protectedMask.length, pixels);
  assert.equal(regions.length, c.category === 'overlap' ? 2 : 1);
  for (const r of regions) {
    assert(r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0
      && r.x + r.width <= width && r.y + r.height <= height, 'region bounds');
  }
  let glyphs = 0, protectedCount = 0, insideArt = 0, overlapGlyphs = 0;
  const patternedGlyphs = new Set();
  // Independent known-answer relation: walk the bytes, not the generator's
  // geometry or font stamps. Compare each pixel against both labels.
  for (let i = 0; i < pixels; i++) {
    const k = 4 * i;
    assert(source[k + 3] === 255 && clean[k + 3] === 255, 'alpha');
    assert(glyphMask[i] <= 1 && protectedMask[i] <= 1, 'binary label');
    const changed = source[k] !== clean[k] || source[k + 1] !== clean[k + 1]
      || source[k + 2] !== clean[k + 2];
    const x = i % width, y = Math.floor(i / width);
    let hits = 0;
    for (const r of regions) {
      hits += Number(r.x <= x && x < r.x + r.width && r.y <= y && y < r.y + r.height);
    }
    if (protectedMask[i]) {
      protectedCount++;
      insideArt += Number(hits > 0);
      assert(!glyphMask[i], 'disjoint labels');
      assert(!changed, 'protected art changed');
    }
    assert.equal(changed, glyphMask[i] === 1, 'glyph exactness');
    if (glyphMask[i]) {
      glyphs++;
      assert(hits > 0, 'uncovered glyph');
      overlapGlyphs += Number(hits === 2);
      assert(c.category === 'reversed' ? source[k] > clean[k] : source[k] < clean[k], 'ink polarity');
      if (c.category === 'screentone') patternedGlyphs.add(clean[k]);
    }
  }
  assert(glyphs > 0 && protectedCount > 0, 'nonvacuity');
  if (c.category === 'adjacent-art') assert(insideArt > 0, 'art hazard witness');
  if (c.category === 'overlap') assert(overlapGlyphs > 0, 'overlap glyph witness');
  if (c.category === 'screentone') assert(patternedGlyphs.size > 1, 'textured glyph witness');
  return glyphs;
}

function digest(fixtures) {
  const hash = createHash('sha256');
  for (const f of fixtures) {
    hash.update(JSON.stringify([f.id,f.category,f.split,f.width,f.height,f.regions]) + '\n');
    for (const k of ['source','clean','glyphMask','protectedMask']) hash.update(f[k]);
  }
  return hash.digest('hex');
}

const all = createCorpus();
assert.equal(all.length, 100);
assert.equal(new Set(all.map(c => c.id)).size, 100);
assert.equal(new Set(all.map(c => createHash('sha256').update(c.source).digest('hex'))).size, 100,
  'no duplicate source images across either split');
for (const category of CATEGORIES) {
  assert.equal(all.filter(c => c.category === category && c.split === 'dev').length, 16);
  assert.equal(all.filter(c => c.category === category && c.split === 'holdout').length, 4);
}
assert.deepEqual(createCorpus({split:'dev'}).map(c => c.id), all.filter(c => c.split === 'dev').map(c => c.id));
assert.deepEqual(createCorpus({split:'holdout'}).map(c => c.id), all.filter(c => c.split === 'holdout').map(c => c.id));
assert.throws(() => createCorpus({split:'other'}), /Invalid corpus split/);

const glyphs = all.reduce((n,c) => n + validate(c), 0);
assert.equal(digest(all), expectedDigest, 'frozen corpus fingerprint');
assert.equal(digest(createCorpus()), expectedDigest, 'fresh arrays and deterministic regeneration');
const base = all[0];
const copy = () => ({ ...base, source: base.source.slice(), clean: base.clean.slice(),
  glyphMask: base.glyphMask.slice(), protectedMask: base.protectedMask.slice() });
// First plain crop: the top pixel of H's left stroke and the adjacent gap.
assert.equal(base.clean[4 * (26*96 + 31)], 255);
assert.equal(base.source[4 * (26*96 + 31)], 16);
assert.equal(base.source[4 * (26*96 + 32)], 255);
assert.equal(base.glyphMask[26*96 + 32], 0);
assert.equal(validate(base), 73, 'positive control');
const knownGlyph = base.glyphMask.indexOf(1);
const knownArt = base.protectedMask.indexOf(1);
const badLabel = copy(); badLabel.glyphMask[knownGlyph] = 0;
assert.throws(() => validate(badLabel), /glyph exactness/);
const badArt = copy(); badArt.source[4 * knownArt] ^= 1;
assert.throws(() => validate(badArt), /protected art changed/);
const badOverlap = copy(); badOverlap.protectedMask[knownGlyph] = 1;
assert.throws(() => validate(badOverlap), /disjoint labels/);
const badRegions = copy(); badRegions.regions = [{...base.regions[0], x:0, y:0, width:1, height:1}];
assert.throws(() => validate(badRegions), /uncovered glyph/);
assert.equal(digest(all), expectedDigest, 'negative controls do not mutate inventory');
console.log(`Corpus PASS: 100 crops, ${all.length*96*72} pixels, ${glyphs} glyph pixels, 4/4 corruption controls, SHA-256 ${expectedDigest}`);
