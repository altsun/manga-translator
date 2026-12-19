import assert from "node:assert/strict";
import test from "node:test";
import {
  geminiBatches,
  geminiTargets,
  geminiVisualKeys,
  mergeGeminiResults,
  normalizeGeminiKeyedMap,
  parseGeminiEntry,
  geminiNumericOnly,
  translateGeminiTargets,
} from "../src/gemini-batch.js";

const target = (id, extra = {}) => ({ id, source: "", text: "", style: {}, ...extra });

test("Gemini target selection excludes kept, translated and duplicate regions", () => {
  const regions = [
    target("a"),
    target("a"),
    target("b", { text: "đã dịch" }),
    target("c", { style: { keep: true } }),
    target("d"),
  ];
  assert.deepEqual(geminiTargets(regions).map((region) => region.id), ["a", "d"]);
});

test("Gemini keys stay local to their numbered batch", () => {
  const targets = [target("a"), target("b"), target("c")];
  const merged = mergeGeminiResults(targets, {
    "1": { src: "Alpha", vi: " An " },
    "2": { src: "ignored", vi: "   " },
    "4": "must not wrap around",
  });
  assert.deepEqual(merged.updates.map((update) => [
    update.target.id, update.source, update.text,
  ]), [["a", "Alpha", "An"]]);
  assert.deepEqual(merged.missing.map((region) => region.id), ["b", "c"]);
  assert.equal(parseGeminiEntry(null), null);
  assert.deepEqual(parseGeminiEntry(" Xin chào "), { source: "", text: "Xin chào" });
});

test("numeric-only Gemini output preserves source pixels instead of painting a stray number", () => {
  assert.equal(geminiNumericOnly("008"), true);
  assert.equal(geminiNumericOnly(" ００８! "), true);
  assert.equal(geminiNumericOnly("8 tuổi"), false);
  assert.equal(geminiNumericOnly("..."), false);
  assert.deepEqual(parseGeminiEntry({ src: "008", vi: "008" }), {
    source: "008",
    text: "",
    preserveOriginal: true,
  });
  assert.deepEqual(parseGeminiEntry("008"), {
    source: "",
    text: "",
    preserveOriginal: true,
  });
  assert.deepEqual(parseGeminiEntry({ src: "", vi: "", skip: true }), {
    source: "",
    text: "",
    preserveOriginal: true,
  });
  const sfx = target("sfx");
  const merged = mergeGeminiResults([sfx], { 1: { src: "008", vi: "008" } });
  assert.equal(merged.updates[0].target, sfx);
  assert.equal(merged.updates[0].preserveOriginal, true);
  assert.deepEqual(merged.missing, []);
});

test("batch planning preserves order and bounds each request", () => {
  const targets = Array.from({ length: 52 }, (_, index) => target(`r${index}`));
  const batches = geminiBatches(targets);
  assert.deepEqual(batches.map((batch) => batch.length), [12, 12, 12, 12, 4]);
  assert.deepEqual(batches.flat(), targets);
});

test("opaque crop keys never fall back to ordinal or visible-number keys", () => {
  const keys = geminiVisualKeys(3);
  assert.deepEqual(keys, ["K1", "K2", "K3"]);
  const normalized = normalizeGeminiKeyedMap({
    K1: { vi: "một" },
    "2": { vi: "số hai không hợp lệ" },
    K3: { vi: "ba" },
    K4: { vi: "ngoài lô" },
  }, keys);
  assert.deepEqual(normalized, {
    1: { vi: "một" },
    3: { vi: "ba" },
  });
  assert.deepEqual(normalizeGeminiKeyedMap(["K1"], keys), {});
  assert.deepEqual(normalizeGeminiKeyedMap({ K1: "x" }, []), {});
});

test("Gemini entries keep a trailing table page number omitted by the translation", () => {
  assert.deepEqual(parseGeminiEntry({
    src: "Chapter 7 [Miyakanojou-san Has a Poor Sense of Personal Space] 69",
    vi: "Chương 7 [Miyakanojou-san không biết giữ khoảng cách]",
  }), {
    source: "Chapter 7 [Miyakanojou-san Has a Poor Sense of Personal Space] 69",
    text: "Chương 7 [Miyakanojou-san không biết giữ khoảng cách] 69",
  });
  assert.deepEqual(parseGeminiEntry({
    src: "Chapter 8 [Miyakanojou-san Wants to Fondle] 77",
    vi: "Chương 8 [Miyakanojou-san muốn sờ soạng] 77",
  }), {
    source: "Chapter 8 [Miyakanojou-san Wants to Fondle] 77",
    text: "Chương 8 [Miyakanojou-san muốn sờ soạng] 77",
  });
});

test("Gemini entries preserve structured speaker and pronoun metadata without changing legacy entries", () => {
  assert.deepEqual(parseGeminiEntry({
    src: "行く？",
    vi: "Đi không?",
    speaker: "hung",
    listener: "lan",
    self: "tớ",
    address: "cậu",
  }), {
    source: "行く？",
    text: "Đi không?",
    meta: { speaker: "hung", listener: "lan", self: "tớ", address: "cậu" },
  });
  const legacy = parseGeminiEntry({ src: "Hello", vi: "Xin chào" });
  assert.deepEqual(legacy, { source: "Hello", text: "Xin chào" });
  const targets = [target("a")];
  const merged = mergeGeminiResults(targets, {
    "1": { src: "行く？", vi: "Đi không?", speakerId: "hung", listenerId: "lan" },
  });
  assert.deepEqual(merged.updates[0].meta, { speaker: "hung", listener: "lan" });
});

test("standalone Gemini hearts preserve variants and placement without duplicating", () => {
  assert.deepEqual(parseGeminiEntry({ src: "Cute!\n♡\n♥", vi: "Dễ thương! ❤\n♡" }), {
    source: "Cute!\n♡\n♥", text: "Dễ thương!\n♡\n♥",
  });
  assert.deepEqual(parseGeminiEntry({ src: "Chapter 4 42\n♡", vi: "Chương 4" }), {
    source: "Chapter 4 42\n♡", text: "Chương 4 42\n♡",
  });
  assert.equal(parseGeminiEntry({ src: "Maybe?", vi: "♡" }), null);
  assert.deepEqual(parseGeminiEntry({ src: "I ♥ it", vi: "Tớ ♥ nó" }), {
    source: "I ♥ it", text: "Tớ ♥ nó",
  });
});

test("missing Gemini entries are retried alone until the page is complete", async () => {
  const regions = [target("a"), target("b"), target("c")];
  const calls = [];
  const applied = [];
  const outcome = await translateGeminiTargets({
    targets: regions,
    batchSize: 2,
    maxPasses: 4,
    runBatch: async (batch, meta) => {
      calls.push({ ids: batch.map((region) => region.id), ...meta });
      if (calls.length === 1) return { map: { "1": { src: "A", vi: "Bản A" } } };
      if (calls.length === 2) return { map: { "1": { src: "C", vi: "Bản C" } } };
      return { map: { "1": { src: "B", vi: "Bản B" } } };
    },
    applyUpdates: (updates) => {
      for (const update of updates) {
        update.target.text = update.text;
        applied.push(update.target.id);
      }
    },
  });
  assert.deepEqual(calls.map((call) => call.ids), [["a", "b"], ["c"], ["b"]]);
  assert.deepEqual(applied, ["a", "c", "b"]);
  assert.equal(outcome.translated, 3);
  assert.equal(outcome.calls, 3);
  assert.equal(outcome.passes, 2);
  assert.deepEqual(outcome.remaining, []);
});

test("no-progress responses stop retrying and remain explicitly incomplete", async () => {
  let calls = 0;
  const outcome = await translateGeminiTargets({
    targets: [target("a"), target("b")],
    maxPasses: 4,
    runBatch: async () => {
      calls++;
      return { map: { "1": { vi: "   " } } };
    },
    applyUpdates: () => {
      throw new Error("blank translations must not be applied");
    },
  });
  assert.equal(calls, 1);
  assert.equal(outcome.passes, 1);
  assert.equal(outcome.translated, 0);
  assert.deepEqual(outcome.remaining.map((region) => region.id), ["a", "b"]);
});

test("a later request failure keeps translations already applied by earlier batches", async () => {
  const applied = [];
  let calls = 0;
  await assert.rejects(() => translateGeminiTargets({
    targets: [target("a"), target("b"), target("c")],
    batchSize: 1,
    runBatch: async (batch) => {
      calls++;
      if (calls === 2) throw new Error("network");
      return { map: { "1": { src: batch[0].id, vi: `Bản ${batch[0].id}` } } };
    },
    applyUpdates: (updates) => {
      for (const update of updates) {
        update.target.text = update.text;
        applied.push(update.target.id);
      }
    },
  }), /network/);
  assert.deepEqual(applied, ["a"]);
});
