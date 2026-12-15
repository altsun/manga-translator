import assert from "node:assert/strict";
import test from "node:test";
import {
  keepOriginalEnabled,
  normalizeKeepOriginal,
  pageAutomationEligible,
  pageMatchesFilter,
  pageRenderPolicy,
  pageStatus,
} from "../src/page-policy.js";

const region = (text = "Bản dịch") => ({ id: "r", text, style: {} });

test("only the literal true enables keep-original for legacy and imported pages", () => {
  for (const value of [undefined, null, false, "true", 1, {}, []]) {
    assert.equal(normalizeKeepOriginal(value), false);
    assert.equal(keepOriginalEnabled({ keepOriginal: value }), false);
  }
  assert.equal(normalizeKeepOriginal(true), true);
  assert.equal(keepOriginalEnabled({ keepOriginal: true }), true);
  assert.equal(keepOriginalEnabled(null), false);
});

test("a kept page renders and exports the original without regions even when a clean layer exists", () => {
  const regions = [region()];
  const page = { keepOriginal: true, cleanBlob: {}, regions };
  const policy = pageRenderPolicy(page);
  assert.deepEqual(policy, {
    keepOriginal: true,
    source: "original",
    regions: [],
    skipErase: false,
    showTranslation: false,
  });
  assert.deepEqual(page.regions, regions, "policy resolution never mutates page data");
});

test("normal pages keep the clean-layer and translated-region pipeline", () => {
  const regions = [region()];
  const clean = pageRenderPolicy({ keepOriginal: false, cleanBlob: {}, regions });
  assert.deepEqual(clean, {
    keepOriginal: false,
    source: "clean",
    regions,
    skipErase: true,
    showTranslation: true,
  });
  const original = pageRenderPolicy({ keepOriginal: false, cleanBlob: null, regions });
  assert.deepEqual(original, {
    keepOriginal: false,
    source: "original",
    regions,
    skipErase: false,
    showTranslation: true,
  });
});

test("automation excludes pending and kept pages while status exposes the kept state", () => {
  assert.equal(pageAutomationEligible({ keepOriginal: false, pending: true }), false);
  assert.equal(pageAutomationEligible({ keepOriginal: true, pending: false }), false);
  assert.equal(pageAutomationEligible({ keepOriginal: false, pending: false }), true);
  assert.equal(pageStatus({ keepOriginal: true, regions: [] }), "kept");
  assert.equal(pageStatus({ keepOriginal: false, regions: [] }), "empty");
  assert.equal(pageStatus({ keepOriginal: false, regions: [region("")] }), "none");
  assert.equal(pageStatus({ keepOriginal: false, regions: [region()] }), "done");
  assert.equal(pageStatus({
    keepOriginal: false,
    regions: [region(), region("")],
  }), "partial");
});

test("kept pages only match the keep-original filter and never the AI or translation filters", () => {
  const kept = { keepOriginal: true, cleanBlob: {}, regions: [region()] };
  for (const filter of [null, "", "empty", "none", "partial", "done", "kept", "ai"]) {
    assert.equal(pageMatchesFilter(kept, filter), filter === null || filter === "" || filter === "kept");
  }
  const normal = { keepOriginal: false, cleanBlob: {}, regions: [region()] };
  assert.equal(pageMatchesFilter(normal, "done"), true);
  assert.equal(pageMatchesFilter(normal, "ai"), true);
  assert.equal(pageMatchesFilter(normal, "kept"), false);
  assert.equal(pageMatchesFilter({ ...normal, pending: true }, null), false);
});
