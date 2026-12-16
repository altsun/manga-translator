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
console.log({ model: "bounded editor dock", states, positive: 1, rejectedMutants: 3, verdict: "PASS" });

