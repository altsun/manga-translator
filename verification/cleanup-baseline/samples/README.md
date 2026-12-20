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

## Lettering outside a balloon

These two matched **160 × 104** supplemental examples use identical geometry
and opposite polarity. The target is the detached `BAM!` lettering, not the
ellipsis inside the balloon or the nearby action lines. They are not part of
`createCorpus()`, the 100-crop benchmark, or the reserved split.

| Fixture | Original | Expected clean raster | Pixel labels |
| --- | --- | --- | --- |
| Black lettering on white | ![outside-dark-on-light: source](outside-dark-on-light-source.png) | ![outside-dark-on-light: expected clean raster](outside-dark-on-light-expected.png) | ![outside-dark-on-light: pixel labels](outside-dark-on-light-labels.png) |
| White lettering on black | ![outside-light-on-dark: source](outside-light-on-dark-source.png) | ![outside-light-on-dark: expected clean raster](outside-light-on-dark-expected.png) | ![outside-light-on-dark: pixel labels](outside-light-on-dark-labels.png) |

In each pair, exactly **248 source pixels** differ from the expected raster,
and every changed pixel is marked cyan. The red balloon, ellipsis, border,
and action lines must stay unchanged. The two cases use identical labels.
The [manifest](manifest.json) provides the shared image size, target bounds
(zero-based `[x, y, width, height]`), label colors, and SHA-256 digests.
All six PNGs were independently decoded and checked (99,840 pixels in total).
These expected images are references, not app outputs or performance results.
