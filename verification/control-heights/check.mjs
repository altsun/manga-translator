#!/usr/bin/env node
/**
 * Finite-state check for the toolbar/chapterbar control-size contract.
 *
 * The checker parses the production HTML and CSS, evaluates the relevant
 * cascade for every bounded viewport/theme/interaction state, and checks the
 * resulting CSS box geometry. SPEC.md records the explicit model assumptions.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const cssSource = readFileSync(new URL("../../src/style.css", import.meta.url), "utf8");
const htmlSource = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

const SPEC = {
  controlHeight: 32,
  minIconSize: 15,
  maxIconSize: 17,
  viewports: [1600, 1461, 1460, 1459, 1150, 1141, 1140, 1139, 981, 980, 979, 861, 860, 859, 821, 820, 819, 390],
  themes: ["light", "dark"],
  flags: ["hover", "focusVisible", "active", "disabled"],
};

/* ---------- Small HTML tree for the two production control rows ---------- */

function parseAttributes(raw) {
  const attrs = {};
  const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of raw.matchAll(pattern)) {
    attrs[match[1]] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attrs;
}

function parseFragment(markup) {
  const holder = { tag: "#fragment", attrs: {}, children: [], parent: null };
  const stack = [holder];
  const voidTags = new Set(["input", "img", "br", "hr", "meta", "link", "source", "area", "base", "col", "embed", "param", "track", "wbr"]);
  const tokenPattern = /<!--[\s\S]*?-->|<\/?([A-Za-z][\w:-]*)([^>]*)>/g;
  for (const match of markup.matchAll(tokenPattern)) {
    if (!match[0].startsWith("</") && match[1] === undefined) continue;
    const tag = match[1].toLowerCase();
    if (match[0].startsWith("</")) {
      for (let index = stack.length - 1; index > 0; index--) {
        if (stack[index].tag === tag) {
          stack.length = index;
          break;
        }
      }
      continue;
    }
    const rawAttrs = match[2].replace(/\/\s*$/, "");
    const element = {
      tag,
      attrs: parseAttributes(rawAttrs),
      children: [],
      parent: stack.at(-1),
    };
    stack.at(-1).children.push(element);
    if (!voidTags.has(tag) && !/\/\s*$/.test(match[2])) stack.push(element);
  }
  return holder.children;
}

function extractBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing HTML marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `missing HTML marker: ${endMarker}`);
  return source.slice(start, end);
}

function replaceLucideNodes(node) {
  for (let index = 0; index < node.children.length; index++) {
    const child = node.children[index];
    if (child.tag === "i" && child.attrs["data-lucide"]) {
      child.tag = "svg";
      child.attrs = {
        ...child.attrs,
        width: "24",
        height: "24",
        class: `lucide lucide-${child.attrs["data-lucide"]}`,
      };
      node.children[index] = child;
    }
    replaceLucideNodes(child);
  }
}

function buildDocument(theme) {
  const html = { tag: "html", attrs: { "data-theme": theme }, children: [], parent: null };
  const body = { tag: "body", attrs: {}, children: [], parent: html };
  html.children.push(body);
  const toolbarMarkup = extractBetween(htmlSource, "<header class=\"toolbar\">", "</header>") + "</header>";
  const chapterbarMarkup = extractBetween(htmlSource, "<div class=\"chapterbar\" id=\"chapterbar\">", "<div class=\"filterbar\" id=\"filterbar\">")
    .replace(/<\/div>\s*$/, "") + "</div>";
  const [toolbar] = parseFragment(toolbarMarkup);
  const [chapterbar] = parseFragment(chapterbarMarkup);
  assert.equal(toolbar?.tag, "header");
  assert.equal(chapterbar?.tag, "div");
  toolbar.parent = body;
  chapterbar.parent = body;
  body.children.push(toolbar, chapterbar);
  replaceLucideNodes(html);
  return html;
}

/* ---------- CSS parser and a small finite cascade ---------- */

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "");
}

function matchingBrace(text, openIndex) {
  let depth = 0;
  let quote = null;
  for (let index = openIndex; index < text.length; index++) {
    const char = text[index];
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return index;
  }
  throw new Error(`unbalanced CSS block at ${openIndex}`);
}

function parseDeclarations(body) {
  const declarations = [];
  let start = 0;
  let quote = null;
  let depth = 0;
  const push = (raw) => {
    const colon = raw.indexOf(":");
    if (colon < 0) return;
    const property = raw.slice(0, colon).trim();
    let value = raw.slice(colon + 1).trim();
    const important = /!\s*important\s*$/i.test(value);
    if (important) value = value.replace(/!\s*important\s*$/i, "").trim();
    if (property) declarations.push({ property, value, important });
  };
  for (let index = 0; index <= body.length; index++) {
    const char = body[index];
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")") depth--;
    else if ((char === ";" || index === body.length) && depth === 0) {
      push(body.slice(start, index));
      start = index + 1;
    }
  }
  return declarations;
}

function parseCssRules(text, media = [], output = []) {
  let index = 0;
  while (index < text.length) {
    while (index < text.length && /\s/.test(text[index])) index++;
    if (index >= text.length) break;
    if (text[index] === "@") {
      const open = text.indexOf("{", index);
      const semicolon = text.indexOf(";", index);
      if (semicolon !== -1 && (open === -1 || semicolon < open)) {
        index = semicolon + 1;
        continue;
      }
      const prelude = text.slice(index, open).trim();
      const close = matchingBrace(text, open);
      if (prelude.startsWith("@media")) {
        parseCssRules(text.slice(open + 1, close), [...media, prelude.slice("@media".length).trim()], output);
      }
      index = close + 1;
      continue;
    }
    const open = text.indexOf("{", index);
    if (open === -1) break;
    const close = matchingBrace(text, open);
    const prelude = text.slice(index, open).trim();
    const declarations = parseDeclarations(text.slice(open + 1, close));
    for (const selector of prelude.split(",")) {
      output.push({ selector: selector.trim(), declarations, media });
    }
    index = close + 1;
  }
  return output;
}

function parseCompound(text) {
  if (!text) return null;
  const selector = { tag: null, id: null, classes: [], attrs: [], pseudos: [], pseudoElement: null };
  let index = 0;
  if (text[index] === "*") {
    index++;
  } else if (/[A-Za-z]/.test(text[index])) {
    const match = /^[A-Za-z][\w-]*/.exec(text.slice(index));
    selector.tag = match[0].toLowerCase();
    index += match[0].length;
  }
  while (index < text.length) {
    const char = text[index];
    if (char === "." || char === "#") {
      const match = /^[A-Za-z0-9_-]+/.exec(text.slice(index + 1));
      if (!match) return null;
      if (char === ".") selector.classes.push(match[0]);
      else selector.id = match[0];
      index += 1 + match[0].length;
      continue;
    }
    if (char === "[") {
      let end = index + 1;
      let quote = null;
      for (; end < text.length; end++) {
        if (quote) {
          if (text[end] === quote) quote = null;
        } else if (text[end] === '"' || text[end] === "'") quote = text[end];
        else if (text[end] === "]") break;
      }
      if (end >= text.length) return null;
      const body = text.slice(index + 1, end).trim();
      const match = /^([^\s~|^$*!=]+)(?:\s*([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?$/.exec(body);
      if (!match) return null;
      selector.attrs.push({ name: match[1], operator: match[2] ?? null, value: match[3] ?? match[4] ?? match[5] ?? "" });
      index = end + 1;
      continue;
    }
    if (char === ":") {
      const pseudoElement = text[index + 1] === ":";
      index += pseudoElement ? 2 : 1;
      const name = /^[A-Za-z-]+/.exec(text.slice(index));
      if (!name) return null;
      index += name[0].length;
      let argument = null;
      if (text[index] === "(") {
        let depth = 1;
        let end = index + 1;
        let quote = null;
        for (; end < text.length && depth > 0; end++) {
          const current = text[end];
          if (quote) {
            if (current === quote) quote = null;
          } else if (current === '"' || current === "'") quote = current;
          else if (current === "(") depth++;
          else if (current === ")") depth--;
        }
        if (depth !== 0) return null;
        argument = text.slice(index + 1, end - 1).trim();
        index = end;
      }
      const lower = name[0].toLowerCase();
      if (pseudoElement) selector.pseudoElement = lower;
      else selector.pseudos.push({ name: lower, argument });
      continue;
    }
    return null;
  }
  return selector;
}

function parseSelector(selectorText) {
  const tokens = selectorText.trim().replace(/\s*>\s*/g, " > ").split(/\s+/);
  const compounds = [];
  const combinators = [];
  let pendingChild = false;
  for (const token of tokens) {
    if (token === ">") {
      pendingChild = true;
      continue;
    }
    const compound = parseCompound(token);
    if (!compound) return null;
    if (compounds.length) combinators.push(pendingChild ? "child" : "descendant");
    compounds.push(compound);
    pendingChild = false;
  }
  if (!compounds.length) return null;
  let ids = 0;
  let classes = 0;
  let types = 0;
  for (const compound of compounds) {
    if (compound.id) ids++;
    classes += compound.classes.length + compound.attrs.length;
    if (compound.tag) types++;
    for (const pseudo of compound.pseudos) {
      if (pseudo.name === "not") {
        const inner = parseCompound(pseudo.argument ?? "");
        if (inner) {
          classes += inner.classes.length + inner.attrs.length;
          types += inner.tag ? 1 : 0;
        }
      } else {
        classes++;
      }
    }
    if (compound.pseudoElement) types++;
  }
  return { compounds, combinators, specificity: [ids, classes, types] };
}

function mediaMatches(media, viewportWidth) {
  return media.every((condition) => {
    const max = /max-width\s*:\s*(\d+(?:\.\d+)?)px/.exec(condition);
    const min = /min-width\s*:\s*(\d+(?:\.\d+)?)px/.exec(condition);
    if (!max && !min) return false;
    return (!max || viewportWidth <= Number(max[1])) && (!min || viewportWidth >= Number(min[1]));
  });
}

function matchesAttribute(node, condition) {
  if (!Object.hasOwn(node.attrs, condition.name)) return false;
  if (!condition.operator) return true;
  const actual = node.attrs[condition.name];
  const expected = condition.value;
  if (condition.operator === "=") return actual === expected;
  if (condition.operator === "~=") return actual.split(/\s+/).includes(expected);
  if (condition.operator === "^=") return actual.startsWith(expected);
  if (condition.operator === "$=") return actual.endsWith(expected);
  if (condition.operator === "*=") return actual.includes(expected);
  if (condition.operator === "|=") return actual === expected || actual.startsWith(`${expected}-`);
  return false;
}

function siblingOfType(node) {
  return node.parent?.children.filter((child) => child.tag === node.tag) ?? [node];
}

function matchesCompound(node, compound, state) {
  if (compound.pseudoElement) return false;
  if (compound.tag && compound.tag !== node.tag) return false;
  if (compound.id && compound.id !== node.attrs.id) return false;
  const classes = new Set((node.attrs.class ?? "").split(/\s+/).filter(Boolean));
  if (!compound.classes.every((name) => classes.has(name))) return false;
  if (!compound.attrs.every((condition) => matchesAttribute(node, condition))) return false;
  for (const pseudo of compound.pseudos) {
    const ok = (() => {
      switch (pseudo.name) {
        case "root": return node.tag === "html" && node.parent === null;
        case "hover": return state.hover;
        case "focus-visible": return state.focusVisible;
        case "active": return state.active;
        case "disabled": return state.disabled;
        case "first-of-type": return siblingOfType(node)[0] === node;
        case "last-child": return node.parent?.children.at(-1) === node;
        case "not": {
          const inner = parseCompound(pseudo.argument ?? "");
          return inner ? !matchesCompound(node, inner, state) : false;
        }
        default: return false;
      }
    })();
    if (!ok) return false;
  }
  return true;
}

function matchesAt(node, selector, index, state) {
  if (!node || !matchesCompound(node, selector.compounds[index], state)) return false;
  if (index === 0) return true;
  if (selector.combinators[index - 1] === "child") {
    return matchesAt(node.parent, selector, index - 1, state);
  }
  for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
    if (matchesAt(ancestor, selector, index - 1, state)) return true;
  }
  return false;
}

function matchesSelector(node, selector, state) {
  return matchesAt(node, selector, selector.compounds.length - 1, state);
}

function splitSpaceValues(value) {
  const values = [];
  let current = "";
  let depth = 0;
  for (const char of value.trim()) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (/\s/.test(char) && depth === 0) {
      if (current) values.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  if (current) values.push(current);
  return values;
}

function expandDeclaration(property, value) {
  if (property === "padding") {
    const parts = splitSpaceValues(value);
    const [top, right = top, bottom = top, left = right] =
      parts.length === 1 ? [parts[0]]
        : parts.length === 2 ? [parts[0], parts[1]]
          : parts.length === 3 ? [parts[0], parts[1], parts[2]]
            : parts;
    return [["padding-top", top], ["padding-right", right], ["padding-bottom", bottom], ["padding-left", left]];
  }
  if (property === "border") {
    const first = splitSpaceValues(value)[0] ?? "0";
    const width = first === "none" ? "0px" : ["thin", "medium", "thick"].includes(first) ? first : first;
    return [["border-top-width", width], ["border-right-width", width], ["border-bottom-width", width], ["border-left-width", width]];
  }
  if (property === "border-top" || property === "border-bottom") {
    const first = splitSpaceValues(value)[0] ?? "0";
    return [[`${property}-width`, first === "none" ? "0px" : first]];
  }
  return [[property, value]];
}

function beats(candidate, current) {
  if (!current) return true;
  if (candidate.important !== current.important) return candidate.important;
  for (let i = 0; i < 3; i++) {
    if (candidate.specificity[i] !== current.specificity[i]) {
      return candidate.specificity[i] > current.specificity[i];
    }
  }
  return candidate.order > current.order;
}

function compileRules(source) {
  const rawRules = parseCssRules(stripComments(source));
  const rules = [];
  const unparsedRelevant = [];
  for (const rule of rawRules) {
    const parsed = parseSelector(rule.selector);
    if (parsed) rules.push({ ...rule, parsed });
    else if (/(?:toolbar|chapterbar|\b(?:button|select|input)\b|\*|\.(?:primary|compact)\b)/.test(rule.selector)) {
      unparsedRelevant.push(rule.selector);
    }
  }
  assert.deepEqual(unparsedRelevant, [], "every selector that can affect a target control is modeled");
  let order = 0;
  for (const rule of rules) {
    rule.expanded = [];
    for (const declaration of rule.declarations) {
      const declarationIndex = order++;
      for (const [property, value] of expandDeclaration(declaration.property, declaration.value)) {
        rule.expanded.push({ property, value, important: declaration.important, order: declarationIndex });
      }
    }
  }
  return rules;
}

let activeRules = compileRules(cssSource);
let activeStyleCache = new WeakMap();

const INHERITED = new Set(["font-size", "line-height"]);
const DEFAULTS = {
  "box-sizing": "content-box",
  display: null,
  height: "auto",
  width: "auto",
  "min-height": "0px",
  "max-height": "none",
  "padding-top": "0px",
  "padding-right": "0px",
  "padding-bottom": "0px",
  "padding-left": "0px",
  "border-top-width": "0px",
  "border-right-width": "0px",
  "border-bottom-width": "0px",
  "border-left-width": "0px",
  "align-items": "normal",
  "justify-content": "normal",
  "font-size": "13px",
  "line-height": "normal",
};

const DEFAULT_DISPLAY = new Map([
  ["html", "block"], ["body", "block"], ["header", "block"], ["div", "block"],
  ["button", "inline-block"], ["select", "inline-block"], ["input", "inline-block"], ["svg", "inline"],
]);

function winningDeclarations(node, state) {
  const winners = new Map();
  for (const rule of activeRules) {
    if (!mediaMatches(rule.media, state.viewport)) continue;
    if (!matchesSelector(node, rule.parsed, state)) continue;
    for (const declaration of rule.expanded) {
      const candidate = {
        value: declaration.value,
        important: declaration.important,
        specificity: rule.parsed.specificity,
        order: declaration.order,
      };
      if (beats(candidate, winners.get(declaration.property))) winners.set(declaration.property, candidate);
    }
  }
  return winners;
}

function resolveVars(value, node, state, stack = new Set()) {
  return value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)/g, (_, name, fallback) => {
    if (stack.has(name)) throw new Error(`cyclic custom property ${name}`);
    for (let current = node; current; current = current.parent) {
      const winner = winningDeclarations(current, state).get(name);
      if (winner) return resolveVars(winner.value, current, state, new Set(stack).add(name));
    }
    if (fallback === undefined) throw new Error(`unresolved ${name}`);
    return resolveVars(fallback.trim(), node, state, stack);
  });
}

function computedStyleMap(node, state, parentMap = null) {
  if (!parentMap && activeStyleCache.has(node)) {
    const cached = activeStyleCache.get(node);
    if (cached.viewport === state.viewport && cached.theme === state.theme &&
      cached.hover === state.hover && cached.focusVisible === state.focusVisible &&
      cached.active === state.active && cached.disabled === state.disabled) return cached.map;
  }
  const actualParent = parentMap ?? (node.parent ? computedStyleMap(node.parent, state) : null);
  const winners = winningDeclarations(node, state);
  const result = new Map();
  for (const [property, winner] of winners) {
    if (property.startsWith("--")) result.set(property, resolveVars(winner.value, node, state));
  }
  for (const property of Object.keys(DEFAULTS)) {
    const winner = winners.get(property);
    let value;
    if (winner) value = resolveVars(winner.value, node, state);
    else if (INHERITED.has(property)) value = actualParent?.get(property) ?? DEFAULTS[property];
    else if (property === "display") value = DEFAULT_DISPLAY.get(node.tag) ?? "inline";
    else value = DEFAULTS[property];
    if (property === "height" || property === "width") {
      if (value === "auto" && node.tag === "svg" && node.attrs[property]) value = `${node.attrs[property]}px`;
    }
    result.set(property, value);
  }
  if (!parentMap) {
    activeStyleCache.set(node, {
      viewport: state.viewport, theme: state.theme,
      hover: state.hover, focusVisible: state.focusVisible, active: state.active, disabled: state.disabled,
      map: result,
    });
  }
  return result;
}

function styleOf(node, state) {
  return computedStyleMap(node, state);
}

function numericPixels(value, context) {
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(String(value).trim());
  if (match) return Number(match[1]);
  if (String(value).trim() === "0") return 0;
  throw new Error(`unsupported length in model: ${context ?? "?"}=${value}`);
}

function visible(node, state) {
  for (let current = node; current; current = current.parent) {
    if (styleOf(current, state).get("display") === "none") return false;
  }
  return true;
}

function walk(node, visit) {
  visit(node);
  for (const child of node.children) walk(child, visit);
}

function controlLabel(node) {
  return `${node.tag}${node.attrs.id ? `#${node.attrs.id}` : ""}${node.attrs.class ? `.${node.attrs.class.trim().replace(/\s+/g, ".")}` : ""}`;
}

function runModel(rules) {
  activeRules = rules;
  activeStyleCache = new WeakMap();
  let states = 0;
  let controlStates = 0;
  let iconStates = 0;
  let controlsSeen = 0;
  const docs = new Map(SPEC.themes.map((theme) => [theme, buildDocument(theme)]));
  const flagMasks = 1 << SPEC.flags.length;
  for (const viewport of SPEC.viewports) {
    for (const theme of SPEC.themes) {
      const doc = docs.get(theme);
      const controls = [];
      walk(doc, (node) => {
        if (["button", "select", "input"].includes(node.tag)) {
          if (node.tag === "input" && node.attrs.type !== "text") return;
          if (Object.hasOwn(node.attrs, "hidden")) return;
          if (node.parent?.attrs.class) {
            const ancestorsHaveToolbar = (() => {
              for (let current = node; current; current = current.parent) {
                if ((current.attrs.class ?? "").split(/\s+/).includes("toolbar") ||
                  (current.attrs.class ?? "").split(/\s+/).includes("chapterbar")) return true;
              }
              return false;
            })();
            if (ancestorsHaveToolbar) controls.push(node);
          }
        }
      });
      controlsSeen = controls.length;
      assert.equal(controls.length, 17, "all 17 toolbar/chapterbar controls are in the model");
      for (let mask = 0; mask < flagMasks; mask++) {
        const state = { viewport, theme };
        SPEC.flags.forEach((flag, bit) => { state[flag] = Boolean(mask & (1 << bit)); });
        states++;
        for (const control of controls) {
          if (!visible(control, state)) continue;
          controlStates++;
          const style = styleOf(control, state);
          const context = `${controlLabel(control)} at ${viewport}px (${theme}, flags=${mask})`;
          assert.equal(style.get("box-sizing"), "border-box", `border-box contract: ${context}`);
          const height = numericPixels(style.get("height"), `height ${context}`);
          const minHeight = style.get("min-height") === "none" ? 0 : numericPixels(style.get("min-height"), `min-height ${context}`);
          const maxHeight = style.get("max-height") === "none" ? Infinity : numericPixels(style.get("max-height"), `max-height ${context}`);
          const paddingTop = numericPixels(style.get("padding-top"), `padding-top ${context}`);
          const paddingBottom = numericPixels(style.get("padding-bottom"), `padding-bottom ${context}`);
          const borderTop = numericPixels(style.get("border-top-width"), `border-top ${context}`);
          const borderBottom = numericPixels(style.get("border-bottom-width"), `border-bottom ${context}`);
          const specifiedOuter = style.get("box-sizing") === "border-box"
            ? height
            : height + paddingTop + paddingBottom + borderTop + borderBottom;
          const usedOuter = Math.max(minHeight, Math.min(maxHeight, specifiedOuter));
          assert.equal(usedOuter, SPEC.controlHeight, `uniform control height: ${context}`);
          assert.ok(paddingTop + paddingBottom + borderTop + borderBottom < SPEC.controlHeight,
            `non-empty content box: ${context}`);
          if (control.tag === "button") {
            assert.ok(["inline-flex", "flex"].includes(style.get("display")), `button is flex-aligned: ${context}`);
            assert.equal(style.get("align-items"), "center", `button vertical centering: ${context}`);
            assert.equal(style.get("justify-content"), "center", `button horizontal centering: ${context}`);
            for (const child of control.children.filter((item) => item.tag === "svg")) {
              iconStates++;
              const iconStyle = styleOf(child, state);
              const iconWidth = numericPixels(iconStyle.get("width"), `icon width ${context}`);
              const iconHeight = numericPixels(iconStyle.get("height"), `icon height ${context}`);
              assert.equal(iconWidth, iconHeight, `square icon: ${context}`);
              assert.ok(iconWidth >= SPEC.minIconSize && iconWidth <= SPEC.maxIconSize,
                `icon uses the compact toolbar scale: ${context}`);
              assert.ok(iconHeight <= SPEC.controlHeight - paddingTop - paddingBottom - borderTop - borderBottom,
                `icon fits the control content box: ${context}`);
            }
          }
        }
      }
    }
  }
  return { states, controlStates, iconStates, controls: controlsSeen };
}

function expectRejected(source, label) {
  const rules = compileRules(source);
  assert.throws(() => runModel(rules), assert.AssertionError, `mutant should be rejected: ${label}`);
}

const result = runModel(compileRules(cssSource));

// Negative controls: each mutant changes only the property under test.
const heightMutant = cssSource.replace(
  /(\.toolbar button,\s*\.toolbar select,\s*\.toolbar input\[type="text"\],\s*\.chapterbar button,\s*\.chapterbar select\s*\{[^}]*?)height:\s*var\(--control-h\);/s,
  "$1height: 42px;",
);
assert.notEqual(heightMutant, cssSource, "height mutant must modify the shared rule");
expectRejected(heightMutant, "chapterbar/toolbar controls revert to inconsistent 42px height");

const iconMutant = cssSource.replace(
  ".menu button svg, .toolbar button svg, .chapterbar button svg {",
  ".menu button svg, .toolbar button svg {",
);
assert.notEqual(iconMutant, cssSource, "icon mutant must remove chapterbar from icon rule");
expectRejected(iconMutant, "chapterbar icon falls back to 24px presentation size");

const boxMutant = cssSource.replace("* { box-sizing: border-box; }", "* { box-sizing: content-box; }");
assert.notEqual(boxMutant, cssSource, "box-sizing mutant must modify the global reset");
expectRejected(boxMutant, "content-box adds padding/borders to the specified height");

console.log(JSON.stringify({
  model: "toolbar-chapterbar-control-height",
  method: "explicit finite-state CSS cascade and box-model check",
  specification: SPEC,
  result,
  rejectedMutants: 3,
  verdict: "PASS",
}, null, 2));
