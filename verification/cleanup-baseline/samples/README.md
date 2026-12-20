# Synthetic cleanup examples

These 96 × 72 PNGs are documentation snapshots of three **development**
fixtures from [the deterministic corpus](../corpus.mjs). They contain no
real manga art, project files, translation text, or reserved fixture images.
The application and CI do not load these screenshots; CI uses the corpus.

| Fixture | Original | Expected clean raster | Pixel labels |
| --- | --- | --- | --- |
| Plain balloon | ![plain-dev-01: source](plain-dev-01-source.png) | ![plain-dev-01: expected clean raster](plain-dev-01-expected.png) | ![plain-dev-01: independently labelled pixels](plain-dev-01-labels.png) |
| Lettering next to line art | ![adjacent-art-dev-01: source](adjacent-art-dev-01-source.png) | ![adjacent-art-dev-01: expected clean raster](adjacent-art-dev-01-expected.png) | ![adjacent-art-dev-01: independently labelled pixels](adjacent-art-dev-01-labels.png) |
| Screen tone | ![screentone-dev-01: source](screentone-dev-01-source.png) | ![screentone-dev-01: expected clean raster](screentone-dev-01-expected.png) | ![screentone-dev-01: independently labelled pixels](screentone-dev-01-labels.png) |

- **Original** is the exact input raster. Use it to exercise image cleanup.
- **Expected** is the ground-truth synthetic raster, **not** an app-generated
  result or an assertion that either cleanup method handles screen tone.
- **Pixel labels:** cyan marks source lettering to erase, red marks protected
  pixels that must stay unchanged, and charcoal marks the remaining pixels.

Use fixture IDs with `createCorpus({ split: "dev" })` in `corpus.mjs` to
recover exact masks and detector geometry. This is the preferred starting
point for automated comparison; opening a PNG alone does not reconstruct
its region geometry. See [baseline numbers](../BASELINE.md) and
[the line-mask experiment](../LINE-MASK.md) for measured output and limits.

The manifest records PNG SHA-256 digests (including duplicate label content
where masks are identical). All nine PNGs independently decoded to the
exact corpus pixels: 62,208 pixels total, with no ancillary chunks.
The [corpus verifier](../check-corpus.mjs) still validates the authoritative
fixture partition and raster invariants.
