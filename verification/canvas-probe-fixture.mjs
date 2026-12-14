// Minimal synchronous image data for existing geometry/drawing doubles.
export function withCanvasProbe(ctx) {
  let sample;
  const get = ctx.getImageData;
  const clear = ctx.clearRect;
  return Object.assign(ctx, {
    createImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData: (pixel) => { sample = pixel; },
    getImageData(...args) { return sample ?? get?.apply(this, args); },
    clearRect(...args) {
      if (sample) sample = undefined;
      else clear?.apply(this, args);
    },
  });
}
