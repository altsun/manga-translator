globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';
async () => {
  const ws = await import('/src/workspace.js');
  const { archiveDecodeBudget, decodeArchiveImage } = await import('/src/project.js');
  const { canResetPage, originalPage } = await import('/src/page-policy.js');
  const check = (ok, label) => { if (!ok) throw Error(label); };
  const encode = async blob => blob ? btoa(String.fromCharCode(...await blob.bytes())) : null;
  window.snapshot = () => Promise.all(current.chapters.map(async chapter => {
    check(chapter.pages.length === 1, 'unexpected pages');
    const p = chapter.pages[0];
    check(!p.cleanupReviewRecoveryMissing && !p.cleanManualStrokes, 'unsafe metadata');
    return [chapter.id, p.id, p.cleanupReviewRecoveryOmitted ?? false,
      p.cleanupReviewRecoveryDeferred ?? false, await encode(p.imageBlob),
      await encode(p.cleanBlob), p.regions[0]?.cleanupReview?.status ?? null];
  }));
  window.backup = async () => encode(await ws.exportWorkspaceProject(current));
  window.restore = async id => {
    window.current = await ws.loadProjectById(id);
    check(current?.id === id && !current.deferredRecovery, 'invalid checkpoint');
  };
  window.checkpoint = () => ws.persistProject(current).then(() => true);
  window.openZip = async (s, defer) => {
    const file = new Blob([Uint8Array.fromBase64(s)]);
    const decode = async (blob, limit) => {
      const size = await decodeArchiveImage(blob, limit);
      // Synthetic PNGs have filter 0 and unique red channels. Identify by decoded pixels.
      const img = await createImageBitmap(blob);
      const ctx = new OffscreenCanvas(1, 1).getContext('2d');
      ctx.drawImage(img, 0, 0);
      img.close();
      const red = ctx.getImageData(0, 0, 1, 1).data[0];
      if (red >= 128 && (red - 128) % 3 !== 2) {
        throw Object.assign(new Error('injected shortened budget'), { name: 'TimeoutError', shortened: true });
      }
      return size;
    };
    window.current = await ws.importWorkspaceProject(file, defer ? decode : undefined, { forLocalStorage: true });
    if (defer) check(current.deferredRecovery.length === current.chapters.length * 2 / 3 &&
      current.importWarnings.length === current.deferredRecovery.length, 'missing deferral');
  };
  // Enter the real reset callback with actual page policy, PNGs and IndexedDB.
  window.resetRecoveryPage = async (source, accept) => {
    const state = current;
    const first = state.pages[0];
    check(first === state.chapters[0].pages[0], 'reset must address the first chapter');
    state.activeId = first.id;
    const noop = () => {};
    const canceled = { cancel: noop };
    const snapshots = [];
    let persisted, prompts = 0;
    const names = { state, canResetPage, originalPage, activePage: () => state.pages[0],
      pageActionsBlocked: () => false, drag: null, drawStart: null, currentStroke: null,
      confirm: () => { prompts++; return accept; }, settlePendingTm: noop,
      cloneModel: s => ({ pages: [...s.pages] }), refresh: canceled, persistSoon: canceled,
      commitSoon: canceled, recordSnapshot: s => snapshots.push(s), dropCleanImage: noop,
      clearResultRaster: noop, leavePageEditModes: noop, imageDisplay: { rebind: () => true },
      els: { pageImg: null }, renderActive: noop, renderAll: noop, setStatus: noop,
      persistProject: s => (persisted = ws.persistProject(s)) };
    new Function(...Object.keys(names), 'projectDirty', 'selectedId', source + '\nresetActivePage();')(
      ...Object.values(names), false, first.id);
    check(prompts === 1 && snapshots.length === (accept ? 2 : 0), 'reset confirmation/history');
    check(Boolean(persisted) === accept, 'unconfirmed reset must not write');
    if (accept) {
      await persisted;
      check(snapshots[0].pages[0].cleanupReviewRecoveryOmitted === true &&
        !snapshots[1].pages[0].cleanupReviewRecoveryOmitted, 'reset history must show deliberate discard');
    }
  };
  window.attempt = async (source, mode) => {
    const events = [];
    let errors = 0, commits = 0, aborted = 0, prompts = 0;
    const noop = () => {};
    const env = { state: current, archiveDecodeBudget, decodeArchiveImage,
      confirm: () => { prompts++; return mode !== 'cancel'; },
      persistProject: ws.persistProject, commitHistory: () => commits++,
      reportAutosaveError: () => errors++, renderPages: noop, renderResult: noop, dropCleanImage: noop,
      setStatus: (msg, error, success) => events.push({msg, success}) };
    const retry = new Function(...Object.keys(env), source + '\nreturn retryDeferredRecovery;')(...Object.values(env));
    const put = IDBObjectStore.prototype.put;
    if (mode === 'abort') IDBObjectStore.prototype.put = function (...args) {
      const result = put.apply(this, args);
      if (args[0]?.chapters) { aborted++; this.transaction.abort(); }
      return result;
    };
    try { await retry(current); } finally { IDBObjectStore.prototype.put = put; }
    check(prompts === 1 && commits === Number(mode !== 'cancel'), 'prompt/history');
    if (mode === 'abort') {
      check(aborted === 1 && errors === 1 && !events.some(e => e.success) &&
        events.at(-1)?.msg.includes('chưa lưu được'), 'false save acknowledgement');
    } else {
      check(!errors && (mode === 'cancel' ? !events.length : events.at(-1)?.success), 'unexpected retry result');
    }
  };
}
