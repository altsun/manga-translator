import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as automation from "../src/automation.js";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from "../src/ui-locale.js";
import * as ocrEvidence from "../src/ocr-evidence.js";
import { recognize, disposeWorkers } from "../src/ocr.js";
import { center, containsPoint } from "../src/util.js";
import {
  geminiTargets,
  geminiVisualKeys,
  normalizeGeminiKeyedMap,
  translateGeminiTargets,
} from "../src/gemini-batch.js";
import { preserveTrailingNumber } from "../src/translation-text.js";
import { sameGeminiHeartMarks } from "../src/gemini-hearts.js";
import { keepOriginalEnabled } from "../src/page-policy.js";
import {
  buildProfilePromptGuidance,
  normalizeProfileMetadata,
  normalizeTranslationProfile,
  resolveAddressRule,
  validateRegionTranslation,
} from "../src/translation-profile.js";

// Exercise the real click/queue handlers, OCR and both translators offline.
// Replace the model, image, storage and DOM boundaries, not the orchestration.
const code = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
function section(start, end) {
  const i = code.indexOf(start);
  const j = code.indexOf(end, i);
  assert.ok(i >= 0 && j > i, start);
  return code.slice(i, j);
}
const handlers = section("async function runDetect(", "// Vẽ ảnh trang") +
  section("async function runGeminiTranslate(", "/* ---------------- Xoá chữ bằng");
let nextRegion = 0;
const region = (source = "", text = "", keep = false) => ({ id: String(++nextRegion), source, text, style: { keep } });
const noop = () => {};
function fixture(pages, overrides = {}) {
  const events = [];
  const state = { pages, settings: { transProvider: "offline" }, display: {}, tm: [] };
  const els = {
    threshold: {}, ocrLang: {}, transDir: { value: "en-vi" }, geminiKey: { value: "synthetic" },
    geminiModel: { options: [] }, btnAuto: {}, btnAutoAll: {},
    queueInfo: { classList: { add: noop, remove: noop } }, queueText: {},
  };
  const projectOpen = { active: false };
  const env = {
    ...automation, ...ocrEvidence, uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical, center, containsPoint, state, els, projectOpen, geminiTargets, geminiVisualKeys,
    normalizeGeminiKeyedMap, translateGeminiTargets, preserveTrailingNumber, sameGeminiHeartMarks,
    buildProfilePromptGuidance, normalizeProfileMetadata, normalizeTranslationProfile,
    resolveAddressRule, validateRegionTranslation,
    buildGeminiPageContextImage: async () => "data:image/jpeg;base64,PAGE",
    activeChapter: (project) => project.chapters?.find((item) => item.id === project.activeChapterId) || null,
    chapterNumberForPage: () => 1,
    buildGeminiCropImages: async (_page, targets) => targets.map(() => "data:image/png;base64,AA"),
    splitImageTextDetectionRows: (_img, dets) => dets, keepOriginalEnabled, activePage: () => pages[0],
    busy: false, bgMode: false, console: { error: noop }, debounce: () => noop,
    geminiCooldownUntil: 0, DIRECTIONS: {}, setTimeout: noop, setBusy: noop,
    setStatus: (...args) => events.push(args), syncPageKeepUI: noop, refreshIcons: noop,
    renderOverlay: noop, renderRegionsList: noop, renderFields: noop, renderPages: noop,
    opUI: noop, schedulePersist: noop, nextFrame: noop, updatePageBadge: noop, updatePageInfo: noop,
    getPageImage: async () => ({ img: {} }), addGeminiUsage: noop, selectedId: null,
    runInpaint: noop, buildRegions: (boxes) => boxes, applyGlobalToRegion: noop,
    autoFontEnabled: () => false,
    applyAutoFontMatches: async () => ({ matches: [], eligible: 0, changed: 0 }),
    applyFontMatches: () => 0,
    findFontMatchesInImage: async () => ({ matches: [], eligible: 0 }),
    ...overrides,
  };
  const api = new Function(...Object.keys(env), handlers +
    "\nreturn { autoProcessPage, runOcr, runAuto, queueAutoAll, running: () => queueRunning };")(...Object.values(env));
  return { ...api, events, els, state, projectOpen };
}

test("offline retries only missing work, never erases on blank or rejected output", async () => {
  const page = { regions: [region(), region("edited"), region("", "manual"), region("", "", true)] };
  const calls = [];
  const results = [new Error("provider failed"), ["đã dịch", "  "], ["dịch lại"]];
  const app = fixture([page], {
    ocrCanvas: async () => { calls.push("ocr"); return "read"; },
    translateBatch: async (texts) => {
      calls.push(texts);
      const next = results.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    runInpaint: async (p, options) => {
      calls.push(options);
      p.cleanBlob = {};
      return { skipped: 0 };
    },
  });
  await app.runAuto();
  assert.match(app.events.at(-1)[0], /Dịch chưa xong/);
  assert.deepEqual(app.events.at(-1).slice(1), [false, false]);
  assert.deepEqual(await app.autoProcessPage(page), { stage: "translate", status: "partial", missing: 1 });
  assert.deepEqual(calls, ["ocr", ["read", "edited"], ["read", "edited"]]);
  await app.runAuto();
  assert.deepEqual(app.events.at(-1).slice(1), [false, true]);
  assert.deepEqual(calls.slice(3).map((call) => Array.isArray(call) ? call : call.automatic), [["edited"], true]);
  assert.equal(page.regions[2].text, "manual");
  assert.equal(page.regions[3].source, "");
  assert.equal((await app.autoProcessPage(page)).status, "preserved");
  assert.equal(calls.length, 5);
});

test("offline translation keeps a trailing table page number omitted by the model", async () => {
  const page = {
    regions: [region("Chapter 7 [Miyakanojou-san Has a Poor Sense of Personal Space] 69")],
  };
  const app = fixture([page], {
    translateBatch: async () => ["Chương 7 [Miyakanojou-san không biết giữ khoảng cách]"],
    runInpaint: async (target) => {
      target.cleanBlob = {};
      return { skipped: 0, processed: 1 };
    },
  });
  assert.deepEqual(await app.autoProcessPage(page), { status: "done" });
  assert.equal(
    page.regions[0].text,
    "Chương 7 [Miyakanojou-san không biết giữ khoảng cách] 69",
  );
});

test("failed detection, no regions, and per-region OCR errors are distinct from cleanup", async () => {
  const page = { regions: [] };
  let count = 0;
  const app = fixture([page], {
    detect: async () => {
      if (++count === 1) throw new Error("detect");
      return count === 2 ? [] : [region(), region()];
    },
    ocrCanvas: async () => {
      if (++count === 5) throw new Error("ocr");
      return "valid";
    },
  });
  assert.deepEqual(await app.autoProcessPage(page), { stage: "detect", status: "failed" });
  assert.deepEqual(await app.autoProcessPage(page), { stage: "detect", status: "empty" });
  assert.deepEqual(await app.autoProcessPage(page), { stage: "ocr", status: "failed", missing: 1 });
  assert.equal(page.regions[0].source, "valid");
});

test("whole-page OCR only assigns missing sources, including on an empty response", async () => {
  const page = { regions: [region(), region("manual"), region("", "saved"), region("", "", true)] };
  const app = fixture([page], {
    recognize: async () => ({ words: [{ text: "read" }] }),
    center: () => ({ x: 0, y: 0 }), containsPoint: (r) => r !== page.regions[0],
  });
  app.state.settings.ocrMode = "page";
  assert.deepEqual(await app.autoProcessPage(page), { stage: "ocr", status: "partial", missing: 1 });
  assert.deepEqual(page.regions.map((r) => r.source), ["", "manual", "", ""]);
});

test("automatic OCR matches staged copies and publishes source plus font atomically", async () => {
  const target = region();
  const page = { regions: [target] };
  const seen = [];
  const app = fixture([page], {
    autoFontEnabled: () => true,
    ocrCanvas: async () => "Seal",
    findFontMatchesInImage: async (_img, copies) => {
      seen.push({ stagedSource: copies[0].source, sameObject: copies[0] === target });
      return {
        eligible: 1,
        matches: [{
          region: copies[0],
          text: "Seal",
          pick: { accepted: true, family: "'Pangolin', sans-serif", weight: "400" },
        }],
      };
    },
    applyFontMatches: (matches) => {
      seen.push({ sameOriginal: matches[0].region === target, publishedSource: target.source });
      return 1;
    },
    translateBatch: async () => ["Hải cẩu"],
    runInpaint: async (target) => {
      target.cleanBlob = {};
      return { skipped: 0, processed: 1 };
    },
  });
  assert.deepEqual(await app.autoProcessPage(page), { status: "done" });
  assert.equal(target.source, "Seal");
  assert.equal(target.text, "Hải cẩu");
  assert.deepEqual(seen, [
    { stagedSource: "Seal", sameObject: false },
    { sameOriginal: true, publishedSource: "Seal" },
  ]);
});

test("Gemini retries only absent entries; cleanup retry does not request an API key", async () => {
  const page = { regions: [region(), region()] };
  const counts = [];
  const app = fixture([page], {
    buildGeminiCropImages: async (_, targets) => {
      counts.push(targets.length);
      return targets.map(() => "data:image/png;base64,AA");
    },
    callGeminiWithRetry: async () => ({ map: counts.length === 2 ? {} : { K1: "ok" } }),
    runInpaint: async () => ({ failed: true }),
  });
  app.state.settings.transProvider = "gemini";
  app.els.geminiKey.value = "";
  assert.equal((await app.autoProcessPage(page)).status, "key");
  app.els.geminiKey.value = "synthetic";
  assert.deepEqual(await app.autoProcessPage(page), { stage: "translate", status: "partial", missing: 1 });
  assert.deepEqual(await app.autoProcessPage(page), { stage: "cleanup", status: "failed" });
  app.els.geminiKey.value = "";
  assert.deepEqual(await app.autoProcessPage(page), { stage: "cleanup", status: "failed" });
  assert.deepEqual(counts, [2, 1, 1]);
});

test("a newly recognized heart never poisons a neighbor's plain OCR memory key", async () => {
  const page = { regions: [region("Cute!"), region("Cute!"), region("Hi.")] };
  let crops = 0;
  const app = fixture([page], {
    buildGeminiCropImages: async (_page, targets) => {
      crops = targets.length;
      return targets.map(() => "data:image/png;base64,AA");
    },
    callGeminiWithRetry: async () => ({ map: {
      K1: { src: "Cute!\n♡", vi: "Dễ thương!" },
      K2: { src: "Cute!", vi: "Dễ thương!" },
    } }),
    runInpaint: async target => {
      target.cleanBlob = {};
      return { skipped: 0, processed: 3 };
    },
  });
  app.state.settings.transProvider = "gemini";
  app.state.tm = [{ src: "Cute!", dst: "Sai ♡" }, { src: "Hi.", dst: "Chào." }];
  assert.deepEqual(await app.autoProcessPage(page), { status: "done" });
  assert.equal(crops, 2);
  assert.deepEqual(page.regions.map(item => item.text), ["Dễ thương!\n♡", "Dễ thương!", "Chào."]);
  assert.equal(page.regions[0].source, "Cute!", "do not rewrite the existing transcript");
  assert.deepEqual(app.state.tm.map(e => [e.src, e.dst]), [
    ["Cute!", "Dễ thương!"], ["Hi.", "Chào."], ["Cute!\n♡", "Dễ thương!\n♡"],
  ]);
});

test("Gemini numeric-only hallucination keeps the original SFX instead of painting 008", async () => {
  const dialogue = region();
  const sfx = region();
  const page = { regions: [dialogue, sfx] };
  let cleanupStates = null;
  const app = fixture([page], {
    callGeminiWithRetry: async () => ({
      map: {
        K1: { src: "WHAT!", vi: "CÁI GÌ!" },
        K2: { src: "008", vi: "008" },
      },
    }),
    runInpaint: async (target) => {
      cleanupStates = target.regions.map((item) => item.style.keep ? "kept" : "translated");
      target.cleanBlob = {};
      return { skipped: 0, processed: 1 };
    },
  });
  app.state.settings.transProvider = "gemini";
  assert.deepEqual(await app.autoProcessPage(page), { status: "done" });
  assert.equal(dialogue.text, "CÁI GÌ!");
  assert.equal(sfx.text, "");
  assert.equal(sfx.source, "");
  assert.equal(sfx.style.keep, true);
  assert.deepEqual(cleanupStates, ["translated", "kept"]);
  assert.deepEqual(app.state.tm, [{ src: "WHAT!", dst: "CÁI GÌ!" }]);
});

test("chapter reports partial stages and retries failed cleanup without replaying other pages", async () => {
  const pages = ["first", "second", "third", "last"].map((id) => ({ id, regions: [region(id)] }));
  pages[3].keepOriginal = true;
  const calls = [];
  let first = true;
  const app = fixture(pages, {
    translateBatch: async ([text]) => {
      calls.push(text);
      return first && text === "second" ? [] : ["yes"];
    },
    runInpaint: async (p) => {
      calls.push("erase " + p.id);
      if (p.id === "third" && first) return { failed: true };
      p.cleanBlob = {};
      return { skipped: 0 };
    },
  });
  async function runChapter() {
    app.queueAutoAll();
    for (let i = 0; i < 100 && app.running(); i++) await Promise.resolve();
    assert.equal(app.running(), false);
    return app.events.at(-1);
  }
  const [summary, spinner, success] = await runChapter();
  assert.match(summary, /1\/3 trang.*Trang 2: Dịch.*Trang 3: Đã dịch, chưa xoá/);
  assert.equal(spinner || success, false);
  assert.deepEqual(calls, ["first", "erase first", "second", "third", "erase third"]);
  first = false;
  assert.deepEqual((await runChapter()).slice(1), [false, true]);
  assert.deepEqual(calls.slice(5), ["second", "erase second", "erase third"]);
});

test("pending or removed pages cannot advance to a provider or erase stage", async () => {
  const page = { pending: true, regions: [region()] };
  let calls = 0;
  const app = fixture([page], {
    ocrCanvas: async () => { app.state.pages = []; calls++; return "read"; },
    translateBatch: async () => { calls++; return ["output"]; },
    runInpaint: async () => { calls++; return { skipped: 0 }; },
  });
  assert.equal((await app.autoProcessPage(page)).status, "interrupted");
  assert.equal(calls, 0);
  page.pending = false;
  assert.equal((await app.autoProcessPage(page)).status, "interrupted");
  assert.equal(calls, 1);
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

for (const interruption of ["direction change", "project handoff"]) {
  test(interruption + " rejects in-flight provider and TM results", async () => {
    const page = { regions: [region("seen"), region("tm entry")] };
    const started = deferred();
    const result = deferred();
    let persisted = 0;
    const app = fixture([page], {
      translateBatch: async (texts) => {
        started.resolve(texts);
        return result.promise;
      },
      schedulePersist: () => persisted++,
      runInpaint: () => assert.fail("erased with stale translation"),
    });
    app.state.tm = [{ src: "tm entry", dst: "tm result" }];
    const pass = app.autoProcessPage(page);
    assert.deepEqual(await started.promise, ["seen"]);
    if (interruption === "direction change") app.els.transDir.value = "vi-en";
    else app.projectOpen.active = true;
    result.resolve(["stale"]);
    assert.equal((await pass).status, "interrupted");
    assert.deepEqual(page.regions.map((r) => r.text), ["", ""]);
    assert.deepEqual(app.state.tm, [{ src: "tm entry", dst: "tm result" }]);
    assert.equal(persisted, 0);
  });
}

test("geometry edit during OCR rejects all in-flight readings", async () => {
  const page = { regions: [region(), region()] };
  const started = deferred();
  const result = deferred();
  let calls = 0;
  const app = fixture([page], {
    ocrCanvas: async () => {
      if (++calls === 1) return "first";
      started.resolve();
      return result.promise;
    },
    schedulePersist: () => assert.fail("persisted stale OCR"),
  });
  const pass = app.autoProcessPage(page);
  await started.promise;
  page.regions[1].x = 10;
  result.resolve("stale");
  assert.equal((await pass).status, "interrupted");
  assert.deepEqual(page.regions.map((r) => r.source), ["", ""]);
});

test("a detection result cannot replace a region added during inference", async () => {
  const page = { regions: [] };
  const started = deferred();
  const result = deferred();
  const app = fixture([page], {
    detect: async () => {
      started.resolve();
      return result.promise;
    },
    schedulePersist: () => assert.fail("persisted stale detections"),
  });
  const pass = app.autoProcessPage(page);
  await started.promise;
  const edit = region("manual");
  page.regions.push(edit);
  result.resolve([region("stale")]);
  assert.equal((await pass).status, "interrupted");
  assert.deepEqual(page.regions, [edit]);
});

test("a stale Gemini response cannot change text or translation memory", async () => {
  const page = { regions: [region("source")] };
  const started = deferred();
  const result = deferred();
  const app = fixture([page], {
    buildGeminiCropImages: async () => ["data:image/png;base64,AA"],
    callGeminiWithRetry: async () => {
      started.resolve();
      return result.promise;
    },
    schedulePersist: () => assert.fail("persisted stale Gemini response"),
  });
  app.state.settings.transProvider = "gemini";
  const pass = app.autoProcessPage(page);
  await started.promise;
  app.state.settings.transProvider = "offline";
  result.resolve({ map: { K1: "stale" } });
  assert.equal((await pass).status, "interrupted");
  assert.equal(page.regions[0].text, "");
  assert.deepEqual(app.state.tm, []);
});
test("Gemini atomic auto publication drops an accepted chunk if the next chunk goes stale", async () => {
  const page = { regions: Array.from({ length: 25 }, () => region("source")) };
  const started = deferred();
  const second = deferred();
  const sizes = [];
  const app = fixture([page], {
    buildGeminiCropImages: async (_page, targets) => {
      sizes.push(targets.length);
      return targets.map(() => "data:image/png;base64,AA");
    },
    callGeminiWithRetry: async (opts) => {
      if (sizes.length === 1) return { map: Object.fromEntries(
        opts.keys.map((key) => [key, "valid before change"]),
      ) };
      started.resolve();
      return second.promise;
    },
    schedulePersist: () => assert.fail("persisted a stale chunk"),
    runInpaint: () => assert.fail("erased with a stale chunk"),
  });
  app.state.settings.transProvider = "gemini";
  const pass = app.autoProcessPage(page);
  await started.promise;
  assert.deepEqual(page.regions.map(r => r.text), Array(25).fill(""));
  app.els.transDir.value = "vi-en";
  second.resolve({ map: { K1: "stale" } });
  assert.equal((await pass).status, "interrupted");
  assert.deepEqual(sizes, [12, 12]);
  assert.deepEqual(page.regions.map(r => r.text), Array(25).fill(""));
  assert.deepEqual(app.state.tm, []);
});

test("a current Gemini transport failure preserves successful chunks without erasure", async () => {
  const page = { regions: Array.from({ length: 25 }, () => region("source")) };
  let calls = 0;
  const app = fixture([page], {
    buildGeminiCropImages: async (_page, targets) => targets.map(() => "data:image/png;base64,AA"),
    callGeminiWithRetry: async (opts) => {
      if (++calls === 2) throw new Error("synthetic provider failure");
      return { map: Object.fromEntries(opts.keys.map((key) => [key, "accepted"])) };
    },
    runInpaint: () => assert.fail("erased with an unfinished batch"),
  });
  app.state.settings.transProvider = "gemini";
  assert.deepEqual(await app.autoProcessPage(page), { stage: "translate", status: "failed", missing: 13 });
  assert.equal(calls, 2);
  assert.deepEqual(page.regions.map(r => r.text), [...Array(12).fill("accepted"), ...Array(13).fill("")]);
});

test("real OCR orchestration publishes optional bound geometry, not a cleanup decision", async () => {
  const settings = { ocrLang: "eng", ocrMode: "region" };
  const make = () => ({ id:"ocr-page", width:100, height:100, imageBlob:new Blob(["synthetic"]),
    regions:[{ ...region("old","translation"), shape:"rect", x:20,y:20,w:20,h:20,rot:0 }] });
  const map = {kind:"region",x:12,y:12,w:36,h:36,cw:144,ch:144,padding:8,rotation:0};
  const result={text:"ABC",wordStatus:"valid",words:[{text:"ABC",conf:.9,x:40,y:40,w:12,h:12}],map,
    imageWidth:100,imageHeight:100};
  for (const fault of ["none","map","source-changed","image-changed","incomplete-tsv"]) {
    const page=make();
    const app=fixture([page],{
      getPageImage:async()=>({img:{width:100,height:100}}),
      ocrCanvas:async(_image,_crop,options)=>{
        assert.equal(options.returnGeometry,true);
        if(fault==="source-changed")page.regions[0].source="edited";
        if(fault==="image-changed")page.imageBlob=new Blob(["different"]);
        if(fault==="map")return {...result,map:{...map,cw:145}};
        if(fault==="incomplete-tsv")return {...result,wordStatus:"invalid",words:[]};
        return result;
      },
      runInpaint:()=>assert.fail("OCR must not authorize painting"),
    });
    Object.assign(app.state.settings,settings);app.els.ocrLang.value="eng";
    assert.equal(await app.runOcr(page),true);
    assert.equal(page.regions[0].source,"ABC");
    assert.equal(page.regions[0].text,"translation");
    assert.equal(!!ocrEvidence.currentOcrEvidence(page,page.regions[0],settings),fault==="none",fault);
  }
  for(const overlap of [false,true]) {
    const page=make();
    if(overlap)page.regions.push({...region(),shape:"rect",x:20,y:20,w:20,h:20,rot:0});
    const app=fixture([page],{
      getPageImage:async()=>({img:{width:100,height:100}}),
      recognize:async()=>({wordStatus:"valid",words:[{text:"ABC",conf:.9,x:22,y:22,w:3,h:3}]}),
      runInpaint:()=>assert.fail("OCR must not authorize painting"),
    });
    Object.assign(app.state.settings,{...settings,ocrMode:"page"});app.els.ocrLang.value="eng";
    assert.equal(await app.runOcr(page),true);
    assert.equal(page.regions[0].source,"ABC");
    assert.equal(!!ocrEvidence.currentOcrEvidence(page,page.regions[0],app.state.settings),!overlap);
    if(overlap)assert.equal(page.regions[1].ocrEvidence,undefined);
  }
});

test("actual recognition and page-mode OCR preserve legacy mixed-row text without geometry", async () => {
  const header="level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
  const first="5\t1\t1\t1\t1\t1\t22\t24\t3\t3\t90\tABC";
  const second="5\t1\t1\t1\t1\t2\t28\t24\t3\t3\t80\tDEF";
  const page={id:"mixed-ocr-page",width:100,height:100,imageBlob:new Blob(["synthetic"]),
    regions:[{...region("prior","translation"),shape:"rect",x:20,y:20,w:20,h:20,rot:0}]};
  const settings={ocrMode:"page",ocrLang:"eng"};
  // Stub only the worker boundary; actual recognize(), parser, assignment,
  // publication and evidence admission execute. No model/assets are loaded.
  let tsv=[header,first,second].join("\n"),workerCalls=0;
  const old=globalThis.Tesseract;
  globalThis.Tesseract={createWorker:async()=>({
    setParameters:async()=>{},terminate:async()=>{},
    recognize:async()=>{workerCalls++;return {data:{text:"ABC DEF",tsv}};},
  })};
  try{
    await disposeWorkers();
    const app=fixture([page],{
      getPageImage:async()=>({img:{width:100,height:100}}),
      recognize,
      runInpaint:()=>assert.fail("OCR does not authorize painting"),
    });
    Object.assign(app.state.settings,settings);app.els.ocrLang.value="eng";
    assert.equal(await app.runOcr(page),true);
    assert.equal(page.regions[0].source,"ABC DEF");
    assert.ok(ocrEvidence.currentOcrEvidence(page,page.regions[0],settings));
    tsv=[header,first,"malformed row",second.replace("DEF","GHI")].join("\n");
    assert.equal(await app.runOcr(page),true);
    // The previous parser skipped malformed rows and assigned both valid
    // words; the new strict geometry lane must instead withhold all boxes.
    assert.equal(page.regions[0].source,"ABC GHI");
    assert.equal(page.regions[0].text,"translation");
    assert.equal(page.regions[0].ocrEvidence,undefined);
    assert.equal(ocrEvidence.currentOcrEvidence(page,page.regions[0],settings),null);
    assert.equal(workerCalls,2);
  }finally{
    await disposeWorkers();
    if(old===undefined)delete globalThis.Tesseract;else globalThis.Tesseract=old;
  }
});
