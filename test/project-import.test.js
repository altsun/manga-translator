import assert from "node:assert/strict";
import test from "node:test";
import { importProject } from "../src/project.js";

function archive(entries, region, settings, importedSizes, decorations) {
  const data = {
    activeId: "second",
    settings,
    ...decorations,
    pages: [
      { id: "first", imageFile: "first.png", cleanFile: "first.clean.png", regions: region ? [region] : [],
        ...importedSizes?.[0] },
      { id: "second", imageFile: "second.png", ...importedSizes?.[1] },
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
    return { width: 30, height: 50 };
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
    const restored = await importProject(layout, async () => ({ width: 30, height: 50 }));
    assert.equal(restored.pages[0].regions[0].style.fill, true);
    await assert.rejects(importProject({ ...layout, text: 4 }, async () => ({ width: 30, height: 50 })), /vùng chữ/i);
    await assert.rejects(importProject({ ...layout, shape: "quad", quad: [[0, 1]] },
      async () => ({ width: 30, height: 50 })), /vùng chữ/i);
  } finally { globalThis.JSZip = prior; }
});

test("flattened editor quads survive import with vertices and text unchanged", async () => {
  const prior = globalThis.JSZip;
  const entries = { "first.png": "ok", "first.clean.png": "ok", "second.png": "ok" };
  const decode = async () => ({ width: 30, height: 50 });
  const base = { id: "r", shape: "quad", x: 4, y: 8, text: "Keep this caption", source: "source" };
  const shapes = [
    { w: 20, h: 0, quad: [[4, 8], [24, 8], [24, 8], [4, 8]] },
    { w: 0, h: 16, quad: [[4, 8], [4, 8], [4, 24], [4, 24]] },
    { w: 0, h: 0, quad: [[4, 8], [4, 8], [4, 8], [4, 8]] },
  ];
  try {
    globalThis.JSZip = { loadAsync: async (region) => archive(entries, region) };
    for (const shape of shapes) {
      const input = { ...base, ...shape };
      const restored = (await importProject(input, decode)).pages[0].regions[0];
      for (const name of ["w", "h", "quad", "text", "source"]) {
        assert.deepEqual(restored[name], input[name]);
      }
    }
    for (const { quad, ...dimensions } of shapes) {
      const rect = { ...base, ...dimensions, shape: "rect", quad: null };
      const restored = (await importProject(rect, decode)).pages[0].regions[0];
      assert.equal(restored.w, dimensions.w || 1);
      assert.equal(restored.h, dimensions.h || 1);
      assert.equal(restored.text, base.text);
      assert.equal(restored.source, base.source);
    }
    await assert.rejects(importProject({ ...base, ...shapes[0], h: -1 }, decode), /vùng chữ/i);
  } finally { globalThis.JSZip = prior; }
});

test("malformed toolbar preferences do not prevent safe project activation", async () => {
  const prior = globalThis.JSZip;
  const entries = { "first.png": "ok", "first.clean.png": "ok", "second.png": "ok" };
  try {
    globalThis.JSZip = { loadAsync: async (settings) => archive(entries, null, settings) };
    for (const [toolsPos, expected] of [["left", "left"], ["left right", "center"], [[], "center"]]) {
      const restored = await importProject({ toolsPos }, async () => ({ width: 30, height: 50 }));
      assert.equal(restored.settings.toolsPos, expected);
      assert.equal(restored.pages.length, 2);
    }
  } finally { globalThis.JSZip = prior; }
});

test("archive dimensions come from each decoded original, not metadata, and clean layer must match", async () => {
  const prior = globalThis.JSZip;
  const entries = { "first.png": "original A", "first.clean.png": "clean A", "second.png": "original B" };
  const metadata = [{ width: { toString: 5 }, height: "not-a-size" }, { width: -1, height: 1000000 }];
  const sizes = { "original A": { width: 120, height: 300 }, "clean A": { width: 120, height: 300 },
    "original B": { width: 55, height: 80 } };
  try {
    globalThis.JSZip = { loadAsync: async () => archive(entries, null, null, metadata) };
    const model = await importProject({}, async (blob) => sizes[await blob.text()]);
    assert.deepEqual(model.pages.map(({ width, height }) => [width, height]), [[120, 300], [55, 80]]);
    await assert.rejects(importProject({}, async (blob) => {
      const text = await blob.text();
      return text === "clean A" ? { width: 400, height: 400 } : sizes[text];
    }), /không đọc được/);
    await assert.rejects(importProject({}, async () => ({ width: 0, height: 10 })), /không đọc được/);
  } finally { globalThis.JSZip = prior; }
});

test("image decode budget is shared by original and clean images", async () => {
  const { archiveDecodeBudget } = await import("../src/project.js");
  let time = 0;
  const limits = [];
  const decode = archiveDecodeBudget(async (cost, limit) => {
    limits.push(limit);
    time += cost;
  }, { total: 10, perImage: 6, now: () => time });
  await decode(6);
  await decode(4);
  await assert.rejects(decode(1), { name: "TimeoutError" });
  assert.deepEqual(limits, [6, 4]);
});

test("archive color fields retain valid colors and default invalid display values", async () => {
  const prior = globalThis.JSZip;
  const entries = { "first.png": "ok", "first.clean.png": "ok", "second.png": "ok" };
  const region = { id: "one", x: 0, y: 0, w: 30, h: 20, text: "caption",
    style: { color: " #AbC ", fillColor: "not a color", outlineColor: "#123DEF" } };
  const settings = { style: { color: 'a "quoted" label', prefix: "Keep this text" } };
  const extra = { palette: ["#abc", "#AABBCC", "not a color", "#123456"],
    styles: [{ id: "preset", name: "Example", style: { outlineColor: "unknown" } }] };
  try {
    globalThis.JSZip = { loadAsync: async () => archive(entries, region, settings, null, extra) };
    const restored = await importProject({}, async () => ({ width: 30, height: 50 }));
    assert.equal(restored.settings.style.color, "#111111");
    assert.equal(restored.settings.style.prefix, "Keep this text");
    assert.deepEqual(restored.palette, ["#aabbcc", "#123456"]);
    assert.equal(restored.styles[0].style.outlineColor, "#ffffff");
    const actual = restored.pages[0].regions[0];
    assert.equal(actual.text, "caption");
    assert.deepEqual([actual.style.color, actual.style.fillColor, actual.style.outlineColor],
      ["#aabbcc", "#ffffff", "#123def"]);
  } finally { globalThis.JSZip = prior; }
});

test("archives preserve valid placement and ignore legacy conflicts with the reserved anchor", async () => {
  const prior = globalThis.JSZip;
  const entries = {"first.png":"ok", "first.clean.png":"ok", "second.png":"ok"};
  const layout = {id:"region", x:2, y:3, w:25, h:30, source:"Original", text:"Translated", oldExtension:"Preserved"};
  const decode = async () => ({width:30,height:50});
  try {
    globalThis.JSZip = {loadAsync: async region => archive(entries, region)};
    const read = async region => (await importProject(region,decode)).pages[0].regions[0];
    assert.equal((await read(layout)).translationPosition, undefined);
    const restored = await read({...layout,translationPosition:{x:15.5,y:45}});
    assert.deepEqual(restored.translationPosition,{x:15.5,y:45});
    assert.equal(restored.x,layout.x);
    assert.equal(restored.text,layout.text);
    for (const invalid of [null, 0, "legacy", {x:2}, {x:"2",y:3}, {x:2,y:Infinity}, [2,3]]) {
      const legacy = await read({...layout,translationPosition:invalid});
      assert.equal(Object.hasOwn(legacy,"translationPosition"),false);
      for (const [field,value] of Object.entries(layout)) assert.equal(legacy[field],value);
    }
  } finally { globalThis.JSZip=prior; }
});

test("archive import preserves legacy manual transforms while enabling automatic uppercase for old defaults", async () => {
  const prior = globalThis.JSZip;
  const entries = { "first.png": "ok", "first.clean.png": "ok", "second.png": "ok" };
  const decode = async () => ({ width: 30, height: 50 });
  const cases = [
    [undefined, true],
    [{ textTransform: "none" }, true],
    [{ textTransform: "uppercase" }, false],
    [{ textTransform: "lowercase" }, false],
    [{ textTransform: "none", autoUppercase: false }, false],
    [{ textTransform: "lowercase", autoUppercase: true }, true],
  ];
  try {
    for (const [style, expected] of cases) {
      const region = {
        id: "r", x: 0, y: 0, w: 20, h: 20, source: "ALL CAPS", text: "Bản dịch",
        ...(style ? { style } : {}),
      };
      const data = archive(entries, region, style ? { style } : undefined);
      globalThis.JSZip = { loadAsync: async () => data };
      const restored = await importProject({}, decode);
      assert.equal(restored.pages[0].regions[0].style.autoUppercase, expected);
      assert.equal(restored.settings.style.autoUppercase, expected);
    }
  } finally { globalThis.JSZip = prior; }
});

test("archive import preserves the per-page keep-original flag and defaults legacy pages off", async () => {
  const prior = globalThis.JSZip;
  const entries = { "first.png": "ok", "first.clean.png": "ok", "second.png": "ok" };
  const decode = async () => ({ width: 30, height: 50 });
  try {
    globalThis.JSZip = {
      loadAsync: async () => archive(entries, null, null, [{ keepOriginal: true }, {}]),
    };
    const restored = await importProject({}, decode);
    assert.deepEqual(restored.pages.map((page) => page.keepOriginal), [true, false]);
    globalThis.JSZip = {
      loadAsync: async () => archive(entries, null, null, [{ keepOriginal: "yes" }]),
    };
    await assert.rejects(importProject({}, decode), /Trang 1 không hợp lệ/);
  } finally {
    globalThis.JSZip = prior;
  }
});

test("archives retain only known manual style locks and valid style provenance", async () => {
  const prior = globalThis.JSZip;
  const entries = { "first.png": "ok", "first.clean.png": "ok", "second.png": "ok" };
  const decode = async () => ({ width: 30, height: 50 });
  try {
    globalThis.JSZip = {
      loadAsync: async () => archive(entries, {
        id: "r", x: 0, y: 0, w: 20, h: 20,
        style: {
          manualStyleKeys: ["italic", "bogus", "color", "italic"],
          styleMatchSource: "Chapter 1",
        },
      }),
    };
    const restored = await importProject({}, decode);
    const style = restored.pages[0].regions[0].style;
    assert.deepEqual(style.manualStyleKeys, ["color", "italic"]);
    assert.equal(style.styleMatchSource, "Chapter 1");

    globalThis.JSZip = {
      loadAsync: async () => archive(entries, {
        id: "r", x: 0, y: 0, w: 20, h: 20,
        style: { manualStyleKeys: "color", styleMatchSource: 42 },
      }),
    };
    const rejected = (await importProject({}, decode)).pages[0].regions[0].style;
    assert.equal(Object.hasOwn(rejected, "manualStyleKeys"), false);
    assert.equal(Object.hasOwn(rejected, "styleMatchSource"), false);
  } finally {
    globalThis.JSZip = prior;
  }
});

test("archives preserve explicit manual and detected ownership for project typography", async () => {
  const prior = globalThis.JSZip;
  const entries = { "first.png": "ok", "first.clean.png": "ok", "second.png": "ok" };
  const decode = async () => ({ width: 30, height: 50 });
  try {
    globalThis.JSZip = {
      loadAsync: async () => archive(entries, {
        id: "r", x: 0, y: 0, w: 20, h: 20, custom: true,
        style: {
          manualStyleKeys: ["family", "color", "bogus", "color"],
          detectedStyleKeys: ["weight", "color", "italic", "bogus"],
          typographyPolicyVersion: 2,
        },
      }, { style: { color: "#123456" } }),
    };
    const restored = await importProject({}, decode);
    const style = restored.pages[0].regions[0].style;
    assert.deepEqual(style.manualStyleKeys, ["color", "family"]);
    assert.deepEqual(style.detectedStyleKeys, ["italic", "weight"]);
    assert.equal(style.typographyPolicyVersion, 2);
    assert.equal(restored.pages[0].regions[0].custom, true);
  } finally {
    globalThis.JSZip = prior;
  }
});
