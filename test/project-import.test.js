import assert from "node:assert/strict";
import test from "node:test";
import { importProject } from "../src/project.js";

function archive(entries, region) {
  const data = {
    activeId: "second",
    pages: [
      { id: "first", imageFile: "first.png", cleanFile: "first.clean.png", regions: region ? [region] : [] },
      { id: "second", imageFile: "second.png" },
    ],
  };
  return {
    file(path) {
      if (path === "project.json") return { async: async () => JSON.stringify(data) };
      return path in entries ? { async: async () => new Blob([entries[path]]) } : null;
    },
  };
}

test("archive import rejects unreadable originals, clean layers and missing entries", async () => {
  const prior = globalThis.JSZip;
  const decode = async (blob) => {
    if ((await blob.text()) !== "ok") throw new Error("decode rejected");
  };
  const good = { "first.png": "ok", "first.clean.png": "ok", "second.png": "ok" };
  try {
    globalThis.JSZip = { loadAsync: async (data) => archive(data) };
    const result = await importProject(good, decode);
    assert.equal(result.activeId, "second");
    assert.equal(result.pages.length, 2);
    await assert.rejects(importProject({ ...good, "second.png": "bad" }, decode), /trang 2/);
    await assert.rejects(importProject({ ...good, "first.clean.png": "bad" }, decode), /trang 1/);
    const { "first.png": omitted, ...missing } = good;
    assert.equal(omitted, "ok");
    await assert.rejects(importProject(missing, decode), /Thiếu ảnh gốc/);
  } finally { globalThis.JSZip = prior; }
});

test("legacy missing style is normalized, malformed render metadata is rejected", async () => {
  const prior = globalThis.JSZip;
  const entries = { "first.png": "ok", "first.clean.png": "ok", "second.png": "ok" };
  const layout = { id: "region", x: 2, y: 3, w: 25, h: 30, text: "translated" };
  try {
    globalThis.JSZip = { loadAsync: async (region) => archive(entries, region) };
    const restored = await importProject(layout, async () => {});
    assert.equal(restored.pages[0].regions[0].style.fill, true);
    await assert.rejects(importProject({ ...layout, text: 4 }, async () => {}), /vùng chữ/i);
    await assert.rejects(importProject({ ...layout, shape: "quad", quad: [[0, 1]] },
      async () => {}), /vùng chữ/i);
  } finally { globalThis.JSZip = prior; }
});
