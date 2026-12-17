// Finite dock model: all allowed active-axis lengths, edge/center anchors,
// expanded/collapsed contents and scrollbar budgets. See SPEC.md.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const css = read("src/style.css");
const dock = read("index.html").split('id="centerBar"')[1].split('id="paneResult"')[0];
const buttons = [...dock.matchAll(/<button id="([^"]+)"/g)].map(m => m[1]);
assert.equal(buttons.length, 12);
assert.equal(buttons[0], "btnToolsCollapse");
const separators = dock.match(/class="cb-sep"/g).length;

// Read the actual size constants, not the expected minimum target sizes.
const rule = selector => {
  const start = css.indexOf("\n" + selector + " {");
  assert.notEqual(start, -1, selector);
  return css.slice(start, css.indexOf("}", start));
};
const px = (block, property) => {
  const value = block.match(new RegExp("(?:^|\\s)" + property + ": (\\d+)px"));
  assert.ok(value, property);
  return Number(value[1]);
};
const bounds = rule(".center-bar");
const inset = axis => {
  const value = bounds.match(new RegExp("max-" + axis + ": calc\\(100% - (\\d+)px\\)"));
  assert.ok(value, axis);
  return Number(value[1]);
};
assert.match(rule(".cb-panel"), /overflow-y: auto/);
assert.match(rule(".cb-panel > *, .cb-group > button"), /flex: none/);
assert.match(rule(".brush-bar"), /overflow-x: auto/);
assert.doesNotMatch(rule(".brush-bar"), /position:\s*(absolute|fixed)/);
assert.match(rule(".stage-wrap"), /container-type: inline-size/);

// Connect the horizontal reachability assumption to both actual media rules.
// This deliberately reads flat declarations, not the full browser cascade.
function horizontalDockRules(stylesheet) {
  const clean = stylesheet.replace(/\/\*[\s\S]*?\*\//g, "");
  return [
    ["mobile", "@media (max-width: 860px)", ".cb-panel"],
    ["desktop", "@media (min-width: 861px)", ".center-bar.pos-top .cb-panel, .center-bar.pos-bottom .cb-panel"],
  ].map(([name, media, selector]) => {
    const matches = [];
    for (const [, header, contents] of clean.matchAll(/(@media[^{]+?)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      if (header.trim() !== media) continue;
      for (const [block, selectors, declarations] of contents.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (selectors.trim() === selector && /(?:^|;)\s*flex-direction:\s*row\s*;/.test(declarations)) {
          matches.push({ name, block, declarations });
        }
      }
    }
    assert.equal(matches.length, 1, name + ": expected one horizontal dock rule");
    return matches[0];
  });
}

function verifyHorizontalDockScrolling(stylesheet) {
  for (const { name, declarations } of horizontalDockRules(stylesheet)) {
    const overflow = [...declarations.matchAll(/(?:^|;)\s*(overflow(?:-x)?)\s*:\s*([^;]+)/g)]
      .map(([, property, value]) => [property, value.trim()]);
    assert.ok(overflow.length === 1 && overflow[0][0] === "overflow-x" && overflow[0][1] === "auto",
      name + ": dock must allow horizontal scrolling");
  }
}

verifyHorizontalDockScrolling(css);
const uncommentedCss = css.replace(/\/\*[\s\S]*?\*\//g, "");
for (const { name, block } of horizontalDockRules(uncommentedCss)) {
  const mutatedBlock = block.replace(/overflow-x:\s*auto/, "overflow-x: hidden");
  const mutated = uncommentedCss.replace(block, mutatedBlock);
  assert.notEqual(mutated, uncommentedCss, name + ": negative control must change the CSS");
  assert.throws(() => verifyHorizontalDockScrolling(mutated),
    { message: name + ": dock must allow horizontal scrolling" });
}

const horizontal = css.match(/\.cb-panel button \{ width: (\d+)px; height: (\d+)px; \}/g);
assert.equal(horizontal.length, 2);
assert.equal(horizontal[0], horizontal[1]);
const layouts = [
  { axis: "width", min: 320, max: 1920, margin: inset("width"),
    button: px(horizontal[0], "width"), toggle: px(rule(".cb-panel .tools-collapse"), "width"), gap: 5 },
  { axis: "height", min: 104, max: 1080, margin: inset("height"),
    button: px(rule(".center-bar button"), "height"), toggle: px(rule(".cb-panel .tools-collapse"), "height"), gap: 6 },
];

// Independent reachability oracle: a control interval [a,b] is fully reachable iff
// the allowed scroll range intersects [b - visible, a]. No scroll strategy assumed.
function verify(layout, pane, anchor, collapsed, gutter) {
  const { button, toggle, margin, gap } = layout;
  const sizes = collapsed ? [toggle] : [toggle, ...buttons.slice(1).map(() => button)];
  // Flatten the group with conservative padding; account for dividers and checkbox.
  const extra = collapsed ? 0 : 12 + separators * (1 + gap) + 72 + gap;
  const content = sizes.reduce((s, n) => s + n + gap, -gap) + extra;
  const outer = Math.min(content + 18, pane - margin);
  const origin = anchor === "start" ? 8 : anchor === "end" ? pane - outer - 8 : (pane - outer) / 2;
  assert.ok(origin >= 8 && origin + outer <= pane - 8, "dock escapes pane inset");
  const visible = outer - 18 - (outer < content + 18 ? gutter : 0);
  const maxScroll = Math.max(0, content - visible);
  let a = 0;
  for (const [i, size] of sizes.entries()) {
    assert.ok(size >= (i ? 30 : 22), "tool shrank");
    const b = a + size;
    assert.ok(Math.max(0, b - visible) <= Math.min(a, maxScroll), "unreachable tool");
    a = b + gap;
  }
}

let states = 0;
for (const layout of layouts)
  for (let pane = layout.min; pane <= layout.max; pane++)
    for (const anchor of ["start", "center", "end"])
      for (const collapsed of [true, false])
        for (const gutter of [0, 10, 16]) {
          verify(layout, pane, anchor, collapsed, gutter);
          states++;
        }

const witness = patch => verify({ ...layouts[0], ...patch }, 320, "end", false, 10);
witness({ button: 30, margin: 16 });
assert.throws(() => witness({ margin: 0 }), /dock escapes pane inset/);
assert.throws(() => witness({ button: 14 }), /tool shrank/);
assert.throws(() => witness({ margin: 270 }), /unreachable tool/);
console.log({ model: "bounded editor dock", states, positive: 1, horizontalCssModes: 2, rejectedMutants: 5, verdict: "PASS" });

