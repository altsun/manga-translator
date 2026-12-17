const TRAILING_NUMBER = /(?:^|[^\p{L}\p{N}])(\d+)\s*$/u;
const NUMBER_TOKEN = /\d+/g;

export function trailingNumber(text) {
  const match = String(text ?? "").trim().match(TRAILING_NUMBER);
  return match ? match[1] : null;
}

export function numberTokens(text) {
  return String(text ?? "").match(NUMBER_TOKEN) || [];
}

// Models occasionally translate a table-of-contents title but omit its page
// number. Keep the trailing number deterministic without altering translations
// that already contain it.
export function preserveTrailingNumber(source, translation) {
  const text = typeof translation === "string" ? translation.trim() : "";
  if (!text) return "";
  const page = trailingNumber(source);
  if (!page || numberTokens(text).includes(page)) return text;
  return `${text} ${page}`;
}
