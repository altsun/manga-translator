import assert from "node:assert/strict";
import test from "node:test";
import { buildGeminiParts, buildGeminiPrompt, geminiTranslatePage } from "../src/gemini.js";

test("cropped Gemini requests pair every opaque key directly with its own image part", () => {
  const keys = ["K1", "K2", "K3"];
  const images = keys.map((key, index) => ({
    key,
    dataUrl: `data:image/png;base64,AA${index}BB`,
  }));
  const prompt = buildGeminiPrompt({
    count: 3,
    targetLang: "Vietnamese",
    cropped: true,
    keys,
  });
  assert.match(prompt, /exactly 3 separate cropped images/);
  assert.match(prompt, /"K1", "K2", "K3"/);
  assert.match(prompt, /purple header/);
  assert.match(prompt, /Preserve every standalone number printed below the purple header in its own crop/);
  assert.match(prompt, /never copy or guess a number from the full-page context, a page margin, or another crop/);
  assert.match(prompt, /full-page context must never supply text or a number for any result/);
  assert.doesNotMatch(prompt, /Red numbered boxes/);
  const parts = buildGeminiParts({ prompt, images });
  assert.equal(parts.length, 7);
  assert.deepEqual(parts[0], { text: prompt });
  for (let index = 0; index < keys.length; index++) {
    assert.match(parts[1 + index * 2].text, new RegExp(`^REGION KEY ${keys[index]}:`));
    assert.deepEqual(parts[2 + index * 2], {
      inline_data: { mime_type: "image/png", data: `AA${index}BB` },
    });
  }
});

test("legacy single-image Gemini requests remain compatible", () => {
  const prompt = buildGeminiPrompt({ count: 2, cropped: false });
  assert.match(prompt, /Red numbered boxes mark exactly 2 text regions/);
  const parts = buildGeminiParts({
    prompt,
    imageDataUrl: "data:image/jpeg;base64,legacy",
  });
  assert.deepEqual(parts, [
    { text: prompt },
    { inline_data: { mime_type: "image/jpeg", data: "legacy" } },
  ]);
});

test("profile-aware Gemini prompts distinguish locked and preferred guidance and request metadata", () => {
  const prompt = buildGeminiPrompt({
    count: 1,
    cropped: true,
    keys: ["K1"],
    glossary: [
      { src: "先輩", dst: "tiền bối", enforcement: "locked" },
      { src: "学校", dst: "trường", enforcement: "soft" },
    ],
    assignments: [{ speakerId: "hung", listenerId: "lan", confirmed: true }],
    profileInstructions: "PROFILE RULES",
    includeProfileMetadata: true,
  });
  assert.match(prompt, /LOCKED glossary/);
  assert.match(prompt, /PREFERRED glossary/);
  assert.match(prompt, /K1: speaker=hung, listener=lan, confirmed=yes/);
  assert.match(prompt, /PROFILE RULES/);
  assert.match(prompt, /"speaker":"","listener":"","self":"","address":""/);
  const legacy = buildGeminiPrompt({ count: 1, cropped: true, keys: ["K1"] });
  assert.doesNotMatch(legacy, /"speaker"/);
  const parts = buildGeminiParts({
    prompt,
    images: [{ key: "K1", dataUrl: "data:image/png;base64,CROP" }],
    pageContextDataUrl: "data:image/jpeg;base64,PAGE",
  });
  assert.equal(parts.length, 5);
  assert.match(parts[1].text, /^FULL PAGE CONTEXT:/);
  assert.equal(parts[2].inline_data.data, "PAGE");
  assert.match(parts[3].text, /^REGION KEY K1:/);
});

test("Gemini request body carries every crop inline and preserves opaque response keys", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody = null;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"K1":{"src":"One","vi":"Một"},"K2":{"src":"Two","vi":"Hai"}}' }] } }],
        usageMetadata: { promptTokenCount: 10 },
      }),
    };
  };
  try {
    const result = await geminiTranslatePage({
      apiKey: "test",
      model: "gemini-test",
      images: [
        { key: "K1", dataUrl: "data:image/png;base64,AAA" },
        { key: "K2", dataUrl: "data:image/png;base64,BBB" },
      ],
      keys: ["K1", "K2"],
      count: 2,
      targetLang: "Vietnamese",
    });
    assert.equal(requestBody.contents[0].parts.length, 5);
    assert.equal(requestBody.contents[0].parts[2].inline_data.data, "AAA");
    assert.equal(requestBody.contents[0].parts[4].inline_data.data, "BBB");
    assert.deepEqual(result.map, {
      K1: { src: "One", vi: "Một" },
      K2: { src: "Two", vi: "Hai" },
    });
    assert.deepEqual(result.usage, { promptTokenCount: 10 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
