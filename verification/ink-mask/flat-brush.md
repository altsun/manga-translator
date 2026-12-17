# Local flat-paper residue repair

This opt-in action is for saved clean rasters with faint leftover marks, such
as a gray copy of `101` under freshly typeset digits. Zoom in, choose **Cọ
tẩy**, paint just over the old digits on the original pane and include a
little clean paper, then choose **Dọn vệt trên nền trắng**. This action
does not call LaMa. Undo restores both the previous clean raster and the
unapplied stroke; Redo restores the repair. It does not change the source
page, region or translation. This feature intentionally does not infer where
residue came from or change automatic cleanup.

## L3 verification contract

The operation only accepts an existing cleaned raster of native page
dimensions. Creating the first clean raster would suppress the ordinary
erase overlays of unrelated regions. A selected crop near a **Giữ nguyên**
region is also rejected. A read or write on a stale page, original, brush,
clean raster or open project is not published.

The pure pixel policy lives in `src/flat-brush-policy.js` and is re-exported by
`src/flat-brush.js` for the editor action. It treats a source pixel as selected only when the
brush's red channel exceeds 127 (same threshold as the AI brush). A local
nonempty crop is admitted only if every selected pixel is opaque and
neutral (channel spread ≤8); each pixel in the adjacent external
8-neighborhood must be opaque near-white (minimum channel 245, channel
spread ≤4, and range ≤4 per channel across the ring). At least eight
unselected ring samples are required. A selection touching the sampling
edge is rejected rather than inferred beyond the page. The chosen observed
ring tone replaces only dark selected pixels; unchanged pixels include
everything outside the brush and highlighted pixels of light paper inside
it. A rejected operation neither mutates the input nor commits a partial
result, and does not fall back to a wider mask. A valid PNG and matching
editor state are required before recording the before/after undo pair.

Run `node --test test/flat-brush.test.js` (also included in `npm test`).
The bounded oracle enumerates all 511 nonempty subsets of an interior
3×3 brush stencil across eight independently authored color/alpha variants
(4,088 cases). Set membership and distance to those labels independently
define the whole expected output; materialized source colors and brush
threshold are shared assumptions. The checker detects widened writes and
a removed texture guard. The production handler is separately executed
with fault-injected decode/encoder/editor interfaces in 34 cases, including
absent clean raster, kept regions, successful publication and stale state.
Removal of active-page or kept-region protection triggers the intended
stale-write failure. Tests use synthetic inputs only.

The checks bound this operation, not neural reconstruction or arbitrary
color spaces. Color comparisons refer to decoded Canvas2D pixels, not
byte-identical PNG encoding or embedded color profiles. White-like,
near-neutral artwork under an intentional stroke can be changed; zoom in
and restrict the stroke to the residue. Textured, dark, colored or
translucent backgrounds, uneven outlines, and very large strokes are
outside the supported scope. Undo/Redo is editor-session history, not a
persisted backup of earlier rasters.
