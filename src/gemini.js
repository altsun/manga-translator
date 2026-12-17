const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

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
}) {
  const gloss = (glossary || [])
    .filter((g) => g && g.src && g.dst)
    .map((g) => `${g.src} => ${g.dst}`)
    .join("\n");
  const keyList = keys.slice(0, count).map((key) => `"${key}"`).join(", ");
  const instructions = cropped
    ? [
      "You are a professional manga/comic translator.",
      `You will receive exactly ${count} separate cropped images, one for each text region. Immediately before every image, a text part gives its REGION KEY and the image itself has a purple header with that same key.`,
      `Translate ONLY the original text below the purple header in each crop into natural, colloquial ${targetLang}. Ignore the purple header itself. Never merge crops, infer from another crop, or translate outside the crop.`,
      `Return exactly ${count} entries using these exact REGION KEY strings: ${keyList}. Never use numbers visible inside a crop as JSON keys, never omit an entry, and never leave a translation blank.`,
      "Preserve every standalone number, especially a trailing page number, exactly; never translate, omit, or invent numbers.",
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
    srcLang && srcLang !== "auto" ? `The source language is ${srcLang}.` : "",
    context ? `Context/series: ${context}` : "",
    gloss ? `Glossary — use these EXACT translations when the term appears:\n${gloss}` : "",
    "Return ONLY minified JSON, no markdown, of the form:",
    cropped
      ? `{"${keys[0] || "K1"}":{"src":"original text","vi":"translated text"}, ...}`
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

export function buildGeminiParts({ prompt, imageDataUrl, images = null }) {
  if (Array.isArray(images) && images.length) {
    const parts = [{ text: prompt }];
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
  keys = [],
  count,
  srcLang = "auto",
  targetLang = "Vietnamese",
  context = "",
  glossary = [],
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
  });
  const parts = buildGeminiParts({ prompt, imageDataUrl, images });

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
