import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { sameGeminiHeartMarks } from "../src/gemini-hearts.js";
import { uiText, uiTemplate, uiTextIn, uiTextCanonical, uiTemplateCanonical } from "../src/ui-locale.js";

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const extract = (start, end) => main.slice(main.indexOf(start), main.indexOf(end, main.indexOf(start)));
const imageSource = extract("function cachedImage(", "async function workingImage");
const thumbsSource = extract("let thumbQueue", "const STATUS_LABEL");
const tmSource = extract("const normSeg", "function translationMemoryMatches(");
const tick = () => new Promise((resolve) => setImmediate(resolve));

function fixture(source = imageSource + thumbsSource) {
  const pending = new Map();
  const loaded = [];
  const revoked = [];
  const cacheURL = new Map();
  const paints = [];
  let saved = 0;
  const ctx = {
    state: null,
    URL: {
      createObjectURL(blob) {
        const url = `fixture:${cacheURL.size}`;
        cacheURL.set(url, blob);
        return url;
      },
      revokeObjectURL: (url) => { revoked.push(url); },
    },
    loadImage: (url) => new Promise((resolve, reject) => {
      const blob = cacheURL.get(url);
      loaded.push(blob);
      pending.set(blob, { resolve: () => resolve({ blob }), reject });
    }),
    makeThumb: (img) => { paints.push(img.blob); return img.blob; },
    persistOnly: () => { saved++; },
  };
  runInNewContext(source, ctx);
  return { ctx, loaded, pending, paints, revoked, saves: () => saved };
}

const permutations = (items) => !items.length ? [[]] :
  items.flatMap((x, i) => permutations(items.filter((_, j) => i !== j)).map((tail) => [x, ...tail]));

async function replacementSchedule(order, changeBlob, source) {
  const { ctx, loaded, pending, paints, saves } = fixture(source);
  const old = [0, 1, 2, 3].map((id) => ({ id, imageBlob: { name: `old-${id}` } }));
  const newPage = { id: 3, imageBlob: changeBlob ? { name: "replacement" } : old[3].imageBlob };
  ctx.state = { pages: old };
  for (const page of old) ctx.queueThumb(page, { isConnected: false });
  assert.equal(loaded.length, 3);
  ctx.state = { pages: [newPage] };
  for (const page of old) ctx.dropPageImage(page.id);
  ctx.queueThumb(newPage, { isConnected: true });
  for (const index of order) {
    pending.get(old[index].imageBlob).resolve();
    await tick();
  }
  if (changeBlob) assert.ok(!loaded.includes(old[3].imageBlob), "outgoing queue must not decode");
  assert.equal(loaded.length, 4);
  assert.equal(saves(), 0, "old completions must not autosave replacement metadata");
  assert.equal(paints.length, 0, "old completions must not paint thumbnails");
  const image = ctx.getPageImage(newPage);
  pending.get(newPage.imageBlob).resolve();
  assert.equal((await image).img.blob, newPage.imageBlob);
  await tick();
  assert.equal(newPage.thumb, newPage.imageBlob);
  assert.deepEqual(paints, [newPage.imageBlob]);
  assert.equal(saves(), 1);
}

test("12 replacement schedules exclude stale queued and completing thumbnails", async () => {
  for (const order of permutations([0, 1, 2])) for (const retainBlob of [false, true]) {
    await replacementSchedule(order, retainBlob);
  }
});

test("negative controls detect accepting stale queue entries or late thumbnail completions", async () => {
  const source = imageSource + thumbsSource;
  await assert.rejects(replacementSchedule([0, 1, 2], true,
    source.replace("if (!stillCurrent()) continue;", "")), /must not decode/);
  await assert.rejects(replacementSchedule([0, 1, 2], true,
    source.replace("if (!stillCurrent()) return;", "")), /must not autosave/);
});

test("original and clean cache hits require both the ID and blob; late rejection cannot evict replacement", async () => {
  for (const [get, key] of [["getPageImage", "imageBlob"], ["getCleanImage", "cleanBlob"]]) {
    for (const oldFails of [false, true]) for (const oldFinishesFirst of [false, true]) {
      const { ctx, pending, loaded, revoked } = fixture();
      const old = { id: "one", [key]: {} };
      const next = { id: old.id, [key]: {} };
      const a = ctx[get](old).catch(() => null);
      const b = ctx[get](next);
      const finishOld = () => oldFails
        ? pending.get(old[key]).reject(new Error("old fixture failed"))
        : pending.get(old[key]).resolve();
      if (oldFinishesFirst) { finishOld(); await tick(); }
      pending.get(next[key]).resolve();
      assert.equal((await b).img.blob, next[key]);
      if (!oldFinishesFirst) finishOld();
      await a;
      assert.equal(ctx[get](next), b);
      assert.deepEqual(loaded, [old[key], next[key]]);
      assert.deepEqual(revoked, ["fixture:0"]);
    }
  }
});

test("pending TM updates are applied once to their owning state, never a replacement", () => {
  for (const ordering of permutations(["timer", "checkpoint", "publish"])) {
    const old = { tm: [] }, replacement = { tm: [] };
    let timer;
    const ctx = { uiText, uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical, state: old, sameGeminiHeartMarks, schedulePersist() {}, debounce(fn) {
      timer = fn;
      const schedule = () => {};
      schedule.cancel = () => {};
      return schedule;
    } };
    runInNewContext(tmSource, ctx);
    ctx.tmRememberSoon("source", "translation");
    let checkpoint;
    for (const operation of ordering) {
      if (operation === "timer") timer();
      if (operation === "checkpoint") {
        ctx.settlePendingTm(old);
        checkpoint = old.tm.length;
      }
      if (operation === "publish") ctx.state = replacement;
    }
    assert.equal(replacement.tm.length, 0);
    const timerBeforePublish = ordering.indexOf("timer") < ordering.indexOf("publish");
    const checkpointBeforePublish = ordering.indexOf("checkpoint") < ordering.indexOf("publish");
    assert.equal(old.tm.length, Number(timerBeforePublish || checkpointBeforePublish));
    if (checkpointBeforePublish) assert.equal(checkpoint, 1);
  }
});

test("mismatched heart edits cannot enter TM across timer, checkpoint, or project replacement", () => {
  for (const ordering of permutations(["timer", "checkpoint", "publish"])) {
    const active = { tm: [] }, replacement = { tm: [] };
    let timer;
    const ctx = { uiText, uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical, state: active, sameGeminiHeartMarks, schedulePersist() {
      assert.fail("rejecting a memory entry must not schedule a memory save");
    }, debounce(fn) {
      timer = fn;
      return Object.assign(() => {}, { cancel() {} });
    } };
    runInNewContext(tmSource, ctx);
    ctx.tmRememberSoon("source", "translation ♡");
    for (const operation of ordering) {
      if (operation === "timer") timer();
      if (operation === "checkpoint") assert.equal(ctx.settlePendingTm(active), false);
      if (operation === "publish") ctx.state = replacement;
    }
    assert.equal(active.tm.length, 0);
    assert.equal(replacement.tm.length, 0);
  }
});
