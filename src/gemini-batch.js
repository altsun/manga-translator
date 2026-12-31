import { geminiHeartOnly, reconcileGeminiHearts } from "./gemini-hearts.js";
import { uiTextIn } from "./ui-locale.js";

export const GEMINI_BATCH_SIZE = 12;
export const GEMINI_MAX_PASSES = 4;

function eligibleTarget(target) {
  return !!target && !target.style?.keep && !(String(target.text ?? "").trim());
}

// A translation made only of digits/punctuation must never overwrite artwork.
// Preserve the source pixels instead: this is correct for page numbers and
// numeric labels, and fail-closed when a model hallucinates "008" for SFX.
export function geminiNumericOnly(text) {
  const value = String(text ?? "").trim();
  return !!value && /\p{N}/u.test(value) && !/\p{L}/u.test(value);
}

export function parseGeminiEntry(entry) {
  if (typeof entry === "string") {
    const text = reconcileGeminiHearts("", entry);
    if (!text) return null;
    return geminiNumericOnly(text)
      ? { source: "", text: "", preserveOriginal: true }
      : { source: "", text };
  }
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  if (entry.skip === true) return { source: "", text: "", preserveOriginal: true };
  const source = typeof entry.src === "string" ? entry.src.trim() : "";
  if (geminiHeartOnly(source)) return { source, text: "", preserveOriginal: true };
  const text = typeof entry.vi === "string" ? reconcileGeminiHearts(source, entry.vi) : "";
  if (!text) return null;
  if (geminiNumericOnly(text)) {
    return { source, text: "", preserveOriginal: true };
  }
  const meta = {};
  for (const [key, aliases] of [
    ["speaker", ["speaker", "speakerId"]],
    ["listener", ["listener", "listenerId"]],
    ["self", ["self", "selfTerm"]],
    ["address", ["address", "addressTerm"]],
  ]) {
    const value = aliases.map((alias) => entry[alias]).find((item) => typeof item === "string");
    if (value != null && value.trim()) meta[key] = value.trim();
  }
  const parsed = { source, text };
  if (Object.keys(meta).length) parsed.meta = meta;
  return parsed;
}

export function geminiTargets(regions) {
  const seen = new Set();
  return (Array.isArray(regions) ? regions : []).filter((region) => {
    if (!eligibleTarget(region) || !region.id || seen.has(region.id)) return false;
    seen.add(region.id);
    return true;
  });
}

// Opaque keys avoid colliding with visible numbers in table-of-contents crops.
export function geminiVisualKeys(count) {
  if (!Number.isInteger(count) || count <= 0) return [];
  return Array.from({ length: count }, (_, index) => `K${index + 1}`);
}

// The prompt gives every crop its own key next to the image part. Never fall
// back to numeric or positional keys when the model omits or renames one.
export function normalizeGeminiKeyedMap(map, keys) {
  const normalized = {};
  if (!map || typeof map !== "object" || Array.isArray(map) || !Array.isArray(keys)) {
    return normalized;
  }
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index];
    if (typeof key !== "string" || !key || !Object.hasOwn(map, key)) continue;
    normalized[String(index + 1)] = map[key];
  }
  return normalized;
}

export function geminiBatches(targets, batchSize = GEMINI_BATCH_SIZE) {
  if (!Array.isArray(targets)) return [];
  const size = Number.isInteger(batchSize) && batchSize > 0 ? batchSize : GEMINI_BATCH_SIZE;
  const batches = [];
  for (let start = 0; start < targets.length; start += size) {
    batches.push(targets.slice(start, start + size));
  }
  return batches;
}

// Gemini JSON keys are local to the current request (1..batch.length). A
// malformed, blank or shifted entry never aliases another region.
export function mergeGeminiResults(targets, map) {
  const updates = [];
  const missing = [];
  if (!Array.isArray(targets)) return { updates, missing };
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    if (!eligibleTarget(target)) continue;
    const raw = map?.[String(i + 1)] ?? map?.[i + 1];
    const parsed = parseGeminiEntry(raw);
    if (parsed) {
      updates.push({
        target,
        index: i,
        source: parsed.source,
        text: parsed.text,
        ...(parsed.preserveOriginal ? { preserveOriginal: true } : {}),
        ...(parsed.meta ? { meta: parsed.meta } : {}),
      });
    } else {
      missing.push(target);
    }
  }
  return { updates, missing };
}

// Translate missing regions in bounded chunks. Successful entries are applied
// immediately; later passes contain only the regions still missing.
export async function translateGeminiTargets({
  targets,
  runBatch,
  applyUpdates,
  onUsage,
  onPass,
  batchSize = GEMINI_BATCH_SIZE,
  maxPasses = GEMINI_MAX_PASSES,
}) {
  if (typeof runBatch !== "function" || typeof applyUpdates !== "function") {
    throw new TypeError(uiTextIn(null, "runbatch-va-applyupdates-phai-la-ham"));
  }
  if (!Number.isInteger(batchSize) || batchSize <= 0 ||
      !Number.isInteger(maxPasses) || maxPasses <= 0) {
    throw new RangeError(uiTextIn(null, "batchsize-va-maxpasses-phai-la-so-nguyen-duong"));
  }
  let pending = geminiTargets(targets);
  let translated = 0;
  let passes = 0;
  let calls = 0;
  while (pending.length && passes < maxPasses) {
    passes++;
    const batches = geminiBatches(pending, batchSize);
    const nextPending = [];
    let passApplied = 0;
    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batch = batches[batchIndex];
      const result = await runBatch(batch, { pass: passes, batchIndex, batchCount: batches.length });
      calls++;
      onUsage?.(result?.usage || null);
      const merged = mergeGeminiResults(batch, result?.map);
      if (merged.updates.length) {
        applyUpdates(merged.updates);
        translated += merged.updates.length;
        passApplied += merged.updates.length;
      }
      nextPending.push(...merged.missing);
    }
    pending = nextPending;
    onPass?.({ pass: passes, translated, missing: pending.length, calls });
    if (!passApplied) break;
  }
  return { translated, remaining: pending, passes, calls };
}
