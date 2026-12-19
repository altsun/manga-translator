# Sealed white-paper ring

**Property:** the new model-free route accepts a contour-checked glyph mask only with an entirely in-bounds, opaque, neutral near-white one-pixel donor ring and observed exact-white majority. It does not authorize pixels in the ring, gap, or contour. A conflicting/partial contour plan cannot enter the new route. The previous paper and model paths remain available. Persisted cleaned pixels are not rewritten by project import.

**Replay:** `node verification/balloon-fringe-paper/check-sealed.mjs` (also in `npm run verify:formal`). The independent oracle classifies a fixed two-row rectangle by geometry and exact-white cardinality, with 4,096 bounded assignments, every ring pixel vetoed individually using darkness, tint and alpha, and explicit geometry/length controls. The distant black contour tests the false veto that motivated the patch. No actual page pixels are part of the repository.

**Limits:** no general claim about whether OCR residues and original art can be distinguished. This is a finite gate model; model accuracy, OCR, translation, incorrect region geometry, textured backgrounds and previously saved cleanup are not proved. The private acceptance fixture is kept locally and evaluated separately in Chrome.

**Results:** 4,017 positive decisions and 79 majority rejections in the bounded model; all 64 explicit negative controls rejected. Local Chrome accepted all ten regions on the real regression page without the model; an independent edge-connected raster check found zero disconnected dark source pixels left in both reported white balloons, with zero changes outside their selected masks. No project archive was rewritten.
