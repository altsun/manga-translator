import {
  buildProfileAssistantPrompt,
  buildProfileMetadataInstructions,
  normalizeGlossaryEntries,
} from "./translation-profile.js";
import { regionBounds } from "./regions.js";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
export const GEMINI_CONTEXT_MASK_RATIO = 0.08;
export const GEMINI_CONTEXT_REGION_PAD = 8;

// The optional full-page image is context only. Mask every detected text
// region and all page margins so page numbers/footer labels cannot leak into
// another crop's translation. Coordinates are in the scaled context canvas.
export function geminiContextMaskRects(
  regions,
  width,
  height,
  scale = 1,
  { marginRatio = GEMINI_CONTEXT_MASK_RATIO, regionPad = GEMINI_CONTEXT_REGION_PAD } = {},
) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 ||
      !Number.isFinite(scale) || scale <= 0 || !Number.isFinite(marginRatio) || marginRatio < 0 ||
      !Number.isFinite(regionPad) || regionPad < 0) return [];
  const outW = Math.max(1, Math.round(width * scale));
  const outH = Math.max(1, Math.round(height * scale));
  const edgeX = Math.min(outW, Math.max(0, Math.ceil(outW * marginRatio)));
  const edgeY = Math.min(outH, Math.max(0, Math.ceil(outH * marginRatio)));
  const rects = [];
  if (edgeY > 0) rects.push({ x: 0, y: 0, w: outW, h: edgeY });
  if (edgeY > 0) rects.push({ x: 0, y: outH - edgeY, w: outW, h: edgeY });
  if (edgeX > 0) rects.push({ x: 0, y: 0, w: edgeX, h: outH });
  if (edgeX > 0) rects.push({ x: outW - edgeX, y: 0, w: edgeX, h: outH });
  for (const region of Array.isArray(regions) ? regions : []) {
    if (!region || typeof region !== "object") continue;
    const b = regionBounds(region);
    if (![b.x, b.y, b.w, b.h].every(Number.isFinite) || b.w <= 0 || b.h <= 0) continue;
    const nx0 = Math.max(0, Math.floor(b.x - regionPad));
    const ny0 = Math.max(0, Math.floor(b.y - regionPad));
    const nx1 = Math.min(Math.floor(width), Math.ceil(b.x + b.w + regionPad));
    const ny1 = Math.min(Math.floor(height), Math.ceil(b.y + b.h + regionPad));
    const x = Math.max(0, Math.min(outW, Math.floor(nx0 * scale)));
    const y = Math.max(0, Math.min(outH, Math.floor(ny0 * scale)));
    const right = Math.max(0, Math.min(outW, Math.ceil(nx1 * scale)));
    const bottom = Math.max(0, Math.min(outH, Math.ceil(ny1 * scale)));
    if (right > x && bottom > y) rects.push({ x, y, w: right - x, h: bottom - y });
  }
  return rects;
}

export async function listGeminiModels(apiKey) {
  const res = await fetch(`${ENDPOINT}?pageSize=100`, { headers: { "x-goog-api-key": apiKey } });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
  const models = data?.models || [];
  return models
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map((m) => ({ id: (m.name || "").replace(/^models\//, ""), label: m.displayName || m.name }))
    .filter((m) => m.id);
}

export function buildGeminiPrompt({
  count,
  srcLang = "auto",
  targetLang = "Vietnamese",
  context = "",
  glossary = [],
  cropped = false,
  keys = [],
  assignments = [],
  profileInstructions = "",
  includeProfileMetadata = false,
}) {
  const terms = normalizeGlossaryEntries(glossary).filter((entry) => entry.src && entry.dst);
  const lockedGloss = terms.filter((entry) => entry.enforcement === "locked")
    .map((entry) => `${entry.src} => ${entry.dst}`).join("\n");
  const preferredGloss = terms.filter((entry) => entry.enforcement !== "locked")
    .map((entry) => `${entry.src} => ${entry.dst}`).join("\n");
  const assignmentLines = keys.slice(0, count).map((key, index) => {
    const assignment = assignments[index] || {};
    if (!assignment.speakerId && !assignment.listenerId) return "";
    return `${key}: speaker=${assignment.speakerId || "unknown"}, listener=${assignment.listenerId || "unknown"}, confirmed=${assignment.confirmed ? "yes" : "proposed"}`;
  }).filter(Boolean).join("\n");
  const keyList = keys.slice(0, count).map((key) => `"${key}"`).join(", ");
  const instructions = cropped
    ? [
      "You are a professional manga/comic translator.",
      `You will receive exactly ${count} separate cropped images, one for each text region. Immediately before every image, a text part gives its REGION KEY and the image itself has a purple header with that same key.`,
      "Before those crops a masked full-page context image with all text regions and page margins whited out may also be provided.",
      "Use the masked full-page image only for artwork, layout and speaker/listener continuity. It contains no readable text or numbers. Each crop still owns exactly one result: never merge crops, copy a neighbor's text or number, or translate text outside the crop. The full-page context must never supply text or a number for any result.",
      `Translate ONLY the original text below the purple header in each crop into natural, colloquial ${targetLang}. Ignore the purple header itself.`,
      `Return exactly ${count} entries using these exact REGION KEY strings: ${keyList}. Never use numbers visible inside a crop as JSON keys, never omit an entry, and never leave a translation blank.`,
      "Preserve every standalone number printed below the purple header in its own crop, especially a trailing page number, exactly; never translate, omit, or invent numbers, and never copy or guess a number from the full-page context, a page margin, or another crop. If a crop contains only a decorative sound-effect stroke or artwork with no readable text, return skip=true instead of guessing a number.",
      "A blue divider, when present, separates the original text crop from a small decoration strip below it. Use the strip only to read standalone hearts visibly attached to this dialogue; never use letters or numbers from below the divider.",
    ]
    : [
      "You are a professional manga/comic translator.",
      `The image is a comic page. Red numbered boxes mark exactly ${count} text regions (numbers 1..${count}).`,
      `For EACH number, read the ORIGINAL text inside that box, then translate it into natural, colloquial ${targetLang}.`,
      `Return exactly ${count} entries with string keys "1" through "${count}". Each box has its own entry: never merge nearby boxes, skip an entry, or leave a translation blank.`,
      "Preserve every standalone number, especially a trailing page number, exactly; never translate, omit, or invent numbers.",
    ];
  return [
    ...instructions,
    "Transcribe a visible heart as ♡ (outline) or ♥ (filled) in src and carry it into vi. A heart on its own line below the dialogue stays on its own line below the translation. Do not add hearts if none are visible or if uncertain. If a region contains only a heart and no dialogue, return skip=true so the original artwork stays.",
    srcLang && srcLang !== "auto" ? `The source language is ${srcLang}.` : "",
    context ? `Context/series: ${context}` : "",
    lockedGloss ? `LOCKED glossary — use these EXACT translations when the term appears:\n${lockedGloss}` : "",
    preferredGloss ? `PREFERRED glossary — prefer these translations, adapting grammar naturally:\n${preferredGloss}` : "",
    assignmentLines ? `Known or proposed speaker/listener assignments (confirmed assignments must be followed):\n${assignmentLines}` : "",
    profileInstructions,
    includeProfileMetadata ? buildProfileMetadataInstructions() : "",
    "Return ONLY minified JSON, no markdown, of the form:",
    cropped
      ? includeProfileMetadata
        ? `{"${keys[0] || "K1"}":{"src":"original text","vi":"translated text","speaker":"","listener":"","self":"","address":"","skip":false}, ...}`
        : `{"${keys[0] || "K1"}":{"src":"original text","vi":"translated text","skip":false}, ...}`
      : includeProfileMetadata
        ? '{"1":{"src":"original text","vi":"translated text","speaker":"","listener":"","self":"","address":""}, ...}'
        : '{"1":{"src":"original text","vi":"translated text"}, ...}',
    "Do not add comments. Keep the original punctuation style.",
  ]
    .filter(Boolean)
    .join("\n");
}

function inlineData(dataUrl) {
  const [meta, base64] = String(dataUrl || "").split(",");
  const mime = /data:(.*?);/.exec(meta || "")?.[1] || "image/jpeg";
  return { inline_data: { mime_type: mime, data: base64 || "" } };
}

export function buildGeminiParts({ prompt, imageDataUrl, images = null, pageContextDataUrl = null }) {
  if (Array.isArray(images) && images.length) {
    const parts = [{ text: prompt }];
    if (pageContextDataUrl) {
      parts.push({ text: "MASKED FULL PAGE CONTEXT (no readable text or numbers): use only for artwork/layout and speaker/listener continuity; do not add a result entry for this image." });
      parts.push(inlineData(pageContextDataUrl));
    }
    images.forEach((image, index) => {
      const key = String(image?.key || `K${index + 1}`);
      parts.push({ text: `REGION KEY ${key}: translate only the original text in this cropped image.` });
      parts.push(inlineData(image?.dataUrl));
    });
    return parts;
  }
  return [{ text: prompt }, inlineData(imageDataUrl)];
}

export async function geminiTranslatePage({
  apiKey,
  model,
  imageDataUrl,
  images = null,
  pageContextDataUrl = null,
  keys = [],
  count,
  srcLang = "auto",
  targetLang = "Vietnamese",
  context = "",
  glossary = [],
  assignments = [],
  profileInstructions = "",
  includeProfileMetadata = false,
}) {
  const cropped = Array.isArray(images) && images.length > 0;
  const prompt = buildGeminiPrompt({
    count,
    srcLang,
    targetLang,
    context,
    glossary,
    cropped,
    keys: cropped ? images.map((image, index) => String(image?.key || keys[index] || `K${index + 1}`)) : [],
    assignments,
    profileInstructions,
    includeProfileMetadata,
  });
  const parts = buildGeminiParts({ prompt, imageDataUrl, images, pageContextDataUrl });

  const body = {
    contents: [
      {
        parts,
      },
    ],
    generationConfig: { temperature: 0.2, response_mime_type: "application/json" },
  };

  const res = await fetch(`${ENDPOINT}/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error?.message || `HTTP ${res.status}`);
    err.status = res.status;
    const details = data?.error?.details || [];
    const retry = details.find((d) => String(d["@type"] || "").includes("RetryInfo"));
    if (retry?.retryDelay) err.retryDelay = retry.retryDelay;
    if (!err.retryDelay) {
      const m = /retry in ([\d.]+h)?([\d.]+m)?([\d.]+s)?/i.exec(err.message);
      if (m) err.retryDelay = `${m[1] || ""}${m[2] || ""}${m[3] || ""}`;
    }
    throw err;
  }
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
  const cleaned = text.replace(/^```json\s*|```\s*$/g, "").trim();
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    parsed = m ? JSON.parse(m[0]) : {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) parsed = {};
  return { map: parsed, usage: data?.usageMetadata || null };
}

export async function geminiProfileAssistant({
  apiKey,
  model,
  profile,
  instruction = "",
  chapterId = "",
  chapterLabel = "",
  samples = [],
  mode = "profile",
}) {
  const prompt = buildProfileAssistantPrompt({
    profile,
    instruction,
    chapterId,
    chapterLabel,
    samples,
    mode,
  });
  const res = await fetch(`${ENDPOINT}/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, response_mime_type: "application/json" },
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error?.message || `HTTP ${res.status}`);
    err.status = res.status;
    const details = data?.error?.details || [];
    const retry = details.find((detail) => String(detail["@type"] || "").includes("RetryInfo"));
    if (retry?.retryDelay) err.retryDelay = retry.retryDelay;
    throw err;
  }
  const text = data?.candidates?.[0]?.content?.parts?.map((part) => part.text).join("") || "";
  const cleaned = text.replace(/^```json\s*|```\s*$/g, "").trim();
  let proposal;
  try {
    proposal = JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    proposal = match ? JSON.parse(match[0]) : null;
  }
  if (!proposal || typeof proposal !== "object" || Array.isArray(proposal)) {
    throw new Error("Gemini không trả về hồ sơ JSON hợp lệ.");
  }
  return { proposal, usage: data?.usageMetadata || null };
}
