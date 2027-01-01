import assert from 'node:assert/strict';
import { reconcileWorkspaceOcrEvidence, admitProjectOcrEvidence } from '../../src/ocr-evidence.js';
import { readFileSync } from 'node:fs';
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';
// new Function bodies see the global scope; expose the locale helpers there.
globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;

const workspaceSource = readFileSync(new URL('../../src/workspace.js', import.meta.url), 'utf8');
const editorSource = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');

async function verify(workspace, editor) {
  const start = workspace.indexOf('export async function importWorkspaceProject(');
  const first = editor.indexOf('async function retryDeferredRecovery(');
  const last = editor.indexOf('\nasync function activateProject(', first);
  assert(start >= 0 && first >= 0 && last > first);
  const importFactory = new Function(
    'archiveFormat', 'importLegacyProject', 'assertUniqueWorkspacePageIds', 'loadJSZip',
    'hydrateProject', 'uid', 'archiveDecodeBudget', 'decodeArchiveImage', 'Blob',
    'distrustImportedCleanupReview', 'reconcileWorkspaceOcrEvidence', 'admitProjectOcrEvidence',
    workspace.slice(start).replace('export async function', 'async function') + '\nreturn importWorkspaceProject;',
  );
  const retryFactory = new Function(
    'state', 'confirm', 'archiveDecodeBudget', 'decodeArchiveImage', 'Blob', 'commitHistory',
    'persistProject', 'reportAutosaveError', 'renderPages', 'renderResult', 'setStatus', 'dropCleanImage',
    editor.slice(first, last) + '\nreturn retryDeferredRecovery;',
  );
  class FixtureBlob { constructor(parts) { this.bytes = parts[0]; } }
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const region = { id: 'r', style: { eraseMode: 'text' }, cleanupReview: { status: 'pending' } };
  const faults = [];
  let cases = 0;

  for (const prior of [false, true]) {
    for (const lane of ['direct', 'global', 'editorSpent', 'editorUnattempted', 'editorShortened']) {
      for (const outcome of ['save', 'cancel', 'storageError']) {
        const isEditor = lane.startsWith('editor');
        if (!isEditor && outcome !== 'save') continue;
        cases++;
        const id = [prior, lane, outcome].join('/');
        const metadata = { version: 3, chapters: [
          { chapterFile: 'one.zip', pages: [{ id: 'a', width: 1, height: 1, regions: [region],
            reviewCleanFile: 'one.png', ...(prior ? { cleanupReviewRecoveryOmitted: true,
              cleanManualStrokes: [{ method: 'flat-brush' }] } : {}) }] },
          { chapterFile: 'two.zip', pages: [{ id: 'b', width: 1, height: 1, regions: [region],
            reviewCleanFile: 'two.png' }] },
        ] };
        const reads = { 'one.png': 0, 'two.png': 0 };
        let created = 0;
        const zip = { file(name) { return { async: async () => {
          if (Object.hasOwn(reads, name)) { reads[name]++; return name === 'one.png' ? [42] : [91]; }
          return name === 'one.zip' ? 'a' : 'b';
        } }; } };
        const budget = () => {
          const slot = created++;
          const f = async () => {
            if (slot === 0 && ['editorUnattempted', 'editorShortened'].includes(lane)) {
              throw Object.assign(new Error('fixture timeout'), { name: 'TimeoutError',
                unattempted: lane === 'editorUnattempted', shortened: lane === 'editorShortened' });
            }
            return { width: 1, height: 1 };
          };
          f.remaining = (slot === 0 && ['global', 'editorSpent'].includes(lane))
            || (slot === 2 && lane !== 'global') ? 0 : 1;
          return f;
        };
        const read = importFactory(async () => metadata,
          async (name) => ({ pages: [{ id: name, width: 1, height: 1, regions: [region], cleanBlob: null }] }),
          () => {}, async () => ({ loadAsync: async () => zip }), clone, () => 1, budget, () => {}, FixtureBlob,
          (project) => project, reconcileWorkspaceOcrEvidence, admitProjectOcrEvidence);
        const project = await read(null, () => {});
        const page = project.chapters[0].pages[0];
        const sibling = project.chapters[1].pages[0];
        const before = reads['one.png'];
        const messages = [];
        let saved = null, history = 0;
        if (isEditor) {
          const f = async () => ({ width: 1, height: 1 });
          f.remaining = 1;
          const retry = retryFactory(project, () => outcome !== 'cancel', () => f, () => {}, FixtureBlob,
            () => { history++; }, async (next) => {
              if (outcome === 'storageError') throw Error('fixture save rejected');
              saved = clone(next.chapters[0].pages[0]);
            }, () => {}, () => {}, () => {}, (_message, _error, success) => messages.push(success), () => {});
          await retry(project);
        }
        // Known-answer fixtures: admission can fill this archive's raster, never a lost historical layer.
        const admitted = outcome !== 'cancel';
        const expect = (pass, label) => { if (!pass) faults.push([id, label]); };
        expect(!!page.cleanupReviewRecoveryOmitted === (prior || !admitted), 'warning-mismatch');
        expect((page.cleanBlob?.bytes?.[0] ?? null) === (admitted ? 42 : null), 'raster-mismatch');
        expect(sibling.cleanBlob?.bytes?.[0] === 91 && !sibling.cleanupReviewRecoveryOmitted
          && reads['two.png'] === 1, 'sibling-mismatch');
        expect(!!page.cleanupReviewRecoveryDeferred === !admitted && before === (lane === 'editorSpent' ? 0 : 1)
          && history === (isEditor && admitted ? 1 : 0), 'defer/admit-history-mismatch');
        expect(saved ? !!saved.cleanupReviewRecoveryOmitted === prior && saved.cleanBlob.bytes[0] === 42
          : !isEditor || outcome !== 'save', 'durable-persistence-mismatch');
        if (outcome === 'storageError') expect(!saved && !messages.some(Boolean), 'false-save-success');
        if (outcome === 'cancel') expect(reads['one.png'] === before, 'cancelled-still-extracted');
      }
    }
  }
  return { cases, faults };
}

const verdict = await verify(workspaceSource, editorSource);
assert.equal(verdict.cases, 22);
assert.deepEqual(verdict.faults, []);
const mutations = [
  ['drop-provenance', workspaceSource.replace('pageId: page.id, entry, hadHistoricalOmission,', 'pageId: page.id, entry,'), editorSource],
  ['always-clear', workspaceSource, editorSource.replace('if (item.hadHistoricalOmission === false) ', '')],
  ['always-preserve', workspaceSource, editorSource.replace('if (item.hadHistoricalOmission === false) delete current.cleanupReviewRecoveryOmitted;', '')],
];
for (const [name, w, m] of mutations) {
  assert(w !== workspaceSource || m !== editorSource, name + ': target absent');
  const out = await verify(w, m);
  assert(out.faults.some(([, kind]) => kind === 'warning-mismatch'), name + ': not detected for intended reason');
  console.log(name + ': ' + out.faults.length + ' oracle mismatches');
}
console.log('PASS ' + verdict.cases + ' synthetic original/replacement recovery cases');
