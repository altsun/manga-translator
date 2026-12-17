# Cleanup: coverage, spill and repeat runs

Risk: L4 for accidentally replacing edits; L2 for the synthetic mask fixtures.
Run `node verification/ink-mask/cleanup-check.mjs` (also included by
`node verification/ink-mask/check.mjs`). No artwork or model download is needed.

## Pixel contract

For every non-empty binary 3×3 glyph at (12,9) on 32×24 opaque white, pale
halftone and black-rule scenes, let G be the black glyph coordinates authored
before detection. The admissible area A is G plus its Manhattan-distance-one
neighbors. The model requires G ⊆ paint ⊆ A. It exhausts 3 × (2⁹ − 1) = 1,533
cases through the production crop, sparse mask, fallback choice and path
builder. A contrasting marker reveals even writes to blank paper. All passed.
The labels, not the component detector, define G; both assume the same pixel
grid. On the 5×7 H witness, doing nothing leaves all 17 strokes and forcing
the geometric fallback touches protected pixels in every scene. Both negative
controls were detected. A fallback is **not** certified safe in general.

For real Canvas2D compositing, run `npm run serve` and open
`http://localhost:5173/verification/ink-mask/cleanup-browser.html`. Expect PASS.
The harness exercises `inpaintImage` with a local white output tensor in place
of ONNX inference; it blocks network fetches. It counts dark (max RGB < 128)
or non-opaque glyph pixels left, and changed RGBA pixels outside A. On Chromium
158, all three H scenes had 0/17 residual and 0/719 changed protected pixels.
White took the flat-fill route. Halftone and the line one white column from H
each used the model stub. Unlike the marker check, unchanged white-on-white
writes cannot be observed in these rendered pixels. Neither method measures
learned reconstruction quality, arbitrary artwork, touching outlines, rotated
regions or OCR accuracy. LaMa and the H-scene mask behavior are unchanged.

The harness also contains a page-number scene with a connected antialias band
(210 then 244 outside the one-pixel halo). On Chrome 159.0.8154.59 it reported
0/154 residual, 0 outside edits and the flat-paper route, while textured and
panel-rule scenes still used the model stub.

## Saved-raster contract

AI regenerates from the original; a previously applied brush is flattened
into the saved clean image and cannot reliably be identified separately.
Automatic work may never replace an existing raster. Explicit replacement
requires confirmation; declining leaves the saved image intact. Publication
requires a nonempty PNG from the encoder and the same project, attached page,
image, saved raster, keep policy and mask inputs. Neither route can publish during a project handoff.
Auto also requires nonblank active translations and a still-current automation snapshot
when supplied by the coordinator. With both processed and
skipped regions, automatic cleanup leaves the page retryable without encoding
a partial raster. Explicit cleanup can still save that partial result and
suggest using the brush for skipped regions. Failure leaves the current raster in place and unlocks
the UI; a transient failure can be retried. This is **not** a merge of edits:
confirming replacement discards prior applied brush edits.

The bounded checker runs the real handler with isolated UI, decoder, model
and encoder interfaces. Its independent decision table covers manual/auto,
prior raster, consent, translation state and 19 single-event outcomes (304
schedules, 26 first-attempt publications). All passed, including retries after
decode/encode failures and automatic partial cleanup. Removing confirmation,
the detached-page, project-handoff, current-raster, geometry, coordinator or
partial-result checks produced the intended publication failures (7/7
mutants rejected). This bounds publication to the observed comparison points;
it does not model arbitrary simultaneous events, storage failures, PNG byte
validity beyond the encoder contract, or a real user accepting the dialog.
To recover without accepting a replacement, cancel the dialog or retry after
a failed encode. To roll back the behavior, restore the prior handler and its
auto caller together; the file format is unchanged.
