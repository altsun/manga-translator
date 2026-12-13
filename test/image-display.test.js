import assert from "node:assert/strict";
import test from "node:test";
import { createImageDisplayGate } from "../src/image-display.js";

test("a late page load cannot replace the displayed image or supply its mask", () => {
  const gate = createImageDisplayGate();
  const a = { imageBlob: {} }, b = { imageBlob: {} };
  const first = gate.begin(a);
  const second = gate.begin(b);
  const image = { src: "blob:b" };
  assert.equal(gate.commit(second, b, image), true);
  assert.equal(gate.commit(first, b, { src: "blob:a" }), false);
  assert.equal(gate.imageFor(b, { currentSrc: "blob:a", complete: true }), null);
  assert.equal(gate.imageFor(b, { currentSrc: image.src, complete: false }), null);
  assert.equal(gate.imageFor(b, { currentSrc: image.src, complete: true }), image);
});

test("new request and changed blob invalidate a same-page image", () => {
  const gate = createImageDisplayGate();
  const page = { imageBlob: {} };
  const first = gate.begin(page);
  const second = gate.begin(page);
  assert.equal(gate.commit(first, page, { src: "blob:old" }), false);
  page.imageBlob = {};
  assert.equal(gate.commit(second, page, { src: "blob:old" }), false);
});

test("undo rebinds the same page/blob without allowing a new image to use the old mask", () => {
  const gate = createImageDisplayGate();
  const before = { id: "p", imageBlob: {} };
  const after = { ...before };
  const image = { src: "blob:page" };
  const display = { complete: true, currentSrc: image.src };
  const ticket = gate.begin(before);
  assert.equal(gate.commit(ticket, before, image), true);
  assert.equal(gate.rebind(before, { ...after, imageBlob: {} }, display), false);
  assert.equal(gate.rebind(before, { ...after, id: "q" }, display), false);
  assert.equal(gate.rebind(before, after, { ...display, currentSrc: "blob:other" }), false);
  assert.equal(gate.rebind(before, after, display), true);
  assert.equal(gate.imageFor(after, display), image);
  assert.equal(gate.commit(ticket, before, image), false);
});
