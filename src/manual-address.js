// Recognize a bounded subset of Vietnamese address constructions. A term is
// evidence only in a recognized role, not merely because it occurs in the text.
const FIRST = new Set(["tôi", "tớ", "ta", "tao", "tui", "mình"]);
const SECOND = new Set(["mày", "ngươi"]);
const ROLE = new Set([
  ...FIRST, ...SECOND, "anh", "bác", "bà", "bạn", "ba", "bố", "cậu", "cha",
  "cháu", "chị", "chú", "cô", "con", "cụ", "dì", "em", "mẹ", "ông", "sếp", "thầy",
]);
const HEAD_PREFIX = new Set(["chính", "để", "hôm", "nay", "mai", "trưa", "tối", "sáng", "chiều", "lát", "vâng", "dạ"]);
const OBJECT_VERB = new Set(["cho", "tin", "gọi", "thách", "nghe", "biết", "đón", "đưa", "chờ",
  "gặp", "bảo", "mời", "ơn", "lỗi", "gửi", "hỏi", "với", "thấy", "nhờ", "đợi", "báo", "nhắn", "trả"]);
// An embedded subject is not an object of the matrix verb. Require a
// predicate marker as well as corroboration from the source clause.
const MATRIX_VERBS = new Set(["nghĩ", "tin", "mong", "biết", "bảo", "nói", "thấy"]);
const PREDICATE_MARKERS = new Set(["nên", "phải", "sẽ", "đang", "đã", "cần", "muốn", "có", "không", "là", "biết", "hiểu"]);
const TITLE_TERMS = new Set(["anh", "bác", "bà", "bạn", "ba", "bố", "cậu", "cha", "cháu",
  "chị", "chú", "cô", "con", "cụ", "dì", "em", "mẹ", "ông", "sếp", "thầy"]);
const THIRD_SUFFIX = new Set(["ấy", "ta", "này", "kia", "đó", "trai", "gái", "bạn", "thợ", "dạy"]);
const NON_CLASSIFIER_FOLLOWER = new Set(["rồi", "nhé", "ạ", "đây", "đấy", "này", "kia", "nữa", "về",
  "mà", "thì", "ơi", "lên", "ra", "vào", "đi", "ngồi", "ăn", "uống"]);
const VOCATIVE_TAIL = new Set(["nhé", "ạ", "đấy", "nha", "à", "sao", "hả"]);
const QUOTES = new Map([['"', '"'], ["'", "'"], ["“", "”"], ["‘", "’"], ["«", "»"], ["「", "」"], ["『", "』"]]);
const WORD = /[\p{L}\p{M}\p{N}]/u;
const LIMIT = 2048;

// Replace a quotation with a barrier, so words separated by a quote are not
// considered adjacent. Interior apostrophes in contractions are not quotes.
function withoutQuotes(value) {
  const stack = [];
  let result = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    const apostrophe = (c === "'" || c === "’") && WORD.test(value[i - 1] || "") && WORD.test(value[i + 1] || "");
    if (!apostrophe && c === stack.at(-1)) {
      stack.pop();
    } else if (!apostrophe && QUOTES.has(c)) {
      if (!stack.length) result += " \uFFFC ";
      stack.push(QUOTES.get(c));
    } else if (!stack.length) {
      result += c;
    }
  }
  return { text: result, incomplete: stack.length > 0 };
}

const clauseSplit = /[.!?;:\n]+/u;
const words = (value) => value.match(/[\p{L}\p{M}\p{N}]+|[,\uFFFC]/gu) || [];
const selfSource = /\b(i|me|my|mine|myself)\b/i;
const listenerSource = /\b(you|your|yours|yourself)\b/i;
const directListenerSource = /\b(you|yourself)\b/i;
const DIRECT_DEBT_SOURCE = /^i\s+owe\s+you(?:\s+(?:a\s+reply|an\s+answer))?$/i;
const DIRECT_DEBT_COMPLEMENTS = new Set([
  "", "lời đáp", "một lời đáp", "câu trả lời", "một câu trả lời",
]);
function embeddedSourceSubject(pronoun) {
  const matrix = "(?:(?:think|believe|hope|know|say|see|hear|guess|suspect)s?|thought|believed|hoped|knew|said|saw|heard|guessed|suspected)";
  const predicate = "(?:should|must|will|would|shall|can|could|need|might|may|want|am|are|was|were|have|had|do|did|know|understand)";
  return new RegExp(String.raw`\b(?:(?:that|whether)\s+${pronoun}\b|${matrix}\s+${pronoun}\s+${predicate}\b)`, "i");
}
const embeddedSelfSubject = embeddedSourceSubject("i");
const embeddedListenerSubject = embeddedSourceSubject("you");
const properName = /^\p{Lu}[\p{Ll}\p{M}]+$/u;
const FRIEND_NOUN_MODIFIERS = new Set(["thân", "bè", "học", "đời"]);
const fold = (word) => word.toLocaleLowerCase("vi");
const namesIn = (text) => new Set(words(text).filter((word) => properName.test(word)).map(fold));
const selfSubject = /^(?:(?:well|yes|no|tomorrow|today|later|at noon),?\s+)*i\b/i;
const listenerSubject = /^(?:(?:well|yes|no),?\s+)*you\b|\b(?:where|how|what|when|why|are|do|did|will|could|would|can|have)\s+(?:are\s+|did\s+|do\s+)?you\b/i;
const possessiveSelf = /\b(my|mine)\b/i;
const possessiveListener = /\b(your|yours)\b/i;
// Treat only bounded standalone requests as English implicit-listener evidence.
const REQUEST_ACTIONS = new Map([
  ["close", ["đóng", "khép"]], ["shut", ["đóng", "khép"]],
  ["open", ["mở"]], ["sit", ["ngồi"]], ["stand", ["đứng"]],
  ["step aside", ["tránh", "né", "dịch"]],
  ["go", ["đi", "vào", "ra", "sang", "qua", "đến", "tới"]],
  ["come", ["đến", "vào", "ra", "sang", "qua", "tới"]],
  ["wait", ["đợi", "chờ"]], ["stop", ["dừng", "ngừng", "thôi"]],
]);
const requestSource = /^please\s*,?\s+(?:(do\s+not|don['’]t)\s+)?([a-z]+)(?:\s+([a-z]+))?\b/i;
const NEGATIVE_REQUEST = new Set(["đừng", "chớ"]);
const REQUEST_PREFIX = new Set([",", "dạ", "vâng"]);
const TERMINAL_POLITENESS = new Set(["nhé", "nha", "ạ"]);
const BENEFICIARY_RELATIVE = /\bfor\s+(?:the|a)\s+person\s+who\s+is\s+(waiting|reading|sleeping)\s*$/i;
const BENEFICIARY_ACTIONS = new Map([
  ["waiting", ["chờ", "đợi"]], ["reading", ["đọc"]], ["sleeping", ["ngủ"]],
]);
const SIMPLE_PLACE = ["đây", "đó", "kia", "ở đây", "ở đó", "ở kia", "bên kia"];
const POSITION = [...SIMPLE_PLACE, "bên cửa", "trước cổng", "ngoài cửa",
  "cạnh biển \uFFFC", "gần biển \uFFFC"];
const REQUEST_COMPLEMENTS = [
  [["đóng", "khép", "mở"], ["cửa", "cửa sổ", "cổng", "hộp", "hộp ra"]],
  [["đứng", "ngồi"], POSITION],
  [["đi", "vào", "ra", "qua", "sang", "đến", "tới"],
    [...SIMPLE_PLACE, "phòng", "nhà", "về nhà", "ngoài", "vào phòng"]],
  [["tránh", "né", "dịch"], ["sang bên", "sang một bên", "qua bên", "qua một bên"]],
  [["đợi", "chờ"], [...SIMPLE_PLACE, "chút", "một chút", "một lát"]],
  [["dừng", "ngừng", "thôi"], SIMPLE_PLACE],
];
const COMPLEMENTS_BY_ACTION = new Map(REQUEST_COMPLEMENTS.flatMap(([actions, complements]) =>
  actions.map(action => [action, new Set(complements)])));

function sourceRequest(clause) {
  const match = requestSource.exec(clause);
  if (!match) return null;
  const [,negative, verb, next] = match;
  const root = verb.toLowerCase();
  const action = root === "step" ? "step " + (next ?? "").toLowerCase() : root;
  const actions = REQUEST_ACTIONS.get(action);
  const beneficiary = BENEFICIARY_RELATIVE.exec(clause)?.[1].toLowerCase();
  return actions ? { negative: Boolean(negative), actions,
    beneficiaryActions: BENEFICIARY_ACTIONS.get(beneficiary) } : null;
}

function supportedCore(action, words) {
  return words.length === 0 || COMPLEMENTS_BY_ACTION.get(action)?.has(words.join(" ")) === true;
}

function supportedTail(action, rawTail, beneficiaryActions) {
  let end = rawTail.length;
  while (end > 0 && TERMINAL_POLITENESS.has(fold(rawTail[end - 1]))) end--;
  const tail = rawTail.slice(0, end).map(fold);
  if (supportedCore(action, tail)) return true;

  // These complete terminal forms may follow a supported complement. Peel
  // one form, not arbitrarily many, and do not treat quoted material as
  // politeness or consume a lexical predicate after the terminal marker.
  const final = tail.at(-1), before = tail.at(-2);
  if (["đi", "giúp", "đã", "rồi"].includes(final) && supportedCore(action, tail.slice(0, -1))) return true;
  if (before === "vừa" && ["phải", "đủ"].includes(final) && supportedCore(action, tail.slice(0, -2))) return true;

  // A tightly attached terminal beneficiary is independently corroborated
  // by the source. Additional words in the relative are not inferred.
  const relative = tail.slice(-4);
  if (relative[0] === "cho" && relative[1] === "người" && relative[2] === "đang" &&
      beneficiaryActions?.includes(relative[3]) && supportedCore(action, tail.slice(0, -4))) return true;

  // A bounded same-turn wait instruction may attach after a stated place
  // plus a proper name and overt politeness, not after arbitrary verbs.
  return action === "đứng" && end < rawTail.length && tail.length > 2 &&
    ["chờ", "đợi"].includes(before) && properName.test(rawTail[end - 1]) &&
    supportedCore(action, tail.slice(0, -2));
}

function requestListener(request, tokens, rawTokens, index, aligned) {
  if (!request) return null;
  const negative = NEGATIVE_REQUEST.has(tokens[index + 1]);
  const actionIndex = index + (negative ? 2 : 1);
  const action = tokens[actionIndex];
  const headAnchored = tokens.slice(0, index).every(token => REQUEST_PREFIX.has(token));
  // Matching the first action alone does not attribute the remainder of
  // the edited sentence to a request. Require a complete supported tail.
  if (aligned && headAnchored && request.negative === negative && request.actions.includes(action) &&
      supportedTail(action, rawTokens.slice(actionIndex + 1), request.beneficiaryActions)) return "explicit";
  // A plausible clause-head term is not omitted because the edited action
  // disagreed, was negated as a statement, or was outside the bounded grammar.
  return "unverified";
}

const nonLatinSource = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function isClauseHead(tokens, index) {
  return tokens.slice(0, index).every((token) => HEAD_PREFIX.has(token) || token === ",");
}

// In this small debt construction the overt self term, verb, and direct
// recipient must be adjacent, with no unexplained target remainder.
function isDirectDebtListener(tokens, index) {
  return SECOND.has(tokens[index]) && tokens[index - 1] === "nợ" &&
    FIRST.has(tokens[index - 2]) && isClauseHead(tokens, index - 2) &&
    DIRECT_DEBT_COMPLEMENTS.has(tokens.slice(index + 1).join(" "));
}

// Return three distinct states. "omitted" means no plausible role was found
// in this bounded grammar; it does not assert a human editor's intention.
export function inferManualAddressRoles({ source = "", text = "" } = {}) {
  const candidates = { self: new Set(), listener: new Set() };
  const unresolved = { self: false, listener: false };
  const uncertain = () => ({ self: { status: "unverified" }, listener: { status: "unverified" } });
  if (text.length > LIMIT || source.length > LIMIT) return uncertain();
  const edited = withoutQuotes(text.normalize("NFC"));
  if (edited.incomplete) return uncertain();
  if (!WORD.test(edited.text) && WORD.test(text)) return uncertain();
  const sourceQuoteState = withoutQuotes(source.normalize("NFC"));
  const original = WORD.test(sourceQuoteState.text) ? sourceQuoteState.text.trim() : "";
  const clauses = edited.text.split(clauseSplit).map(words).filter((tokens) => tokens.length);
  const sourceClauses = original.split(clauseSplit).map((clause) => clause.trim()).filter(Boolean);
  const aligned = clauses.length === sourceClauses.length;
  const fallbackNames = aligned ? null : namesIn(original);
  for (const [clauseIndex, rawTokens] of clauses.entries()) {
    const tokens = rawTokens.map(fold);
    const hint = aligned ? sourceClauses[clauseIndex] : original;
    const sourceNames = fallbackNames ?? namesIn(hint);
    const request = sourceQuoteState.incomplete ? null : sourceRequest(hint);
    const directDebt = aligned && !sourceQuoteState.incomplete && DIRECT_DEBT_SOURCE.test(hint);
    for (const [index, token] of tokens.entries()) {
      if (!ROLE.has(token)) continue;
      const prev = tokens[index - 1];
      const next = tokens[index + 1];
      const matrix = MATRIX_VERBS.has(prev === "rằng" ? tokens[index - 2] : prev);
      const embedded = matrix && PREDICATE_MARKERS.has(next);
      const titlePhrase = TITLE_TERMS.has(token) &&
        (sourceNames.has(next) || (next === "của" && !isClauseHead(tokens, index))
          || (token === "bạn" && FRIEND_NOUN_MODIFIERS.has(next)));
      if (
        titlePhrase || (token === "ta" && prev === "người")
        || THIRD_SUFFIX.has(next) || (token === "anh" && next === "em" && index > 0)
        || token === "em" && prev === "anh"
        || token === "con" && next && next !== "," && !NON_CLASSIFIER_FOLLOWER.has(next)
          && !isClauseHead(tokens, index) && !embedded
        || token === "mình" && ["một", "mỗi", "riêng", "thân", "chúng", "bọn", "tụi"].includes(prev)
        || ["chúng", "bọn", "tụi"].includes(prev)
      ) continue;
      if (next === "ơi" || prev === "thưa" || (prev === "," && index > 1 && tokens.slice(index + 1).every((word) => VOCATIVE_TAIL.has(word)))) {
        candidates.listener.add(token);
      } else if (prev === "của") {
        if (possessiveSelf.test(hint) && FIRST.has(token)) candidates.self.add(token);
        else if (possessiveListener.test(hint)) candidates.listener.add(token);
        else if (FIRST.has(token)) candidates.self.add(token);
      } else if (isClauseHead(tokens, index)) {
        const requestStatus = requestListener(request, tokens, rawTokens, index, aligned);
        if (next === "của") {
          unresolved.self = true;
          unresolved.listener = true;
        } else if (token === "mình" && (requestStatus || listenerSubject.test(hint) && !selfSubject.test(hint))) {
          unresolved.self = true;
          unresolved.listener = true;
        } else if (FIRST.has(token)) candidates.self.add(token);
        else if (SECOND.has(token)) candidates.listener.add(token);
        else if (FIRST.has(next) && possessiveSelf.test(hint)) continue;
        else if (requestStatus === "explicit") candidates.listener.add(token);
        else if (requestStatus === "unverified") unresolved.listener = true;
        else if (selfSubject.test(hint)) candidates.self.add(token);
        else if (listenerSubject.test(hint)) candidates.listener.add(token);
        else {
          unresolved.self ||= selfSource.test(hint) || !hint || nonLatinSource.test(hint);
          unresolved.listener ||= listenerSource.test(hint) || !hint || nonLatinSource.test(hint);
        }
      } else if (matrix && (prev === "rằng" || embedded || embeddedListenerSubject.test(hint))) {
        if (FIRST.has(token)) {
          if (embedded && aligned && embeddedSelfSubject.test(hint)) candidates.self.add(token);
          else unresolved.self = true;
        } else if (embedded && aligned && embeddedListenerSubject.test(hint)) candidates.listener.add(token);
        else unresolved.listener = true;
      } else if (directDebt && isDirectDebtListener(tokens, index)) {
        candidates.listener.add(token);
      } else if (OBJECT_VERB.has(prev)) {
        if (FIRST.has(token)) candidates.self.add(token);
        else if (SECOND.has(token) || prev === "mời" || (aligned && directListenerSource.test(hint))) candidates.listener.add(token);
        else if (listenerSource.test(hint) || !hint || nonLatinSource.test(hint)) unresolved.listener = true;
      } else if (FIRST.has(token) && (possessiveSelf.test(hint) || selfSource.test(hint))) {
        candidates.self.add(token);
      } else if (SECOND.has(token) || FIRST.has(token)) {
        unresolved[SECOND.has(token) ? "listener" : "self"] = true;
      }
    }
  }

  const role = (name) => {
    const terms = candidates[name];
    if (terms.size === 1 && !unresolved[name]) return { status: "explicit", term: [...terms][0] };
    return { status: terms.size > 1 || unresolved[name] ? "unverified" : "omitted" };
  };
  return { self: role("self"), listener: role("listener") };
}
