import assert from "node:assert/strict";
import test from "node:test";
import { centerInside, containment, intersectArea, unionRects } from "../src/util.js";

const square = { x: 0, y: 0, w: 4, h: 4 };

test("intersection counts shared area, not a shared edge", () => {
  const other = { x: 2, y: 1, w: 4, h: 4 };
  assert.equal(intersectArea(square, other), 6);
  assert.equal(intersectArea(other, square), 6);
  assert.equal(intersectArea(square, { x: 4, y: 1, w: 2, h: 2 }), 0);
});

test("containment measures the fraction of the first rectangle covered", () => {
  const inner = { x: 1, y: 1, w: 2, h: 2 };
  assert.equal(intersectArea(inner, square), 4);
  assert.equal(containment(inner, square), 1);
  assert.equal(containment(square, inner), 0.25);
  assert.equal(containment({ ...inner, w: 0 }, square), 0);
  assert.equal(containment({ ...inner, h: 0 }, square), 0);
});

test("a center on the boundary is inside, one beyond it is outside", () => {
  assert.equal(centerInside({ x: 3, y: 1, w: 2, h: 2 }, square), true);
  assert.equal(centerInside({ x: 4, y: 1, w: 2, h: 2 }, square), false);
  assert.equal(centerInside({ x: -1, y: -1, w: 2, h: 2 }, square), true);
  assert.equal(centerInside({ x: 1, y: 3, w: 2, h: 2 }, square), true);
});

test("union spans the gap between boxes and has an empty case", () => {
  const left = { x: 0, y: 0, w: 1, h: 1 };
  const right = { x: 5, y: 4, w: 1, h: 1 };
  assert.deepEqual(unionRects([left, right]), { x: 0, y: 0, w: 6, h: 5 });
  assert.deepEqual(unionRects([]), { x: 0, y: 0, w: 0, h: 0 });
});

// Enumerate the occupied squares instead of calculating the overlap's bounds.
function cells(box) {
  const result = new Set();
  for (let i = 0; i < box.w; i++) {
    for (let j = 0; j < box.h; j++) result.add(`${box.x + i},${box.y + j}`);
  }
  return result;
}

test("area and containment agree with cell counts on a 3 by 3 board", () => {
  // All non-empty integer intervals as [start, length].
  const spans = [[0, 1], [0, 2], [0, 3], [1, 1], [1, 2], [2, 1]];
  const boxes = spans.flatMap(([x, w]) => spans.map(([y, h]) => ({ x, y, w, h })));
  assert.equal(boxes.length, 36);
  for (const a of boxes) {
    const occupied = cells(a);
    for (const b of boxes) {
      const shared = occupied.intersection(cells(b)).size;
      const pair = JSON.stringify([a, b]);
      assert.equal(intersectArea(a, b), shared, pair);
      assert.equal(containment(a, b), shared / occupied.size, pair);
    }
  }
});
