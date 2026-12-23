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
const TAIL_ASPECT = new Set(["đã", "vừa", "đang", "chưa", "sẽ", "từng"]);
const TAIL_PARTICLE = new Set([",", "nhé", "nha", "ạ", "thôi", "chứ", "mà", "\uFFFC"]);
const TERMINAL_POLITENESS = new Set(["nhé", "nha", "ạ"]);
const BENEFICIARY_RELATIVE = /\bfor\s+(?:the|a)\s+person\s+who\s+is\s+(waiting|reading|sleeping)\s*$/i;
const BENEFICIARY_ACTIONS = new Map([
  ["waiting", ["chờ", "đợi"]], ["reading", ["đọc"]], ["sleeping", ["ngủ"]],
]);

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

function isTerminalTail(tail, start) {
  return tail.slice(start).every(word => TERMINAL_POLITENESS.has(word));
}

function hasDescriptiveTail(tail, beneficiaryActions) {
  return tail.some((word, index) => {
    const next = tail[index + 1];
    if (word === "không" && next === "còn") return true;
    if (!TAIL_ASPECT.has(word) || !next || TAIL_PARTICLE.has(next)) return false;

    // Exempt only a terminal, corroborated "for the person who is …" and
    // "cho người đang …" relative; do not exempt another actor's main clause.
    const attachedBeneficiary = word === "đang" && tail[index - 2] === "cho" &&
      tail[index - 1] === "người" && ![",", "rồi", "thì", "\uFFFC"].includes(tail[index - 3]) &&
      beneficiaryActions?.includes(next) && isTerminalTail(tail, index + 2);
    if (attachedBeneficiary) return false;

    // "vừa phải/đủ" is a degree phrase only at this bounded terminal
    // boundary. A following verb may turn "phải" into a modal.
    const fixedAdverb = word === "vừa" && (next === "phải" || next === "đủ") &&
      isTerminalTail(tail, index + 2);
    return !fixedAdverb;
  });
}

function requestListener(request, tokens, index, aligned) {
  if (!request) return null;
  const negative = NEGATIVE_REQUEST.has(tokens[index + 1]);
  const actionIndex = index + (negative ? 2 : 1);
  const action = tokens[actionIndex];
  const headAnchored = tokens.slice(0, index).every(token => REQUEST_PREFIX.has(token));
  // A following identification may predicate something about a third party,
  // e.g. "Cô đứng bên cửa là mẹ tôi." Quoted words are already masked.
  const afterAction = tokens.slice(actionIndex + 1);
  const identifyingTail = afterAction.some((word, i) => word === "là" ||
    (word === "phải" && ["không", "chẳng"].includes(afterAction[i - 1])));
  // A matching first action cannot prove a request when the remaining
  // words plausibly report a later event or a separate state.
  if (aligned && headAnchored && !identifyingTail &&
      !hasDescriptiveTail(afterAction, request.beneficiaryActions) &&
      request.negative === negative && request.actions.includes(action)) return "explicit";
  // A plausible clause-head term is not omitted because the edited action
  // disagreed, was negated as a statement, or was outside the bounded grammar.
  return "unverified";
}

const nonLatinSource = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function isClauseHead(tokens, index) {
  return tokens.slice(0, index).every((token) => HEAD_PREFIX.has(token) || token === ",");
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
        const requestStatus = requestListener(request, tokens, index, aligned);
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
