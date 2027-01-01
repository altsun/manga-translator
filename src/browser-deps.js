import { uiTextIn } from "./ui-locale.js";
// These are pinned classic browser builds. Keep the action loader separate
// from model/worker assets, which retain their existing loading and cache paths.
export const browserPackages = Object.freeze({
  ort: Object.freeze({ packageName: "onnxruntime-web", version: "1.30.0", file: "ort.webgpu.min.js", cdn: true }),
  Tesseract: Object.freeze({ packageName: "tesseract.js", version: "7.0.0", file: "tesseract.min.js" }),
  JSZip: Object.freeze({ packageName: "jszip", version: "3.10.2", file: "jszip.min.js" }),
});

export function browserAssetName(spec, file = spec.file) {
  return spec.packageName + "-" + spec.version + "-" + file;
}

export function browserAssetUrl(spec, file) {
  return new URL("../vendor/" + browserAssetName(spec, file), import.meta.url).href;
}

export function createBrowserDependency(read, append) {
  let pending;
  return function load() {
    const present = read();
    if (present) return Promise.resolve(present);
    // JavaScript runs this assignment before any append microtask. Concurrent
    // actions see the same attempt, while a failed attempt remains retryable.
    if (!pending) {
      pending = Promise.resolve().then(append).then(() => {
        const value = read();
        if (!value) throw new Error(uiTextIn(null, "thu-vien-da-tai-nhung-khong-khoi-tao-duoc"));
        return value;
      }).finally(() => { pending = undefined; });
    }
    return pending;
  };
}

function browserDependency(key) {
  const spec = browserPackages[key];
  return createBrowserDependency(() => globalThis[key], () => new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error(uiTextIn(null, "khong-tim-thay") + spec.packageName + "."));
      return;
    }
    const script = document.createElement("script");
    script.crossOrigin = "anonymous";
    script.src = spec.cdn
      ? "https://cdn.jsdelivr.net/npm/" + spec.packageName + "@" + spec.version + "/dist/" + spec.file
      : browserAssetUrl(spec);
    script.onload = () => { script.remove(); resolve(); };
    script.onerror = () => {
      script.remove();
      reject(new Error(uiTextIn(null, "khong-tai-duoc") + spec.packageName + uiTextIn(null, "thu-lai")));
    };
    document.head.append(script);
  }));
}

export const loadOrt = browserDependency("ort");
export const loadTesseract = browserDependency("Tesseract");
export const loadJSZip = browserDependency("JSZip");
