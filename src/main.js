import { loadJSZip } from "./browser-deps.js";
import {
  clamp,
  loadImage,
  download,
  canvasToBlob,
  debounce,
  escapeHtml,
  containsPoint,
  center,
  nextFrame,
  uid,
  TOOLS_POSITIONS,
  normalizeToolsPosition,
  normalizeHexColor,
} from "./util.js";
import { detect, CLASS_LABEL_VI, clearDetector } from "./detector.js";
import { splitImageTextDetectionRows } from "./detection-rows.js";
import { preserveTrailingNumber } from "./translation-text.js";
import {
  ADDRESS_GROUPS,
  ENFORCEMENT_MODES,
  FIDELITY_LEVELS,
  FORMALITY_LEVELS,
  HONORIFIC_MODES,
  LOCALIZATION_LEVELS,
  POLITENESS_LEVELS,
  PROFILE_TEXT_TYPES,
  PROFILE_TEXT_TYPE_LABELS,
  STYLE_PRESETS,
  acceptProfileWarningGroup,
  actionableProfileWarnings,
  activeProfileWarnings,
  buildProfilePromptGuidance,
  glossarySignature,
  groupProfileWarnings,
  isProfileWarningExcepted,
  markProfileStale,
  mergeProfileDraft,
  normalizeGlossaryEntries,
  normalizeProfileMetadata,
  normalizeTranslationProfile,
  preserveManualChapterNotes,
  profileChangeImpact,
  profileDiffSummary,
  profileValidationErrors,
  resolveAddressRule,
  validateRegionTranslation,
} from "./translation-profile.js";
import { recognize, ocrCanvas } from "./ocr.js";
import { captureOcrContext, prepareOcrEvidence, publishOcrSource, pageOcrMap,
  clearOcrEvidence, clearProjectOcrEvidence, prunePageOcrEvidence } from "./ocr-evidence.js";
import { DIRECTIONS, translateBatch } from "./translate.js";
import {
  geminiContextMaskRects,
  geminiProfileAssistant,
  geminiTranslatePage,
  listGeminiModels,
} from "./gemini.js";
import {
  geminiTargets,
  geminiVisualKeys,
  normalizeGeminiKeyedMap,
  translateGeminiTargets,
} from "./gemini-batch.js";
import { sameGeminiHeartMarks } from "./gemini-hearts.js";
import {
  automaticMessage,
  clearCleanupRetry,
  markCleanupRetry,
  needsAutomation,
  needsAutoOcr,
  processAutomaticPage,
} from "./automation.js";
import { applyUiLocale, getActiveUiLocale, readUiLocale, resolveUiLocale, writeUiLocale, uiText, uiTextCanonical, uiTemplateCanonical, uiTextIn, uiTemplate } from "./ui-locale.js";
import { APP_VERSION } from "./version.js";
import { BUILD_COMMIT } from "./build-info.js";
import {
  buildRegions,
  makeRegion,
  FONT_FAMILIES,
  selectableFontFamilies,
  fontFamilyForDirection,
  isForeignToVietnamese,
  fontFamilyName,
  defaultStyle,
  effectiveTextSize,
  enableCustomTextStyle,
  regionSize,
  regionCenter,
  pageTranslationPlacement,
  pageTranslationRegion,
  pinTranslationPosition,
  regionAngleDeg,
  regionBounds,
  rectCorners,
  rectangleDimensions,
  pathShape,
} from "./regions.js";
import { VIETNAMESE_TEXT_CODEPOINTS, fontDataSupportsVietnamese } from "./font-coverage.js";
import { findFontMatchesInImage, fontMatchText } from "./font-match-browser.js";
import { applyFontMatchToRegion, autoFontEnabled } from "./font-match.js";
import { clearManualStyleLocks, markManualStyleKey } from "./source-style.js";
import {
  TYPOGRAPHY_POLICY_VERSION,
  clearDetectedStyleLocks,
  migrateRegionTypographyPolicy,
  reconcileTypography,
  typographyHasOverrides,
} from "./typography-policy.js";
import { createProjectOpenGate, prepareSavedProject } from "./project-open.js";
import { createImageDisplayGate } from "./image-display.js";
import { nestedLabelDuplicates } from "./nested-labels.js";
import { paintOverlayFills, renderPage, exportPageBlob, makeThumb, computeLayout, layoutFrameRegion, tableTitleLayouts, pageCanvasContext, assertPageCanvasAlive } from "./render.js";
import { previewRasterSize, downsamplePreview } from "./preview-downsample.js";
import {
  inpaintImage,
  inpaintRaster,
  inpaintRasterWindow,
  clearInpaintModel,
} from "./inpaint.js";
import { shapeFor } from "./cleanup-policy.js";
import {
  cleanupReviewCrop,
  cleanupReviewRegionGeometry,
  cleanupReviewShapeBounds,
  cleanupReviewShapeCrop,
  cleanupReviewShapesOverlap,
  invalidateOverlappingCleanupReviews,
  isValidCleanupReviewShape,
  mergeCleanupReviewPixels,
  recordCleanupReviewOutcomes,
} from "./cleanup-review.js";
import { flatBrushBounds, repairFlatBrush } from "./flat-brush.js";
import {
  brushCommitSource,
  brushPointFromClient,
  brushPreviewVisible,
  isBrushSurface,
} from "./brush-surface.js";
import { autoUppercaseEnabled, effectiveTextTransform } from "./text-case.js";
import {
  canResetPage,
  originalPage,
  keepOriginalEnabled,
  pageMatchesFilter,
  pageRenderPolicy,
  pageStatus,
} from "./page-policy.js";
import {
  archiveDecodeBudget,
  createPageFromBlob,
  decodeArchiveImage,
  normalizeStoredStyle,
} from "./project.js";
import {
  activeChapter,
  addManualChapter,
  chapterIsComplete,
  chapterMissingCount,
  chapterPageCount,
  createReaderProject,
  ensureManualChapter,
  makeProject,
  switchChapter,
} from "./workspace-model.js";
import {
  deleteProjectById,
  exportWorkspaceProject,
  importWorkspaceProject,
  listProjectSummaries,
  loadProjectById,
  persistProject as persistWorkspaceProject,
  restoreWorkspace,
  setLastProjectId,
} from "./workspace.js";
import { createSaveIndicator } from "./save-indicator.js";
import { captureSinglePage, verifySinglePageRasters } from "./single-page-export.js";
import {
  parseTransferLaunchHash,
  redeemTransfer,
  TransferHttpError,
} from "./transfer-client.js";
import {
  importReaderChapters,
} from "./transfer-import.js";
import {
  buildReaderFeedbackLayer,
  parseReaderFeedbackHash,
  resolveReaderFeedbackTarget,
} from "./reader-feedback.js";
import {
  imageFailureMessage,
  imageFetchError,
  imageHttpError,
  isRetryableImageError,
  retryDelayMs,
} from "./image-fetch.js";

const $ = (id) => document.getElementById(id);
const els = {
  projectName: $("projectName"),
  btnLibrary: $("btnLibrary"),
  libraryModal: $("libraryModal"),
  libraryList: $("libraryList"),
  libraryClose: $("libraryClose"),
  libraryNew: $("libraryNew"),
  libraryOpenFile: $("libraryOpenFile"),
  libraryStatus: $("libraryStatus"),
  chapterSelect: $("chapterSelect"),
  chapterSelectMain: $("chapterSelectMain"),
  btnNewChapter: $("btnNewChapter"),
  btnRenameChapter: $("btnRenameChapter"),
  btnDeleteChapter: $("btnDeleteChapter"),
  chapterStatus: $("chapterStatus"),
  btnKeepPage: $("btnKeepPage"),
  btnResetPage: $("btnResetPage"),
  btnCleanupReview: $("btnCleanupReview"),
  cleanupReviewModal: $("cleanupReviewModal"),
  cleanupReviewList: $("cleanupReviewList"),
  cleanupReviewStatus: $("cleanupReviewStatus"),
  cleanupReviewClose: $("cleanupReviewClose"),
  cleanupReviewDone: $("cleanupReviewDone"),
  btnKeepPageLabel: $("btnKeepPageLabel"),
  transferModal: $("transferModal"),
  transferTitle: $("transferTitle"),
  transferSummary: $("transferSummary"),
  transferTools: $("transferTools"),
  transferChapterList: $("transferChapterList"),
  transferStatus: $("transferStatus"),
  transferClose: $("transferClose"),
  transferCancel: $("transferCancel"),
  transferImport: $("transferImport"),
  transferSelectMissing: $("transferSelectMissing"),
  transferSelectAll: $("transferSelectAll"),
  transferSelectNone: $("transferSelectNone"),
  appVersion: $("appVersion"),
  menuVersion: $("menuVersion"),
  pageImg: $("pageImg"),
  stage: $("stage"),
  stageScroll: $("stageScroll"),
  overlay: $("overlay"),
  brushLayer: $("brushLayer"),
  resultBrushLayer: $("resultBrushLayer"),
  brushBar: $("brushBar"),
  brushSize: $("brushSize"),
  brushApply: $("brushApply"),
  brushClear: $("brushClear"),
  brushStrokeUndo: $("brushStrokeUndo"),
  brushDone: $("brushDone"),
  pagesList: $("pagesList"),
  regionList: $("regionList"),
  fields: $("fields"),
  globalFields: $("globalFields"),
  emptyHint: $("emptyHint"),
  status: $("status"),
  pageInfo: $("pageInfo"),
  threshold: $("threshold"),
  thresholdVal: $("thresholdVal"),
  ocrModeRegion: $("ocrModeRegion"),
  autoFontToggle: $("autoFontToggle"),
  webgpuToggle: $("webgpuToggle"),
  ocrLang: $("ocrLang"),
  btnTranslate: $("btnTranslate"),
  transDir: $("transDir"),
  transProvider: $("transProvider"),
  geminiKey: $("geminiKey"),
  btnKey: $("btnKey"),
  btnTogglePages: $("btnTogglePages"),
  btnToggleInspector: $("btnToggleInspector"),
  backdrop: $("backdrop"),
  resultEmpty: $("resultEmpty"),
  palettePop: $("palettePop"),
  keyModal: $("keyModal"),
  keyInput: $("keyInput"),
  keyStatus: $("keyStatus"),
  keySave: $("keySave"),
  keyCancel: $("keyCancel"),
  toolsPos: $("toolsPos"),
  btnToolsCollapse: $("btnToolsCollapse"),
  geminiModel: $("geminiModel"),
  geminiKeyRow: $("geminiKeyRow"),
  geminiModelRow: $("geminiModelRow"),
  geminiUsage: $("geminiUsage"),
  geminiCountdown: $("geminiCountdown"),
  geminiLimits: $("geminiLimits"),
  limRpm: $("limRpm"),
  limTpm: $("limTpm"),
  limRpd: $("limRpd"),
  fileInput: $("fileInput"),
  projectInput: $("projectInput"),
  dropzone: $("dropzone"),
  zoomSelect: $("zoomSelect"),
  showBoxes: $("showBoxes"),
  showRegionLabels: $("showRegionLabels"),
  resultRegions: $("resultRegions"),
  compareToggle: $("compareToggle"),
  cZoomIn: $("cZoomIn"),
  cZoomOut: $("cZoomOut"),
  cFit: $("cFit"),
  cShowBoxes: $("cShowBoxes"),
  panes: $("panes"),
  paneResult: $("paneResult"),
  resultScroll: $("resultScroll"),
  resultStage: $("resultStage"),
  resultCanvas: $("resultCanvas"),
  btnTheme: $("btnTheme"),
  btnMenu: $("btnMenu"),  uiLocale: $("uiLocale"),
  topMenu: $("topMenu"),
  btnAddUrl: $("btnAddUrl"),
  urlModal: $("urlModal"),
  urlInput: $("urlInput"),
  urlProxy: $("urlProxy"),
  urlJina: $("urlJina"),
  urlJinaKey: $("urlJinaKey"),
  urlStatus: $("urlStatus"),
  urlFetch: $("urlFetch"),
  urlExtract: $("urlExtract"),
  urlCancel: $("urlCancel"),
  btnProfile: $("btnProfile"),
  profileModal: $("profileModal"),
  profileClose: $("profileClose"),
  profileTabs: $("profileTabs"),
  profilePane: $("profilePane"),
  profileStatus: $("profileStatus"),
  profileCancel: $("profileCancel"),
  profileApply: $("profileApply"),
  btnGlossary: $("btnGlossary"),
  btnAuto: $("btnAuto"),
  btnAutoAll: $("btnAutoAll"),
  queueInfo: $("queueInfo"),
  queueText: $("queueText"),
  qbarFill: $("qbarFill"),
  queueStop: $("queueStop"),
  btnHelp: $("btnHelp"),
  helpModal: $("helpModal"),
  helpClose: $("helpClose"),
  glossaryModal: $("glossaryModal"),
  glossaryRows: $("glossaryRows"),
  glossaryAdd: $("glossaryAdd"),
  glossaryClose: $("glossaryClose"),
  glossaryImport: $("glossaryImport"),
  glossaryPaste: $("glossaryPaste"),
  glossaryStatus: $("glossaryStatus"),
  tabBtnGlossary: $("tabBtnGlossary"),
  tabBtnTm: $("tabBtnTm"),
  tabGlossary: $("tabGlossary"),
  tabTm: $("tabTm"),
  tmEnabled: $("tmEnabled"),
  tmSearch: $("tmSearch"),
  tmList: $("tmList"),
  tmCount: $("tmCount"),
  tmClear: $("tmClear"),
};

function refreshIcons() {
  try {
    window.lucide?.createIcons();
  } catch {
    /* ignore */
  }
}

// Undo/redo labels are injected by wire(), so they are refreshed here as well:
// initUiLocale() runs after wire() and a live locale switch must relabel them.
function refreshHistoryLabels() {
  const isMac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || globalThis.navigator?.userAgent || "");
  const mod = isMac ? "⌘" : "Ctrl+";
  const bu = document.getElementById?.("btnUndo");
  const br = document.getElementById?.("btnRedo");
  if (bu) bu.innerHTML = `<i data-lucide="undo-2"></i>${uiTextIn(null, "hoan-tac")} <span class="kbd">${mod}Z</span>`;
  if (br) br.innerHTML = `<i data-lucide="redo-2"></i>${uiTextIn(null, "lam-lai")} <span class="kbd">${mod}${isMac ? "⇧" : "Shift+"}Z</span>`;
  refreshIcons();
}

function applyUiLocaleSelection(locale) {
  const resolved = applyUiLocale(document, locale);
  if (els.uiLocale) els.uiLocale.value = resolved;
  renderThemeLabel(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  refreshChapterLocale();
  refreshPageKeepLabels();
  updatePageInfo();
  const fit = els.zoomSelect?.querySelector('option[value="fit"]');
  if (fit) fit.textContent = uiTextIn(null, "vua-khung-3");
  refreshHistoryLabels();
  // The inspector and profile panes are built from catalog lookups, so rebuild
  // the visible ones instead of leaving them in the previous language.
  // Renderers are guarded so a store-only harness can apply a locale without them.
  if (els.globalFields && typeof renderGlobalFields === "function") renderGlobalFields();
  if (els.fields && typeof renderFields === "function") renderFields();
  if (typeof profileDraft !== "undefined" && profileDraft && typeof renderProfilePane === "function") renderProfilePane();
  return resolved;
}

function initUiLocale() {
  const initial = readUiLocale();
  if (els.uiLocale) {
    els.uiLocale.value = initial;
    els.uiLocale.addEventListener("change", () => {
      const chosen = writeUiLocale(els.uiLocale.value);
      applyUiLocaleSelection(chosen);
    });
  }
  return applyUiLocaleSelection(initial);
}

function applyTheme(mode) {
  const next = mode === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("mt-theme", next);
  } catch {
    /* ignore */
  }
  renderThemeLabel(next);
}

function renderThemeLabel(next) {
  if (els.btnTheme) {
    els.btnTheme.innerHTML =
      next === "dark"
        ? '<i data-lucide="sun"></i>' + uiTextIn(null, "nen-sang")
        : '<i data-lucide="moon"></i>' + uiTextIn(null, "nen-toi");
    els.btnTheme.title = next === "dark" ? uiTextIn(null, "chuyen-sang-giao-dien-sang-2") : uiTextIn(null, "chuyen-sang-giao-dien-toi-2");
    refreshIcons();
  }
}

let state = makeProject();
const saveIndicator = createSaveIndicator(({ status, failure, retry }) => {
  const label = $("workspaceSaveState");
  const button = $("btnRetrySave");
  const group = label.parentElement;
  const text = {
    unconfirmed: uiTextIn(null, "luu-cuc-bo-3"),
    dirty: uiTextIn(null, "thay-doi-chua-luu-2"),
    saving: uiTextIn(null, "dang-luu-2"),
    failed: uiTextIn(null, "thay-doi-chua-luu-2"),
    saved: uiTextIn(null, "da-luu-cuc-bo-2"),
  }[status];
  if (label.textContent !== text) label.textContent = text;
  group.dataset.state = status;
  label.title = failure?.message || text;
  button.hidden = !retry;
});
saveIndicator.activate(state);
let refusedRestoreDraft = null;
let refusedRestoreChapters = null;
function recoveryChapterSignature(project) {
  return JSON.stringify((project.chapters || []).map((chapter) =>
    [chapter.id, chapter.kind, chapter.title, chapter.number]));
}
function hasAuthoredWorkspaceContent(project) {
  return Boolean((project.name || "").trim() || projectRealPages(project).length
    || (project === refusedRestoreDraft && recoveryChapterSignature(project) !== refusedRestoreChapters)
    || [project.glossary, project.tm, project.styles, project.palette, project.profileHistory]
      .some((rows) => Array.isArray(rows) && rows.length));
}
async function persistProject(project, { explicit = false } = {}) {
  // Only an empty recovery draft can be skipped. Metadata refreshes are
  // not authored content; user work, including glossary rows, survives handoff.
  if (project === refusedRestoreDraft && !explicit && !hasAuthoredWorkspaceContent(project)) return;
  const ticket = saveIndicator.begin(project);
  try {
    await persistWorkspaceProject(project);
    if (project === refusedRestoreDraft) refusedRestoreDraft = null;
    return saveIndicator.settle(ticket);
  } catch (err) {
    saveIndicator.settle(ticket, err);
    if (saveIndicator.owns(ticket) && err?.name === "ProjectRevisionConflict") setStatus(err.message);
    throw err;
  }
}
let selectedId = null;
let drawMode = false;
let busy = false;
let bootDone;
const bootReady = new Promise((r) => (bootDone = r));

function cachedImage(cache, pageId, blob) {
  const entry = cache.get(pageId);
  if (entry && entry.blob === blob) return entry.promise;
  if (entry) dropCachedImage(cache, pageId);
  const url = URL.createObjectURL(blob);
  const pending = { blob, url };
  pending.promise = loadImage(url).then((img) => ({ img, url }), (err) => {
    if (cache.get(pageId) === pending) dropCachedImage(cache, pageId);
    throw err;
  });
  cache.set(pageId, pending);
  return pending.promise;
}

function dropCachedImage(cache, pageId) {
  const entry = cache.get(pageId);
  if (!entry) return;
  cache.delete(pageId);
  const release = () => URL.revokeObjectURL(entry.url);
  void entry.promise.then(release, release);
}

const imageCache = new Map();
function getPageImage(page) {
  return cachedImage(imageCache, page.id, page.imageBlob);
}
function dropPageImage(pageId) {
  dropCachedImage(imageCache, pageId);
}

const cleanCache = new Map();
function getCleanImage(page) {
  return page.cleanBlob ? cachedImage(cleanCache, page.id, page.cleanBlob) : null;
}
function dropCleanImage(pageId) {
  dropCachedImage(cleanCache, pageId);
}
async function workingImage(page) {
  if (page.cleanBlob) {
    const clean = await getCleanImage(page);
    return clean.img;
  }
  const { img } = await getPageImage(page);
  return img;
}

const activePage = () => state.pages.find((p) => p.id === state.activeId && !p.pending)
  || state.pages.find((p) => !p.pending) || null;
const activeRegion = () => activePage()?.regions.find((r) => r.id === selectedId) || null;
const translationDirection = () => state.settings.transDir || "en-vi";

// Các thuộc tính "kiểu chữ" áp dụng chung; vùng có custom=true thì giữ riêng.
function updateTransProviderUI() {
  const gem = (state.settings.transProvider || "offline") === "gemini";
  const cooling = geminiCooldownUntil > Date.now();
  if (els.geminiKeyRow) els.geminiKeyRow.style.display = gem ? "" : "none";
  if (els.geminiModelRow) els.geminiModelRow.style.display = gem ? "" : "none";
  if (els.geminiUsage) els.geminiUsage.style.display = gem ? "" : "none";
  if (els.geminiLimits) els.geminiLimits.style.display = gem ? "" : "none";
  if (els.geminiCountdown) els.geminiCountdown.style.display = gem && cooling ? "" : "none";
  if (els.btnTranslate) els.btnTranslate.disabled = busy || cooling;
  if (els.btnKey) els.btnKey.classList.toggle("hidden", !(gem && !geminiKeyReady()));
  syncOcrButton();
  updateGeminiUsageUI();
}

function openKeyModal() {
  if (!els.keyModal) return;
  els.keyStatus.textContent = "";
  els.keyInput.value = (els.geminiKey && els.geminiKey.value) || "";
  els.keyModal.classList.remove("hidden");
  els.keyInput.focus();
}
function closeKeyModal() {
  if (els.keyModal) els.keyModal.classList.add("hidden");
}
function saveKeyModal() {
  const val = (els.keyInput.value || "").trim();
  els.geminiKey.value = val;
  try {
    localStorage.setItem("mt-gemini-key", val);
  } catch {
    /* ignore */
  }
  updateTransProviderUI();
  persistSoon();
  if (val) {
    refreshGeminiModels();
    setStatus(uiTextIn(null, "da-luu-gemini-key-2"), false, true);
  } else {
    setStatus(uiTextIn(null, "da-xoa-gemini-key-2"));
  }
  closeKeyModal();
}

// OCR chỉ cần cho dịch Offline; khi dùng Gemini thì khoá lại (Gemini tự đọc chữ từ ảnh).
function syncOcrButton() {
  const gem = (state.settings.transProvider || "offline") === "gemini";
  const b = $("btnOcr");
  const sel = els.ocrLang;
  if (b) {
    b.disabled = busy || gem;
    b.style.display = gem ? "none" : "";
    b.title = gem
      ? uiTextIn(null, "khong-can-khi-dich-bang-gemini-gemini-doc-chu-tu-2")
      : uiTextIn(null, "ocr-co-ban-chi-hop-chu-sach-danh-may-chu-truyen--2");
  }
  if (sel) {
    sel.disabled = busy || gem;
    sel.style.display = gem ? "none" : "";
    sel.title = gem ? uiTextIn(null, "khong-can-khi-dung-gemini-2") : uiTextIn(null, "ngon-ngu-goc-cua-truyen-cho-ocr-3");
  }
}

function initGeminiLimitsUI() {
  const L = { rpm: 5, tpm: 250000, rpd: 20, ...(state.settings.geminiLimits || {}) };
  if (els.limRpm) els.limRpm.value = L.rpm;
  if (els.limTpm) els.limTpm.value = L.tpm;
  if (els.limRpd) els.limRpd.value = L.rpd;
}

function initTransUI() {
  els.transProvider.value = state.settings.transProvider || "offline";
  els.geminiModel.value = state.settings.geminiModel || els.geminiModel.value;
  try {
    els.geminiKey.value = localStorage.getItem("mt-gemini-key") || "";
  } catch {
    /* ignore */
  }
  updateTransProviderUI();
  initGeminiLimitsUI();
  updateGeminiUsageUI();
  if (els.geminiKey.value) refreshGeminiModels();
}

function parseDuration(str) {
  const m = /(?:([\d.]+)h)?(?:([\d.]+)m)?(?:([\d.]+)s)?/.exec(str || "");
  if (!m) return 0;
  const h = parseFloat(m[1] || "0");
  const mi = parseFloat(m[2] || "0");
  const s = parseFloat(m[3] || "0");
  return Math.round(((h * 60 + mi) * 60 + s) * 1000);
}

const GEMINI_USAGE_KEY = "mt-gemini-usage";
const todayKey = () => new Date().toISOString().slice(0, 10);
function loadGeminiUsage() {
  try {
    const u = JSON.parse(localStorage.getItem(GEMINI_USAGE_KEY) || "null");
    if (u && u.date === todayKey() && Array.isArray(u.events)) return u;
  } catch {
    /* ignore */
  }
  return { date: todayKey(), events: [] };
}
function saveGeminiUsage(u) {
  try {
    localStorage.setItem(GEMINI_USAGE_KEY, JSON.stringify(u));
  } catch {
    /* ignore */
  }
}
function addGeminiUsage(usage) {
  const u = loadGeminiUsage();
  u.events.push({ t: Date.now(), pt: usage?.promptTokenCount || 0, ot: usage?.candidatesTokenCount || 0 });
  saveGeminiUsage(u);
  updateGeminiUsageUI();
}
function geminiStats() {
  const u = loadGeminiUsage();
  const now = Date.now();
  const last60 = u.events.filter((e) => now - e.t < 60000);
  return {
    rpm: last60.length,
    tpm: last60.reduce((a, e) => a + e.pt + e.ot, 0),
    rpd: u.events.length,
  };
}
const fmtCount = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}K` : String(n));
function updateGeminiUsageUI() {
  if (!els.geminiUsage) return;
  const s = geminiStats();
  const L = { rpm: 5, tpm: 250000, rpd: 20, ...(state.settings.geminiLimits || {}) };
  const over = s.rpm >= L.rpm || s.tpm >= L.tpm || s.rpd >= L.rpd;
  const near = s.rpm >= L.rpm * 0.8 || s.tpm >= L.tpm * 0.8 || s.rpd >= L.rpd * 0.8;
  els.geminiUsage.style.color = over ? "var(--danger)" : near ? "#d97706" : "";
  els.geminiUsage.textContent = uiTemplate("da-dung-rpd-0-1-rpm-2-3-tpm-4-5", undefined, s.rpd, L.rpd, s.rpm, L.rpm, fmtCount(s.tpm), fmtCount(L.tpm));
}

const GEMINI_COOLDOWN_KEY = "mt-gemini-cooldown";
let geminiCooldownUntil = 0;
let geminiCooldownTimer = null;
function startGeminiCooldown(ms) {
  if (!ms || ms <= 0) return;
  geminiCooldownUntil = Date.now() + ms;
  try {
    localStorage.setItem(GEMINI_COOLDOWN_KEY, String(geminiCooldownUntil));
  } catch {
    /* ignore */
  }
  clearInterval(geminiCooldownTimer);
  const tick = () => {
    const left = geminiCooldownUntil - Date.now();
    if (left <= 0) {
      clearInterval(geminiCooldownTimer);
      geminiCooldownTimer = null;
      geminiCooldownUntil = 0;
      try {
        localStorage.removeItem(GEMINI_COOLDOWN_KEY);
      } catch {
        /* ignore */
      }
      if (els.geminiCountdown) els.geminiCountdown.style.display = "none";
      els.btnTranslate.disabled = busy;
      setStatus(uiTextIn(null, "gemini-da-het-thoi-gian-cho-co-the-dich-lai-2"), false, true);
      return;
    }
    const s = Math.ceil(left / 1000);
    const hh = Math.floor(s / 3600);
    const mm = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    const txt = `${hh ? hh + "h" : ""}${mm ? mm + "m" : ""}${ss}s`;
    if (els.geminiCountdown) {
      els.geminiCountdown.style.display = "";
      els.geminiCountdown.textContent = uiTemplate("gemini-bi-gioi-han-thu-lai-sau-0", undefined, txt);
    }
    els.btnTranslate.disabled = true;
  };
  tick();
  geminiCooldownTimer = setInterval(tick, 1000);
}
function restoreGeminiCooldown() {
  try {
    const until = Number(localStorage.getItem(GEMINI_COOLDOWN_KEY) || 0);
    if (until > Date.now()) startGeminiCooldown(until - Date.now());
  } catch {
    /* ignore */
  }
}

// Ưu tiên model có free tier (tránh bản premium/omni bị limit 0). Flash-Lite free RPD cao.
const GEMINI_FREE_PREFERENCE = [
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-flash-latest",
  "gemini-2.0-flash-lite",
  "gemini-1.5-flash",
];
// Gợi ý hạn mức free tier theo model (có thể chỉnh tay trong menu).
function suggestLimitsForModel(id = "") {
  if (/flash-lite|lite/i.test(id)) return { rpm: 15, tpm: 250000, rpd: 500 };
  if (/flash/i.test(id)) return { rpm: 5, tpm: 250000, rpd: 20 };
  return null;
}
function pickDefaultGeminiModel(models) {
  for (const id of GEMINI_FREE_PREFERENCE) {
    if (models.some((m) => m.id === id)) return id;
  }
  const flash = models.filter((m) => /flash/i.test(m.id) && !/(pro|omni|ultra|8b)/i.test(m.id));
  return flash[0]?.id || models[0]?.id || "";
}
function applySuggestedLimits(modelId) {
  const lim = suggestLimitsForModel(modelId);
  if (!lim) return;
  state.settings.geminiLimits = lim;
  if (els.limRpm) els.limRpm.value = lim.rpm;
  if (els.limTpm) els.limTpm.value = lim.tpm;
  if (els.limRpd) els.limRpd.value = lim.rpd;
  updateGeminiUsageUI();
}

let geminiModelsLoaded = false;
async function refreshGeminiModels() {
  const project = state;
  const key = (els.geminiKey.value || "").trim();
  if (!key) return;
  try {
    const models = await listGeminiModels(key);
    if (state !== project || !models.length) return;
    const keep = state.settings.geminiModel;
    els.geminiModel.innerHTML = models
      .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)} (${escapeHtml(m.id)})</option>`)
      .join("");
    const chosen = models.some((m) => m.id === keep) ? keep : pickDefaultGeminiModel(models);
    els.geminiModel.value = chosen;
    state.settings.geminiModel = chosen;
    if (chosen !== keep) applySuggestedLimits(chosen);
    geminiModelsLoaded = true;
    persistSoon();
  } catch (err) {
    if (state === project) setStatus(uiTemplate("khong-lay-duoc-danh-sach-model-gemini-0", undefined, err.message));
  }
}

const APP_DEFAULT_STYLE_SIZE = 24;
const globalTextStyle = () => state.settings.style;
const appTextStyle = () => defaultStyle(APP_DEFAULT_STYLE_SIZE);

function syncRegionCustom(r) {
  r.custom = typographyHasOverrides(r.style);
}

function reconcileRegionTypography(r) {
  if (!r?.style) return 0;
  const changed = reconcileTypography(r.style, {
    appDefault: appTextStyle(),
    projectDefault: globalTextStyle(),
  });
  syncRegionCustom(r);
  return changed;
}

function reconcileProjectTypography() {
  let changed = 0;
  for (const page of state.pages || []) {
    for (const region of page.regions || []) changed += reconcileRegionTypography(region);
  }
  return changed;
}

function applyGlobalToRegion(r) {
  if (!r.style) r.style = defaultStyle(r.h || APP_DEFAULT_STYLE_SIZE);
  clearManualStyleLocks(r.style);
  clearDetectedStyleLocks(r.style);
  delete r.style.fontMatchSource;
  r.style.typographyPolicyVersion = TYPOGRAPHY_POLICY_VERSION;
  reconcileRegionTypography(r);
  r.custom = false;
}

// Kiểu chữ nhanh (preset): CHỈ các thuộc tính kiểu chữ, không gồm cài đặt xoá nền.
const PRESET_KEYS = [
  "family", "size", "weight", "italic", "textTransform", "autoUppercase", "color", "align", "valign",
  "lineHeight", "autoFit", "outline", "outlineColor", "outlineWidth", "prefix", "suffix",
];
const presetId = () => `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
function pickPresetStyle(style) {
  const o = {};
  for (const k of PRESET_KEYS) o[k] = style[k];
  return o;
}
// Vùng đang "mang" preset nào? (khớp đủ các thuộc tính kiểu chữ)
function matchingPreset(r) {
  if (!r.custom) return null;
  return (state.styles || []).find((p) => PRESET_KEYS.every((k) => (r.style[k] ?? "") === (p.style[k] ?? ""))) || null;
}
function applyPresetToRegion(r, preset) {
  enableCustomTextStyle(r, globalTextStyle().size);
  r.style.typographyPolicyVersion = TYPOGRAPHY_POLICY_VERSION;
  for (const k of PRESET_KEYS) {
    if (preset.style[k] === undefined) continue;
    r.style[k] = preset.style[k];
    markManualStyleKey(r.style, k);
  }
  delete r.style.styleMatchSource;
  r.style.family = fontFamilyForDirection(r.style.family, translationDirection());
  r.style.fontMatchSource = fontMatchText(r);
  r.custom = typographyHasOverrides(r.style);
  renderFields();
  refresh();
  schedulePersist();
  setStatus(uiTemplate("da-ap-kieu-0", undefined, preset.name), false, true);
}
function savePresetFromCurrent(r) {
  const name = (prompt(uiTextIn(null, "ten-kieu-chu-2"), "") || "").trim();
  if (!name) return;
  if (!state.styles) state.styles = [];
      if (!state.palette) state.palette = [];
  state.styles.push({ id: presetId(), name, style: pickPresetStyle({ ...r.style, size: effectiveTextSize(r, globalTextStyle().size) }) });
  renderFields();
  schedulePersist();
  setStatus(uiTemplate("da-luu-kieu-0", undefined, name), false, true);
}
function deletePreset(id) {
  state.styles = (state.styles || []).filter((s) => s.id !== id);
  renderFields();
  schedulePersist();
  setStatus(uiTextIn(null, "da-xoa-kieu-chu-2"));
}

function fontStack(name) {
  const n = String(name).trim().replace(/['"]/g, "");
  return `'${n}', 'Be Vietnam Pro', sans-serif`;
}
function customFontName(family) {
  const n = fontFamilyName(family);
  return FONT_FAMILIES.some((f) => fontFamilyName(f.value) === n) ? "" : n;
}

function setAutoFontSetting(enabled, { persist = true } = {}) {
  state.settings.autoFont = !!enabled;
  if (els.autoFontToggle) els.autoFontToggle.checked = state.settings.autoFont;
  const globalToggle = els.globalFields?.querySelector("#gAutoFont");
  if (globalToggle) globalToggle.checked = state.settings.autoFont;
  if (persist) persistSoon();
}

function applyFontMatches(matches, { forceStyle = false } = {}) {
  let changed = 0;
  for (const match of matches) changed += applyFontMatchToRegion(
    match.region, match, globalTextStyle().size, { forceStyle },
  );
  return changed;
}

async function applyAutoFontMatches(page, image, regions, { canPublish, onlyStale = true } = {}) {
  if (!autoFontEnabled(state.settings)) return { matches: [], eligible: 0, changed: 0 };
  const found = await findFontMatchesInImage(image, regions, { onlyStale, yieldBetween: nextFrame });
  if (canPublish && !canPublish()) return { matches: [], eligible: 0, changed: 0 };
  return { ...found, changed: applyFontMatches(found.matches) };
}

async function matchFontsInteractive(regions = null, { forceStyle = true } = {}) {
  const page = activePage();
  if (!page || busy) return;
  if (keepOriginalEnabled(page)) {
    setStatus(uiTextIn(null, "trang-dang-duoc-giu-nguyen-bo-che-do-giu-nguyen--9"));
    return;
  }
  const targets = regions || page.regions;
  if (!targets.some((region) => fontMatchText(region))) {
    setStatus(uiTextIn(null, "can-co-nguyen-van-ocr-hoac-nhap-tay-de-so-khop-f"));
    return;
  }
  const project = state;
  setBusy(true);
  try {
    const { img } = await getPageImage(page);
    setStatus(uiTextIn(null, "dang-so-khop-net-chu-voi-ban-goc"), true);
    const found = await findFontMatchesInImage(img, targets, {
      onlyStale: false,
      yieldBetween: nextFrame,
    });
    if (state !== project || !project.pages.includes(page)) return;
    if (!found.matches.length) {
      setStatus(uiTextIn(null, "khong-du-net-chu-latin-ro-de-so-khop-font-giu-ng"));
      return;
    }
    const changed = applyFontMatches(found.matches, { forceStyle });
    opUI();
    schedulePersist();
    const pick = found.matches.find((match) => match.pick?.accepted)?.pick
      || found.matches[0].pick;
    const summary = targets.length === 1
      ? pick ? `${fontFamilyName(pick.family)} ${pick.weight}` : uiTextIn(null, "kieu-chu-goc")
      : uiTemplate("cho-0-1-vung", undefined, found.matches.length, found.eligible);
    setStatus(
      targets.length === 1
        ? pick?.accepted
          ? uiTemplate("da-tu-chon-0-theo-net-chu-goc-do-khop-1", undefined, summary, pick.confidence)
          : uiTextIn(null, "da-lay-mau-vien-va-do-nghieng-tu-ban-goc-font-hi")
        : (changed
            ? uiTemplate("da-tu-khop-kieu-chu-theo-ban-goc-0-doi-1-vung", undefined, summary, changed)
            : uiTemplate("da-tu-khop-kieu-chu-theo-ban-goc-0", undefined, summary)),
      false,
      true,
    );
  } catch (err) {
    console.error(err);
    setStatus(uiTemplate("loi-tu-khop-kieu-chu-0", undefined, err.message));
  } finally {
    setBusy(false);
  }
}

let localFontData = null;
const localFontVietnamSupport = new Map();

function localFontFamilyNames(fonts) {
  return [...new Set(fonts.map((font) => String(font.family || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
}

async function localFontNamesForDirection(fonts, direction) {
  if (!isForeignToVietnamese(direction)) return localFontFamilyNames(fonts);
  const families = new Map();
  for (const font of fonts) {
    const family = String(font.family || "").trim();
    if (!family || families.get(family) === true) continue;
    const key = font.postscriptName || `${family}\u0000${font.style || ""}`;
    let supported = localFontVietnamSupport.get(key);
    if (supported === undefined) {
      supported = await fontDataSupportsVietnamese(font);
      localFontVietnamSupport.set(key, supported);
    }
    families.set(family, supported);
  }
  return [...families].filter(([, supported]) => supported).map(([family]) => family)
    .sort((a, b) => a.localeCompare(b));
}

function setLocalFontOptions(names) {
  const dl = document.getElementById("localFontsList");
  if (dl) dl.innerHTML = names.map((name) => `<option value="${escapeHtml(name)}"></option>`).join("");
}

async function refreshLocalFontOptions() {
  if (!localFontData) return [];
  for (;;) {
    const fonts = localFontData;
    const direction = translationDirection();
    const names = await localFontNamesForDirection(fonts, direction);
    if (fonts !== localFontData || direction !== translationDirection()) continue;
    setLocalFontOptions(names);
    return names;
  }
}

async function loadLocalFonts() {
  if (!("queryLocalFonts" in window)) {
    throw new Error(uiTextIn(null, "trinh-duyet-khong-ho-tro-doc-font-trong-may-chi-"));
  }
  const fonts = await window.queryLocalFonts();
  localFontData = fonts;
  return await refreshLocalFontOptions();
}

function updateGlobalStyle(key, value) {
  if (key === "family") value = fontFamilyForDirection(value, translationDirection());
  if (key === "textTransform") state.settings.style.autoUppercase = false;
  state.settings.style[key] = value;
  reconcileProjectTypography();
  if (key === "textTransform") {
    const auto = els.globalFields.querySelector("#gAutoUppercase");
    if (auto) auto.checked = false;
  }
  if (key === "autoUppercase") {
    const select = els.globalFields.querySelector("#gTransform");
    if (select) select.disabled = value;
  }
  renderOverlay();
  renderRegionsList();
  renderFields();
  persistSoon();
}

function resetProjectStyle() {
  state.settings.style = defaultStyle(APP_DEFAULT_STYLE_SIZE);
  enforceTranslationFontPolicy();
  reconcileProjectTypography();
  renderGlobalFields();
  renderOverlay();
  renderRegionsList();
  renderFields();
  if (state.display.compare) renderResult();
  persistSoon();
  setStatus(uiTextIn(null, "da-khoi-phuc-kieu-chu-mac-dinh-cua-ung-dung-cho-"), false, true);
}

function enforceTranslationFontPolicy() {
  const direction = translationDirection();
  let changed = 0;
  const apply = (style) => {
    if (!style) return;
    const next = fontFamilyForDirection(style.family, direction);
    if (next === style.family) return;
    style.family = next;
    changed++;
  };
  apply(state.settings.style);
  for (const page of state.pages || []) {
    for (const region of page.regions || []) apply(region.style);
  }
  return changed;
}

function renderGlobalFields() {
  const g = globalTextStyle();
  const autoUppercase = autoUppercaseEnabled(g);
  const autoFont = autoFontEnabled(state.settings);
  const fontOptions = selectableFontFamilies(translationDirection()).map(
    (f) => `<option value="${escapeHtml(f.value)}" ${f.value === g.family ? "selected" : ""}>${f.label}</option>`,
  ).join("");
  els.globalFields.innerHTML = `
    <p class="muted" style="margin:0;font-size:11px;line-height:1.45">
      ${uiTextIn(null, "uu-tien-khi-hien-thi-chinh-tay-khop-ban-goc-mac-dinh")}
    </p>
    <div>
      <label>${uiTextIn(null, "mac-dinh-kieu-chu-cua-du-an")}</label>
      <select id="gFamily">${fontOptions}</select>
    </div>
    <div class="row">
      <input type="text" id="gFontCustom" list="localFontsList" placeholder="${uiTextIn(null, "font-tuy-chinh-2")}" value="${escapeHtml(customFontName(g.family))}"/>
      <button id="gFontPick" title="${uiTextIn(null, "chon-font-cai-trong-may-chrome-edge")}">${uiTextIn(null, "font-may")}</button>
    </div>
    <div class="region-actions">
      <button type="button" id="gFontAutoPage" style="flex:1" title="${uiTextIn(null, "so-khop-net-chu-goc-cho-moi-vung-co-nguyen-van-tren-trang-dang-xem")}">${uiTextIn(null, "tu-chon-font-giong-ban-goc-trang-nay")}</button>
      <button type="button" id="gResetStyle" title="${uiTextIn(null, "dua-mac-dinh-du-an-ve-kieu-chu-mac-dinh-cua-ung-dung")}">${uiTextIn(null, "mac-dinh-app")}</button>
    </div>
    <label class="inline" style="text-transform:none;color:var(--text)" title="${uiTextIn(null, "sau-ocr-hoac-gemini-doc-chu-tu-chon-font-tieng-viet")}">
      <input type="checkbox" id="gAutoFont" ${autoFont ? "checked" : ""}/> ${uiTextIn(null, "tu-chon-font-giong-ban-goc-sau-ocr")}
    </label>
    <div class="grid3">
      <div><label>${uiTextIn(null, "co-chu-toi-da-khi-tu-co")}</label><input type="number" id="gSize" min="7" max="160" value="${escapeHtml(g.size)}"/></div>
      <div><label>${uiTextIn(null, "kieu")}</label><select id="gWeight"><option value="400" ${g.weight === "400" ? "selected" : ""}>${uiTextIn(null, "thuong")}</option><option value="700" ${g.weight === "700" ? "selected" : ""}>${uiTextIn(null, "dam")}</option></select></div>
      <div><label>${uiTextIn(null, "mau")}</label><input type="color" id="gColor"/></div>
    </div>
    <div class="row">
      <div><label>${uiTextIn(null, "dang-chu-thu-cong")}</label><select id="gTransform" ${autoUppercase ? "disabled" : ""}>
        <option value="none" ${g.textTransform === "none" ? "selected" : ""}>${uiTextIn(null, "binh-thuong")}</option>
        <option value="uppercase" ${g.textTransform === "uppercase" ? "selected" : ""}>${uiTextIn(null, "in-hoa")}</option>
        <option value="lowercase" ${g.textTransform === "lowercase" ? "selected" : ""}>${uiTextIn(null, "in-thuong")}</option>
        <option value="capitalize" ${g.textTransform === "capitalize" ? "selected" : ""}>${uiTextIn(null, "viet-hoa")}</option>
      </select></div>
      <label class="inline" style="text-transform:none;color:var(--text);align-self:flex-end;padding-bottom:7px"><input type="checkbox" id="gItalic" ${g.italic ? "checked" : ""}/> ${uiTextIn(null, "in-nghieng")}</label>
    </div>
    <label class="inline" style="text-transform:none;color:var(--text)" title="${uiTextIn(null, "mac-dinh-theo-nguyen-van-cua-tung-vung")}">
      <input type="checkbox" id="gAutoUppercase" ${autoUppercase ? "checked" : ""}/> ${uiTextIn(null, "tu-dong-viet-hoa-theo-nguyen-van")}
    </label>
    <div class="row">
      <div><label>${uiTextIn(null, "ngang")}</label><select id="gAlign">
        <option value="left" ${g.align === "left" ? "selected" : ""}>${uiTextIn(null, "trai")}</option>
        <option value="center" ${g.align === "center" ? "selected" : ""}>${uiTextIn(null, "theo-anh-goc-neu-nhan-ra-cot")}</option>
        <option value="right" ${g.align === "right" ? "selected" : ""}>${uiTextIn(null, "phai")}</option>
      </select></div>
      <div><label>${uiTextIn(null, "doc")}</label><select id="gValign">
        <option value="top" ${g.valign === "top" ? "selected" : ""}>${uiTextIn(null, "tren")}</option>
        <option value="middle" ${g.valign === "middle" ? "selected" : ""}>${uiTextIn(null, "giua")}</option>
        <option value="bottom" ${g.valign === "bottom" ? "selected" : ""}>${uiTextIn(null, "duoi")}</option>
      </select></div>
    </div>
    <div class="row">
      <label class="inline" style="text-transform:none;color:var(--text);align-self:flex-end;padding-bottom:7px"><input type="checkbox" id="gAutoFit" ${g.autoFit ? "checked" : ""}/> ${uiTextIn(null, "tu-co-chu-cho-vua")}</label>
      <div><label>${uiTextIn(null, "gian-dong")}</label><input type="number" id="gLineHeight" min="0.8" max="2.5" step="0.05" value="${escapeHtml(g.lineHeight)}"/></div>
    </div>
    <div class="row">
      <label class="inline" style="text-transform:none;color:var(--text);align-self:flex-end;padding-bottom:7px"><input type="checkbox" id="gOutline" ${g.outline ? "checked" : ""}/> ${uiTextIn(null, "vien-chu")}</label>
      <div><label>${uiTextIn(null, "mau-vien")}</label><input type="color" id="gOutlineColor"/></div>
      <div><label>${uiTextIn(null, "do-day")}</label><input type="number" id="gOutlineWidth" min="0" max="10" value="${escapeHtml(g.outlineWidth || 2)}"/></div>
    </div>
    <div class="row">
      <div><label title="${uiTextIn(null, "them-ky-tu-truoc-ban-dich")}">${uiTextIn(null, "ky-tu-truoc")}</label><input type="text" id="gPrefix" maxlength="12" value="${escapeHtml(g.prefix || "")}" placeholder="—"/></div>
      <div><label title="${uiTextIn(null, "them-ky-tu-sau-ban-dich")}">${uiTextIn(null, "ky-tu-sau")}</label><input type="text" id="gSuffix" maxlength="12" value="${escapeHtml(g.suffix || "")}" placeholder="—"/></div>
    </div>`;

  els.globalFields.querySelector("#gColor").value = normalizeHexColor(g.color);
  els.globalFields.querySelector("#gOutlineColor").value = normalizeHexColor(g.outlineColor, "#ffffff");
  const on = (id, ev, fn) => els.globalFields.querySelector(id)?.addEventListener(ev, fn);
  on("#gFamily", "change", (e) => updateGlobalStyle("family", e.target.value));
  on("#gFontCustom", "change", (e) => {
    const n = e.target.value.trim();
    if (n) updateGlobalStyle("family", fontStack(n));
  });
  on("#gFontPick", "click", async () => {
    try {
      const names = await loadLocalFonts();
      els.globalFields.querySelector("#gFontCustom")?.focus();
      setStatus(names.length
        ? uiTextIn(null, "go-hoac-chon-font-tu-goi-y-2")
        : isForeignToVietnamese(translationDirection())
          ? uiTextIn(null, "khong-co-font-may-nao-ho-tro-du-chu-tieng-viet-2")
          : uiTextIn(null, "khong-tim-thay-font-tren-may-2"));
    } catch (err) {
      setStatus(err.message);
    }
  });
  on("#gFontAutoPage", "click", () => matchFontsInteractive());
  on("#gResetStyle", "click", resetProjectStyle);
  on("#gAutoFont", "change", (e) => setAutoFontSetting(e.target.checked));
  on("#gWeight", "change", (e) => updateGlobalStyle("weight", e.target.value));
  on("#gColor", "input", (e) => updateGlobalStyle("color", e.target.value));
  on("#gTransform", "change", (e) => updateGlobalStyle("textTransform", e.target.value));
  on("#gAutoUppercase", "change", (e) => updateGlobalStyle("autoUppercase", e.target.checked));
  on("#gItalic", "change", (e) => updateGlobalStyle("italic", e.target.checked));
  on("#gAlign", "change", (e) => updateGlobalStyle("align", e.target.value));
  on("#gValign", "change", (e) => updateGlobalStyle("valign", e.target.value));
  on("#gAutoFit", "change", (e) => updateGlobalStyle("autoFit", e.target.checked));
  on("#gLineHeight", "input", (e) => updateGlobalStyle("lineHeight", Math.max(0.8, Number(e.target.value) || g.lineHeight)));
  on("#gOutline", "change", (e) => updateGlobalStyle("outline", e.target.checked));
  on("#gOutlineColor", "input", (e) => updateGlobalStyle("outlineColor", e.target.value));
  on("#gOutlineWidth", "input", (e) => updateGlobalStyle("outlineWidth", Math.max(0, Number(e.target.value) || 0)));
  on("#gPrefix", "input", (e) => updateGlobalStyle("prefix", e.target.value));
  on("#gSuffix", "input", (e) => updateGlobalStyle("suffix", e.target.value));
  on("#gSize", "input", (e) => {
    updateGlobalStyle("size", Number(e.target.value) || g.size);
  });
}

function setStatus(msg, spinner = false, ok = false) {
  els.status.title = msg;
  els.status.innerHTML = `${spinner ? '<span class="spinner"></span>' : ""}<span style="${ok ? "color:var(--ok)" : ""}">${escapeHtml(
    msg,
  )}</span>`;
}

function setBusy(v) {
  busy = v;
  for (const id of ["btnDetect", "btnAuto", "btnOcr", "btnTranslate", "btnInpaint", "btnExportZip", "btnAddImages", "btnOpen"]) {
    const b = $(id);
    if (b) b.disabled = v;
  }
  syncOcrButton();
  syncPageKeepUI();
  if (typeof syncCleanupReviewButtons === "function") syncCleanupReviewButtons();
}

// Khi hàng đợi Tự động chạy nền: chỉ sửa dữ liệu, KHÔNG dựng lại UI (tránh cướp focus/nháy).
let bgMode = false;
function opUI() {
  prunePageOcrEvidence(activePage(),state.settings);
  if (bgMode) return;
  renderOverlay();
  renderRegionsList();
  renderFields();
  updatePageInfo();
  if (state.display.compare) renderResult();
}

// Áp lựa chọn engine (WebGPU) cho onnxruntime-web.
function applyEnginePref() {
  globalThis.__mtUseWebGPU = state.settings.webgpu !== false;
}
function applyToolsPos() {
  const bar = document.getElementById("centerBar");
  if (!bar) return;
  TOOLS_POSITIONS.forEach((p) => bar.classList.remove("pos-" + p));
  const pos = normalizeToolsPosition(state.settings.toolsPos);
  bar.classList.add("pos-" + pos);
  if (els.toolsPos) els.toolsPos.value = pos;
}
function resetOrtSessions() {
  try { clearDetector(); } catch { /* ignore */ }
  try { clearInpaintModel(); } catch { /* ignore */ }
}

// Gợi ý bước tiếp theo cho người mới (sau khi thêm ảnh đầu tiên).
let nudgedStart = false;
function nudgeStart() {
  if (nudgedStart) return;
  nudgedStart = true;
  setTimeout(() => {
    if (busy) return;
    setStatus(uiTextIn(null, "buoc-tiep-theo-bam-nhan-dien-de-tim-bong-bong-ro"), false, true);
    const b = $("btnDetect");
    if (b) {
      b.classList.add("pulse");
      setTimeout(() => b.classList.remove("pulse"), 5200);
    }
  }, 700);
}

let projectDirty = false;
const projectOpen = createProjectOpenGate();

/* ---------------- Undo / Redo ---------------- */
let history = [];
let hIndex = -1;
const HISTORY_LIMIT = 60;

function cloneModel(s) {
  return {
    name: s.name,
    activeId: s.activeId,
    settings: structuredClone(s.settings),
    glossary: structuredClone(s.glossary || []),
    tm: structuredClone(s.tm || []),
    styles: structuredClone(s.styles || []),
    palette: structuredClone(s.palette || []),
    translationProfile: structuredClone(normalizeTranslationProfile(s.translationProfile)),
    profileHistory: structuredClone(s.profileHistory || []),
    pages: s.pages.map((p) => ({
      ...p, // Includes pending reader slots, stable source IDs and indices.
      brushMask: p.brushMask ? structuredClone(p.brushMask) : null,
      ...(Object.hasOwn(p, "cleanManualStrokes")
        ? { cleanManualStrokes: p.cleanManualStrokes ? structuredClone(p.cleanManualStrokes) : null }
        : {}),
      keepOriginal: keepOriginalEnabled(p),
      thumb: null,
      regions: structuredClone(p.regions),
    })),
  };
}
function resetHistory() {
  commitSoon.cancel();
  history = [cloneModel(state)];
  hIndex = 0;
  updateUndoUI();
}
function commitHistory() {
  if (projectOpen.defer("history")) return;
  if (hIndex < 0) return resetHistory();
  recordSnapshot(cloneModel(state));
}
function recordSnapshot(snapshot) {
  history = history.slice(0, hIndex + 1);
  history.push(snapshot);
  if (history.length > HISTORY_LIMIT) history.shift();
  hIndex = history.length - 1;
  updateUndoUI();
}
const commitSoon = debounce(commitHistory, 500);

function renderAll() {
  renderGlobalFields();
  renderOverlay();
  renderRegionsList();
  renderFields();
  renderPages();
  updatePageInfo();
  renderBrush();
  if (state.display.compare) renderResult();
}
function applySnapshot(snap) {
  if (typeof cleanupReviewPage !== "undefined" && cleanupReviewPage) closeCleanupReview(true);
  updateUndoUI();
  const previousActive = activePage();
  const nextPages = new Map(snap.pages.map((p) => [p.id, p]));
  for (const p of state.pages) {
    const next = nextPages.get(p.id);
    if (!next || next.imageBlob !== p.imageBlob) dropPageImage(p.id);
    if (!next || next.cleanBlob !== p.cleanBlob) dropCleanImage(p.id);
  }
  const oldThumbs = new Map(state.pages.map((p) => [p.id, p.thumb]));
  state.name = snap.name;
  state.activeId = snap.activeId;
  state.settings = structuredClone(snap.settings);
  state.glossary = structuredClone(snap.glossary || []);
  state.tm = structuredClone(snap.tm || []);
  state.styles = structuredClone(snap.styles || []);
  state.palette = structuredClone(snap.palette || []);
  state.translationProfile = normalizeTranslationProfile(snap.translationProfile);
  state.profileHistory = structuredClone(snap.profileHistory || []);
  state.pages = snap.pages.map((p) => ({
    ...p, thumb: oldThumbs.get(p.id) || null,
    regions: structuredClone(p.regions),
    brushMask: p.brushMask ? structuredClone(p.brushMask) : null,
    ...(Object.hasOwn(p, "cleanManualStrokes")
      ? { cleanManualStrokes: p.cleanManualStrokes ? structuredClone(p.cleanManualStrokes) : null }
      : {}),
  }));
  enforceTranslationFontPolicy();
  els.projectName.value = state.name || "";
  if (!activeRegion()) selectedId = null;
  initTransUI();
  initGeminiLimitsUI();
  if (!imageDisplay.rebind(previousActive, activePage(), els.pageImg)) {
    void renderActive();
  }
  renderAll();
  for (const p of state.pages) queueThumb(p, els.pagesList.querySelector(`.page-thumb[data-id="${CSS.escape(p.id)}"] img`));
  persistProject(state).catch(reportAutosaveError);
}
function undo() {
  if (hIndex > 0) {
    hIndex--;
    applySnapshot(history[hIndex]);
    setStatus(uiTextIn(null, "hoan-tac-3"), false, true);
  }
}
function redo() {
  if (hIndex >= 0 && hIndex < history.length - 1) {
    hIndex++;
    applySnapshot(history[hIndex]);
    setStatus(uiTextIn(null, "lam-lai-3"), false, true);
  }
}
function updateUndoUI() {
  const u = $("btnUndo");
  const r = $("btnRedo");
  if (u) u.disabled = hIndex <= 0;
  if (r) r.disabled = hIndex >= history.length - 1;
}

function reportAutosaveError(err) {
  // Persistent UI belongs to the epoch-aware save wrapper, not a caller
  // whose rejection may arrive after a different project was opened.
  console.warn("persist failed", err);
}

function projectRealPages(project = state) {
  return (project.chapters || []).flatMap((chapter) => chapter.pages || []).filter((page) => !page.pending);
}

function chapterLabel(chapter, index = 0) {
  if (!chapter) return uiTextIn(null, "chua-co-chuong");
  if (chapter.title && chapter.title.trim()) return chapter.title.trim();
  if (chapter.number != null) return uiTemplate("chuong-0", undefined, chapter.number);
  return index ? uiTemplate("chuong-0-2", undefined, index + 1) : uiTextIn(null, "chuong-nhap-tay");
}

function chapterProgressLabel(chapter) {
  const total = chapter.pages.length;
  const missing = chapterMissingCount(chapter);
  if (chapter.kind === "reader") {
    if (!total) return uiTextIn(null, "chua-co-trang");
    if (missing) return uiTemplate("0-1-trang-thieu-2", undefined, total - missing, total, missing);
    return uiTemplate("0-trang-da-du", undefined, total);
  }
  return uiTemplate("0-trang", undefined, chapterPageCount(chapter));
}

function chapterOptionLabel(chapter, index) {
  const prefix = chapter.kind === "reader" ? "Reader" : uiTextIn(null, "nhap-tay");
  const missing = chapterMissingCount(chapter);
  return chapter.kind === "reader" && missing
    ? uiTemplate("0-1-thieu-2", undefined, prefix, chapterLabel(chapter, index), missing)
    : uiTemplate("0-1", undefined, prefix, chapterLabel(chapter, index));
}

function refreshChapterLocale() {
  const chapters = state.chapters || [];
  for (const select of [els.chapterSelect, els.chapterSelectMain]) {
    if (!select) continue;
    for (const option of select.options) {
      const index = chapters.findIndex((chapter) => chapter.id === option.value);
      if (index >= 0) option.textContent = chapterOptionLabel(chapters[index], index);
    }
  }
  const chapter = activeChapter(state);
  if (els.chapterStatus) {
    els.chapterStatus.textContent = chapter
      ? chapters.length > 1
        ? uiTemplate("0-1-2-chuong", undefined, chapterProgressLabel(chapter), chapters.indexOf(chapter) + 1, chapters.length)
        : chapterProgressLabel(chapter)
      : uiTextIn(null, "chua-co-chuong");
  }
}

function renderChaptersUI() {
  const chapters = state.chapters || [];
  for (const select of [els.chapterSelect, els.chapterSelectMain]) {
    if (!select) continue;
    select.replaceChildren();
    chapters.forEach((chapter, index) => {
      const option = document.createElement("option");
      option.value = chapter.id;
      option.textContent = chapterOptionLabel(chapter, index);
      option.selected = chapter.id === state.activeChapterId;
      select.appendChild(option);
    });
    select.disabled = !chapters.length;
  }
  refreshChapterLocale();
}

function cleanupRecoveryWarningMessages(project) {
  const warnings = [];
  for (const [chapterIndex, chapter] of (project?.chapters || []).entries()) {
    for (const [pageIndex, page] of (chapter.pages || []).entries()) {
      if (page.cleanupReviewRecoveryMissing || page.cleanupReviewRecoveryDeferred ||
          page.cleanupReviewRecoveryOmitted) {
        warnings.push(uiTemplate("chuong-0-trang-1-ban-sao-luu-thieu-nen-da-xoa-ch", undefined, chapterIndex + 1, pageIndex + 1));
      }
    }
  }
  return warnings;
}

async function retryDeferredRecovery(project) {
  const entries = project?.deferredRecovery || [];
  if (!entries.length) return;
  if (!confirm(uiTemplate("co-0-trang-chua-khoi-phuc-duoc-nen-da-xoa-do-gio", undefined, entries.length))) return;
  const budget = archiveDecodeBudget(decodeArchiveImage, { total: 20_000, perImage: 20_000 });
  let restored = 0;
  const recoveryKey = (page) => JSON.stringify({
    review: (page.regions || []).map((region) => region.cleanupReview ?? null),
    missing: page.cleanupReviewRecoveryMissing === true,
    deferred: page.cleanupReviewRecoveryDeferred === true,
    omitted: page.cleanupReviewRecoveryOmitted === true,
  });
  const finalize = async (failure = "") => {
    if (!restored) {
      if (failure) setStatus(failure);
      return;
    }
    if (project !== state) return;
    commitHistory();
    try {
      await persistProject(project);
    } catch (err) {
      reportAutosaveError(err);
      setStatus(uiTemplate("da-khoi-phuc-nen-cho-0-trang-trong-bo-nho-nhung-", undefined, restored));
      return;
    }
    renderPages();
    if (state.activeId) renderResult();
    setStatus(failure || uiTemplate("da-khoi-phuc-nen-da-xoa-cho-0-trang-tu-ban-sao-l", undefined, restored), false, !failure);
  };
  for (const item of entries) {
    if (project !== state || budget.remaining <= 0) break;
    const page = (project.chapters || []).flatMap((chapter) => chapter.pages || [])
      .find((candidate) => candidate.id === item.pageId);
    if (!page || !page.cleanupReviewRecoveryDeferred || page.cleanBlob) continue;
    const startClean = page.cleanBlob, startKey = recoveryKey(page);
    try {
      const bytes = await item.entry.async("uint8array");
      if (project !== state) break;
      if (budget.remaining <= 0) break;
      const blob = new Blob([bytes], { type: "image/png" });
      const size = await budget(blob);
      if (project !== state) break;
      const current = (project.chapters || []).flatMap((chapter) => chapter.pages || [])
        .find((candidate) => candidate.id === item.pageId);
      if (!current || current.cleanBlob !== startClean ||
          recoveryKey(current) !== startKey || !current.cleanupReviewRecoveryDeferred) {
        continue;
      }
      if (![size?.width, size?.height].every((value) => Number.isSafeInteger(value) && value > 0) ||
          size.width !== current.width || size.height !== current.height) {
        throw new Error(uiTextIn(null, "anh-nen-da-xoa-co-kich-thuoc-khong-khop-trang"));
      }
      current.cleanBlob = blob;
      delete current.cleanupReviewRecoveryMissing;
      delete current.cleanupReviewRecoveryDeferred;
      // A newly admitted raster does not restore earlier missing brush pixels.
      if (item.hadHistoricalOmission === false) delete current.cleanupReviewRecoveryOmitted;
      dropCleanImage(current.id);
      restored++;
    } catch (err) {
      if (err?.name === "TimeoutError") continue;
      await finalize(uiTemplate("khong-thu-lai-duoc-nen-da-xoa-0", undefined, err.message));
      return;
    }
  }
  await finalize();
}

async function activateProject(next, message = "", { rememberSelection = true, throwOnError = false } = {}) {
  if (!next) return;
  persistSoon.cancel();
  persistOnly.cancel();
  settlePendingTm(state);
  const previous = state;
  for (const page of projectRealPages(previous)) {
    dropPageImage(page.id);
    dropCleanImage(page.id);
  }
  state = next;
  saveIndicator.activate(state);
  if (!rememberSelection) {
    refusedRestoreDraft = next;
    refusedRestoreChapters = recoveryChapterSignature(next);
  }
  selectedId = null;
  projectDirty = false;
  closeDrawers();
  if (resultRaf !== null) cancelAnimationFrame(resultRaf);
  resultRaf = null;
  clearResultRaster();
  els.pagesList.replaceChildren();
  els.regionList.replaceChildren();
  els.fields.replaceChildren();
  els.overlay.replaceChildren();
  els.resultRegions.replaceChildren();
  els.pageImg.removeAttribute("src");
  els.pageInfo.textContent = "";
  state.settings.style = normalizeStoredStyle(state.settings.style, APP_DEFAULT_STYLE_SIZE);
  if (!state.styles) state.styles = [];
  if (!state.palette) state.palette = [];
  state.translationProfile = normalizeTranslationProfile(state.translationProfile);
  if (!Array.isArray(state.profileHistory)) state.profileHistory = [];
  state.glossary = normalizeGlossaryEntries(state.glossary);
  for (const page of state.pages || []) {
    for (const region of page.regions || []) {
      region.style = normalizeStoredStyle(region.style, region.h || APP_DEFAULT_STYLE_SIZE);
      migrateRegionTypographyPolicy(region, {
        appDefault: defaultStyle(region.h || APP_DEFAULT_STYLE_SIZE),
        projectDefault: state.settings.style,
      });
    }
  }
  enforceTranslationFontPolicy();
  revalidateProject();
  els.projectName.value = state.name || "";
  els.threshold.value = state.settings.threshold ?? 0.4;
  els.thresholdVal.textContent = Number(els.threshold.value).toFixed(2);
  els.ocrLang.value = state.settings.ocrLang || "jpn";
  els.transDir.value = state.settings.transDir || "en-vi";
  els.ocrModeRegion.checked = state.settings.ocrMode !== "page";
  setAutoFontSetting(autoFontEnabled(state.settings), { persist: false });
  els.webgpuToggle.checked = state.settings.webgpu !== false;
  els.showBoxes.checked = state.display.showBoxes !== false;
  renderChaptersUI();
  renderGlobalFields();
  initTransUI();
  initGeminiLimitsUI();
  applyCompareUI();
  applyToolsPos();
  await renderPages();
  await renderActive({ throwOnError });
  if (state.display.compare) {
    if (throwOnError) await renderResult({ throwOnError: true });
    else renderResult();
  }
  resetHistory();
  if (rememberSelection) setLastProjectId(state.id).catch(() => {});
  const recoveryWarnings = typeof cleanupRecoveryWarningMessages === "function"
    ? cleanupRecoveryWarningMessages(state) : [];
  if (recoveryWarnings.length) {
    const warning = uiTemplate("canh-bao-0-hay-giu-ban-sao-luu-goc-de-thu-lai-tr", undefined, recoveryWarnings.join(" "));
    setStatus(message ? `${message} ${warning}` : warning);
  } else if (message) setStatus(message, false, true);
  refreshIcons();
}

async function changeChapter(chapterId) {
  if (projectOpen.active || busy || !chapterId || chapterId === state.activeChapterId) return;
  settlePendingTm(state);
  switchChapter(state, chapterId);
  saveIndicator.touch(state);
  selectedId = null;
  closeDrawers();
  renderChaptersUI();
  resetHistory();
  await renderActive();
  renderPages();
  schedulePersist();
}

function addChapterInteractive() {
  const suggested = uiTemplateCanonical("chuong-0-3", state.chapters.filter((chapter) => chapter.kind === "manual").length + 1);
  const title = prompt(uiTextIn(null, "ten-chuong-nhap-tay-moi"), suggested);
  if (title === null) return;
  settlePendingTm(state);
  addManualChapter(state, title.trim() || suggested);
  selectedId = null;
  renderChaptersUI();
  resetHistory();
  renderActive();
  renderPages();
  schedulePersist();
  setStatus(uiTextIn(null, "da-tao-chuong-nhap-tay-moi"), false, true);
}

async function renameChapterInteractive() {
  const chapter = activeChapter(state);
  if (!chapter) return;
  const title = prompt(uiTextIn(null, "doi-ten-chuong"), chapter.title || "");
  if (title === null) return;
  chapter.title = title.trim() || chapter.title;
  renderChaptersUI();
  schedulePersist();
}

async function deleteChapterInteractive() {
  const chapter = activeChapter(state);
  if (!chapter) return;
  const real = chapter.pages.filter((page) => !page.pending);
  const translated = real.some((page) => (page.regions || []).some((region) => (region.text || "").trim()));
  if (!confirm(translated ? uiTemplate("xoa-chuong-0-khoi-project-1-chuong-nay-da-co-ban-dich-chua-xuat", undefined, chapterLabel(chapter)) : uiTemplate("xoa-chuong-0-khoi-project", undefined, chapterLabel(chapter)))) return;
  for (const page of real) {
    dropPageImage(page.id);
    dropCleanImage(page.id);
  }
  const at = state.chapters.findIndex((item) => item.id === chapter.id);
  state.chapters.splice(at, 1);
  saveIndicator.touch(state);
  if (!state.chapters.length) ensureManualChapter(state, uiTextCanonical("chuong-1"));
  else switchChapter(state, state.chapters[Math.min(at, state.chapters.length - 1)].id);
  selectedId = null;
  renderChaptersUI();
  resetHistory();
  await renderActive();
  renderPages();
  schedulePersist();
}

let libraryRenderToken = 0;
function closeLibrary() {
  els.libraryModal?.classList.add("hidden");
}

async function renderLibrary() {
  if (!els.libraryList) return;
  const token = ++libraryRenderToken;
  els.libraryStatus.textContent = uiTextIn(null, "dang-doc-thu-vien");
  let rows;
  try {
    rows = await listProjectSummaries();
  } catch (err) {
    if (token !== libraryRenderToken) return;
    els.libraryStatus.textContent = uiTemplate("khong-doc-duoc-thu-vien-0", undefined, err.message);
    return;
  }
  if (token !== libraryRenderToken) return;
  els.libraryStatus.textContent = `${rows.length} project`;
  els.libraryList.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("div");
    empty.className = "library-empty";
    empty.textContent = uiTextIn(null, "chua-co-project-nao-tao-project-trong-hoac-nhap-");
    els.libraryList.appendChild(empty);
    return;
  }
  for (const row of rows) {
    const card = document.createElement("article");
    card.className = `library-card${row.id === state.id ? " active" : ""}`;
    const title = document.createElement("h3");
    title.textContent = row.name || uiTextIn(null, "truyen-chua-dat-ten");
    const pill = document.createElement("span");
    pill.className = "pill";
    pill.textContent = row.source?.kind === "reader"
      ? `manga-reader · ${row.source.language?.toUpperCase() || "?"}`
      : uiTextIn(null, "cuc-bo-nhap-tay");
    const meta = document.createElement("div");
    meta.className = "meta";
    const updated = row.updatedAt ? new Date(row.updatedAt).toLocaleString("vi-VN") : "";
    meta.textContent = uiTemplate("0-1-trang-thieu-2-cap-nhat-3", undefined, row.chapterCount, row.pageCount,
      row.missingCount ? uiTemplate("0-1-thieu-2-trang", undefined, row.missingCount) : "",
      updated ? uiTemplate("0-cap-nhat-1", undefined, updated) : "");
    meta.style.whiteSpace = "pre-line";
    const actions = document.createElement("div");
    actions.className = "card-actions";
    const open = document.createElement("button");
    open.className = "primary open";
    open.textContent = row.id === state.id ? uiTextIn(null, "dang-mo") : uiTextIn(null, "mo-project-2");
    open.addEventListener("click", async () => {
      if (row.id === state.id) { closeLibrary(); return; }
      open.disabled = true;
      const outgoing = state;
      const epoch = saveIndicator.epoch();
      try {
        settlePendingTm(outgoing);
        if (hasAuthoredWorkspaceContent(outgoing) || saveIndicator.view().unsaved) await persistProject(outgoing);
        const next = await loadProjectById(row.id);
        if (!next) throw new Error(uiTextIn(null, "project-khong-con-ton-tai"));
        if (epoch !== saveIndicator.epoch() || (saveIndicator.view().unsaved &&
            !(outgoing === refusedRestoreDraft && !hasAuthoredWorkspaceContent(outgoing)))) {
          throw new Error(uiTextIn(null, "project-dang-mo-con-thay-doi-cho-luu-hay-luu-lai-2"));
        }
        closeLibrary();
        await activateProject(next, uiTemplate("da-mo-0", undefined, next.name || "project"));
      } catch (err) {
        els.libraryStatus.textContent = uiTemplate("loi-mo-project-0", undefined, err.message);
        open.disabled = false;
      }
    });
    const del = document.createElement("button");
    del.className = "danger";
    del.textContent = uiTextIn(null, "xoa");
    del.addEventListener("click", async () => {
      if (!confirm(uiTemplate("xoa-project-0-khoi-trinh-duyet-thao-tac-nay-khon", undefined, row.name))) return;
      try {
        await deleteProjectById(row.id);
        if (row.id === state.id) {
          const next = await restoreWorkspace();
          await activateProject(next || makeProject(), next ? "" : uiTextIn(null, "da-tao-project-moi"));
        }
        await renderLibrary();
      } catch (err) {
        els.libraryStatus.textContent = uiTemplate("loi-xoa-project-0", undefined, err.message);
      }
    });
    actions.append(open, del);
    card.append(title, pill, meta, actions);
    els.libraryList.appendChild(card);
  }
}

async function openLibrary() {
  els.topMenu?.classList.add("hidden");
  await renderLibrary();
  els.libraryModal?.classList.remove("hidden");
  refreshIcons();
}

/* ---------------- Chuyển truyện an toàn từ manga-reader ---------------- */

let transferManifest = null;
let transferProject = null;
let transferProjectExisted = false;
let transferSelected = new Set();
let transferBusy = false;
let transferGeneration = 0;

function readerChapterState(project, chapterId) {
  const chapter = project?.chapters.find((item) => item.kind === "reader" && item.sourceId === chapterId);
  if (!chapter) return { key: "missing", text: "", chapter: null };
  const total = chapter.pages.length;
  const missing = chapterMissingCount(chapter);
  if (chapterIsComplete(chapter)) return { key: "complete", text: uiTemplate("da-co-du-0-trang", undefined, total), chapter };
  if (missing) return { key: "partial", text: uiTemplate("thieu-0-1-trang", undefined, missing, total), chapter };
  return { key: "partial", text: uiTemplate("chua-du-du-lieu-0-trang", undefined, total), chapter };
}

function updateTransferControls() {
  const count = transferSelected.size;
  if (els.transferImport) {
    els.transferImport.disabled = transferBusy || !transferManifest || count === 0;
    els.transferImport.textContent = transferBusy
      ? uiTextIn(null, "dang-nhap")
      : count ? uiTemplate("tai-0-chuong-da-chon", undefined, count) : uiTextIn(null, "chon-chuong-de-tai");
  }
  for (const button of [els.transferSelectAll, els.transferSelectMissing, els.transferSelectNone]) {
    if (button) button.disabled = transferBusy || !transferManifest;
  }
  if (els.transferClose) els.transferClose.disabled = transferBusy;
  if (els.transferCancel) els.transferCancel.disabled = transferBusy;
}

function renderTransferPicker() {
  if (!transferManifest || !els.transferChapterList) return;
  els.transferChapterList.replaceChildren();
  for (const chapter of transferManifest.chapters) {
    const state = readerChapterState(transferProject, chapter.id);
    const row = document.createElement("label");
    row.className = `transfer-row${transferBusy ? " disabled" : ""}`;
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = chapter.id;
    input.checked = transferSelected.has(chapter.id);
    input.disabled = transferBusy;
    input.addEventListener("change", () => {
      if (input.checked) transferSelected.add(chapter.id);
      else transferSelected.delete(chapter.id);
      updateTransferControls();
    });
    const title = document.createElement("span");
    title.className = "title";
    title.textContent = chapter.title || (chapter.number != null ? uiTemplate("chuong-0-4", undefined, chapter.number) : uiTextIn(null, "chuong-2"));
    const status = document.createElement("span");
    status.className = `state ${state.key === "complete" ? "complete" : state.key === "partial" ? "partial" : ""}`;
    status.textContent = state.chapter
      ? state.text
      : uiTemplate("0-trang-chua-nhap", undefined, chapter.pageCount);
    row.append(input, title, status);
    els.transferChapterList.appendChild(row);
  }
  updateTransferControls();
}

function showTransferMessage(message, tone = "") {
  if (!els.transferStatus) return;
  els.transferStatus.textContent = message || "";
  els.transferStatus.classList.toggle("error", tone === "error");
}

function openTransferModal() {
  transferGeneration++;
  transferManifest = null;
  transferProject = null;
  transferProjectExisted = false;
  transferSelected = new Set();
  transferBusy = false;
  els.transferTitle.textContent = uiTextIn(null, "nhap-tu-manga-reader-2");
  els.transferSummary.textContent = uiTextIn(null, "dang-xac-minh-lien-ket-chuyen-2");
  els.transferChapterList.replaceChildren();
  els.transferTools.classList.add("hidden");
  showTransferMessage("");
  els.transferModal.classList.remove("hidden");
  updateTransferControls();
}

function closeTransferModal() {
  if (transferBusy) return;
  transferGeneration++;
  els.transferModal.classList.add("hidden");
  showTransferMessage("");
  transferManifest = null;
  transferProject = null;
  transferSelected = new Set();
}

async function prepareTransferProject(manifest) {
  const candidate = createReaderProject({
    readerUrl: manifest.readerUrl,
    mangaSlug: manifest.manga.slug,
    language: manifest.language,
    name: manifest.manga.title,
  });
  const existing = await loadProjectById(candidate.id);
  if (existing) {
    if (!(existing.name || "").trim() && manifest.manga.title) existing.name = manifest.manga.title;
    return { project: existing, existing: true };
  }
  return { project: candidate, existing: false };
}

function isWorkspaceIdentityConflict(err) {
  return err?.code === "workspace-duplicate-page-id";
}

function showTransferDestinationRecovery(err, { staleOpen = false } = {}) {
  // A refused lookup ends this transfer. Do not keep a redeemed session or
  // schedule a later takeover of the editor.
  transferManifest = null;
  transferProject = null;
  transferProjectExisted = false;
  transferSelected = new Set();
  els.transferTitle.textContent = uiTextIn(null, "chua-mo-duoc-project-cuc-bo");
  els.transferSummary.textContent = staleOpen
    ? uiTextIn(null, "lien-ket-da-xac-minh-nhung-cua-so-nay-dang-mo-ba")
    : err?.code === "reader-outgoing-save-pending"
      ? uiTextIn(null, "project-dang-mo-con-thay-doi-cho-luu-trinh-dich-")
      : isWorkspaceIdentityConflict(err)
      ? uiTextIn(null, "lien-ket-da-xac-minh-nhung-project-trong-trinh-d")
      : uiTextIn(null, "lien-ket-da-xac-minh-nhung-chua-doc-duoc-du-lieu");
  els.transferChapterList.replaceChildren();
  els.transferTools.classList.add("hidden");
  showTransferMessage(uiTextIn(null, "hay-luu-hoac-xuat-cac-thay-doi-dang-mo-kiem-tra-"), "error");
  updateTransferControls();
}

function isStaleOpenTransferDestination(project, existing) {
  return !existing && state !== project && state.id === project.id;
}

// Freeze editor interaction while checkpointing. Reload even when the
// pre-checkpoint destination has the same ID as the outgoing editor object.
async function activateReaderDestination(project, existing, generation, nameHint = "") {
  if (generation !== transferGeneration) return null;
  if (state === project) return project;
  if (!projectOpen.begin()) throw new Error(uiTextIn(null, "dang-mo-project-khac-hay-luu-cong-viec-va-tao-li"));
  const outgoing = state;
  const wasInert = document.body.inert;
  let ready = null;
  document.body.inert = true;
  projectOpen.seal();
  try {
    settlePendingTm(outgoing);
    await persistProject(outgoing);
    if (generation !== transferGeneration || state !== outgoing) return null;
    const next = existing ? await loadProjectById(project.id) : project;
    if (generation !== transferGeneration || state !== outgoing) return null;
    if (!next) throw new Error(uiTextIn(null, "project-dich-khong-con-trong-thu-vien"));
    if (!(next.name || "").trim() && nameHint) next.name = nameHint;
    // Deferrals still belong to the outgoing editor at this exact point.
    // Do not turn them into writes to the new destination. The importer
    // already checkpoints a newly selected destination before chapter work.
    if (projectOpen.hasDeferred) {
      throw Object.assign(new Error(uiTextIn(null, "project-dang-mo-co-thay-doi-cho-luu")), { code: "reader-outgoing-save-pending" });
    }
    // activateProject changes state before its first await. Keep the gate
    // in saving phase while the new editor renders so new deferrals survive.
    await activateProject(next, uiTextIn(null, "dang-mo-project-tu-manga-reader"));
    if (state !== next) return null;
    ready = next;
    return next;
  } finally {
    const pending = projectOpen.finish();
    document.body.inert = wasInert;
    // A refused checkpoint keeps old work on its original editor. Replay
    // destination work only after activation completed on that same object.
    if (state === outgoing || (ready && state === ready)) {
      if (pending.includes("save")) void schedulePersist();
      else {
        if (pending.includes("metadata")) persistOnly();
        if (pending.includes("history")) commitSoon();
      }
    }
  }
}

async function openRedeemedTransfer(manifest, generation) {
  if (generation !== transferGeneration) return;
  let prepared;
  try {
    prepared = await prepareTransferProject(manifest);
  } catch (err) {
    if (generation !== transferGeneration) return;
    showTransferDestinationRecovery(err);
    return;
  }
  if (generation !== transferGeneration) return;
  let { project, existing } = prepared;
  if (isStaleOpenTransferDestination(project, existing)) {
    showTransferDestinationRecovery(null, { staleOpen: true });
    return;
  }
  if (existing) {
    try {
      project = await activateReaderDestination(project, true, generation, manifest.manga.title);
    } catch (err) {
      if (generation === transferGeneration) showTransferDestinationRecovery(err);
      return;
    }
    if (!project || generation !== transferGeneration) return;
  }
  showTransferMessage("");
  transferManifest = manifest;
  transferProject = project;
  transferProjectExisted = existing;
  const initial = manifest.chapters.filter((chapter) => {
    const status = readerChapterState(project, chapter.id);
    return status.key !== "complete";
  }).map((chapter) => chapter.id);
  transferSelected = new Set(initial);
  if (manifest.focusChapter && manifest.chapters.some((chapter) => chapter.id === manifest.focusChapter)) {
    transferSelected = new Set([manifest.focusChapter]);
  }
  els.transferTitle.textContent = uiTemplate("nhap-tu-0", undefined, manifest.manga.title || manifest.manga.slug);
  els.transferSummary.textContent = uiTemplate(existing ? "0-1-chuong-co-the-nhap-2-project-da-co-se-duoc-bo-sung" : "0-1-chuong-co-the-nhap-2-tao-project-moi", undefined, manifest.language.toUpperCase(), manifest.chapters.length);
  els.transferTools.classList.remove("hidden");
  renderTransferPicker();
}

async function handleReaderFeedbackHash() {
  const hash = location.hash || "";
  if (!hash.includes("readerFeedback=")) return;
  let payload;
  try {
    payload = parseReaderFeedbackHash(hash);
  } catch (error) {
    window.history.replaceState(null, "", location.pathname + location.search);
    setStatus(uiTemplate("khong-mo-duoc-phan-hoi-reader-0", undefined, error.message));
    return;
  }
  if (!payload) return;
  if (busy || !projectOpen.begin()) {
    setStatus(uiTextIn(null, "dang-co-tac-vu-khac-chay-hay-hoan-tat-roi-mo-lai"));
    return;
  }
  const wasInert = document.body.inert;
  document.body.inert = true;
  setBusy(true);
  try {
    window.history.replaceState(null, "", location.pathname + location.search);
    projectOpen.seal();
    settlePendingTm(state);
    if (hasAuthoredWorkspaceContent(state) || projectDirty) await persistProject(state);
    let project = state;
    if (payload.projectId !== state.id) {
      const next = await loadProjectById(payload.projectId);
      if (!next) {
        throw new Error(uiTextIn(null, "khong-tim-thay-project-duoc-phan-hoi-trong-thu-v"));
      }
      project = next;
    }
    const target = resolveReaderFeedbackTarget(buildReaderFeedbackLayer(project), payload);
    const chapter = project.chapters.find((item) => item.id === target.chapterId);
    if (!chapter) throw new Error(uiTextIn(null, "khong-con-chuong-tuong-ung"));
    switchChapter(project, target.chapterId);
    project.activeId = target.pageId;
    chapter.activePageId = target.pageId;
    projectOpen.publish();
    await activateProject(project, uiTemplate("da-mo-phan-hoi-reader-cho-vung-0", undefined, target.regionId), {
      throwOnError: true,
    });
    if (state !== project || activePage()?.id !== target.pageId ||
        !activePage().regions.some((region) => region.id === target.regionId)) {
      throw new Error(uiTextIn(null, "trang-dang-mo-da-thay-doi-truoc-khi-vung-phan-ho"));
    }
    select(target.regionId);
    setStatus(uiTemplate("da-mo-vung-0-tu-phan-hoi-reader", undefined, target.regionId), false, true);
  } catch (error) {
    setStatus(uiTemplate("khong-mo-duoc-phan-hoi-reader-0-2", undefined, error.message));
  } finally {
    const pending = projectOpen.finish();
    document.body.inert = wasInert;
    setBusy(false);
    if (pending.includes("save")) void schedulePersist();
    else {
      if (pending.includes("metadata")) persistOnly();
      if (pending.includes("history")) commitSoon();
    }
  }
}

async function handleTransferHash() {
  const hash = location.hash || "";
  if (!hash.includes("readerTransfer=")) return;
  window.history.replaceState(null, "", location.pathname + location.search);
  // A busy local handoff cannot adopt another redeemed session. Remove the
  // raw code from the address bar but leave it unredeemed for an explicit reopen.
  if (projectOpen.active) {
    setStatus(uiTextIn(null, "dang-chuyen-project-khi-thao-tac-xong-hay-mo-lai"));
    return;
  }
  const launch = parseTransferLaunchHash(hash);
  if (transferBusy || busy) {
    alert(uiTextIn(null, "dang-co-tac-vu-khac-chay-hay-hoan-tat-roi-mo-lai-2"));
    return;
  }
  els.topMenu?.classList.add("hidden");
  openTransferModal();
  const generation = transferGeneration;
  if (!launch) {
    els.transferTitle.textContent = uiTextIn(null, "lien-ket-chuyen-khong-hop-le");
    els.transferSummary.textContent = uiTextIn(null, "ma-chuyen-hoac-dia-chi-manga-reader-khong-dung");
    showTransferMessage(uiTextIn(null, "hay-quay-lai-trang-quan-ly-truyen-va-bam-tao-lie"), "error");
    return;
  }
  try {
    els.transferSummary.textContent = uiTextIn(null, "dang-doi-ma-dung-mot-lan-thanh-phien-nhap");
    const manifest = await redeemTransfer(launch.readerOrigin, launch.code);
    await openRedeemedTransfer(manifest, generation);
  } catch (err) {
    if (generation !== transferGeneration) return;
    els.transferTitle.textContent = uiTextIn(null, "khong-mo-duoc-lien-ket-chuyen");
    els.transferSummary.textContent = uiTextIn(null, "phien-chuyen-khong-hop-le-da-dung-het-han-hoac-k");
    showTransferMessage(err?.message || uiTextIn(null, "khong-ket-noi-duoc-manga-reader"), "error");
  }
}

async function startTransferImport() {
  if (transferBusy || !transferManifest || !transferProject) return;
  if (isStaleOpenTransferDestination(transferProject, transferProjectExisted)) {
    showTransferDestinationRecovery(null, { staleOpen: true });
    return;
  }
  const selectedIds = transferManifest.chapters
    .map((chapter) => chapter.id)
    .filter((id) => transferSelected.has(id));
  if (!selectedIds.length) return;
  let project = transferProject;
  const generation = transferGeneration;
  transferBusy = true;
  updateTransferControls();
  renderTransferPicker();
  setBusy(true);
  try {
    project = await activateReaderDestination(project, transferProjectExisted, generation, transferManifest.manga.title);
    if (!project || generation !== transferGeneration) return;
    transferProject = project;
    transferProjectExisted = true;
    if (generation !== transferGeneration) return;
    project.name = project.name || transferManifest.manga.title || transferManifest.manga.slug;
    els.projectName.value = project.name;
    await persistProject(project);

    const results = await importReaderChapters({
      project,
      manifest: transferManifest,
      selectedChapterIds: selectedIds,
      readerOrigin: transferManifest.readerUrl,
      token: transferManifest.token,
      makePage: createPageFromBlob,
      persist: persistProject,
      confirmReplace: (chapter, detail) => confirm(
        uiTemplate("chuong-0-da-thay-doi-tren-manga-reader-1-2-trang", undefined, chapterLabel(chapter), chapter.pages.length, detail.pages.length)
        + uiTextIn(null, "cap-nhat-se-thay-toan-bo-anh-va-xoa-ban-dich-hie"),
      ),
      onReplace: (chapter) => {
        for (const page of chapter.pages.filter((item) => !item.pending)) {
          dropPageImage(page.id);
          dropCleanImage(page.id);
        }
      },
      onChapterStart: (meta) => {
        showTransferMessage(uiTemplate("dang-kiem-tra-va-tai-0", undefined, meta.title || uiTemplate("chuong-0-7", undefined, meta.number)));
      },
      onProgress: ({ index, total, remaining }, meta = null) => {
        showTransferMessage(uiTemplate("trang-0-1-con-thieu-2-trang", undefined, Math.min(index + 1, total), total, remaining));
      },
    });
    renderChaptersUI();
    await renderActive();
    renderPages();
    const complete = results.filter((item) => item.status === "complete").length;
    const partial = results.filter((item) => item.status === "partial").length;
    const kept = results.filter((item) => item.status === "changed").length;
    const failed = results.filter((item) => item.status === "failed" || item.error).length;
    const firstError = results.find((item) => item.error || item.status === "failed")?.error;
    if (partial || failed || kept) {
      transferSelected = new Set(transferManifest.chapters.filter((chapter) => {
        const status = readerChapterState(project, chapter.id);
        return selectedIds.includes(chapter.id) && status.key !== "complete";
      }).map((chapter) => chapter.id));
      renderTransferPicker();
      const advice = firstError?.status === 410 || firstError?.status === 401 || firstError?.status === 429
        ? uiTextIn(null, "phien-da-het-han-hoac-cham-han-muc-cac-phan-da-t")
        : firstError?.name === "QuotaExceededError"
          ? uiTextIn(null, "trinh-duyet-het-dung-luong-du-lieu-da-ghi-van-an")
          : kept ? uiTextIn(null, "mot-so-chuong-da-doi-tren-nguon-nhung-duoc-giu-n")
            : uiTextIn(null, "mot-so-trang-chua-tai-duoc-bam-tai-lai-khi-phien");
      showTransferMessage(uiTemplate("du-0-con-thieu-1-giu-ban-cu-2-3", undefined, complete, partial + failed, kept, advice), partial || failed ? "error" : "");
    } else {
      showTransferMessage(uiTemplate("da-nhap-du-0-chuong-va-luu-vao-project", undefined, complete), "");
      transferBusy = false;
      setBusy(false);
      closeTransferModal();
      setStatus(uiTemplate("da-nhap-0-chuong-tu-manga-reader", undefined, complete), false, true);
      return;
    }
  } catch (err) {
    console.error(err);
    showTransferMessage(err?.message || uiTextIn(null, "khong-nhap-duoc-chuong-tu-manga-reader"), "error");
  } finally {
    transferBusy = false;
    setBusy(false);
    updateTransferControls();
    if (transferManifest) renderTransferPicker();
  }
}

async function schedulePersist() {
  saveIndicator.touch(state);
  if (projectOpen.defer("save")) return;
  projectDirty = true;
  commitSoon();
  await persistProject(state).catch(reportAutosaveError);
}

// Mark immediately, not after debounce: a preceding write might complete
// between a keystroke and the next save's start.
const persistSoon = debounceTrackedSave(() => schedulePersist(), 600);
function debounceTrackedSave(fn, delay) {
  const delayed = debounce(fn, delay);
  const wrapped = () => { saveIndicator.touch(state); delayed(); };
  wrapped.cancel = delayed.cancel;
  wrapped.flush = delayed.flush;
  return wrapped;
}
const persistOnly = debounceTrackedSave(() => {
  if (!projectOpen.defer("metadata")) persistProject(state).catch(reportAutosaveError);
}, 800);

/* ---------------- Page rendering ---------------- */

async function renderPages() {
  const prevScroll = els.pagesList.scrollTop;
  els.pagesList.innerHTML = "";
  const filter = state.display.filter || null;
  for (let i = 0; i < state.pages.length; i++) {
    const page = state.pages[i];
    if (page.pending) {
      const div = document.createElement("div");
      div.className = "page-thumb pending";
      div.dataset.id = page.id;
      div.title = uiTextIn(null, "trang-chua-tai-duoc-mo-lai-lien-ket-tu-manga-rea-2");
      div.innerHTML = `<span class="missing-label">${uiTemplate("thieu-trang-0", undefined, i + 1)}</span><span class="num">!</span>`;
      els.pagesList.appendChild(div);
      continue;
    }
    const kept = keepOriginalEnabled(page);
    if (!pageMatchesFilter(page, filter)) continue;
    const div = document.createElement("div");
    div.className = "page-thumb" + (page.id === state.activeId ? " active" : "");
    div.dataset.id = page.id;
    if (page.width && page.height) div.style.aspectRatio = `${page.width} / ${page.height}`;
    const status = pageStatus(page);
    const count = kept ? 0 : (page.regions || []).filter((r) => (r.text || "").trim() && !r.style.keep).length;
    const hasClean = !kept && (!!page.cleanBlob || !!(page.brushMask && (page.brushMask.strokes || []).length));
    div.innerHTML = `
      <img alt="">
      <span class="num ${status}" title="${STATUS_LABEL[status]}">${i + 1}</span>
      <button class="del" title="${uiTextIn(null, "xoa-trang")}">×</button>
      ${page.sourceUrl ? `<button class="copy" title="${uiTextIn(null, "sao-chep-url-nguon")}">URL</button>` : ""}
      ${hasClean ? `<button class="restore" title="${uiTextIn(null, "phuc-hoi-anh-goc-bo-nen-da-xoa-chu-ai")}">↺</button>` : ""}
      ${kept ? `<span class="badge original" title="${uiTextIn(null, "giu-nguyen-trang-goc-2")}">${uiTextIn(null, "goc")}</span>`
        : page.cleanBlob ? `<span class="badge ai" title="${uiTextIn(null, "da-xoa-chu-bang-ai")}">AI</span>` : ""}
      ${count ? `<span class="badge" title="${uiTemplate("0-vung-da-dich-2", undefined, count)}">${count}</span>` : ""}`;
    const thumbnail = div.querySelector("img");
    if (page.thumb) thumbnail.src = page.thumb;
    else queueThumb(page, thumbnail);
    div.addEventListener("click", (e) => {
      if (e.target.closest(".del")) {
        removePage(page.id);
        return;
      }
      if (e.target.closest(".copy")) {
        copyPageUrl(page.id);
        return;
      }
      if (e.target.closest(".restore")) {
        restorePageClean(page.id);
        return;
      }
      setActivePage(page.id);
    });
    els.pagesList.appendChild(div);
  }
  // giữ nguyên vị trí cuộn của danh sách (không nhảy về đầu khi đổi trang)
  els.pagesList.scrollTop = prevScroll;
  const activeThumb = els.pagesList.querySelector(".page-thumb.active");
  if (activeThumb) activeThumb.scrollIntoView({ block: "nearest" });
  updatePageInfo();
  updateLegendUI();
  syncPageKeepUI();
}

let thumbQueue = [];
let thumbRunning = 0;
function queueThumb(page, imgEl) {
  if (!imgEl || page.thumb || page.pending) return;
  thumbQueue.push({ model: state, page, blob: page.imageBlob, imgEl });
  pumpThumbs();
}
function pumpThumbs() {
  const MAX = 3;
  while (thumbRunning < MAX && thumbQueue.length) {
    const { model, page, blob, imgEl } = thumbQueue.shift();
    const stillCurrent = () => state === model && state.pages.includes(page) && page.imageBlob === blob;
    if (!stillCurrent()) continue;
    if (page.thumb) {
      if (imgEl.isConnected) imgEl.src = page.thumb;
      continue;
    }
    thumbRunning++;
    getPageImage(page)
      .then(({ img }) => {
        if (!stillCurrent()) return;
        if (!page.thumb) page.thumb = makeThumb(img);
        if (imgEl.isConnected) imgEl.src = page.thumb;
        persistOnly();
      })
      .catch(() => {})
      .finally(() => {
        thumbRunning--;
        pumpThumbs();
      });
  }
}
const STATUS_LABEL = { get empty() { return uiTextIn(null, "chua-nhan-dien-4"); }, get none() { return uiTextIn(null, "chua-dich-5"); }, get partial() { return uiTextIn(null, "do-dang-4"); }, get done() { return uiTextIn(null, "da-dich-4"); }, get kept() { return uiTextIn(null, "giu-nguyen-trang-goc-3"); } };

function updatePageBadge(pageId) {
  const page = state.pages.find((p) => p.id === pageId);
  const el = els.pagesList.querySelector(`.page-thumb[data-id="${CSS.escape(pageId)}"]`);
  if (!page || !el) return;
  const status = pageStatus(page);
  const num = el.querySelector(".num");
  if (num) {
    num.className = `num ${status}`;
    num.title = STATUS_LABEL[status];
  }
  const count = keepOriginalEnabled(page) ? 0
    : (page.regions || []).filter((r) => (r.text || "").trim() && !r.style.keep).length;
  let badge = el.querySelector(".badge:not(.ai):not(.original)");
  if (count) {
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "badge";
      el.appendChild(badge);
    }
    badge.textContent = count;
    badge.title = uiTemplate("0-vung-da-dich", undefined, count);
  } else if (badge) {
    badge.remove();
  }
}

function pageActionsBlocked() {
  return busy || projectOpen.active || queueRunning || autoRunning;
}

function syncPageKeepUI() {
  const page = activePage();
  const kept = keepOriginalEnabled(page);
  els.btnResetPage.disabled = !canResetPage(page, state.activeId, pageActionsBlocked());
  if (els.btnKeepPage) {
    els.btnKeepPage.disabled = !page || pageActionsBlocked();
    els.btnKeepPage.setAttribute("aria-pressed", String(kept));
    els.btnKeepPage.classList.toggle("active", kept);
  }
  refreshPageKeepLabels();
}

function refreshPageKeepLabels() {
  const kept = keepOriginalEnabled(activePage());
  if (els.btnKeepPage) {
    els.btnKeepPage.title = kept
      ? uiTextIn(null, "dang-giu-nguyen-trang-nay-bam-de-bo-che-do-giu-n-2")
      : uiTextIn(null, "giu-nguyen-trang-dang-xem-bo-qua-tu-dong-khong-d-2");
  }
  if (els.btnKeepPageLabel) els.btnKeepPageLabel.textContent = kept ? uiTextIn(null, "dang-giu-goc-2") : uiTextIn(null, "giu-nguyen-trang-4");
}

function leavePageEditModes() {
  if (brushMode) setBrushMode(false);
  if (drawMode) {
    drawMode = false;
    $("btnAddRegion").classList.remove("primary");
    ghostEl?.remove();
    ghostEl = null;
  }
}

function resetActivePage() {
  const project = state;
  const page = activePage();
  const ready = () => state === project && activePage() === page &&
    canResetPage(page, state.activeId, pageActionsBlocked()) && !drag && !drawStart && !currentStroke;
  if (!ready()) return;
  const index = state.pages.indexOf(page);
  const n = index + 1;
  if (!confirm(uiTemplate("dat-lai-trang-0-1-ve-anh-goc-n-n", undefined, n, page.name) +
      uiTextIn(null, "xoa-toan-bo-vung-chu-ocr-ban-dich-nen-da-xu-ly-v-2") +
      uiTextIn(null, "khong-anh-huong-den-cac-trang-khac-bang-thuat-ng-2"))) return;
  if (!ready() || state.pages[index] !== page) return;

  // Capture even the last keystroke. A delayed duplicate checkpoint would
  // swallow the first Undo or clear Redo after an immediate Undo.
  settlePendingTm(project);
  const before = cloneModel(project);
  const after = { ...before, pages: [...before.pages] };
  after.pages[index] = originalPage(before.pages[index]);
  refresh.cancel();
  persistSoon.cancel();
  commitSoon.cancel();
  recordSnapshot(before);
  const restored = originalPage(page);
  state.pages[index] = restored;
  recordSnapshot(after);
  projectDirty = true;
  selectedId = null;
  dropCleanImage(page.id);
  clearResultRaster();
  leavePageEditModes();
  if (!imageDisplay.rebind(page, restored, els.pageImg)) void renderActive();
  renderAll();
  setStatus(uiTemplate("da-dat-lai-trang-0-chon-hoan-tac-de-khoi-phuc-ch", undefined, n), false, true);
  persistProject(project).catch((err) => {
    if (state !== project || !project.pages.includes(restored)) return;
    setStatus(err?.name === "ProjectRevisionConflict" ? err.message
      : uiTextIn(null, "chua-luu-duoc-thay-doi-hay-xuat-project-truoc-kh-2"));
  });
}

function togglePageKeep() {
  const page = activePage();
  if (!page || projectOpen.active) return;
  if (busy || queueRunning || autoRunning) {
    setStatus(uiTextIn(null, "dang-xu-ly-doi-xong-roi-doi-che-do-giu-nguyen-tr-2"));
    return;
  }
  page.keepOriginal = !keepOriginalEnabled(page);
  if (page.keepOriginal) leavePageEditModes();
  schedulePersist();
  renderPages();
  renderOverlay();
  renderRegionsList();
  renderFields();
  updatePageInfo();
  updateResultEmpty();
  if (state.display.compare) renderResult();
  syncPageKeepUI();
  const n = pageNumber(page.id);
  setStatus(page.keepOriginal
    ? uiTemplate("da-giu-nguyen-trang-0-bo-qua-tu-dong-va-xuat-dun", undefined, n)
    : uiTemplate("da-tat-giu-nguyen-trang-0-trang-dung-ban-dich-ne", undefined, n), false, true);
}

async function setActivePage(id) {
  if (projectOpen.active || state.activeId === id || !state.pages.some((p) => p.id === id && !p.pending)) return;
  const model = state;
  state.activeId = id;
  selectedId = null;
  closeDrawers();
  await renderActive();
  if (state !== model || state.activeId !== id) return;
  renderPages();
  persistSoon();
}

const imageDisplay = createImageDisplayGate();
els.pageImg.addEventListener("load", scheduleOverlayFills);

async function renderActive({ throwOnError = false } = {}) {
  const page = activePage();
  syncPageKeepUI();
  const ticket = imageDisplay.begin(page);
  if (!resultRasterMatches(page)) clearResultRaster();
  els.overlay.replaceChildren();
  els.resultRegions.replaceChildren();
  els.pageImg.removeAttribute("src");
  if (!page) {
    els.panes.classList.add("empty");
    els.emptyHint.classList.remove("hidden");
    els.pageInfo.textContent = "";
    renderRegionsList();
    renderFields();
    return;
  }
  els.panes.classList.remove("empty");
  els.emptyHint.classList.add("hidden");
  setStatus(uiTextIn(null, "dang-tai-trang-2"), true);
  let img;
  try {
    ({ img } = await getPageImage(page));
  } catch (err) {
    if (throwOnError) throw err;
    if (imageDisplay.isCurrent(ticket, activePage())) setStatus(uiTemplate("loi-tai-trang-0", undefined, err.message));
    return;
  }
  if (!imageDisplay.commit(ticket, activePage(), img)) {
    if (throwOnError) throw new Error(uiTextIn(null, "trang-dang-mo-da-thay-doi-2"));
    return;
  }
  els.pageImg.src = img.src;
  page.width = img.naturalWidth;
  page.height = img.naturalHeight;
  if (!page.thumb) page.thumb = makeThumb(img);
  applyScale();
  els.pageInfo.textContent = uiTemplate("0-1-px-2-vung", undefined, img.naturalWidth, img.naturalHeight, page.regions.length);
  if (!throwOnError) setStatus(uiTextIn(null, "san-sang-3"));
  renderOverlay();
  renderRegionsList();
  renderFields();
  syncPageKeepUI();
  if (state.display.compare) {
    if (throwOnError) await renderResult({ throwOnError: true });
    else renderResult();
  }
}

function fitScale() {
  const page = activePage();
  if (!page) return 1;
  const rect = els.stageScroll.getBoundingClientRect();
  const availW = rect.width - 36;
  const availH = rect.height - 36;
  return clamp(Math.min(availW / page.width, availH / page.height), 0.05, 4);
}

function buildZoomSelect() {
  const sel = els.zoomSelect;
  if (!sel) return;
  const presets = [
    ["fit", uiTextIn(null, "vua-khung-3")],
    ["0.5", "50%"],
    ["0.75", "75%"],
    ["1", "100%"],
    ["1.5", "150%"],
    ["2", "200%"],
    ["3", "300%"],
  ];
  sel.innerHTML = presets.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
  syncZoomSelect();
}
function syncZoomSelect() {
  const sel = els.zoomSelect;
  if (!sel) return;
  if (state.display.fit) {
    sel.value = "fit";
    return;
  }
  const pct = Math.round(state.display.scale * 100);
  const preset = [...sel.options].find(
    (o) => o.value !== "fit" && Math.abs(Number(o.value) * 100 - pct) < 1,
  );
  if (preset) {
    sel.value = preset.value;
    return;
  }
  let custom = sel.querySelector("option[data-custom]");
  if (!custom) {
    custom = document.createElement("option");
    custom.dataset.custom = "1";
    sel.appendChild(custom);
  }
  custom.value = String(state.display.scale);
  custom.textContent = `${pct}%`;
  sel.value = custom.value;
}

let showRegionLabels = false;
try { showRegionLabels = localStorage.getItem("mt-showRegionLabels") === "true"; }
catch { /* A blocked store keeps the default. */ }

function applyCompareUI() {
  const on = !!state.display.compare;
  els.compareToggle.checked = on;
  els.paneResult.classList.toggle("hidden", !on);
  els.panes.classList.toggle("comparing", on);
  if (els.cShowBoxes) els.cShowBoxes.checked = state.display.showBoxes !== false;
}

function applyScale() {
  const page = activePage();
  if (!page) return;
  if (state.display.fit) state.display.scale = fitScale();
  const s = state.display.scale;
  els.pageImg.style.width = `${page.width * s}px`;
  els.pageImg.style.height = `${page.height * s}px`;
  els.stage.style.width = `${page.width * s}px`;
  els.stage.style.height = `${page.height * s}px`;
  // khung đối chiếu hiển thị cùng tỉ lệ với bản gốc
  els.resultStage.style.width = `${page.width * s}px`;
  els.resultStage.style.height = `${page.height * s}px`;
  els.resultCanvas.style.width = `${page.width * s}px`;
  els.resultCanvas.style.height = `${page.height * s}px`;
  syncZoomSelect();
  renderBrush();
  renderResultRegions(page, s);
  scheduleResult();
}

function zoomToRegion(r) {
  const b = regionBounds(r);
  const s = clamp(
    Math.min((els.stageScroll.clientWidth - 60) / (b.w + 40), (els.stageScroll.clientHeight - 60) / (b.h + 40)),
    0.2,
    10,
  );
  state.display.fit = false;
  state.display.scale = s;
  applyScale();
  renderOverlay();
  requestAnimationFrame(() => {
    const sc = els.stageScroll;
    const rtl = getComputedStyle(sc).direction === "rtl";
    const maxX = Math.max(0, sc.scrollWidth - sc.clientWidth);
    const maxY = Math.max(0, sc.scrollHeight - sc.clientHeight);
    const left = clamp((b.x + b.w / 2) * s - sc.clientWidth / 2, 0, maxX); // khoảng cách từ mép TRÁI
    const top = clamp((b.y + b.h / 2) * s - sc.clientHeight / 2, 0, maxY);
    sc.scrollLeft = rtl ? left - maxX : left; // RTL Chrome: 0 = mép phải, -max = mép trái
    sc.scrollTop = top;
  });
  setStatus(uiTemplate("da-zoom-vao-vung-0-bam-vua-de-xem-toan-trang", undefined, Math.round(s * 100)));
}

/* ---------------- Result (khung đối chiếu) ---------------- */
let resultRaf = null;
let resultRaster = null;
let resultRequest = 0;

function previewDevicePixelRatio() {
  const value = typeof window !== "undefined" ? window.devicePixelRatio : 1;
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function resultRasterMatches(page) {
  return !!page && resultRaster?.page === page &&
    resultRaster.imageBlob === page.imageBlob && resultRaster.cleanBlob === page.cleanBlob &&
    resultRaster.keepOriginal === keepOriginalEnabled(page);
}

function clearResultRaster() {
  resultRequest++;
  resultRaster = null;
  els.resultRegions.replaceChildren();
  els.resultCanvas.width = 0;
}

function publishResultRaster(page, imageBlob, cleanBlob) {
  resultRaster = { page, imageBlob, cleanBlob, keepOriginal: keepOriginalEnabled(page) };
  renderResultRegions(page, state.display.scale);
}

function scheduleResult() {
  if (!state.display.compare || projectOpen.awaitingDisplay) return;
  if (resultRaf) cancelAnimationFrame(resultRaf);
  resultRaf = requestAnimationFrame(() => {
    resultRaf = null;
    renderResult();
  });
}



function updateResultEmpty() {
  if (!els.resultEmpty) return;
  const page = activePage();
  const kept = keepOriginalEnabled(page);
  els.resultEmpty.innerHTML = kept ? uiTextIn(null, "dang-giu-nguyen-trang-goc-2") : uiTextIn(null, "chua-co-ban-dich-bam-dich");
  els.resultEmpty.classList.toggle("kept", kept);
  const hasText = !!(page && page.regions.some((r) => !r.style.keep && (r.text || "").trim()));
  els.resultEmpty.classList.toggle("hidden", !(state.display.compare && page && (kept || !hasText)));
}

async function renderResult({ throwOnError = false } = {}) {
  if (!state.display.compare || (!throwOnError && projectOpen.awaitingDisplay)) return;
  const page = activePage();
  if (!page) return;
  if (!resultRasterMatches(page)) clearResultRaster();
  const request = ++resultRequest;
  const scale = state.display.scale;
  const dpr = previewDevicePixelRatio();
  const imageBlob = page.imageBlob;
  const cleanBlob = page.cleanBlob;
  const render = pageRenderPolicy(page);
  const keepOriginal = render.keepOriginal;
  const isCurrent = () => request === resultRequest && state.display.compare &&
    state.display.scale === scale && previewDevicePixelRatio() === dpr &&
    activePage() === page && page.imageBlob === imageBlob && page.cleanBlob === cleanBlob &&
    keepOriginalEnabled(page) === keepOriginal;
  updateResultEmpty();
  try {
    const img = keepOriginal ? (await getPageImage(page)).img : await workingImage(page);
    const originalImage = render.skipErase ? (await getPageImage(page)).img : null;
    if (!isCurrent()) {
      if (throwOnError) throw new Error(uiTextIn(null, "trang-doi-chieu-da-thay-doi-2"));
      return;
    }
    const canvas = renderPage(img, render.regions, { skipErase: render.skipErase, originalImage, preferredSize: globalTextStyle().size });
    const target = previewRasterSize(canvas.width, canvas.height, scale, dpr);
    const previewCanvas = await downsamplePreview(canvas, target.width, target.height);
    if (!isCurrent()) {
      if (throwOnError) throw new Error(uiTextIn(null, "trang-doi-chieu-da-thay-doi-2"));
      return;
    }
    const ctx = pageCanvasContext(els.resultCanvas, previewCanvas.width, previewCanvas.height);
    ctx.drawImage(previewCanvas, 0, 0);
    assertPageCanvasAlive(ctx, previewCanvas.width, previewCanvas.height);
    publishResultRaster(page, imageBlob, cleanBlob);
    els.resultStage.style.width = `${canvas.width * scale}px`;
    els.resultStage.style.height = `${canvas.height * scale}px`;
    els.resultCanvas.style.width = `${canvas.width * scale}px`;
    els.resultCanvas.style.height = `${canvas.height * scale}px`;
  } catch (err) {
    const current = isCurrent();
    if (current) clearResultRaster();
    const message = pageRasterError(page, err);
    if (throwOnError) throw new Error(message, { cause: err });
    if (current) setStatus(uiTemplate("loi-hien-thi-doi-chieu-0", undefined, message));
  }
}

/* ---------------- Overlay ---------------- */

function regionClass(r) {
  return r.cls === "text_bubble" ? "" : r.cls;
}

const SVGNS = "http://www.w3.org/2000/svg";

let fillOverlayFrame = null;

function scheduleOverlayFills() {
  if (fillOverlayFrame !== null) return;
  fillOverlayFrame = requestAnimationFrame(() => {
    fillOverlayFrame = null;
    const page = activePage();
    const layer = els.overlay.querySelector("g[data-region-fills]");
    if (!page || !layer || state.display.compare || keepOriginalEnabled(page)) return;
    const img = imageDisplay.imageFor(page, els.pageImg);
    if (img) paintOverlayFills(layer, img, page.regions);
    else layer.replaceChildren();
  });
}

function makePreview(r, w, h, c, ang, s, layout, align = r.style.align) {
  const fitScale = c.scale;
  const pv = document.createElement("div");
  pv.className = "preview";
  pv.style.position = "absolute";
  pv.style.left = `${(c.x - w / 2) * s}px`;
  pv.style.top = `${(c.y - h / 2) * s}px`;
  pv.style.width = `${w * s}px`;
  pv.style.height = `${h * s}px`;
  if (ang || fitScale !== 1) {
    pv.style.transform = `rotate(${ang}deg) scale(${fitScale})`;
    pv.style.transformOrigin = "center";
  }
  pv.style.display = "flex";
  pv.style.pointerEvents = "none";
  pv.style.overflow = "hidden";
  pv.style.alignItems = r.style.valign === "top" ? "flex-start" : r.style.valign === "bottom" ? "flex-end" : "center";
  pv.style.justifyContent = align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center";
  pv.style.textAlign = align;
  const fs = layout.size * s;
  pv.style.font = `${r.style.italic ? "italic " : ""}${r.style.weight} ${fs}px ${r.style.family}`;
  pv.style.lineHeight = `${layout.lh * s}px`;
  pv.style.color = r.style.color;
  pv.style.whiteSpace = "pre";
  if (r.style.outline && r.style.outlineWidth > 0) {
    pv.style.webkitTextStroke = `${r.style.outlineWidth * s}px ${r.style.outlineColor || "#fff"}`;
    pv.style.paintOrder = "stroke";
  }
  pv.textContent = layout.lines.join("\n");
  return pv;
}

function regionSvg(W, H, s, withFills = false) {
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width", W * s);
  svg.setAttribute("height", H * s);
  svg.style.position = "absolute";
  svg.style.left = "0";
  svg.style.top = "0";
  svg.style.pointerEvents = "none";

  if (withFills) {
    const layer = document.createElementNS(SVGNS, "g");
    layer.setAttribute("data-region-fills", "");
    svg.appendChild(layer);
  }

  return svg;
}

function regionPolygon(r, s, selected = false) {
  const poly = document.createElementNS(SVGNS, "polygon");
  poly.setAttribute(
    "class",
    "quad-poly" + (selected ? " selected" : "") + (r.style.keep ? " keep" : ""),
  );
  poly.setAttribute("points", r.quad.map((p) => `${p[0]},${p[1]}`).join(" "));
  poly.setAttribute("fill", "rgba(59,130,246,0.10)");
  poly.setAttribute("stroke", r.style.keep ? "#8a8a92" : "#3b82f6");
  if (r.style.keep) poly.setAttribute("stroke-dasharray", `${6 / s} ${4 / s}`);
  poly.setAttribute("stroke-width", 1.5 / s);
  return poly;
}

function regionBox(r, s, selected = false) {
  const box = document.createElement("div");
  box.className = `box ${regionClass(r)}${r.style.keep ? " keep" : ""}${selected ? " selected" : ""}`;
  box.style.left = `${r.x * s}px`;
  box.style.top = `${r.y * s}px`;
  box.style.width = `${r.w * s}px`;
  box.style.height = `${r.h * s}px`;
  if (r.rot) {
    box.style.transform = `rotate(${r.rot}deg)`;
    box.style.transformOrigin = "center";
  }
  return box;
}

function renderResultRegions(page, scale) {
  if (!resultRasterMatches(page) || !state.display.compare || !state.display.showBoxes ||
      keepOriginalEnabled(page)) {
    els.resultRegions.replaceChildren();
    return;
  }
  const focused = document.activeElement;
  const focusId = focused && els.resultRegions.contains(focused) ? focused.dataset.id : null;
  const svg = regionSvg(page.width, page.height, scale);
  const nodes = [svg];
  const hidden = nestedLabelDuplicates(page.regions);
  for (const r of page.regions) {
    if (hidden.has(r)) continue;
    const translated = pageTranslationRegion(r, page);
    if (!translated) continue;
    const selected = r.id === selectedId;
    const guide = translated.shape === "quad"
      ? translated.quad && regionPolygon(translated, scale, selected)
      : regionBox(translated, scale, selected);
    if (!guide) continue;
    guide.dataset.id = r.id;
    guide.setAttribute("tabindex", "0");
    guide.setAttribute("role", "button");
    guide.setAttribute("aria-pressed", String(selected));
    guide.setAttribute("aria-label", r.text?.trim() || r.source?.trim() || uiTextIn(null, "chon-vung-dich-2"));
    guide.style.cursor = r.style.keep ? "pointer" : "move";
    if (translated.shape === "quad") svg.appendChild(guide);
    else nodes.push(guide);
  }
  els.resultRegions.replaceChildren(...nodes);
  if (focusId) els.resultRegions.querySelector(`[data-id="${CSS.escape(focusId)}"]`)?.focus({preventScroll:true});
}

function translatedPreview(r, scale, page, title, titles) {
  if (!r.text || r.style?.keep || keepOriginalEnabled(page)) return null;
  const single = (part) => {
    const layout = part?.layout ?? computeLayout(r, globalTextStyle().size, page, titles);
    const frame = part ?? layout.frame ?? regionSize(r);
    const placement = part?.placement ??
      pageTranslationPlacement(layoutFrameRegion(r, layout), page);
    if (!placement) return null;
    const { w, h } = frame;
    const node = makePreview(r, w, h, placement, regionAngleDeg(r), scale, layout, part?.align);
    if (part) {
      // Match the Canvas's 2px inset without moving the clipping frame.
      node.style.boxSizing = "border-box";
      node.style.paddingInline = `${2 * scale}px`;
    }
    return node;
  };
  let preview;
  if (title?.fragments) {
    preview = document.createElement("div");
    preview.style.display = "contents";
    for (const [index, part] of title.fragments.entries()) {
      if (index && title.separator) preview.appendChild(document.createTextNode(title.separator));
      const node = single(part);
      node.dataset.layoutFragment = part.role;
      preview.appendChild(node);
    }
  } else {
    preview = single(title);
    if (!preview) return null;
  }
  preview.dataset.previewFor = r.id;
  if (title) {
    preview.dataset.tableCell = title.role;
    if (title.role === "title") preview.dataset.tableTitle = "";
  }
  return preview;
}

function refreshSinglePanePreview(r, scale) {
  const page = activePage();
  if (state.display.compare || !page || keepOriginalEnabled(page)) return;
  // An in-progress resize owns its guide; update only text nodes, including
  // peers affected by balloon reservations and shared table-title decisions.
  const hidden = nestedLabelDuplicates(page.regions);
  const titles = tableTitleLayouts(page.regions.filter(item => !hidden.has(item)), page, globalTextStyle().size);
  const changed = new Map(page.regions.map(item => [item.id, item]));
  const rendered = new Set();
  const hiddenIds = new Set([...hidden].map(item => item.id));
  for (const current of els.overlay.querySelectorAll("[data-preview-for]")) {
    const { previewFor } = current.dataset;
    rendered.add(previewFor);
    if (hiddenIds.has(previewFor)) {
      current.remove();
      continue;
    }
    const item = changed.get(previewFor) ??
      (current.hasAttribute("data-table-cell") ? page.regions.find(region => region.id === previewFor) : undefined);
    if (!item) continue;
    const preview = hidden.has(item) ? null : translatedPreview(item, scale, page, titles.get(item), titles);
    if (preview) current.replaceWith(preview);
    else current.remove();
  }
  for (const item of page.regions) {
    if (rendered.has(item.id) || hidden.has(item)) continue;
    const preview = translatedPreview(item, scale, page, titles.get(item), titles);
    if (preview) els.overlay.appendChild(preview);
  }
  syncOverflowWarning(r, titles);
}

function renderOverlay() {
  const page = activePage();
  const s = state.display.scale;
  const showResultOnOrig = !!page && !state.display.compare && !keepOriginalEnabled(page);
  const hidden = showResultOnOrig ? nestedLabelDuplicates(page.regions) : new Set();
  const titles = showResultOnOrig ? tableTitleLayouts(page.regions.filter(r => !hidden.has(r)), page, globalTextStyle().size) : undefined;
  syncOverflowWarning(activeRegion(), titles);
  scheduleResult();
  renderResultRegions(page, s);
  if (!page || (!state.display.showBoxes && state.display.compare)) {
    els.overlay.replaceChildren();
    return;
  }
  const W = page.width;
  const H = page.height;
  const frag = document.createDocumentFragment();

  const svg = regionSvg(W, H, s, showResultOnOrig);

  for (const r of page.regions) {
    if (!state.display.showBoxes || r.shape !== "quad" || !r.quad) continue;
    const selected = r.id === selectedId;
    const poly = regionPolygon(r, s, selected);
    poly.dataset.id = r.id;
    poly.style.pointerEvents = "auto";
    poly.style.cursor = "move";
    svg.appendChild(poly);
    if (selected) {
      r.quad.forEach((p, i) => {
        const c = document.createElementNS(SVGNS, "circle");
        c.setAttribute("class", "quad-handle");
        c.dataset.id = r.id;
        c.dataset.i = String(i);
        c.setAttribute("cx", p[0]);
        c.setAttribute("cy", p[1]);
        c.setAttribute("r", 6 / s);
        c.setAttribute("stroke-width", 1.5 / s);
        c.style.pointerEvents = "auto";
        c.style.cursor = "crosshair";
        svg.appendChild(c);
      });
    }
  }
  frag.appendChild(svg);

  if (showResultOnOrig) {
    for (const r of page.regions) {
      if (!r.text || r.style.keep || hidden.has(r)) continue;
      const preview = translatedPreview(r, s, page, titles.get(r), titles);
      if (preview) frag.appendChild(preview);
    }
  }
  for (const r of page.regions) {
    if (r.shape === "quad" || !state.display.showBoxes) continue;
    const box = regionBox(r, s, r.id === selectedId);
    box.dataset.id = r.id;
    if (r.cls !== "text_bubble" || showRegionLabels) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = uiTemplate("0-1-2", undefined, r.style.keep ? uiTextIn(null, "giu-nguyen-3") : "", CLASS_LABEL_VI[r.cls] || r.cls, r.source ? " • " + r.source.slice(0, 18) : "");
      box.appendChild(tag);
    }
    for (const dir of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
      const h = document.createElement("div");
      h.className = `handle ${dir}`;
      h.dataset.dir = dir;
      box.appendChild(h);
    }
    const rh = document.createElement("div");
    rh.className = "handle rot";
    rh.dataset.dir = "rot";
    rh.title = uiTextIn(null, "xoay-giu-shift-de-bat-goc-15-2");
    box.appendChild(rh);
    frag.appendChild(box);
  }

  els.overlay.innerHTML = "";
  els.overlay.appendChild(frag);
  if (showResultOnOrig) scheduleOverlayFills();
}

function syncOverflowWarning(r = activeRegion(), titles) {
  const notice = els.fields.querySelector("#fldOverflow");
  if (!notice) return;
  let overflows = false;
  const page = activePage();
  if (page && !keepOriginalEnabled(page) && r?.text?.trim() && r.style.autoFit) {
    const preferred = globalTextStyle().size;
    titles ??= tableTitleLayouts(page.regions, page, preferred);
    overflows = !titles.has(r) && computeLayout(r, preferred, page, titles).overflow;
  }
  const message = overflows ? uiTextIn(null, "chu-chua-vua-khung-hay-rut-gon-cau-hoac-noi-vung-2") : "";
  if (notice.textContent !== message) notice.textContent = message;
}

/* ---------------- Overlay interaction ---------------- */

function toImageCoords(e, stage = els.stage) {
  const rect = stage.getBoundingClientRect();
  const s = state.display.scale;
  return brushPointFromClient(e.clientX, e.clientY, rect, s);
}

let drag = null;
let drawStart = null;
let drawEnd = null;
let lastClick = { id: null, t: 0 };

/* ---------------- Cọ tẩy tự do ---------------- */
let brushMode = false;
let currentStroke = null;
let brushStage = null;

function brushStrokes(page) {
  if (!page.brushMask) page.brushMask = { strokes: [] };
  if (!page.brushMask.strokes) page.brushMask.strokes = [];
  return page.brushMask.strokes;
}
function drawStrokePath(ctx, st, s) {
  if (!st.pts || !st.pts.length) return;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, st.size * s);
  if (st.pts.length === 1) {
    ctx.beginPath();
    ctx.arc(st.pts[0][0] * s, st.pts[0][1] * s, ctx.lineWidth / 2, 0, 7);
    ctx.fill();
  } else {
    ctx.beginPath();
    st.pts.forEach((p, i) => (i ? ctx.lineTo(p[0] * s, p[1] * s) : ctx.moveTo(p[0] * s, p[1] * s)));
    ctx.stroke();
  }
}
function drawBrushLayer(canvas, page, visible) {
  if (!canvas) return;
  const s = state.display.scale;
  if (!page || !visible) {
    canvas.width = canvas.height = 1;
    canvas.style.display = "none";
    return;
  }
  canvas.style.display = "";
  canvas.width = Math.round(page.width * s);
  canvas.height = Math.round(page.height * s);
  canvas.style.width = `${page.width * s}px`;
  canvas.style.height = `${page.height * s}px`;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(225,29,72,0.45)";
  ctx.strokeStyle = "rgba(225,29,72,0.45)";
  for (const st of (page.brushMask && page.brushMask.strokes) || []) drawStrokePath(ctx, st, s);
}
function renderBrush() {
  const page = activePage();
  const active = brushMode;
  const compare = !!state.display.compare;
  const pageReady = !!page;
  drawBrushLayer(
    els.brushLayer,
    page,
    brushPreviewVisible({ surface: "original", active, compare, pageReady }),
  );
  drawBrushLayer(
    els.resultBrushLayer,
    page,
    brushPreviewVisible({ surface: "translation", active, compare, pageReady }),
  );
}
function strokesToCanvas(page, crop) {
  const c = document.createElement("canvas");
  c.width = crop?.w ?? page.width;
  c.height = crop?.h ?? page.height;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  if (crop) ctx.translate(-crop.x, -crop.y);
  for (const st of (page.brushMask && page.brushMask.strokes) || []) drawStrokePath(ctx, st, 1);
  return c;
}
function brushProtectWindow(page, maskCanvas) {
  const ctx = maskCanvas?.getContext?.("2d");
  if (!ctx?.getImageData) return null;
  const data = ctx.getImageData(0, 0, page.width, page.height).data;
  let minX = page.width, minY = page.height, maxX = -1, maxY = -1;
  for (let y = 0; y < page.height; y++) for (let x = 0; x < page.width; x++) {
    if (data[(y * page.width + x) * 4] <= 127) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (maxX < 0) return null;
  return inpaintRasterWindow({
    x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1,
  }, page.width, page.height);
}
function brushTouchesKeptReview(page, rect) {
  if (typeof cleanupReviewShapesOverlap !== "function" || typeof shapeFor !== "function") return false;
  const shape = { kind: "rect", x: rect.x, y: rect.y, w: rect.w, h: rect.h, rot: 0 };
  return (page.regions || []).some((region) => region.cleanupReview?.status === "kept" &&
    cleanupReviewShapesOverlap(shape, region.cleanupReview.shape ?? shapeFor(region)));
}
function normalizeBrushBase(image, page) {
  const width = image?.naturalWidth || image?.width;
  const height = image?.naturalHeight || image?.height;
  if (width === page.width && height === page.height) return image;
  const canvas = document.createElement("canvas");
  canvas.width = page.width;
  canvas.height = page.height;
  canvas.getContext("2d").drawImage(image, 0, 0, page.width, page.height);
  return canvas;
}
function setBrushMode(on) {
  if (on && keepOriginalEnabled(activePage())) {
    setStatus(uiTextIn(null, "trang-dang-duoc-giu-nguyen-bo-che-do-giu-nguyen--10"));
    return;
  }
  brushMode = on;
  els.overlay.classList.toggle("brushing", on);
  els.resultRegions.classList.toggle("brushing", on);
  els.brushBar.classList.toggle("hidden", !on);
  $("btnBrush").classList.toggle("primary", on);
  // The brush row now takes real space; refit both panes and hit regions together.
  if (state.display.fit && activePage()) {
    applyScale();
    renderOverlay();
  } else {
    renderBrush();
  }
}
function startStroke(e, surface) {
  const page = activePage();
  if (!page || keepOriginalEnabled(page) || !brushMode || !isBrushSurface(surface)) return;
  const stage = surface === "translation" ? els.resultStage : els.stage;
  brushStage = stage;
  const p = toImageCoords(e, stage);
  currentStroke = { size: Number(els.brushSize.value) || 48, pts: [[Math.round(p.x), Math.round(p.y)]] };
  brushStrokes(page).push(currentStroke);
  renderBrush();
}
function extendStroke(e) {
  if (!currentStroke) return;
  const p = toImageCoords(e, brushStage || els.stage);
  currentStroke.pts.push([Math.round(p.x), Math.round(p.y)]);
  renderBrush();
}
function endStroke() {
  if (!currentStroke) return;
  currentStroke = null;
  brushStage = null;
  syncPageKeepUI();
  schedulePersist();
}
async function applyBrush() {
  const page = activePage();
  const strokes = (page && page.brushMask && page.brushMask.strokes) || [];
  if (page && keepOriginalEnabled(page)) {
    setStatus(uiTextIn(null, "trang-dang-duoc-giu-nguyen-bo-che-do-giu-nguyen--11"));
    return;
  }
  if (!page || !strokes.length) {
    setStatus(uiTextIn(null, "chua-to-vung-nao-2"));
    return;
  }
  if (busy || projectOpen.active) return;
  const project = state;
  const { imageBlob, cleanBlob, brushMask } = page;
  const strokesKey = JSON.stringify(strokes);
  const canPublish = () => !projectOpen.active && state === project &&
    project.pages.includes(page) && !page.pending && !keepOriginalEnabled(page) &&
    page.imageBlob === imageBlob && page.cleanBlob === cleanBlob &&
    page.brushMask === brushMask && JSON.stringify(brushMask.strokes) === strokesKey;
  setBusy(true);
  try {
    setStatus(uiTextIn(null, "dang-chuan-bi-xoa-vung-da-to-2"), true);
    const rawBase = brushCommitSource(!!page.cleanBlob) === "clean"
      ? (await getCleanImage(page)).img
      : (await getPageImage(page)).img;
    const base = typeof normalizeBrushBase === "function"
      ? normalizeBrushBase(rawBase, page) : rawBase;
    if (!canPublish()) throw new Error(uiTextIn(null, "trang-hoac-net-co-da-thay-doi-hay-thu-lai-2"));
    const mask = strokesToCanvas(page);
    const protectWindow = typeof brushProtectWindow === "function" ? brushProtectWindow(page, mask) : null;
    if (protectWindow && typeof brushTouchesKeptReview === "function" &&
        brushTouchesKeptReview(page, protectWindow)) {
      setStatus(uiTextIn(null, "net-co-cham-vung-da-giu-ban-goc-hoan-tac-quyet-d-2"));
      return;
    }
    const out = await inpaintRaster(base, mask, {
      onProgress: ({ phase, ratio }) => {
        if (phase === "download") setStatus(uiTemplate("dang-tai-model-xoa-chu-0", undefined, Math.round(ratio * 100)), true);
        else if (phase === "inpaint") setStatus(uiTextIn(null, "dang-xoa-tai-tao-vung-da-to-2"), true);
        else setStatus(uiTextIn(null, "dang-khoi-tao-model-2"), true);
      },
    });
    if (out) {
      const cleaned = await canvasToBlob(out, "image/png");
      if (!cleaned?.size || cleaned.type !== "image/png") throw new Error(uiTextIn(null, "khong-tao-duoc-anh-nen-sach-2"));
      if (protectWindow && typeof brushTouchesKeptReview === "function" &&
          brushTouchesKeptReview(page, protectWindow)) {
        setStatus(uiTextIn(null, "net-co-cham-vung-da-giu-ban-goc-trong-luc-xu-ly--2"));
        return;
      }
      if (!canPublish()) throw new Error(uiTextIn(null, "trang-hoac-net-co-da-thay-doi-hay-thu-lai-2"));
      page.cleanBlob = cleaned;
      delete page.cleanupReviewRecoveryMissing;
      delete page.cleanupReviewRecoveryDeferred;
      dropCleanImage(page.id);
      if (page.brushMask?.strokes?.length) {
        if (!Array.isArray(page.cleanManualStrokes)) page.cleanManualStrokes = [];
        page.cleanManualStrokes.push(...JSON.parse(JSON.stringify(page.brushMask.strokes))
          .map((stroke) => ({ ...stroke, protectBlur: true,
            ...(protectWindow ? { protectWindow } : {}) })));
      }
      if (protectWindow && typeof invalidateOverlappingCleanupReviews === "function") {
        invalidateOverlappingCleanupReviews(page, null, {
          kind: "rect", x: protectWindow.x, y: protectWindow.y,
          w: protectWindow.w, h: protectWindow.h, rot: 0,
        });
      }
      if (typeof refreshCleanupReviewPreview === "function") refreshCleanupReviewPreview();
      page.brushMask = null;
      renderBrush();
      renderResult();
      renderPages();
      schedulePersist();
      setStatus(uiTextIn(null, "da-xoa-vung-da-to-2"), false, true);
    } else {
      setStatus(uiTextIn(null, "khong-co-vung-de-xoa-2"));
    }
  } catch (err) {
    console.error(err);
    setStatus(uiTemplate("loi-xoa-co-0", undefined, err.message));
  } finally {
    setBusy(false);
  }
}

// Opt in to small, local cleanup on flat paper. Do not rerun AI, widen a
// detected box, or restore source pixels under the current clean raster.
async function applyFlatBrush() {
  const project = state;
  const page = activePage();
  const strokes = page?.brushMask?.strokes;
  if (!page || pageActionsBlocked() || keepOriginalEnabled(page) || currentStroke || drag || drawStart) return;
  if (!strokes?.length) {
    setStatus(uiTextIn(null, "chua-to-vung-co-vet-can-don-2"));
    return;
  }
  const { cleanBlob, imageBlob, brushMask, width, height } = page;
  if (!cleanBlob) {
    setStatus(uiTextIn(null, "chua-co-nen-da-xoa-chu-de-don-vet-thao-tac-nay-g-2"));
    return;
  }
  const crop = flatBrushBounds(strokes, width, height);
  if (!crop) {
    setStatus(uiTextIn(null, "hay-to-mot-vung-nho-tren-nen-trang-khong-sat-mep-2"));
    return;
  }
  const touchesKept = () => page.regions.some(region => {
    if (!region.style?.keep) return false;
    const b = regionBounds(region);
    return b.x < crop.x + crop.w && b.x + b.w > crop.x &&
      b.y < crop.y + crop.h && b.y + b.h > crop.y;
  });
  const touchesKeptReview = () => typeof brushTouchesKeptReview === "function" &&
    brushTouchesKeptReview(page, crop);
  if (touchesKept()) {
    setStatus(uiTextIn(null, "net-co-o-sat-vung-giu-nguyen-chua-thay-doi-anh-2"));
    return;
  }
  if (touchesKeptReview()) {
    setStatus(uiTextIn(null, "net-co-o-sat-vung-da-giu-ban-goc-chua-thay-doi-a-2"));
    return;
  }
  const strokesKey = JSON.stringify(strokes);
  const canPublish = () => !projectOpen.active && state === project &&
    activePage() === page && state.activeId === page.id && project.pages.includes(page) &&
    !page.pending && !keepOriginalEnabled(page) && !touchesKept() &&
    page.width === width && page.height === height &&
    page.imageBlob === imageBlob && page.cleanBlob === cleanBlob &&
    page.brushMask === brushMask && JSON.stringify(brushMask.strokes) === strokesKey;
  setBusy(true);
  try {
    setStatus(uiTextIn(null, "dang-kiem-tra-nen-trang-quanh-net-co-2"), true);
    const { img } = await getCleanImage(page);
    if (!canPublish()) throw new Error(uiTextIn(null, "trang-hoac-net-co-da-thay-doi-hay-thu-lai-2"));
    const canvas = repairFlatBrush(img, strokesToCanvas(page, crop), crop, width, height);
    if (!canvas) {
      setStatus(uiTextIn(null, "khong-thay-vet-xam-tren-nen-trang-deu-hoac-anh-n-2"));
      return;
    }
    const cleaned = await canvasToBlob(canvas, "image/png");
    if (!cleaned?.size || cleaned.type !== "image/png") throw new Error(uiTextIn(null, "khong-tao-duoc-anh-nen-sach-2"));
    if (!canPublish()) throw new Error(uiTextIn(null, "trang-hoac-net-co-da-thay-doi-hay-thu-lai-2"));
    if (touchesKeptReview()) {
      setStatus(uiTextIn(null, "net-co-cham-vung-da-giu-ban-goc-trong-luc-xu-ly--2"));
      return;
    }

    // Like Reset Page, use an exact before/after pair and cancel deferred
    // checkpoints so the first Undo restores the current raster and stroke.
    settlePendingTm(project);
    const before = cloneModel(project);
    const after = { ...before, pages: [...before.pages] };
    const index = project.pages.indexOf(page);
    after.pages[index] = {
      ...before.pages[index],
      cleanBlob: cleaned,
      brushMask: null,
      cleanManualStrokes: [
        ...(before.pages[index].cleanManualStrokes || []),
        ...JSON.parse(JSON.stringify(strokes)),
      ],
    };
    persistSoon.cancel();
    commitSoon.cancel();
    recordSnapshot(before);
    page.cleanBlob = cleaned;
    delete page.cleanupReviewRecoveryMissing;
    delete page.cleanupReviewRecoveryDeferred;
    if (!Array.isArray(page.cleanManualStrokes)) page.cleanManualStrokes = [];
    page.cleanManualStrokes.push(...JSON.parse(JSON.stringify(strokes))
      .map((stroke) => ({ ...stroke, protectBlur: false })));
    if (typeof invalidateOverlappingCleanupReviews === "function") {
      invalidateOverlappingCleanupReviews(page, null, {
        kind: "rect", x: crop.x, y: crop.y, w: crop.w, h: crop.h, rot: 0,
      });
    }
    if (typeof refreshCleanupReviewPreview === "function") refreshCleanupReviewPreview();
    after.pages[index].regions = JSON.parse(JSON.stringify(page.regions));
    delete after.pages[index].cleanupReviewRecoveryMissing;
    delete after.pages[index].cleanupReviewRecoveryDeferred;
    page.brushMask = null;
    recordSnapshot(after);
    projectDirty = true;
    dropCleanImage(page.id);
    renderBrush();
    renderResult();
    renderPages();
    setStatus(uiTextIn(null, "da-don-vet-trong-net-co-chon-hoan-tac-de-khoi-ph-2"), false, true);
    void persistProject(project).catch(reportAutosaveError);
  } catch (err) {
    console.error(err);
    setStatus(uiTemplate("loi-don-vet-0", undefined, err.message));
  } finally {
    setBusy(false);
  }
}

function resultRegionForEvent(e) {
  const guide = e.target.closest("[data-id]");
  const page = activePage();
  if (!guide || !state.display.compare || !state.display.showBoxes || !resultRasterMatches(page)) return null;
  return page.regions.find(r => r.id === guide.dataset.id);
}

els.resultRegions.addEventListener("pointerdown", (e) => {
  if (projectOpen.active || busy || drag || currentStroke || drawStart || e.button !== 0) return;
  if (brushMode) {
    startStroke(e, "translation");
    e.preventDefault();
    return;
  }
  const r = resultRegionForEvent(e);
  if (!r) return;
  if (r.id !== selectedId) select(r.id);
  lastClick = { id: null, t: 0 };
  const placement = !r.style.keep && pageTranslationPlacement(r, activePage());
  if (placement) {
    drag = { mode: "translationMove", region: r, pointerId: e.pointerId,
      start: toImageCoords(e, els.resultStage), orig: placement, moved: false };
    // Capture on the stable parent; guide children are rebuilt while dragging.
    try { els.resultRegions.setPointerCapture(e.pointerId); } catch { /* No active capture. */ }
  }
  e.preventDefault();
});

const RESULT_ARROWS = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]};
function placeTranslation(region, page, x, y) {
  if (region.style.keep) return false;
  const next = pageTranslationPlacement(region, page, { x, y });
  const prior = pageTranslationPlacement(region, page);
  if (!next || !prior || (prior.x === next.x && prior.y === next.y)) return false;
  region.translationPosition = { x: next.x, y: next.y };
  return true;
}

els.resultRegions.addEventListener("keydown", (e) => {
  if (projectOpen.active || busy || drag || e.altKey || e.ctrlKey || e.metaKey) return;
  const arrow = Object.hasOwn(RESULT_ARROWS, e.key) ? RESULT_ARROWS[e.key] : null;
  if (!arrow && e.key !== "Enter" && e.key !== " ") return;
  const r = resultRegionForEvent(e);
  if (!r) return;
  if (r.id !== selectedId) select(r.id);
  if (arrow && !r.style.keep) {
    const p = pageTranslationPlacement(r, activePage()), step = e.shiftKey ? 10 : 1;
    if (p && placeTranslation(r, activePage(), p.x + arrow[0]*step, p.y + arrow[1]*step)) {
      renderOverlay();
      renderFields();
      persistSoon();
    }
  }
  els.resultRegions.querySelector(`[data-id="${CSS.escape(r.id)}"]`)?.focus({preventScroll:true});
  e.preventDefault();
});

els.overlay.addEventListener("pointerdown", (e) => {
  if (drag?.mode === "translationMove" || (busy && !queueRunning)) return;
  if (brushMode) {
    startStroke(e, "original");
    e.preventDefault();
    return;
  }
  const quadH = e.target.closest(".quad-handle");
  const quadPoly = e.target.closest(".quad-poly");
  if (quadH) {
    const region = activePage().regions.find((r) => r.id === quadH.dataset.id);
    if (!region) return;
    if (region.id !== selectedId) select(region.id);
    drag = { mode: "quadCorner", region, corner: Number(quadH.dataset.i) };
    e.preventDefault();
    return;
  }
  if (quadPoly && !drawMode) {
    const region = activePage().regions.find((r) => r.id === quadPoly.dataset.id);
    if (!region) return;
    if (region.id !== selectedId) select(region.id);
    drag = {
      mode: "quadMove",
      region,
      start: toImageCoords(e),
      origQuad: region.quad.map((p) => [p[0], p[1]]),
      moved: false,
    };
    e.preventDefault();
    return;
  }
  const handle = e.target.closest(".handle");
  const boxEl = e.target.closest(".box[data-id]");
  if (drawMode || !boxEl) {
    if (drawMode) {
      drawStart = toImageCoords(e);
      drawEnd = drawStart;
      e.preventDefault();
    } else if (!boxEl) {
      select(null);
    }
    return;
  }
  const region = activePage().regions.find((r) => r.id === boxEl.dataset.id);
  if (!region) return;
  if (region.id !== selectedId) select(region.id);
  const liveBox = els.overlay.querySelector(`.box[data-id="${CSS.escape(region.id)}"]`);
  const dir = handle?.dataset.dir || "move";
  drag = {
    mode: dir === "rot" ? "rotate" : dir === "move" ? "move" : "resize",
    dir,
    region,
    start: toImageCoords(e),
    orig: { x: region.x, y: region.y, w: region.w, h: region.h, rot: region.rot || 0 },
    boxEl: liveBox,
    moved: false,
  };
  e.preventDefault();
});

function syncQuadBbox(r) {
  clearOcrEvidence(r);
  const b = regionBounds(r);
  r.x = Math.round(b.x);
  r.y = Math.round(b.y);
  r.w = Math.round(b.w);
  r.h = Math.round(b.h);
}

function addVertex(r) {
  const q = r.quad;
  if (!q) return;
  let best = 0;
  let bestLen = -1;
  for (let i = 0; i < q.length; i++) {
    const a = q[i];
    const b = q[(i + 1) % q.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > bestLen) {
      bestLen = len;
      best = i;
    }
  }
  const a = q[best];
  const b = q[(best + 1) % q.length];
  q.splice(best + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  syncQuadBbox(r);
  renderOverlay();
  renderFields();
  schedulePersist();
}

function removeVertex(r) {
  if (!r.quad || r.quad.length <= 3) return;
  r.quad.pop();
  syncQuadBbox(r);
  renderOverlay();
  renderFields();
  schedulePersist();
}

window.addEventListener("pointermove", (e) => {
  if (projectOpen.active) return;
  if (currentStroke) {
    extendStroke(e);
    e.preventDefault();
    return;
  }
  if (drawStart) {
    drawEnd = toImageCoords(e);
    updateDrawGhost(drawStart, drawEnd);
    return;
  }
  if (!drag) return;
  if (drag.mode === "translationMove") {
    const page = activePage();
    if (e.pointerId !== drag.pointerId || !resultRasterMatches(page) || !page.regions.includes(drag.region)) return;
    const p = toImageCoords(e, els.resultStage);
    const dx = Math.round(p.x - drag.start.x);
    const dy = Math.round(p.y - drag.start.y);
    if (!drag.moved && !dx && !dy) return;
    if (!placeTranslation(drag.region, page, drag.orig.x + dx, drag.orig.y + dy)) return;
    drag.moved = true;
    renderResultRegions(page, state.display.scale);
    scheduleResult();
    e.preventDefault();
    return;
  }
  const s = state.display.scale;
  const p = toImageCoords(e);
  const r = drag.region;

  if (drag.mode === "quadCorner") {
    r.quad[drag.corner] = [Math.round(p.x), Math.round(p.y)];
    syncQuadBbox(r);
    renderOverlay();
    e.preventDefault();
    return;
  }
  if (drag.mode === "quadMove") {
    const dx = p.x - drag.start.x;
    const dy = p.y - drag.start.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    if (dx || dy) pinTranslationPosition(r);
    r.quad = drag.origQuad.map((q) => [Math.round(q[0] + dx), Math.round(q[1] + dy)]);
    syncQuadBbox(r);
    renderOverlay();
    e.preventDefault();
    return;
  }
  if (drag.mode === "rotate") {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    let ang = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90;
    ang = e.shiftKey ? Math.round(ang / 15) * 15 : Math.round(ang);
    const rotation=((ang + 180) % 360) - 180;
    if(rotation!==r.rot)clearOcrEvidence(r);
    r.rot = rotation;
    prunePageOcrEvidence(activePage(), state.settings);
    renderOverlay();
    e.preventDefault();
    return;
  }

  const dx = p.x - drag.start.x;
  const dy = p.y - drag.start.y;
  if (Math.abs(dx) > 3 || Math.abs(dy) > 3 || drag.mode === "resize") drag.moved = true;
  if (drag.mode === "move") {
    const x = Math.round(drag.orig.x + dx);
    const y = Math.round(drag.orig.y + dy);
    if (x !== r.x || y !== r.y) pinTranslationPosition(r);
    r.x = x;
    r.y = y;
  } else if (drag.mode === "resize") {
    const a = ((drag.orig.rot || 0) * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const R = (px, py) => [px * cos - py * sin, px * sin + py * cos];
    const Rinv = (px, py) => [px * cos + py * sin, -px * sin + py * cos];
    const ocx = drag.orig.x + drag.orig.w / 2;
    const ocy = drag.orig.y + drag.orig.h / 2;
    const dir = drag.dir;
    const signX = dir.includes("w") ? 1 : dir.includes("e") ? -1 : 0;
    const signY = dir.includes("n") ? 1 : dir.includes("s") ? -1 : 0;
    const [alx, aly] = R((signX * drag.orig.w) / 2, (signY * drag.orig.h) / 2);
    const awx = ocx + alx;
    const awy = ocy + aly;
    const [lpx, lpy] = Rinv(p.x - awx, p.y - awy);
    let nw = signX !== 0 ? Math.abs(lpx) : drag.orig.w;
    let nh = signY !== 0 ? Math.abs(lpy) : drag.orig.h;
    nw = Math.max(12, nw);
    nh = Math.max(12, nh);
    const [nalx, naly] = R(signX !== 0 ? (signX * nw) / 2 : 0, signY !== 0 ? (signY * nh) / 2 : 0);
    const ncx = awx - nalx;
    const ncy = awy - naly;
    r.w = Math.round(nw);
    r.h = Math.round(nh);
    r.x = Math.round(ncx - nw / 2);
    r.y = Math.round(ncy - nh / 2);
  }
  if(r.x!==drag.orig.x||r.y!==drag.orig.y||r.w!==drag.orig.w||r.h!==drag.orig.h) {
    clearOcrEvidence(r);
    prunePageOcrEvidence(activePage(), state.settings);
  }
  positionBox(drag.boxEl, r, s);
  refreshSinglePanePreview(r, s);
  renderResultRegions(activePage(), s);
  scheduleOverlayFills();
  e.preventDefault();
});

function finishTranslationDrag(e) {
  if (drag?.mode !== "translationMove" || drag.pointerId !== e.pointerId) return false;
  const d = drag;
  drag = null;
  if (d.moved) {
    renderOverlay();
    renderFields();
    schedulePersist();
  }
  return true;
}

window.addEventListener("pointercancel", finishTranslationDrag);
els.resultRegions.addEventListener("lostpointercapture", finishTranslationDrag);
window.addEventListener("pointerup", (e) => {
  if (drag?.mode === "translationMove") {
    finishTranslationDrag(e);
    return;
  }
  if (projectOpen.active) return;
  if (currentStroke) {
    endStroke();
    return;
  }
  if (drawStart) {
    finishDraw(drawStart, drawEnd || drawStart);
    drawStart = null;
    drawEnd = null;
    return;
  }
  if (drag) {
    const d = drag;
    drag = null;
    // Chỉ coi là double-click (zoom) khi bấm 2 lần mà KHÔNG di chuyển.
    if (d.mode === "move" && !d.moved) {
      const now = performance.now();
      if (lastClick.id === d.region.id && now - lastClick.t < 350) {
        lastClick = { id: null, t: 0 };
        zoomToRegion(d.region);
        return;
      }
      lastClick = { id: d.region.id, t: now };
    } else {
      lastClick = { id: null, t: 0 };
    }
    renderOverlay();
    renderRegionsList();
    renderFields();
    schedulePersist();
  }
});

function positionBox(el, r, s) {
  if (!el) return;
  el.style.left = `${r.x * s}px`;
  el.style.top = `${r.y * s}px`;
  el.style.width = `${r.w * s}px`;
  el.style.height = `${r.h * s}px`;
}

let ghostEl = null;
function updateDrawGhost(a, b) {
  if (!ghostEl) {
    ghostEl = document.createElement("div");
    ghostEl.className = "box manual selected";
    els.overlay.appendChild(ghostEl);
  }
  const s = state.display.scale;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(a.x - b.x);
  const h = Math.abs(a.y - b.y);
  positionBox(ghostEl, { x, y, w, h }, s);
}

function finishDraw(a, b) {
  ghostEl?.remove();
  ghostEl = null;
  let x = Math.min(a.x, b.x);
  let y = Math.min(a.y, b.y);
  let w = Math.abs(a.x - b.x);
  let h = Math.abs(a.y - b.y);
  if (w < 16 || h < 16) {
    x = a.x;
    y = a.y;
    w = 160;
    h = 90;
  }
  const page = activePage();
  if (!page || keepOriginalEnabled(page)) {
    drawMode = false;
    $("btnAddRegion").classList.remove("primary");
    return;
  }
  const region = makeRegion({ cls: "manual", box: { x, y, w, h } });
  applyGlobalToRegion(region);
  page.regions.push(region);
  selectedId = region.id;
  drawMode = false;
  $("btnAddRegion").classList.remove("primary");
  renderOverlay();
  renderRegionsList();
  renderFields();
  persistSoon();
}

function setRegionKeep(r, keep) {
  r.style.keep = keep;
  if (!keep || drag?.mode !== "translationMove" || drag.region !== r) return;
  const pointerId = drag.pointerId;
  drag = null;
  // Clear ownership before releasing capture, so a late event cannot finish
  // a stale gesture if Keep is immediately switched off again.
  if (els.resultRegions.hasPointerCapture(pointerId)) els.resultRegions.releasePointerCapture(pointerId);
}

function toggleKeep() {
  const r = activeRegion();
  if (!r) return;
  setRegionKeep(r, !r.style.keep);
  renderOverlay();
  renderRegionsList();
  renderFields();
  if (activePage()) updatePageBadge(activePage().id);
  updatePageInfo();
  schedulePersist();
  setStatus(r.style.keep ? uiTextIn(null, "da-giu-nguyen-vung-khong-dich-xoa-2") : uiTextIn(null, "da-bo-giu-nguyen-2"), false, true);
}

document.addEventListener("keydown", (e) => {
  if (projectOpen.active) return;
  if (typeof cleanupReviewPage !== "undefined" && cleanupReviewPage) return;
  const tag = document.activeElement?.tagName;
  const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  const mod = e.metaKey || e.ctrlKey;

  // Hoàn tác / làm lại (để native undo khi đang gõ trong ô nhập)
  if (mod && !typing && (e.key === "z" || e.key === "Z")) {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if (mod && !typing && (e.key === "y" || e.key === "Y")) {
    e.preventDefault();
    redo();
    return;
  }
  if (mod && !typing && e.key === "0") {
    e.preventDefault();
    state.display.fit = true;
    applyScale();
    renderOverlay();
    return;
  }

  // Giữ nguyên: K khi không gõ chữ, hoặc Alt+K khi đang gõ.
  const isK = e.code === "KeyK" || (e.key || "").toLowerCase() === "k";
  if (selectedId && isK && (!typing || e.altKey)) {
    e.preventDefault();
    toggleKeep();
    return;
  }
  if (typing) return;
  if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
    e.preventDefault();
    deleteRegion(selectedId);
  }
});

/* ---------------- Regions ---------------- */

function select(id) {
  selectedId = id;
  renderOverlay();
  renderRegionsList();
  renderFields();
}

function deleteRegion(id) {
  const page = activePage();
  if (!page) return;
  const target = page.regions.find((region) => region.id === id);
  if (target?.cleanupReview?.status === "pending") {
    setStatus(uiTextIn(null, "vung-dang-cho-duyet-nen-hay-dung-duyet-nen-de-du-2"));
    return;
  }
  if (target?.cleanupReview?.status === "kept" && typeof confirm === "function" && !confirm(
    uiTextIn(null, "vung-nay-dang-duoc-giu-ban-goc-tu-duyet-nen-xoa--2"),
  )) return;
  page.regions = page.regions.filter((r) => r.id !== id);
  if (selectedId === id) selectedId = null;
  renderOverlay();
  renderRegionsList();
  renderFields();
  updatePageInfo();
  renderPages();
  persistSoon();
}

function renderRegionsList() {
  syncPageKeepUI();
  renderCleanupReviewEntry();
  const page = activePage();
  els.regionList.innerHTML = "";
  if (!page || !page.regions.length) {
    els.regionList.innerHTML = uiTextIn(null, "chua-co-vung-nao");
    return;
  }
  page.regions.forEach((r, i) => {
    const div = document.createElement("div");
    const warnings = activeProfileWarnings(r).length;
    div.className = "region-item" + (r.id === selectedId ? " active" : "") + (r.style.keep ? " keep" : "") +
      (r.profileStale ? " stale" : "") + (warnings ? " warning" : "") + (r.manual ? " manual-edit" : "");
    const dst = r.style.keep ? uiTextIn(null, "giu-nguyen-2") : r.text || uiTextIn(null, "chua-dich-6");
    const badges = [
      r.manual ? uiTextIn(null, "tay") : "",
      r.profileStale ? uiTextIn(null, "can-dich-lai") : "",
      warnings ? uiTemplate("0-canh-bao", undefined, warnings) : "",
    ].join("");
    div.innerHTML = `<span class="src">${i + 1}. ${escapeHtml(r.source || CLASS_LABEL_VI[r.cls] || r.cls)}</span>
      <span class="dst">${escapeHtml(dst)}${badges}</span>`;
    div.addEventListener("click", () => select(r.id));
    els.regionList.appendChild(div);
  });
}

function renderFields() {
  const r = activeRegion();
  if (!r) {
    els.fields.innerHTML = uiTextIn(null, "chon-mot-vung-tren-anh-de-nhap-ban-dich-2");
    return;
  }
  // Giữ nguyên focus + vị trí con trỏ khi dựng lại (tránh mất focus lúc hàng đợi chạy).
  const focused = document.activeElement;
  const restoreId = focused && els.fields.contains(focused) ? focused.id : null;
  const selStart = restoreId ? focused.selectionStart ?? null : null;
  const selEnd = restoreId ? focused.selectionEnd ?? null : null;
  const advOpen = !!els.fields.querySelector(".adv-fields")?.open;
  const fontOptions = selectableFontFamilies(translationDirection()).map(
    (f) => `<option value="${escapeHtml(f.value)}" ${f.value === r.style.family ? "selected" : ""}>${f.label}</option>`,
  ).join("");
  const effectiveTransform = effectiveTextTransform(r.style, r.source);
  const autoUppercase = autoUppercaseEnabled(r.style);
  const dis = "";

  function ensureCustom(reg) {
    if (!reg.custom) enableCustomTextStyle(reg, globalTextStyle().size);
    reg.custom = true;
    const cb = els.fields.querySelector("#fldCustom");
    if (cb) cb.checked = true;
  }

  const activePreset = matchingPreset(r);
  const activePresetId = activePreset ? activePreset.id : null;
  const profileState = normalizeTranslationProfile(state.translationProfile);
  const chapterNumber = activeChapterNumber();
  const addressResolution = resolveAddressRule(profileState, {
    speakerId: r.speakerId || "",
    listenerId: r.listenerId || "",
    chapterNumber,
  });
  const ruleNote = addressResolution.conflict
    ? uiTextIn(null, "xung-dot-quy-tac-xung-ho-mo-ho-so-dich-de-xu-ly-2")
    : addressResolution.rule
      ? uiTemplate("0-1-tu-xung-2-goi-3", undefined, addressResolution.rule.label || uiTextIn(null, "quy-tac"), addressResolution.rule.enforcement === "locked" ? uiTextIn(null, "khoa-cung") : uiTextIn(null, "uu-tien"), addressResolution.rule.selfTerm || "…", addressResolution.rule.addressTerm || "…")
      : "";
  const characterOptions = (selected) => [
    uiTextIn(null, "chua-gan"),
    ...profileState.characters.map((character) =>
      `<option value="${escapeHtml(character.id)}" ${character.id === selected ? "selected" : ""}>${escapeHtml(character.name)}</option>`),
  ].join("");
  const activeWarnings = actionableProfileWarnings(r);
  const dialogueGroups = groupProfileWarnings({ chapters: state.chapters, profile: profileState });
  const profileWarningHtml = fieldProfileWarningHtml(r);
  const staleHtml = r.profileStale
    ? `<div class="profile-warning-box">${uiTextIn(null, "ban-dich-co-the-da-cu")}</div>`
    : "";

  els.fields.innerHTML = `
    <div class="inline-title">
      <label style="margin:0">${uiTextIn(null, "ban-dich-4")}</label>
<span class="cls">${escapeHtml(CLASS_LABEL_VI[r.cls] || r.cls)} · ${escapeHtml(String(r.w))}×${escapeHtml(String(r.h))}</span>
    </div>
    <div class="custom-row">
      <label><input type="checkbox" id="fldCustom" ${r.custom ? "checked" : ""}/> ${uiTextIn(null, "tuy-chinh-rieng-khung-nay")}</label>
      ${r.custom ? `<button id="btnUseGlobal">${uiTextIn(null, "dung-kieu-du-an")}</button>` : `<span class="cls">${uiTextIn(null, "dang-dung-kieu-mac-dinh-du-an")}</span>`}
    </div>
    <div class="preset-row">
      <label style="margin:0">${uiTextIn(null, "kieu-chu-nhanh")}</label>
      <div class="preset-chips">
        ${(state.styles || []).map((p) => `<button type="button" class="preset-chip${p.id === activePresetId ? " active" : ""}" data-id="${escapeHtml(p.id)}" title="${p.id === activePresetId ? uiTextIn(null, "dang-dung-bam-de-bo-ve-kieu-chung") : uiTextIn(null, "ap-kieu")} : ${escapeHtml(p.name)}">${escapeHtml(p.name)}<span class="preset-del" data-del="${escapeHtml(p.id)}" title="${uiTextIn(null, "xoa-kieu")}">×</span></button>`).join("")}
        <button type="button" class="preset-chip add" id="btnSavePreset" title="${uiTextIn(null, "luu-kieu-chu-dang-dung-thanh-kieu-nhanh")}">${uiTextIn(null, "luu-kieu")}</button>
      </div>
    </div>
    <textarea id="fldText" aria-describedby="fldOverflow" placeholder="${uiTextIn(null, "nhap-ban-dich-cua-ban-enter-de-xuong-hang-theo-y")}">${escapeHtml(r.text || "")}</textarea>
    <p id="fldOverflow" role="status" style="margin:0"></p>
    <div id="fldProfileStale">${staleHtml}</div>
    <div id="fldProfileWarnings" aria-live="polite">${profileWarningHtml}</div>
    <div class="field-assignment">
      <div class="inline-title">
        <label style="margin:0">${uiTextIn(null, "nguoi-noi-nguoi-nghe")}</label>
        <span class="assign-state${r.assignmentConfirmed ? " confirmed" : ""}">${r.assignmentConfirmed ? uiTextIn(null, "da-xac-nhan") : (r.speakerId || r.listenerId) ? uiTextIn(null, "ai-de-xuat-chua-xac-nhan") : uiTextIn(null, "chua-gan-2")}</span>
      </div>
      ${profileState.characters.length ? `
        <div class="grid2">
          <label>${uiTextIn(null, "nguoi-noi")}<select id="fldSpeaker">${characterOptions(r.speakerId || "")}</select></label>
          <label>${uiTextIn(null, "nguoi-nghe")}<select id="fldListener">${characterOptions(r.listenerId || "")}</select></label>
        </div>` : `<p class="muted">${uiTextIn(null, "chua-co-nhan-vat-trong-ho-so")}</p>`}
      ${ruleNote ? `<p class="profile-hint">${uiTemplate("quy-tac-dang-ap-dung", undefined, escapeHtml(ruleNote))}</p>` : ""}
      <div class="field-profile-tools">
        ${profileState.characters.length ? `<button id="btnConfirmAssignment" type="button">${uiTextIn(null, "xac-nhan-cap")}</button>` : ""}
        <button id="btnOpenProfileFromField" type="button">${uiTextIn(null, "ho-so-dich-2")}</button>
        ${(r.speakerId || r.listenerId) ? `<button id="btnQuickAddressRule" type="button">${uiTextIn(null, "luu-xung-ho-thanh-quy-tac")}</button>` : ""}
        <button id="btnQuickGlossary" type="button" ${r.source && r.text ? "" : "disabled"}>${uiTextIn(null, "luu-cum-tu-vao-glossary")}</button>
        <button id="btnAcceptWarnings" type="button" ${activeWarnings.length ? "" : "hidden"}>${uiTextIn(null, "chap-nhan-ngoai-le")}</button>
        <button id="btnDialogueExceptions" type="button" ${dialogueGroups.length ? "" : "hidden"}>${uiTemplate("duyet-ngoai-le-doi-thoai-0", undefined, dialogueGroups.length)}</button>
      </div>
    </div>

    <div>
      <label>${uiTextIn(null, "nguyen-van-ocr")}</label>
      <textarea id="fldSource" style="min-height:48px" placeholder="${uiTextIn(null, "chua-co-2")}">${escapeHtml(r.source || "")}</textarea>
      <div class="region-actions">
        <button id="btnUseSource" style="flex:1">${uiTextIn(null, "dung-nguyen-van")}</button>
      </div>
    </div>

    <div>
      <label>${uiTextIn(null, "kieu-chu")}</label>
      <select id="fldFamily" ${dis}>${fontOptions}</select>
      <div class="region-actions">
        <input type="text" id="fldFontCustom" list="localFontsList" placeholder="${uiTextIn(null, "font-tuy-chinh-2")}" value="${escapeHtml(customFontName(r.style.family))}"/>
        <button id="fldFontPick" title="${uiTextIn(null, "chon-font-cai-trong-may-chrome-edge")}">${uiTextIn(null, "font-may")}</button>
      </div>
      <div class="region-actions">
        <button type="button" id="btnFontFromSource" style="flex:1" ${fontMatchText(r) ? "" : "disabled"} title="${fontMatchText(r) ? uiTextIn(null, "so-khop-net-chu-trong-vung-goc-de-chon-font-tieng-viet") : uiTextIn(null, "can-ocr-hoac-nhap-nguyen-van-truoc-khi-so-khop-font")}">${uiTextIn(null, "tu-chon-font-giong-ban-goc")}</button>
      </div>
      <div class="region-actions">
        <button id="btnFamilyAll" style="flex:1" title="${uiTextIn(null, "dat-kieu-chu-nay-cho-moi-vung-cua-tat-ca-cac-trang")}">${uiTextIn(null, "ap-dung-cho-tat-ca-vung")}</button>
      </div>
    </div>

    <div class="grid3">
      <div>
        <label>${uiTextIn(null, "co-chu-toi-da-khi-tu-co")}</label>
        <input type="number" id="fldSize" min="7" max="160" value="${effectiveTextSize(r, globalTextStyle().size)}" ${dis}/>
      </div>
      <div>
        <label>${uiTextIn(null, "kieu")}</label>
        <select id="fldWeight" ${dis}>
          <option value="400" ${r.style.weight === "400" ? "selected" : ""}>${uiTextIn(null, "thuong")}</option>
          <option value="700" ${r.style.weight === "700" ? "selected" : ""}>${uiTextIn(null, "dam")}</option>
        </select>
      </div>
      <div>
        <label>${uiTextIn(null, "mau")}</label>
        <div class="color-row">
          <button type="button" class="swatch" style="--sw:#111111" data-target="fldColor" data-color="#111111" title="${uiTextIn(null, "den")}"></button>
          <button type="button" class="swatch" style="--sw:#ffffff" data-target="fldColor" data-color="#ffffff" title="${uiTextIn(null, "trang")}"></button>
          <input type="color" id="fldColor" ${dis} class="hidden-color"/>
          <button type="button" class="palette-btn" data-target="fldColor" title="${uiTextIn(null, "bang-mau-cua-project")}"><i data-lucide="palette"></i></button>
        </div>
      </div>
    </div>

    <div class="row">
      <div>
        <label>${uiTextIn(null, "dang-chu")}</label>
        <select id="fldTransform" ${dis}>
          <option value="none" ${effectiveTransform === "none" ? "selected" : ""}>${uiTextIn(null, "binh-thuong")}</option>
          <option value="uppercase" ${effectiveTransform === "uppercase" ? "selected" : ""}>${uiTextIn(null, "in-hoa")}</option>
          <option value="lowercase" ${effectiveTransform === "lowercase" ? "selected" : ""}>${uiTextIn(null, "in-thuong")}</option>
          <option value="capitalize" ${effectiveTransform === "capitalize" ? "selected" : ""}>${uiTextIn(null, "viet-hoa")}</option>
        </select>
      </div>
      <label class="inline" style="text-transform:none;color:var(--text);align-self:flex-end;padding-bottom:7px">
        <input type="checkbox" id="fldItalic" ${r.style.italic ? "checked" : ""} ${dis}/> ${uiTextIn(null, "in-nghieng")}
      </label>
    </div>
    <label class="inline" style="text-transform:none;color:var(--text)" title="${uiTextIn(null, "mac-dinh-bat-neu-nguyen-van-viet-hoa-het-tat-neu-nguyen-van-khong")}">
      <input type="checkbox" id="fldUppercase" ${effectiveTransform === "uppercase" ? "checked" : ""} ${dis}/> ${uiTextIn(null, "viet-hoa-toan-bo-ban-dich")}
      <span class="cls">· ${autoUppercase ? uiTextIn(null, "tu-dong-theo-nguyen-van") : uiTextIn(null, "dat-thu-cong")}</span>
    </label>
    <p class="muted" style="margin:0;font-size:11px">${uiTextIn(null, "mac-dinh-bat-khi-ban-goc-viet-hoa-het-tat-khi-ban-goc-khong")}</p>

    <div class="row">
      <div>
        <label>${uiTextIn(null, "ngang")}</label>
        <select id="fldAlign" ${dis}>
          <option value="left" ${r.style.align === "left" ? "selected" : ""}>${uiTextIn(null, "trai")}</option>
          <option value="center" ${r.style.align === "center" ? "selected" : ""}>${uiTextIn(null, "giua")}</option>
          <option value="right" ${r.style.align === "right" ? "selected" : ""}>${uiTextIn(null, "phai")}</option>
        </select>
      </div>
      <div>
        <label>${uiTextIn(null, "doc")}</label>
        <select id="fldValign" ${dis}>
          <option value="top" ${r.style.valign === "top" ? "selected" : ""}>${uiTextIn(null, "tren")}</option>
          <option value="middle" ${r.style.valign === "middle" ? "selected" : ""}>${uiTextIn(null, "giua")}</option>
          <option value="bottom" ${r.style.valign === "bottom" ? "selected" : ""}>${uiTextIn(null, "duoi")}</option>
        </select>
      </div>
    </div>

    <label class="inline" style="text-transform:none;color:var(--text)">
      <input type="checkbox" id="fldAutoFit" ${r.style.autoFit ? "checked" : ""} ${dis}/> ${uiTextIn(null, "tu-co-chu-cho-vua")}
    </label>

    <label class="inline" style="text-transform:none;color:var(--text)" title="${uiTextIn(null, "khong-dich-khong-xoa-nen-khong-ve-de-vung-nay")}">
      <input type="checkbox" id="fldKeep" ${r.style.keep ? "checked" : ""}/> ${uiTextIn(null, "giu-nguyen-ten-rieng-khong-dich-xoa")}
    </label>

    <div class="row">
      <label class="inline" style="text-transform:none;color:var(--text)">
        <input type="checkbox" id="fldOutline" ${r.style.outline ? "checked" : ""}/> ${uiTextIn(null, "vien-chu")}
      </label>
      <span class="color-row">
        <button type="button" class="swatch" style="--sw:#ffffff" data-target="fldOutlineColor" data-color="#ffffff" title="${uiTextIn(null, "trang")}"></button>
        <button type="button" class="swatch" style="--sw:#111111" data-target="fldOutlineColor" data-color="#111111" title="${uiTextIn(null, "den")}"></button>
        <input type="color" id="fldOutlineColor" class="hidden-color"/>
        <button type="button" class="palette-btn" data-target="fldOutlineColor" title="${uiTextIn(null, "bang-mau-cua-project")}"><i data-lucide="palette"></i></button>
      </span>
      <input type="number" id="fldOutlineWidth" min="0" max="10" value="${escapeHtml(r.style.outlineWidth || 2)}" style="max-width:64px"/>
    </div>

    ${r.translationPosition ? `<div class="region-actions"><button type="button" id="btnResetTranslationPosition">${uiTextIn(null, "dua-chu-dich-ve-vung-goc")}</button></div>` : ""}
    <details class="adv-fields">
      <summary>${uiTextIn(null, "nang-cao")}</summary>
    <div class="row">
      <div>
        <label title="${uiTextIn(null, "xoay-chu-theo-do-da-giac-chu-khong-tu-xoay-khi-keo-dinh")}">${uiTextIn(null, "xoay-chu-do")}</label>
        <input type="number" id="fldRot" min="-180" max="180" step="1" value="${Math.round(r.rot || 0)}"/>
      </div>
      <label class="inline" style="text-transform:none;color:var(--text);align-self:flex-end;padding-bottom:7px" title="${uiTextIn(null, "keo-cac-dinh-de-khop-chu-nghieng-hinh-thang")}">
        <input type="checkbox" id="fldQuad" ${r.shape === "quad" ? "checked" : ""}/> ${uiTextIn(null, "da-giac-4-dinh")}
      </label>
    </div>
    ${r.shape === "quad" ? `<div class="region-actions">
      <button id="btnAddVertex" title="${uiTextIn(null, "them-mot-dinh-vao-canh-dai-nhat")}">${uiTextIn(null, "them-dinh")}</button>
      <button id="btnDelVertex" ${r.quad.length <= 3 ? "disabled" : ""} title="${uiTextIn(null, "bo-dinh-cuoi")}">${uiTextIn(null, "bot-dinh")}</button>
    </div>` : ""}

    <div>
      <label>${uiTextIn(null, "xoa-nen-goc")}</label>
      <select id="fldEraseMode">
        <option value="text" ${r.style.eraseMode === "text" ? "selected" : ""}>${uiTextIn(null, "o-chu-giu-vien-bong-bong")}</option>
        <option value="bubble" ${r.style.eraseMode === "bubble" ? "selected" : ""} ${r.bubble ? "" : "disabled"}>${uiTextIn(null, "ca-bong-bong")}</option>
        <option value="none" ${r.style.eraseMode === "none" ? "selected" : ""}>${uiTextIn(null, "khong-xoa")}</option>
      </select>
    </div>

    <div class="grid3">
      <div>
        <label>${uiTextIn(null, "mau-nen")}</label>
        <div class="color-row">
          <button type="button" class="swatch" style="--sw:#ffffff" data-target="fldFillColor" data-color="#ffffff" title="${uiTextIn(null, "trang")}"></button>
          <button type="button" class="swatch" style="--sw:#111111" data-target="fldFillColor" data-color="#111111" title="${uiTextIn(null, "den")}"></button>
          <input type="color" id="fldFillColor" class="hidden-color"/>
          <button type="button" class="palette-btn" data-target="fldFillColor" title="${uiTextIn(null, "bang-mau-cua-project")}"><i data-lucide="palette"></i></button>
        </div>
      </div>
      <div>
        <label title="${uiTextIn(null, "chi-dung-cho-ca-bong-bong-chua-lai-bao-nhieu-px")}">${uiTextIn(null, "le-vien")}</label>
        <input type="number" id="fldInset" min="0" max="60" value="${escapeHtml(r.style.eraseInset ?? 0)}"/>
      </div>
      <div>
        <label>${uiTextIn(null, "mem-vien")}</label>
        <input type="number" id="fldFeather" min="0" max="20" value="${escapeHtml(r.style.feather ?? 0)}"/>
      </div>
    </div>

    </details>

    <div class="row">
      <div>
        <label title="${uiTextIn(null, "ky-tu-them-vao-truoc-ban-dich-vd")}">${uiTextIn(null, "ky-tu-truoc")}</label>
        <input type="text" id="fldPrefix" maxlength="12" value="${escapeHtml(r.style.prefix || "")}" placeholder="—"/>
      </div>
      <div>
        <label title="${uiTextIn(null, "ky-tu-them-vao-sau-ban-dich-vd")}">${uiTextIn(null, "ky-tu-sau")}</label>
        <input type="text" id="fldSuffix" maxlength="12" value="${escapeHtml(r.style.suffix || "")}" placeholder="—"/>
      </div>
    </div>

    <div class="region-actions">
      <button id="btnZoomRegion" style="flex:1" title="${uiTextIn(null, "phong-to-de-doi-chieu-ky-vung-nay")}">${uiTextIn(null, "zoom-vao-vung")}</button>
      <button id="btnDeleteRegion" class="danger" style="flex:1">${uiTextIn(null, "xoa-vung")}</button>
    </div>`;

  els.fields.querySelector("#fldColor").value = normalizeHexColor(r.style.color);
  els.fields.querySelector("#fldOutlineColor").value = normalizeHexColor(r.style.outlineColor, "#ffffff");
  els.fields.querySelector("#fldFillColor").value = normalizeHexColor(r.style.fillColor, "#ffffff");
  syncOverflowWarning(r);
  const on = (id, ev, fn) => els.fields.querySelector(id)?.addEventListener(ev, fn);

  els.fields.querySelectorAll(".preset-chip[data-id]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      if (e.target.closest(".preset-del")) return;
      const preset = (state.styles || []).find((s) => s.id === btn.dataset.id);
      if (!preset) return;
      if (btn.classList.contains("active")) {
        applyGlobalToRegion(r); // bỏ preset -> về kiểu chung
        renderFields();
        refresh();
        schedulePersist();
        setStatus(uiTemplate("da-bo-kieu-0-ve-kieu-chung", undefined, preset.name), false, true);
      } else {
        applyPresetToRegion(r, preset);
      }
    });
  });
  els.fields.querySelectorAll(".preset-del").forEach((x) =>
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      deletePreset(x.dataset.del);
    }),
  );
  on("#btnSavePreset", "click", () => savePresetFromCurrent(r));

  on("#fldText", "input", (e) => {
    r.text = e.target.value;
    r.manual = true;
    r.profileStale = false;
    r.profileStaleAt = null;
    r.profileStaleReason = "";
    r.appliedSelfTerm = "";
    r.appliedAddressTerm = "";
    r.validationWarnings = validateRegionTranslation({
      profile: state.translationProfile,
      glossary: state.glossary,
      region: r,
      chapterNumber: activeChapterNumber(),
    });
    r.reviewAccepted = false;
    tmRememberSoon(r.source, r.text);
    renderOverlay();
    renderRegionsList();
    updatePageInfo();
    if (activePage()) updatePageBadge(activePage().id);
    persistSoon();
    if (typeof refreshEditedAddressWarnings === "function") refreshEditedAddressWarnings(r);
  });
  on("#fldSpeaker", "change", (e) => {
    r.speakerId = e.target.value;
    r.assignmentConfirmed = true;
    revalidateRegion(r);
    renderFields();
    renderRegionsList();
    persistSoon();
  });
  on("#fldListener", "change", (e) => {
    r.listenerId = e.target.value;
    r.assignmentConfirmed = true;
    revalidateRegion(r);
    renderFields();
    renderRegionsList();
    persistSoon();
  });
  on("#btnConfirmAssignment", "click", () => {
    r.assignmentConfirmed = Boolean(r.speakerId || r.listenerId);
    revalidateRegion(r);
    renderFields();
    renderRegionsList();
    persistSoon();
    setStatus(r.assignmentConfirmed ? uiTextIn(null, "da-xac-nhan-nguoi-noi-nguoi-nghe-cho-bong-bong-2") : uiTextIn(null, "hay-chon-it-nhat-mot-nhan-vat-truoc-khi-xac-nhan-2"), false, r.assignmentConfirmed);
  });
  on("#btnOpenProfileFromField", "click", () => openProfileModal());
  on("#btnQuickAddressRule", "click", () => {
    profileDraft = normalizeTranslationProfile(state.translationProfile);
    profileDraft.addressRules.push({
      id: uid("rule"),
      label: r.assignmentConfirmed ? uiTextIn(null, "tu-bong-bong-da-xac-nhan-2") : uiTextIn(null, "tu-bong-bong-dang-sua-2"),
      speakerId: r.speakerId || "",
      listenerId: r.listenerId || "",
      listenerGroup: "",
      selfTerm: r.appliedSelfTerm || "",
      addressTerm: r.appliedAddressTerm || "",
      enforcement: r.assignmentConfirmed ? "locked" : "soft",
      startChapter: null,
      endChapter: null,
    });
    openProfileModal("address");
    setProfileStatus(uiTextIn(null, "da-dien-san-quy-tac-tu-bong-bong-chon-pham-vi-ch-2"));
  });
  on("#btnQuickGlossary", "click", () => quickPromoteToGlossary(r));
  on("#btnAcceptWarnings", "click", () => {
    r.reviewAccepted = true;
    renderFields();
    renderRegionsList();
    persistSoon();
    setStatus(uiTextIn(null, "da-chap-nhan-ngoai-le-cho-canh-bao-cua-bong-bong-2"), false, true);
  });
  on("#btnDialogueExceptions", "click", () => { void reviewDialogueExceptions(); });
  on("#fldSource", "input", (e) => {
    if(r.source!==e.target.value)clearOcrEvidence(r);
    r.source = e.target.value;
    if (r.manual === true) {
      revalidateRegion(r);
      refreshEditedAddressWarnings(r);
      renderRegionsList();
      if (activePage()) updatePageBadge(activePage().id);
      updatePageInfo();
    }
    tmRememberSoon(r.source, r.text);
    const uppercase = els.fields.querySelector("#fldUppercase");
    if (uppercase) uppercase.checked = effectiveTextTransform(r.style, r.source) === "uppercase";
    renderOverlay();
    persistSoon();
  });
  on("#fldSource", "change", () => {
    if (autoFontEnabled(state.settings) && fontMatchText(r) && !busy) {
      matchFontsInteractive([r], { forceStyle: false });
    }
  });
  on("#btnUseSource", "click", () => {
    r.text = r.source;
    r.manual = true;
    r.profileStale = false;
    r.appliedSelfTerm = "";
    r.appliedAddressTerm = "";
    r.reviewAccepted = false;
    r.validationWarnings = validateRegionTranslation({
      profile: state.translationProfile,
      glossary: state.glossary,
      region: r,
      chapterNumber: activeChapterNumber(),
    });
    renderOverlay();
    renderRegionsList();
    renderFields();
    if (activePage()) updatePageBadge(activePage().id);
    updatePageInfo();
    persistSoon();
  });
  on("#fldCustom", "change", (e) => {
    if (e.target.checked) {
      enableCustomTextStyle(r, globalTextStyle().size);
      markManualStyleKey(r.style, "size");
      r.custom = true;
    } else {
      applyGlobalToRegion(r);
    }
    renderFields();
    refresh();
  });
  on("#btnUseGlobal", "click", () => {
    applyGlobalToRegion(r);
    renderFields();
    refresh();
  });
  on("#fldFamily", "change", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "family");
    r.style.family = fontFamilyForDirection(e.target.value, translationDirection());
    r.style.fontMatchSource = fontMatchText(r);
    refresh();
  });
  on("#fldFontCustom", "change", (e) => {
    const n = e.target.value.trim();
    if (!n) return;
    ensureCustom(r);
    markManualStyleKey(r.style, "family");
    r.style.family = fontStack(n);
    r.style.fontMatchSource = fontMatchText(r);
    renderFields();
    refresh();
  });
  on("#fldFontPick", "click", async () => {
    try {
      const names = await loadLocalFonts();
      els.fields.querySelector("#fldFontCustom")?.focus();
      setStatus(names.length
        ? uiTextIn(null, "go-hoac-chon-font-tu-goi-y-2")
        : isForeignToVietnamese(translationDirection())
          ? uiTextIn(null, "khong-co-font-may-nao-ho-tro-du-chu-tieng-viet-2")
          : uiTextIn(null, "khong-tim-thay-font-tren-may-2"));
    } catch (err) {
      setStatus(err.message);
    }
  });
  on("#btnFamilyAll", "click", () => {
    for (const page of state.pages) for (const reg of page.regions) {
      markManualStyleKey(reg.style, "family");
      reg.custom = true;
      reg.style.family = r.style.family;
      reg.style.fontMatchSource = fontMatchText(reg);
    }
    renderOverlay();
    schedulePersist();
    setStatus(uiTextIn(null, "da-doi-kieu-chu-cho-tat-ca-vung-2"), false, true);
  });
  on("#btnFontFromSource", "click", () => matchFontsInteractive([r]));
  on("#fldSize", "input", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "size");
    r.style.size = Number(e.target.value) || r.style.size;
    refresh();
  });
  on("#fldWeight", "change", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "weight");
    r.style.weight = e.target.value;
    refresh();
  });
  on("#fldTransform", "change", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "autoUppercase");
    markManualStyleKey(r.style, "textTransform");
    r.style.autoUppercase = false;
    r.style.textTransform = e.target.value;
    renderFields();
    refresh();
  });
  on("#fldUppercase", "change", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "autoUppercase");
    markManualStyleKey(r.style, "textTransform");
    r.style.autoUppercase = false;
    r.style.textTransform = e.target.checked ? "uppercase" : "none";
    renderFields();
    refresh();
  });
  on("#fldItalic", "change", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "italic");
    r.style.italic = e.target.checked;
    refresh();
  });
  on("#fldColor", "input", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "color");
    r.style.color = e.target.value;
    renderOverlay();
    persistSoon();
  });
  on("#fldAlign", "change", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "align");
    r.style.align = e.target.value;
    refresh();
  });
  on("#fldValign", "change", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "valign");
    r.style.valign = e.target.value;
    refresh();
  });
  on("#fldAutoFit", "change", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "autoFit");
    r.style.autoFit = e.target.checked;
    renderFields();
    refresh();
  });
  on("#fldKeep", "change", (e) => {
    setRegionKeep(r, e.target.checked);
    renderOverlay();
    renderRegionsList();
    schedulePersist();
  });
  on("#btnResetTranslationPosition", "click", () => {
    delete r.translationPosition;
    renderOverlay();
    renderFields();
    schedulePersist();
  });
  on("#fldRot", "input", (e) => {
    const rotation=Number(e.target.value)||0;
    if(rotation!==r.rot)clearOcrEvidence(r);
    r.rot = rotation;
    refresh();
  });
  on("#fldQuad", "change", (e) => {
    clearOcrEvidence(r);
    if (e.target.checked) {
      r.shape = "quad";
      r.quad = rectCorners(r);
      syncQuadBbox(r);
    } else {
      r.shape = "rect";
      r.quad = null;
      Object.assign(r, rectangleDimensions(r.w, r.h));
    }
    renderFields();
    refresh();
  });
  on("#btnAddVertex", "click", () => addVertex(r));
  on("#btnDelVertex", "click", () => removeVertex(r));
  on("#fldEraseMode", "change", (e) => {
    r.style.eraseMode = e.target.value;
    r.style.fill = e.target.value !== "none";
    refresh();
  });
  on("#fldFillColor", "input", (e) => {
    r.style.fillColor = e.target.value;
    refresh();
  });
  on("#fldInset", "input", (e) => {
    r.style.eraseInset = Math.max(0, Number(e.target.value) || 0);
    refresh();
  });
  on("#fldFeather", "input", (e) => {
    r.style.feather = Math.max(0, Number(e.target.value) || 0);
    refresh();
  });
  on("#fldOutline", "change", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "outline");
    r.style.outline = e.target.checked;
    refresh();
  });
  on("#fldOutlineColor", "input", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "outlineColor");
    r.style.outlineColor = e.target.value;
    refresh();
  });
  on("#fldOutlineWidth", "input", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "outlineWidth");
    r.style.outlineWidth = Math.max(0, Number(e.target.value) || 0);
    refresh();
  });
  on("#fldPrefix", "input", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "prefix");
    r.style.prefix = e.target.value;
    refresh();
  });
  on("#fldSuffix", "input", (e) => {
    ensureCustom(r);
    markManualStyleKey(r.style, "suffix");
    r.style.suffix = e.target.value;
    refresh();
  });
  on("#btnDeleteRegion", "click", () => deleteRegion(r.id));
  on("#btnZoomRegion", "click", () => zoomToRegion(r));

  const adv = els.fields.querySelector(".adv-fields");
  if (adv && advOpen) adv.open = true; // giữ mở mục "Nâng cao" khi dựng lại (vd bật Đa giác)
  refreshIcons(); // đổi icon palette-btn trong fields
  if (restoreId) {
    const el = els.fields.querySelector(`#${restoreId}`);
    if (el) {
      el.focus({ preventScroll: true });
      try { if (selStart != null) el.setSelectionRange(selStart, selEnd); } catch {
        /* ignore */
      }
    }
  }
}

const refresh = debounce(() => {
  renderOverlay();
  persistSoon();
}, 120);

const LEGEND_NAME = { get empty() { return uiTextIn(null, "chua-nhan-dien-5"); }, get none() { return uiTextIn(null, "chua-dich-7"); }, get partial() { return uiTextIn(null, "do-dang-5"); }, get done() { return uiTextIn(null, "da-dich-5"); }, get kept() { return uiTextIn(null, "giu-nguyen-trang-goc-4"); }, get ai() { return uiTextIn(null, "da-xoa-chu-ai-3"); } };

function updateLegendUI() {
  const f = state.display.filter || null;
  const counts = { empty: 0, none: 0, partial: 0, done: 0, kept: 0, ai: 0 };
  for (const p of state.pages) {
    if (p.pending) continue;
    const s = pageStatus(p);
    counts[s] = (counts[s] || 0) + 1;
    if (!keepOriginalEnabled(p) && p.cleanBlob) counts.ai++;
  }
  document.querySelectorAll("#legend .legend-item").forEach((el) => {
    const key = el.dataset.filter;
    el.classList.toggle("active", key === f);
    const c = el.querySelector(".legend-count");
    if (c) c.textContent = `(${counts[key] ?? 0})`;
  });
}

function updatePageInfo() {
  const page = activePage();
  const realPages = state.pages.filter((item) => !item.pending);
  const total = realPages.length;
  let done = 0;
  let kept = 0;
  for (const p of realPages) {
    const status = pageStatus(p);
    if (status === "done") done++;
    else if (status === "kept") kept++;
  }
  const active = page
    ? uiTemplate(keepOriginalEnabled(page) ? "0-1-px-2-3-4" : "0-1-px-2-3", undefined, page.width, page.height, page.regions.length)
    : "";
  const translatedTotal = total - kept;
  const progress = translatedTotal
    ? uiTemplate(kept ? "0-1-trang-da-dich-2-giu-goc" : "0-1-trang-da-dich", undefined, done, translatedTotal, kept)
    : uiTemplate("0-trang-giu-goc", undefined, kept);
  els.pageInfo.textContent = total ? `${active}${progress}` : "";
}

/* ---------------- Detection ---------------- */

async function runDetect(pageArg, { canPublish } = {}) {
  const page = pageArg || activePage();
  if (!page || busy) return;
  if (keepOriginalEnabled(page)) {
    setStatus(uiTextIn(null, "trang-dang-duoc-giu-nguyen-bo-che-do-giu-nguyen--12"));
    return;
  }
  if (typeof cleanupReviewRegions === "function" && cleanupReviewRegions(page).length) {
    setStatus(uiTextIn(null, "con-vung-dang-cho-duyet-nen-hay-dung-duyet-nen-t-2"));
    return;
  }
  const hasKeptReview = typeof cleanupReviewRegions === "function" &&
    (page.regions || []).some((region) => region.cleanupReview?.status === "kept");
  if (hasKeptReview && typeof confirm === "function" && !confirm(
    uiTextIn(null, "nhan-dien-lai-se-thay-danh-sach-vung-va-bo-bao-v-2"),
  )) return;
  const startImageBlob = page.imageBlob;
  const startCleanBlob = page.cleanBlob;
  const t0 = performance.now();
  setBusy(true);
  try {
    const { img } = await getPageImage(page);
    if (canPublish && !canPublish()) return false;
    setStatus(uiTextIn(null, "dang-tai-model-nhan-dien-2"), true);
    const dets = await detect(img, {
      threshold: Number(els.threshold.value),
      onProgress: ({ phase, ratio }) => {
        if (phase === "download") setStatus(uiTemplate("dang-tai-model-0", undefined, Math.round(ratio * 100)), true);
        else setStatus(uiTextIn(null, "dang-khoi-tao-model-2"), true);
      },
    });
    setStatus(uiTemplate("nhan-dien-xong-0-doi-tuong-dang-tao-vung", undefined, dets.length), true);
    if (canPublish && !canPublish()) return false;
    if (page.imageBlob !== startImageBlob || page.cleanBlob !== startCleanBlob ||
        (typeof cleanupReviewRegions === "function" && cleanupReviewRegions(page).length)) {
      setStatus(uiTextIn(null, "trang-da-thay-doi-trong-luc-nhan-dien-chua-thay--2"));
      return false;
    }
    const splitDets = splitImageTextDetectionRows(img, dets);
    const regions = buildRegions(splitDets);
    regions.forEach(applyGlobalToRegion);
    page.regions = regions;
    selectedId = null;
    opUI();
    if (!bgMode) renderPages();
    schedulePersist();
    const ep = (globalThis.__ortLastEps || []).includes("webgpu") ? "GPU" : "CPU";
    setStatus(uiTemplate("da-tao-0-vung-dich-1-ms-2", undefined, regions.length, Math.round(performance.now() - t0), ep), false, true);
    return true;
  } catch (err) {
    console.error(err);
    setStatus(uiTemplate("loi-nhan-dien-0", undefined, err.message));
    return false;
  } finally {
    setBusy(false);
  }
}

/* ---------------- OCR ---------------- */

function joinLine(words) {
  let out = "";
  for (let i = 0; i < words.length; i++) {
    const w = words[i].text;
    if (i === 0) {
      out = w;
      continue;
    }
    const prev = out[out.length - 1] || "";
    const bothCjk = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/.test(prev) &&
      /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/.test(w[0] || "");
    out += (bothCjk ? "" : " ") + w;
  }
  return out;
}

function assignWordsToRegions(regions, words, onAssign = null) {
  for (const r of regions) {
    const inBox = words.filter((w) => containsPoint(r, center(w)));
    if (!inBox.length) continue;
    inBox.sort((a, b) => center(a).y - center(b).y || a.x - b.x);
    const lines = [];
    for (const w of inBox) {
      const cy = center(w).y;
      const line = lines.find((l) => Math.abs(l.cy - cy) < Math.max(w.h * 0.7, 8));
      if (line) {
        line.words.push(w);
        line.cy = (line.cy * (line.words.length - 1) + cy) / line.words.length;
      } else {
        lines.push({ cy, words: [w] });
      }
    }
    lines.sort((a, b) => a.cy - b.cy);
    const source = lines
      .map((l) => joinLine(l.words.sort((a, b) => a.x - b.x)))
      .join("\n")
      .trim();
    if (onAssign) onAssign(r, source, inBox);
    else { if(r.source!==source)clearOcrEvidence(r); r.source = source; }
  }
}

function looksGarbled(text) {
  const t = (text || "").trim();
  if (t.length < 6) return false;
  const letters = (t.match(/[\p{L}\p{N}]/gu) || []).length;
  return letters / t.length < 0.5;
}

async function runOcr(pageArg, { missingOnly = false, canPublish } = {}) {
  const page = pageArg || activePage();
  if (!page || busy) return;
  if (keepOriginalEnabled(page)) {
    setStatus(uiTextIn(null, "trang-dang-duoc-giu-nguyen-bo-che-do-giu-nguyen--13"));
    return;
  }
  if (!page.regions.length) {
    setStatus(uiTextIn(null, "chua-co-vung-nao-hay-bam-nhan-dien-truoc-2"));
    return;
  }
  const startImageBlob=page.imageBlob;
  const { img } = await getPageImage(page);
  if (canPublish && !canPublish()) return false;
  const lang = els.ocrLang.value;
  const mode = state.settings.ocrMode || "region";
  const ocrSettings={ocrLang:lang,ocrMode:mode};
  const decodedWidth=img.naturalWidth||img.width,decodedHeight=img.naturalHeight||img.height;
  const contextFor=r=>page.imageBlob===startImageBlob&&decodedWidth===page.width&&decodedHeight===page.height
    ?captureOcrContext(page,r,ocrSettings):null;
  setBusy(true);
  try {
    let fontMatchCount = 0;
    if (mode === "region") {
      const targets = page.regions.filter((r) => missingOnly ? needsAutoOcr(r) : !r.style.keep);
      let failed = 0;
      const results = new Map();
      for (let i = 0; i < targets.length; i++) {
        setStatus(uiTemplate("ocr-theo-vung-0-1", undefined, i + 1, targets.length), true);
        const r = targets[i];
        try {
          if (canPublish && !canPublish()) return false;
          if (missingOnly && !needsAutoOcr(r)) continue;
          const context=contextFor(r);
          const result=await ocrCanvas(img,{x:r.x,y:r.y,w:r.w,h:r.h},{lang,padding:8,returnGeometry:true});
          // Text-only callers and geometry failures retain the OCR text,
          // without any cleanup authority.
          const source=typeof result==="string"?result:result.text;
          const evidence=context&&result?.imageWidth===decodedWidth&&result?.imageHeight===decodedHeight
            ?await prepareOcrEvidence(context,source,result):null;
          results.set(r,{source,context,evidence});
        } catch {
          failed++; // giữ nguyên văn cũ nếu lỗi
        }
        await nextFrame();
      }
      if (canPublish && !canPublish()) return false;
      const stagedFonts = autoFontEnabled(state.settings)
        ? [...results].map(([region, {source}]) => ({
          region,
          copy: { ...region, source, style: { ...region.style } },
        })) : [];
      let fontMatches = [];
      if (stagedFonts.length) {
        const found = await findFontMatchesInImage(
          img, stagedFonts.map((item) => item.copy),
          { onlyStale: true, yieldBetween: nextFrame },
        );
        const originals = new Map(stagedFonts.map((item) => [item.copy, item.region]));
        fontMatches = found.matches.map((match) => ({
          ...match,
          region: originals.get(match.region),
        }));
        if (canPublish && !canPublish()) return false;
      }
      // Publish OCR text and the already-computed style atomically after the
      // final stale-input check; canPublish compares against pre-OCR inputs.
      for (const [region, {source,context,evidence}] of results)
        publishOcrSource(page,region,state.settings,context,source,evidence);
      fontMatchCount = fontMatches.length;
      applyFontMatches(fontMatches);
      if (failed) {
        opUI();
        schedulePersist();
        setStatus(uiTemplate("ocr-loi-0-vung-chinh-nguyen-van-hoac-thu-lai", undefined, failed));
        return false;
      }
    } else {
      const contexts=new Map(page.regions.map(region=>[region,contextFor(region)]));
      const {words,wordStatus}=await recognize(img,{
        lang,
        onProgress: ({ phase, ratio }) => setStatus(`OCR (${phase})… ${Math.round(ratio * 100)}%`, true),
      });
      if (canPublish && !canPublish()) return false;
      const targetRegions = missingOnly ? page.regions.filter(needsAutoOcr) : page.regions;
      const assignments = new Map();
      assignWordsToRegions(targetRegions,words,(region,source,regionWords)=>{
        assignments.set(region,{source,regionWords,context:contexts.get(region)});
      });
      for(const assignment of assignments.values()){
        if(canPublish&&!canPublish())return false;
        // Existing text assignment remains unchanged. Optional geometry
        // must never claim word boxes with ambiguous region assignment.
        const unique=assignment.regionWords.every(word=>
          page.regions.filter(region=>containsPoint(region,center(word))).length===1);
        assignment.evidence=unique?await prepareOcrEvidence(assignment.context,assignment.source,{
          words:assignment.regionWords,wordStatus,map:pageOcrMap(decodedWidth,decodedHeight),
        }):null;
      }
      const stagedFonts = autoFontEnabled(state.settings)
        ? [...assignments].map(([region, {source}]) => ({
          region,
          copy: { ...region, source, style: { ...region.style } },
        })) : [];
      let fontMatches = [];
      if (stagedFonts.length) {
        const found = await findFontMatchesInImage(img, stagedFonts.map((item) => item.copy), {
          onlyStale: true,
          yieldBetween: nextFrame,
        });
        const originals = new Map(stagedFonts.map((item) => [item.copy, item.region]));
        fontMatches = found.matches.map((match) => ({
          ...match,
          region: originals.get(match.region),
        }));
      }
      if (canPublish && !canPublish()) return false;
      for (const [region, {source,context,evidence}] of assignments)
        publishOcrSource(page,region,state.settings,context,source,evidence);
      fontMatchCount = fontMatches.length;
      applyFontMatches(fontMatches);
    }
    opUI();
    schedulePersist();
    const garbled = page.regions.filter((r) => looksGarbled(r.source)).length;
    const fontNote = fontMatchCount ? uiTemplate("tu-khop-kieu-chu-0-vung", undefined, fontMatchCount) : "";
    if (garbled >= Math.max(2, Math.ceil(page.regions.length * 0.4))) {
      setStatus(
        uiTemplate("ocr-xong-nhung-0-vung-co-ve-sai-kiem-tra-ngon-ng", undefined, garbled, fontNote),
      );
    } else {
      setStatus(uiTemplate("ocr-xong-0-1-chinh-lai-nguyen-van-neu-can-2", undefined, lang, mode === "region" ? uiTextIn(null, "theo-vung") : uiTextIn(null, "ca-trang"), fontNote), false, true);
    }
    return true;
  } catch (err) {
    console.error(err);
    setStatus(uiTemplate("loi-ocr-0", undefined, err.message));
    return false;
  } finally {
    setBusy(false);
  }
}

/* ---------------- Dịch: offline (Transformers.js) hoặc Gemini ---------------- */

/* ---------------- Glossary & Translation Memory ---------------- */
const normSeg = (s) => (s || "").toLowerCase().replace(/\s+/g, " ").trim();
function tmLookup(src) {
  const k = normSeg(src);
  if (!k) return null;
  const hit = (state.tm || []).find((e) => normSeg(e.src) === k);
  return hit ? hit.dst : null;
}
function tmRemember(src, dst) {
  src = (src || "").trim();
  dst = (dst || "").trim();
  if (!src || !dst) return;
  const k = normSeg(src);
  const ex = (state.tm || []).find((e) => normSeg(e.src) === k);
  if (ex) {
    if (ex.dst !== dst) ex.dst = dst;
    return;
  }
  state.tm.push({ src, dst });
  if (state.tm.length > 3000) state.tm.shift();
}
// Cập nhật TM khi người dùng sửa tay (gộp sau khi ngừng gõ để tránh lưu câu dở).
let tmPending = null;
function settlePendingTm(model) {
  if (model !== state || tmPending?.model !== model) return false;
  const { src, dst } = tmPending;
  tmPending = null;
  flushTm.cancel();
  // Manual edits still persist on the region. Do not teach a plain OCR key
  // to insert a heart that only the Gemini crop observed (or vice versa).
  if (!sameGeminiHeartMarks(src, dst)) return false;
  tmRemember(src, dst);
  return true;
}
const flushTm = debounce(() => {
  if (settlePendingTm(state)) schedulePersist();
}, 900);
function tmRememberSoon(src, dst) {
  src = (src || "").trim();
  dst = (dst || "").trim();
  if (!src || !dst) return;
  tmPending = { model: state, src, dst };
  flushTm();
}
// Collect translation-memory matches without publishing them while a provider
// is running. Manual translation can still apply them immediately.
function translationMemoryMatches(page, { checkGeminiHearts = false } = {}) {
  const matches = new Map();
  if (state.settings.useTM === false) return matches;
  for (const r of page.regions) {
    if (r.style.keep || (r.text || "").trim()) continue;
    const src = (r.source || "").trim();
    if (!src) continue;
    const t = tmLookup(src);
    if (typeof t === "string" && t.trim() && (!checkGeminiHearts || sameGeminiHeartMarks(src, t))) matches.set(r, t);
  }
  return matches;
}
function applyTranslationMemory(matches, page = null) {
  const targetPage = page || activePage();
  for (const [region, text] of matches) {
    region.text = text;
    region.manual = false;
    region.profileStale = false;
    region.profileStaleAt = null;
    region.profileStaleReason = "";
    region.reviewAccepted = false;
    region.validationWarnings = validateRegionTranslation({
      profile: state.translationProfile,
      glossary: state.glossary,
      region,
      chapterNumber: chapterNumberForPage(targetPage),
    });
  }
}

async function runTranslate(pageArg, options) {
  const page = pageArg || activePage();
  if (keepOriginalEnabled(page)) {
    setStatus(uiTextIn(null, "trang-dang-duoc-giu-nguyen-bo-che-do-giu-nguyen--14"));
    return;
  }
  const provider = state.settings.transProvider || "offline";
  if (provider === "gemini") return runGeminiTranslate(page, options);
  return runOfflineTranslate(page, options);
}

// Tự động 1 trang: Nhận diện → (OCR nếu Offline) → Dịch → Xoá chữ
function geminiKeyReady() {
  return !!(els.geminiKey && (els.geminiKey.value || "").trim());
}
function providerNeedsKey() {
  return state.settings.transProvider === "gemini" && !geminiKeyReady();
}

async function autoProcessPage(page) {
  const model = state;
  const { imageBlob } = page;
  const { transProvider, ocrMode } = state.settings;
  const direction = els.transDir.value;
  const language = els.ocrLang.value;
  const threshold = els.threshold.value;
  return processAutomaticPage(page, {
    isCurrent: () => !projectOpen.active && state === model && state.pages.includes(page) &&
      page.imageBlob === imageBlob && state.settings.transProvider === transProvider &&
      state.settings.ocrMode === ocrMode && els.transDir.value === direction &&
      els.ocrLang.value === language && els.threshold.value === threshold,
    detect: runDetect, ocr: runOcr, translate: runTranslate, cleanup: runInpaint,
    offline: state.settings.transProvider !== "gemini", needsKey: providerNeedsKey,
  });
}

let autoRunning = false;
async function runAuto() {
  const page = activePage();
  if (!page || busy || autoRunning || queueRunning) return;
  if (!state.pages.length) {
    setStatus(uiTextIn(null, "chua-co-trang-nao-them-anh-truoc-2"));
    return;
  }
  if (keepOriginalEnabled(page)) {
    setStatus(uiTextIn(null, "trang-nay-dang-duoc-giu-nguyen-bam-giu-nguyen-tr-2"));
    return;
  }
  autoRunning = true;
  syncPageKeepUI();
  els.btnAuto.disabled = true;
  try {
    const result = await autoProcessPage(page);
    setStatus(automaticMessage(result), false, result.status === "done");
  } catch (err) {
    console.error(err);
    setStatus(uiTemplate("tu-dong-loi-0", undefined, err.message));
  } finally {
    autoRunning = false;
    els.btnAuto.disabled = busy;
    syncPageKeepUI();
    refreshIcons();
  }
}

/* ---------------- Hàng đợi tự động nhiều trang ---------------- */
let queue = [];
let queueTotal = 0;
let queueDone = 0;
let queueRunning = false;
let queueCancel = false;
let queueCurrent = null;

const pageNumber = (id) => state.pages.findIndex((p) => p.id === id) + 1;

function updateQueueUI() {
  const running = queueRunning && (queueCurrent || queue.length);
  if (!running) {
    els.queueInfo.classList.add("hidden");
    return;
  }
  els.queueInfo.classList.remove("hidden");
  const waiting = queue.map((id) => pageNumber(id)).filter((n) => n > 0);
  const cur = queueCurrent ? pageNumber(queueCurrent.id) : 0;
  els.queueText.textContent = uiTemplate(waiting.length ? "tu-dong-trang-0-1-2-cho-3" : "tu-dong-trang-0-1-2", undefined, cur, queueDone, queueTotal, waiting.slice(0, 10).join(", ") + (waiting.length > 10 ? "…" : ""));
  if (els.qbarFill) els.qbarFill.style.width = `${queueTotal ? Math.round((queueDone / queueTotal) * 100) : 0}%`;
}

function queueAutoPages(ids) {
  const add = ids.filter(
    (id) => !queue.includes(id) && (!queueCurrent || queueCurrent.id !== id)
      && state.pages.some((p) => p.id === id && !p.pending),
  );
  if (!add.length) return;
  queue.push(...add);
  if (queueRunning) {
    queueTotal += add.length;
    updateQueueUI();
  } else {
    runQueue();
  }
}
function queueAutoAll() {
  if (busy || autoRunning || queueRunning) return;
  const ids = state.pages.filter(needsAutomation).map((p) => p.id);
  if (!ids.length) {
    setStatus(uiTextIn(null, "khong-con-trang-cho-dich-neu-can-xoa-chu-chon-tu-2"));
    return;
  }
  queueAutoPages(ids);
}
function cancelQueue() {
  queueCancel = true;
  queue = [];
  setStatus(uiTextIn(null, "dang-dung-hang-doi-trang-dang-chay-se-hoan-tat-2"));
  updateQueueUI();
}
async function runQueue() {
  if (queueRunning || autoRunning || !queue.length) return;
  queueRunning = true;
  queueCancel = false;
  queueDone = 0;
  queueTotal = queue.length;
  let completed = 0;
  const notes = [];
  syncPageKeepUI();
  els.btnAuto.disabled = true;
  els.btnAutoAll.disabled = true;
  try {
    bgMode = true; // chạy nền: không dựng lại UI trong lúc xử lý
    while (queue.length && !queueCancel) {
      const id = queue.shift();
      const page = state.pages.find((p) => p.id === id && !p.pending);
      if (!page) {
        notes.push(uiTextIn(null, "bo-qua-trang-da-thay-doi-2"));
        continue;
      }
      queueCurrent = page;
      updateQueueUI();
      try {
        const result = await autoProcessPage(page);
        if (result.status === "done") completed++;
        else notes.push(`Trang ${pageNumber(id)}: ${automaticMessage(result)}`);
      } catch (err) {
        console.error(err);
        notes.push(uiTemplate("trang-0-loi-tu-dong", undefined, pageNumber(id)));
      }
      queueDone++;
      updateQueueUI();
    }
    const summary = queueCancel ? uiTextIn(null, "da-dung-hang-doi-2") : uiTemplate("tu-dong-hoan-tat-0-1-trang", undefined, completed, queueTotal);
    setStatus([summary, ...notes].join(" "), false, !queueCancel && completed === queueTotal);
  } finally {
    bgMode = false;
    queueRunning = false;
    queueCurrent = null;
    queueCancel = false;
    // Cập nhật UI một lần sau khi chạy nền xong
    renderPages();
    updatePageInfo();
    renderOverlay();
    renderRegionsList();
    renderFields();
    if (state.display.compare) renderResult();
    els.btnAuto.disabled = busy;
    els.btnAutoAll.disabled = false;
    syncPageKeepUI();
    setTimeout(() => updateQueueUI(), 4000);
    refreshIcons();
  }
}

function openHelp() {
  els.helpModal.classList.remove("hidden");
}
function closeHelp() {
  els.helpModal.classList.add("hidden");
}

async function runOfflineTranslate(pageArg, { canPublish } = {}) {
  const page = pageArg || activePage();
  if (!page || busy) return;
  const dir = els.transDir.value;
  const matches = translationMemoryMatches(page);
  if (!canPublish) applyTranslationMemory(matches);
  const targets = page.regions.filter(
    (r) => (r.source || "").trim() && !(r.text || "").trim() && !r.style.keep && !matches.has(r),
  );
  if (!targets.length) {
    if (canPublish && !canPublish()) return false;
    applyTranslationMemory(matches);
    opUI();
    schedulePersist();
    setStatus(uiTextIn(null, "khong-co-vung-nao-can-dich-can-ocr-nguyen-van-tr-2"));
    return true;
  }
  setBusy(true);
  try {
    setStatus(uiTextIn(null, "dang-tai-model-dich-chi-lan-dau-2"), true);
    const texts = targets.map((r) => (r.source || "").replace(/\s*\n\s*/g, " ").trim());
    const out = await translateBatch(texts, dir, ({ ratio }) =>
      setStatus(uiTemplate("dang-tai-model-dich-0", undefined, Math.round(ratio * 100)), true),
    );
    if (canPublish && !canPublish()) return false;
    if (canPublish) applyTranslationMemory(matches);
    targets.forEach((r, i) => {
      const t = typeof out[i] === "string" ? preserveTrailingNumber(r.source, out[i]) : "";
      if (typeof t === "string" && t.trim() && !r.style.keep && !(r.text || "").trim()) {
        r.text = t;
        r.manual = false;
        r.profileStale = false;
        r.validationWarnings = validateRegionTranslation({
          profile: state.translationProfile,
          glossary: state.glossary,
          region: r,
          chapterNumber: chapterNumberForPage(page),
        });
        tmRemember(r.source, t);
      }
    });
    opUI();
    schedulePersist();
    const translated = targets.filter((r) => (r.text || "").trim()).length;
    setStatus(uiTemplate("da-goi-y-dich-0-1-vung-2-sua-lai-neu-can", undefined, translated, targets.length, DIRECTIONS[dir]?.label || dir), false, translated === targets.length);
    return true;
  } catch (err) {
    console.error(err);
    setStatus(uiTemplate("loi-dich-0", undefined, err.message));
    return false;
  } finally {
    setBusy(false);
  }
}

// Vẽ ảnh trang: gửi từng crop tách biệt, có header khóa riêng nằm ngoài vùng chữ. Cách này
// tránh nhãn đỏ chồng lên hàng kế cận và tránh nhầm số trang với số thứ tự.
async function buildGeminiCropImages(page, targets, keys) {
  const { img } = await getPageImage(page);
  const W = img.naturalWidth || img.width;
  const H = img.naturalHeight || img.height;
  return targets.map((r, index) => {
    const b = regionBounds(r);
    const cropX = Math.max(0, Math.floor(b.x - 4));
    const cropY = Math.max(0, Math.floor(b.y - 4));
    const cropW = Math.max(1, Math.min(W, Math.ceil(b.x + b.w + 4)) - cropX);
    const cropH = Math.max(1, Math.min(H, Math.ceil(b.y + b.h + 4)) - cropY);
    let scale = Math.min(6, Math.max(1, 480 / Math.max(cropW, cropH)));
    if (cropH * scale < 64) scale = Math.min(6, 64 / cropH);
    if (cropW * scale > 800) scale = 800 / cropW;
    if (cropH * scale > 640) scale = 640 / cropH;
    scale = Math.max(0.1, scale);
    const bodyW = Math.max(1, Math.round(cropW * scale));
    const bodyH = Math.max(1, Math.round(cropH * scale));
    const margin = 14;
    const headerH = 44;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(220, bodyW + margin * 2);
    canvas.height = headerH + bodyH + margin * 2;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#7c3aed";
    ctx.fillRect(0, 0, canvas.width, headerH);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 26px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`REGION ${keys[index]}`, canvas.width / 2, headerH / 2 + 1);
    const bodyX = Math.round((canvas.width - bodyW) / 2);
    const bodyY = headerH + margin;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, cropX, cropY, cropW, cropH, bodyX, bodyY, bodyW, bodyH);
    ctx.strokeStyle = "#7c3aed";
    ctx.lineWidth = 3;
    ctx.strokeRect(bodyX - 1.5, bodyY - 1.5, bodyW + 3, bodyH + 3);
    return canvas.toDataURL("image/png");
  });
}

async function buildGeminiPageContextImage(page) {
  const { img } = await getPageImage(page);
  const W = img.naturalWidth || img.width;
  const H = img.naturalHeight || img.height;
  if (!W || !H) return null;
  const scale = Math.min(1, 1400 / Math.max(W, H));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(W * scale));
  canvas.height = Math.max(1, Math.round(H * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#ffffff";
  for (const mask of geminiContextMaskRects(page.regions, W, H, scale)) {
    ctx.fillRect(mask.x, mask.y, mask.w, mask.h);
  }
  return canvas.toDataURL("image/jpeg", 0.82);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callGeminiWithRetry(opts, modelOrder, count) {
  const errs = [];
  let retryDelay = null;
  for (let mi = 0; mi < modelOrder.length; mi++) {
    const model = modelOrder[mi];
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        setStatus(
          uiTemplate(attempt > 1 ? "dang-gui-0-vung-cho-gemini-0-thu-lai-1" : "dang-gui-0-vung-cho-gemini-0", undefined, count, model, attempt),
          true,
        );
        return await geminiTranslatePage({ ...opts, model });
      } catch (e) {
        const m = String(e.message || "");
        if (e.retryDelay && /quota|rate limit|exceeded|429/i.test(m)) retryDelay = e.retryDelay;
        if (/high demand|overload|unavailable|temporar|try again|503/i.test(m)) {
          errs.push(`${model}: ${m}`);
          if (attempt < maxAttempts) {
            await sleep(1500 * attempt);
            continue;
          }
          break; // hết lượt -> sang model kế tiếp
        }
        if (/quota|rate limit|exceeded|429/i.test(m)) {
          errs.push(`${model}: ${m}`);
          break; // quota -> thử model khác
        }
        throw e; // lỗi cứng (key sai, model sai…) -> dừng
      }
    }
    if (mi < modelOrder.length - 1) setStatus(uiTemplate("model-0-khong-dung-duoc-thu-model-khac", undefined, model), true);
  }
  const err = new Error(errs.join(" | ") || uiTextIn(null, "khong-model-nao-dung-duoc-2"));
  if (retryDelay) err.retryDelay = retryDelay;
  throw err;
}

async function runGeminiTranslate(pageArg, { canPublish } = {}) {
  const page = pageArg || activePage();
  if (!page || busy) return;
  const key = (els.geminiKey.value || "").trim();
  if (!key) {
    setStatus(uiTextIn(null, "chua-co-gemini-api-key-mo-menu-de-nhap-2"));
    return;
  }
  if (!page.regions.length) {
    setStatus(uiTextIn(null, "chua-co-vung-nao-bam-nhan-dien-truoc-2"));
    return;
  }
  const matches = translationMemoryMatches(page, { checkGeminiHearts: true });
  if (!canPublish) applyTranslationMemory(matches);
  const targets = geminiTargets(page.regions).filter(r => !matches.has(r));
  if (!targets.length) {
    if (canPublish && !canPublish()) return false;
    applyTranslationMemory(matches);
    renderOverlay();
    renderRegionsList();
    renderFields();
    schedulePersist();
    setStatus(uiTextIn(null, "moi-vung-da-co-ban-dich-ke-ca-khop-tu-tm-2"));
    return true;
  }
  const current = () => !canPublish || canPublish();
  const requireCurrent = () => {
    if (!current()) throw new Error(uiTextIn(null, "trang-hoac-nguon-dich-da-thay-doi-2"));
  };
  const staged = [];
  let completed = 0;
  const publish = (updates, includeMemory = false) => {
    if (includeMemory) applyTranslationMemory(matches);
    for (const update of updates) {
      const r = update.target;
      if (r.style.keep || (r.text || "").trim()) continue;
      if (update.preserveOriginal) {
        if (!r.style) r.style = {};
        r.style.keep = true;
        r.text = "";
        r.manual = false;
        r.profileStale = false;
        r.profileStaleAt = null;
        r.profileStaleReason = "";
        r.reviewAccepted = false;
        r.validationWarnings = [];
        completed++;
        continue;
      }
      if (update.source && !(r.source || "").trim()) { clearOcrEvidence(r); r.source = update.source; }
      const profileMeta = update.meta ? normalizeProfileMetadata(update.meta, state.translationProfile) : {};
      if (!r.assignmentConfirmed && (profileMeta.speakerId || profileMeta.listenerId)) {
        r.speakerId = profileMeta.speakerId || r.speakerId || "";
        r.listenerId = profileMeta.listenerId || r.listenerId || "";
      }
      r.appliedSelfTerm = profileMeta.appliedSelfTerm || "";
      r.appliedAddressTerm = profileMeta.appliedAddressTerm || "";
      r.text = update.text;
      r.manual = false;
      r.profileStale = false;
      r.profileStaleAt = null;
      r.profileStaleReason = "";
      r.reviewAccepted = false;
      r.validationWarnings = validateRegionTranslation({
        profile: state.translationProfile,
        glossary: state.glossary,
        region: r,
        chapterNumber: chapterNumberForPage(page),
      });
      // Do not attach a newly observed heart to an older OCR-only memory key.
      const memorySource = [r.source, update.source].find(
        (source) => source && sameGeminiHeartMarks(source, update.text),
      );
      if (memorySource) tmRemember(memorySource, update.text);
      completed++;
    }
    opUI();
    if (!bgMode && activePage()) updatePageBadge(activePage().id);
    schedulePersist();
  };
  setBusy(true);
  try {
    setStatus(uiTemplate("dang-gui-0-vung-cho-gemini", undefined, targets.length), true);
    const dir = els.transDir.value;
    const chapter = activeChapter(state);
    const chapterNumber = chapterNumberForPage(page);
    const profileGuidance = buildProfilePromptGuidance({
      profile: state.translationProfile,
      glossary: state.glossary,
      chapterContext: chapter ? state.translationProfile.chapters?.[chapter.id] || null : null,
      chapterNumber,
    });
    const baseOpts = {
      apiKey: key,
      srcLang: dir.startsWith("en") ? "English" : dir.startsWith("vi") ? "Vietnamese" : "auto",
      targetLang: dir.endsWith("vi") ? "Vietnamese" : "English",
      context: state.name || "",
      glossary: state.glossary || [],
      profileInstructions: profileGuidance,
      includeProfileMetadata: true,
    };
    const modelOrder = [
      els.geminiModel.value,
      ...[...els.geminiModel.options].map((o) => o.value).filter((v) => v !== els.geminiModel.value),
    ];
    const pageContextDataUrl = await buildGeminiPageContextImage(page).catch(() => null);
    requireCurrent();
    const outcome = await translateGeminiTargets({
      targets,
      runBatch: async (batch) => {
        requireCurrent();
        const keys = geminiVisualKeys(batch.length);
        const images = await buildGeminiCropImages(page, batch, keys);
        requireCurrent();
        const result = await callGeminiWithRetry({
          ...baseOpts,
          images: images.map((dataUrl, index) => ({ key: keys[index], dataUrl })),
          keys,
          count: batch.length,
          pageContextDataUrl,
          assignments: batch.map((region) => ({
            speakerId: region.speakerId || "",
            listenerId: region.listenerId || "",
            confirmed: region.assignmentConfirmed === true,
          })),
        }, modelOrder, batch.length);
        return {
          ...result,
          map: normalizeGeminiKeyedMap(result?.map, keys),
        };
      },
      onUsage: (usage) => {
        if (usage) addGeminiUsage(usage);
      },
      onPass: ({ pass, translated, missing }) => {
        if (current() && missing) {
          setStatus(
            uiTemplate("gemini-da-dich-0-1-vung-con-2-dang-dich-bu-luot-", undefined, translated, targets.length, missing, pass + 1),
            true,
          );
        }
      },
      applyUpdates: (updates) => {
        requireCurrent();
        // Keep accepted chunks available on a later failure, without
        // changing the auto coordinator's input snapshot mid-request.
        if (canPublish) staged.push(...updates);
        else publish(updates);
      },
    });
    requireCurrent();
    let fontNote = "";
    let stagedFontMatches = [];
    if (autoFontEnabled(state.settings)) {
      const { img } = await getPageImage(page);
      if (canPublish) {
        const copies = page.regions.map((region) => ({
          ...region,
          style: { ...region.style },
        }));
        const copyFor = new Map(page.regions.map((region, index) => [region, copies[index]]));
        for (const update of staged) {
          const copy = copyFor.get(update.target);
          if (copy && !update.preserveOriginal && update.source && !(copy.source || "").trim()) {
            copy.source = update.source;
          }
        }
        const found = await findFontMatchesInImage(img, copies, {
          onlyStale: true,
          yieldBetween: nextFrame,
        });
        const originalFor = new Map(copies.map((copy, index) => [copy, page.regions[index]]));
        stagedFontMatches = found.matches.map((match) => ({
          ...match,
          region: originalFor.get(match.region),
        }));
        requireCurrent();
      } else {
        const fontResult = await applyAutoFontMatches(page, img, page.regions, {
          onlyStale: true,
        });
        if (fontResult.matches.length) {
          fontNote = uiTemplate("da-tu-khop-kieu-chu-cho-0-vung", undefined, fontResult.matches.length);
          opUI();
        }
      }
    }
    if (canPublish && (staged.length || matches.size)) publish(staged.splice(0), true);
    if (stagedFontMatches.length) {
      applyFontMatches(stagedFontMatches);
      fontNote = uiTemplate("da-tu-khop-kieu-chu-cho-0-vung-2", undefined, stagedFontMatches.length);
      opUI();
    }
    const missing = outcome.remaining.length;
    if (missing) {
      setStatus(
        uiTemplate("gemini-da-dich-0-1-vung-con-2-vung-do-dang-bam-d", undefined, completed, targets.length, missing, fontNote),
      );
    } else {
      setStatus(uiTemplate("gemini-da-dich-0-1-vung-sua-lai-neu-can-2", undefined, completed, targets.length, fontNote), false, completed === targets.length);
    }
    return true;
  } catch (err) {
    if (!current()) return false;
    if (canPublish && (staged.length || matches.size)) publish(staged.splice(0), true);
    console.error(err);
    const m = err.message || "";
    if (err.retryDelay) startGeminiCooldown(parseDuration(err.retryDelay));
    if (/quota|rate limit|exceeded|429/i.test(m)) {
      setStatus(uiTextIn(null, "gemini-het-quota-gioi-han-xem-dong-ho-dem-nguoc--2"));
    } else if (/high demand|overload|unavailable|temporar|try again|503/i.test(m)) {
      setStatus(uiTextIn(null, "model-gemini-dang-qua-tai-thu-lai-sau-it-phut-ho-2"));
    } else {
      setStatus(uiTemplate("loi-gemini-0", undefined, m));
    }
    return false;
  } finally {
    setBusy(false);
    if (geminiCooldownUntil > Date.now()) els.btnTranslate.disabled = true;
  }
}

/* ---------------- Xoá chữ bằng AI (LaMa inpaint) ---------------- */

async function runInpaint(pageArg, { automatic = false, canPublish: autoCurrent } = {}) {
  const page = pageArg || activePage();
  if (!page || busy) return;
  if (keepOriginalEnabled(page)) {
    setStatus(uiTextIn(null, "trang-dang-duoc-giu-nguyen-bo-che-do-giu-nguyen--15"));
    return;
  }
  if (!page.regions.length) {
    setStatus(uiTextIn(null, "chua-co-vung-nao-hay-bam-nhan-dien-truoc-2"));
    return;
  }
  // AI rebuilds from the original. A saved raster can include hand-applied
  // brush edits, even on legacy pages with no remaining brush strokes.
  const project = state;
  const { cleanBlob, imageBlob } = page;
  // Other pages can still be edited while the batch queue runs. Compare
  // the inputs used by inpaintImage, not independent translation placement.
  const maskKey = () => JSON.stringify(page.regions.map(r => [
    r.cls, r.shape, r.x, r.y, r.w, r.h, r.rot, r.quad,
    r.style?.eraseMode, r.style?.keep, r.style?.fill,
  ]));
  const startMask = maskKey();
  const canPublish = () => !projectOpen.active && state === project &&
    state.pages.includes(page) && !page.pending &&
    page.cleanBlob === cleanBlob && page.imageBlob === imageBlob &&
    !keepOriginalEnabled(page) && startMask === maskKey() &&
    (!automatic || ((!autoCurrent || autoCurrent()) && !cleanBlob && page.regions.length > 0 &&
      !page.regions.some(r => !r.style?.keep && !(r.text || "").trim())));
  if (!canPublish()) return { failed: true };
  if (cleanBlob && !confirm(uiTextIn(null, "xoa-chu-ai-lai-tu-anh-goc-nen-da-luu-va-cac-chin-2"))) {
    setStatus(uiTextIn(null, "da-giu-nguyen-nen-dang-luu-2"));
    return { cancelled: true };
  }
  const tInpaint0 = performance.now();
  const cleanupReturnFocus = typeof document !== "undefined" ? document.activeElement : null;
  let reviewRollback = null;
  setBusy(true);
  try {
    setStatus(uiTextIn(null, "dang-kiem-tra-vung-chu-can-xoa-2"), true);
    const { img } = await getPageImage(page);
    if (!canPublish()) throw new Error(uiTextIn(null, "trang-da-thay-doi-hay-thu-lai-2"));
    const { canvas, processed, skipped, flat, fallback, outcomes = [] } = await inpaintImage(img, page.regions, {
      onProgress: ({ phase, ratio }) => {
        if (phase === "download") setStatus(uiTemplate("dang-tai-model-xoa-chu-0-2", undefined, Math.round(ratio * 100)), true);
        else if (phase === "cache") setStatus(uiTextIn(null, "model-da-co-trong-cache-2"), true);
        else if (phase === "inpaint") setStatus(uiTemplate("dang-xoa-chu-tai-tao-nen-0", undefined, Math.round(ratio * 100)), true);
        else setStatus(uiTextIn(null, "dang-khoi-tao-model-xoa-chu-2"), true);
      },
    });
    if (!canPublish()) throw new Error(uiTextIn(null, "trang-da-thay-doi-hay-thu-lai-2"));
    const reviewCount = outcomes.filter((outcome) => outcome?.review).length;
    const automaticSkips = automatic && skipped >= 1;
    const publishesNewRaster = processed > 0 && !automaticSkips &&
      !(automatic && reviewCount > 0);
    const keepsOldMarkers = !publishesNewRaster && !!cleanBlob;
    const applyWithheldMarkers = () => {
      if (keepsOldMarkers || typeof recordCleanupReviewOutcomes !== "function") return false;
      const beforeMarkers = JSON.stringify(page.regions.map((region) => region.cleanupReview ?? null));
      reviewRollback = {
        regions: page.regions.slice(),
        markers: page.regions.map((region) => region.cleanupReview ?? null),
        cleanBlob,
      };
      recordCleanupReviewOutcomes(page, outcomes, { applied: false });
      return JSON.stringify(page.regions.map((region) => region.cleanupReview ?? null)) !== beforeMarkers;
    };
    // A partial automatic raster would suppress all future retries, because
    // cleanBlob is also the only evidence of prior manual brush edits. An
    // uncertain automatic result stays untouched and waits for manual review.
    if (!processed || (automatic && skipped > 0)) {
      const markersChanged = applyWithheldMarkers();
      if ((reviewCount || markersChanged) && !keepsOldMarkers) {
        if (automatic && reviewCount && typeof clearCleanupRetry === "function") clearCleanupRetry(page);
        if (typeof renderRegionsList === "function") renderRegionsList();
        schedulePersist();
        if (reviewCount && !automatic && typeof openCleanupReview === "function") openCleanupReview(page, cleanupReturnFocus);
      }
      if (keepsOldMarkers) {
        const failedCount = Math.max(skipped, reviewCount);
        if (failedCount) setStatus(uiTemplate("khong-tao-duoc-vung-xoa-moi-cho-0-vung-giu-nguye", undefined, failedCount));
        else setStatus(uiTextIn(null, "khong-co-vung-nao-can-xoa-chu-2"));
      } else if (skipped) setStatus(uiTemplate(reviewCount ? "giu-nguyen-nen-dang-luu-0-vung-kho-tach-chu-1-hay-mo-duyet-nen" : "giu-nguyen-nen-dang-luu-0-vung-kho-tach-chu-1-co-the-dung-co-tay", undefined, skipped));
      else if (reviewCount) setStatus(uiTemplate("giu-nguyen-nen-dang-luu-0-vung-can-duyet-de-xuat", undefined, reviewCount));
      else setStatus(uiTextIn(null, "khong-co-vung-nao-can-xoa-chu-2"));
      if (typeof refreshCleanupReviewPreview === "function") refreshCleanupReviewPreview();
      return { skipped, processed, review: reviewCount };
    }
    if (automatic && reviewCount > 0) {
      applyWithheldMarkers();
      if (typeof clearCleanupRetry === "function") clearCleanupRetry(page);
      if (typeof renderRegionsList === "function") renderRegionsList();
      schedulePersist();
      setStatus(uiTemplate("giu-nguyen-nen-dang-luu-0-vung-can-duyet-de-xuat-2", undefined, reviewCount));
      if (typeof refreshCleanupReviewPreview === "function") refreshCleanupReviewPreview();
      return { skipped, processed, review: reviewCount };
    }
    const cleaned = await canvasToBlob(canvas, "image/png");
    if (!cleaned?.size || cleaned.type !== "image/png") throw new Error(uiTextIn(null, "khong-tao-duoc-anh-nen-sach-2"));
    if (!canPublish()) throw new Error(uiTextIn(null, "trang-da-thay-doi-hay-thu-lai-2"));
    page.cleanBlob = cleaned;
    delete page.cleanupReviewRecoveryMissing;
    delete page.cleanupReviewRecoveryDeferred;
    delete page.cleanManualStrokes;
    delete page.cleanupReviewHistoryLost;
    if (typeof clearCleanupRetry === "function") clearCleanupRetry(page);
    dropCleanImage(page.id);
    if (typeof recordCleanupReviewOutcomes === "function") {
      recordCleanupReviewOutcomes(page, outcomes, { applied: true });
    }
    if (typeof refreshCleanupReviewPreview === "function") refreshCleanupReviewPreview();
    schedulePersist();
    if (!bgMode) {
      renderPages();
      renderResult();
    }
    if (typeof renderRegionsList === "function") renderRegionsList();
    const epI = (globalThis.__ortLastEps || []).includes("webgpu") ? "GPU" : "CPU";
    if (reviewCount) {
      setStatus(uiTemplate("da-xoa-0-vung-1-vung-can-duyet-nen", undefined, processed, reviewCount));
      if (!automatic && typeof openCleanupReview === "function") openCleanupReview(page, cleanupReturnFocus);
    } else if (skipped) setStatus(uiTemplate("da-xoa-0-vung-giu-nguyen-1-vung-kho-tach-chu-co-", undefined, processed, skipped));
    else if (fallback) setStatus(uiTemplate("da-xoa-chu-0-vung-1-vung-dung-vung-chu-day-du-de", undefined, processed, fallback), false, true);
    else if (flat) setStatus(uiTemplate("da-xoa-0-vung-1-nen-phang-2-lama", undefined, processed, flat, processed - flat), false, true);
    else setStatus(uiTemplate("da-xoa-chu-bang-ai-0-ms-1-nen-sach-dung-khi-xuat", undefined, Math.round(performance.now() - tInpaint0), epI), false, true);
    return { skipped, processed, review: reviewCount };
  } catch (err) {
    console.error(err);
    if (reviewRollback && state.pages.includes(page) && page.cleanBlob === reviewRollback.cleanBlob) {
      for (const [index, region] of reviewRollback.regions.entries()) {
        if (!page.regions.includes(region)) continue;
        const previous = reviewRollback.markers[index];
        if (previous == null) delete region.cleanupReview;
        else region.cleanupReview = previous;
      }
      if (typeof renderRegionsList === "function") renderRegionsList();
      if (typeof refreshCleanupReviewPreview === "function") refreshCleanupReviewPreview();
      if (typeof schedulePersist === "function") schedulePersist();
    }
    setStatus(uiTemplate("loi-xoa-chu-0", undefined, err.message));
    return { failed: true };
  } finally {
    setBusy(false);
  }
}

function undoInpaint() {
  const page = activePage();
  if (!page || !page.cleanBlob) return;
  if (keepOriginalEnabled(page)) {
    setStatus(uiTextIn(null, "trang-dang-duoc-giu-nguyen-bo-che-do-giu-nguyen--16"));
    return;
  }
  page.cleanBlob = null;
  delete page.cleanupReviewRecoveryMissing;
  delete page.cleanupReviewRecoveryDeferred;
  delete page.cleanupReviewRecoveryOmitted;
  delete page.cleanManualStrokes;
  delete page.cleanupReviewHistoryLost;
  if (typeof clearCleanupRetry === "function") clearCleanupRetry(page);
  if (typeof clearCleanupReview === "function") clearCleanupReview(page);
  if (typeof cleanupReviewPage !== "undefined" && cleanupReviewPage === page) closeCleanupReview(true);
  dropCleanImage(page.id);
  schedulePersist();
  renderPages();
  renderOverlay();
  renderResult();
  setStatus(uiTextIn(null, "da-bo-nen-da-xoa-chu-quay-lai-anh-goc-2"), false, true);
}

// Phục hồi ảnh gốc cho bất kỳ trang nào trong danh sách: gỡ nền đã xoá chữ AI (giữ vùng + bản dịch).
function restorePageClean(pageId) {
  const page = state.pages.find((p) => p.id === pageId);
  if (!page) return;
  const hasStrokes = !!(page.brushMask && (page.brushMask.strokes || []).length);
  if (!page.cleanBlob && !hasStrokes) return;
  const n = pageNumber(pageId);
  if (!confirm(uiTemplate("phuc-hoi-anh-goc-cho-trang-0-n-ngo-nen-da-xoa-ch", undefined, n))) return;
  page.cleanBlob = null;
  delete page.cleanupReviewRecoveryMissing;
  delete page.cleanupReviewRecoveryDeferred;
  delete page.cleanupReviewRecoveryOmitted;
  delete page.cleanManualStrokes;
  delete page.cleanupReviewHistoryLost;
  if (typeof clearCleanupRetry === "function") clearCleanupRetry(page);
  page.brushMask = null;
  if (typeof clearCleanupReview === "function") clearCleanupReview(page);
  if (typeof cleanupReviewPage !== "undefined" && cleanupReviewPage === page) closeCleanupReview(true);
  dropCleanImage(page.id);
  schedulePersist();
  renderPages();
  if (state.activeId === pageId) {
    renderOverlay();
    renderResult();
    renderBrush();
  }
  setStatus(uiTemplate("da-phuc-hoi-anh-goc-cho-trang-0", undefined, n), false, true);
}

/* ---------------- Export ---------------- */

function pageRasterError(page, err) {
  return uiTemplate("trang-0-1", undefined, page.name || uiTextIn(null, "khong-ten"), err?.message || uiTextIn(null, "khong-the-ve-anh"));
}

async function encodePagePng(page, preferredSize) {
  try {
    const render = pageRenderPolicy(page);
    const { keepOriginal } = render;
    const img = keepOriginal ? (await getPageImage(page)).img : await workingImage(page);
    const originalImage = render.skipErase ? (await getPageImage(page)).img : null;
    return await exportPageBlob(img, render.regions, {
      skipErase: render.skipErase, originalImage, preferredSize,
    });
  } catch (err) {
    throw new Error(pageRasterError(page, err), { cause: err });
  }
}

function pendingProfileReviewRegions(chapters) {
  const pending = [];
  for (const chapter of chapters) {
    for (const page of chapter.pages || []) {
      if (page.pending || keepOriginalEnabled(page)) continue;
      for (const region of page.regions || []) {
        if (region.style?.keep || !(region.text || "").trim()) continue;
        const warnings = activeProfileWarnings(region).length;
        if (!region.reviewAccepted && (warnings || region.profileStale)) pending.push(region);
      }
    }
  }
  return pending;
}

function confirmProfileReviewForExport(chapters, label) {
  const pending = pendingProfileReviewRegions(chapters);
  if (!pending.length) return true;
  const warnings = pending.filter((region) => activeProfileWarnings(region).length).length;
  const stale = pending.filter((region) => region.profileStale).length;
  const message = uiTemplate("truoc-khi-0-con-1-bong-bong-can-xac-nhan-n", undefined, label, pending.length) +
    uiTemplate("0-bong-bong-co-canh-bao-quy-tac-ho-so-n", undefined, warnings) +
    uiTemplate("0-bong-bong-duoc-danh-dau-co-the-da-cu-sau-khi-h", undefined, stale) +
    uiTemplate("ok-chap-nhan-ngoai-le-va-tiep-tuc-xuat-cancel-qu", undefined);
  if (!confirm(message)) return false;
  for (const region of pending) region.reviewAccepted = true;
  schedulePersist();
  return true;
}

function pendingCleanupReviewRegions(chapters) {
  const pending = [];
  for (const chapter of chapters || []) {
    for (const page of chapter.pages || []) {
      if (page.pending || keepOriginalEnabled(page)) continue;
      for (const region of page.regions || []) {
        if (region.cleanupReview?.status === "pending") pending.push(region);
      }
    }
  }
  return pending;
}

function confirmCleanupReviewForExport(chapters, label) {
  const pending = pendingCleanupReviewRegions(chapters);
  const incomplete = chapters.flatMap((chapter) => chapter.pages || []).filter((page) =>
    !page.pending && (page.cleanupReviewRecoveryMissing ||
      page.cleanupReviewRecoveryDeferred || page.cleanupReviewRecoveryOmitted));
  if (!pending.length && !incomplete.length) return true;
  if (!pending.length) {
    return confirm(uiTemplate("truoc-khi-0-1-trang-duoc-khoi-phuc-mot-phan-tu-b", undefined, label, incomplete.length));
  }
  const applied = pending.filter((region) => region.cleanupReview?.applied === true).length;
  const unverified = pending.filter((region) =>
    region.cleanupReview?.imported === true || region.cleanupReview?.unverifiedRaster === true).length;
  const message = uiTemplate("truoc-khi-0-con-1-vung-xoa-nen-chua-duoc-duyet-n", undefined, label, pending.length) +
    uiTemplate("0-vung-dang-dung-de-xuat-da-ap-dung-nhung-chua-d", undefined, applied) +
    (unverified
      ? uiTemplate("0-vung-nhap-tu-ban-sao-luu-hoac-bi-thay-doi-cuc-", undefined, unverified)
      : "") +
    (incomplete.length
      ? uiTemplate("0-trang-duoc-khoi-phuc-mot-phan-tu-ban-sao-luu-v", undefined, incomplete.length)
      : "") +
    uiTemplate("ok-xuat-anh-voi-ngoai-le-khong-thay-doi-quyet-di", undefined);
  return confirm(message);
}

async function exportPng() {
  const project = state;
  const page = activePage();
  if (!page || busy || (typeof projectOpen !== "undefined" && projectOpen.active)) return;
  if (!confirmCleanupReviewForExport([{ pages: [page] }], uiTextIn(null, "xuat-png-2"))) return;
  if (!confirmProfileReviewForExport([{ pages: [page] }], uiTextIn(null, "xuat-png-2"))) return;
  const raster = page.cleanBlob;
  const reviewKey = () => JSON.stringify({
    regions: (page.regions || []).map((region) => region.cleanupReview ?? null),
    recovery: [page.cleanupReviewRecoveryMissing, page.cleanupReviewRecoveryDeferred,
      page.cleanupReviewRecoveryOmitted],
  });
  const startReviewKey = reviewKey();
  const canContinue = () => state === project && project.pages.includes(page) &&
    page.cleanBlob === raster && reviewKey() === startReviewKey;
  const suffix = pageRenderPolicy(page).keepOriginal ? "original" : "translated";
  const filename = `${baseName(project.name || "manga")}_${baseName(page.name)}.${suffix}.png`;
  setBusy(true);
  try {
    const blob = await encodePagePng(page, globalTextStyle().size);
    if (!canContinue()) return;
    download(blob, filename);
    setStatus(uiTextIn(null, "da-xuat-png-2"), false, true);
  } catch (err) {
    if (canContinue()) setStatus(uiTemplate("loi-xuat-png-0", undefined, err.message));
  } finally {
    setBusy(false);
  }
}

async function exportZipChapters(chapters, filename, label) {
  const project = state;
  const jobs = chapters.flatMap((chapter) => chapter.pages
    .filter((page) => !page.pending)
    .map((page, index) => ({ page, chapter, indexInChapter: index })));
  if (!jobs.length || busy) return;
  if (!confirmCleanupReviewForExport(chapters, label.toLowerCase())) return;
  if (!confirmProfileReviewForExport(chapters, label.toLowerCase())) return;
  const reviewKey = (page) => JSON.stringify({
    regions: (page.regions || []).map((region) => region.cleanupReview ?? null),
    recovery: [page.cleanupReviewRecoveryMissing, page.cleanupReviewRecoveryDeferred,
      page.cleanupReviewRecoveryOmitted],
  });
  for (const job of jobs) {
    job.imageBlob = job.page.imageBlob;
    job.cleanBlob = job.page.cleanBlob;
    job.reviewKey = reviewKey(job.page);
  }
  const canContinue = () => {
    if (state !== project) return false;
    return jobs.every(({ page, chapter, imageBlob, cleanBlob, reviewKey: startReviewKey }) =>
      project.chapters.includes(chapter) && chapter.pages.includes(page) &&
      page.imageBlob === imageBlob && page.cleanBlob === cleanBlob && reviewKey(page) === startReviewKey);
  };
  const cancelCheck = () => {
    if (canContinue()) return true;
    setStatus(uiTextIn(null, "da-huy-xuat-zip-vi-danh-sach-trang-thay-doi-bam--2"));
    return false;
  };
  const preferredSize = globalTextStyle().size;
  setBusy(true);
  try {
    const JSZip = await loadJSZip();
    if (!cancelCheck()) return;
    const zip = new JSZip();
    for (const [i, { page, chapter, indexInChapter }] of jobs.entries()) {
      if (!cancelCheck()) return;
      setStatus(`${label} — trang ${i + 1}/${jobs.length}…`, true);
      const blob = await encodePagePng(page, preferredSize);
      if (!cancelCheck()) return;
      const prefix = chapters.length > 1
        ? `${baseName(chapterLabel(chapter))}/${String(indexInChapter + 1).padStart(3, "0")}`
        : String(indexInChapter + 1).padStart(3, "0");
      zip.file(`${prefix}_${baseName(page.name)}.png`, blob);
      await nextFrame();
    }
    if (!cancelCheck()) return;
    setStatus(uiTextIn(null, "dang-nen-zip-2"), true);
    const out = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
    if (!cancelCheck()) return;
    download(out, filename);
    setStatus(uiTextIn(null, "da-xuat-zip-2"), false, true);
  } catch (err) {
    if (cancelCheck()) {
      console.error(err);
      setStatus(uiTemplate("loi-xuat-zip-0", undefined, err.message));
    }
  } finally {
    setBusy(false);
  }
}

async function exportZip() {
  const chapter = activeChapter(state);
  if (!chapter) return;
  const name = `${baseName(state.name || "manga")}_${baseName(chapterLabel(chapter))}.zip`;
  await exportZipChapters([chapter], name, uiTemplate("xuat-0", undefined, chapterLabel(chapter)));
}

async function exportZipAll() {
  if (!state.chapters?.length) return;
  const name = `${baseName(state.name || "manga")}_tat_ca_chuong.zip`;
  await exportZipChapters(state.chapters, name, uiTextIn(null, "xuat-tat-ca-chuong-2"));
}

const baseName = (name = "page") => name.replace(/\.[^.]+$/, "").replace(/[^\w\-]+/g, "_").slice(0, 40) || "page";

function maybeNameProject(name) {
  if (state.name && state.name.trim()) return;
  if (!name) return;
  state.name = name;
  els.projectName.value = name;
}

/* ---------------- Files ---------------- */

async function addFiles(files) {
  await bootReady;
  const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
  if (!list.length) return;
  const chapterBefore = state.activeChapterId;
  ensureManualChapter(state);
  if (state.activeChapterId !== chapterBefore) {
    renderChaptersUI();
    renderActive();
    renderPages();
  }
  setBusy(true);
  let firstId = null;
  for (let i = 0; i < list.length; i++) {
    setStatus(uiTemplate("dang-them-anh-0-1", undefined, i + 1, list.length), true);
    const page = await createPageFromBlob(list[i], list[i].name);
    state.pages.push(page);
    saveIndicator.touch(state);
    if (!firstId) firstId = page.id;
    await nextFrame();
  }
  if (firstId && (!state.activeId || !state.pages.some((p) => p.id === state.activeId))) {
    state.activeId = firstId;
  }
  setBusy(false);
  await renderActive();
  renderPages();
  maybeNameProject(baseName(list[0].name));
  schedulePersist();
  setStatus(uiTemplate("da-them-0-trang", undefined, list.length), false, true);
  nudgeStart();
}

/* ---------------- Thêm ảnh bằng URL ---------------- */

function extractUrls(text) {
  const matches = String(text).match(/https?:\/\/[^\s"'<>()\\]+/g) || [];
  return [...new Set(matches)];
}

function naturalCompare(a, b) {
  const ax = a.match(/\d+|\D+/g) || [];
  const bx = b.match(/\d+|\D+/g) || [];
  const n = Math.max(ax.length, bx.length);
  for (let i = 0; i < n; i++) {
    const x = ax[i] || "";
    const y = bx[i] || "";
    const nx = /^\d+$/.test(x) ? parseInt(x, 10) : NaN;
    const ny = /^\d+$/.test(y) ? parseInt(y, 10) : NaN;
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) {
      if (nx !== ny) return nx - ny;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

function nameFromUrl(url) {
  try {
    const path = new URL(url).pathname;
    return decodeURIComponent(path.split("/").filter(Boolean).pop() || "page");
  } catch {
    return "page";
  }
}

// Sắp theo TÊN FILE (1,2,…,10) rồi mới tới URL — tránh việc hash trong URL làm sai thứ tự.
function cmpUrl(a, b) {
  const c = naturalCompare(nameFromUrl(a), nameFromUrl(b));
  return c !== 0 ? c : naturalCompare(a, b);
}

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|avif|tiff)(\?|#|$)/i;
const looksLikeImageUrl = (url) => IMAGE_EXT.test(url);

function isLikelyContentImage(url) {
  if (!/^https?:\/\//i.test(url)) return false;
  if (IMAGE_EXT.test(url)) return true;
  return /(blogger\.googleusercontent|blogspot|googleusercontent|imgix|cloudinary|imagekit|githubusercontent)/i.test(url);
}

function normalizeUrl(u, base) {
  if (!u) return null;
  u = u.trim();
  if (!u || u.startsWith("data:") || u.startsWith("blob:")) return null;
  try {
    return new URL(u, base).href;
  } catch {
    return null;
  }
}

// Đọc URL trang chương qua Jina Reader (trả HTML) rồi trích các ảnh nội dung theo đúng thứ tự.
async function scrapeChapter(url) {
  const headers = { "X-Return-Format": "html" };
  const key = (els.urlJinaKey.value || "").trim();
  if (key) headers["Authorization"] = "Bearer " + key;
  const res = await fetch("https://r.jina.ai/" + url, { headers, mode: "cors", credentials: "omit" });
  if (res.status === 429) throw new Error(uiTextIn(null, "jina-bi-gioi-han-tan-suat-them-api-key-de-tang-h-2"));
  if (!res.ok) throw new Error(`Jina HTTP ${res.status}`);
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out = [];
  const seen = new Set();
  const add = (raw) => {
    const u = normalizeUrl(raw, url);
    if (u && !seen.has(u) && isLikelyContentImage(u)) {
      seen.add(u);
      out.push(u);
    }
  };
  doc.querySelectorAll("img").forEach((img) => {
    add(img.getAttribute("src"));
    add(img.getAttribute("data-src"));
    add(img.getAttribute("data-lazy-src"));
    add(img.getAttribute("data-original"));
    const ss = img.getAttribute("srcset");
    if (ss) ss.split(",").forEach((part) => add(part.trim().split(/\s+/)[0]));
  });
  doc.querySelectorAll("source[srcset]").forEach((s) => {
    (s.getAttribute("srcset") || "").split(",").forEach((part) => add(part.trim().split(/\s+/)[0]));
  });
  doc.querySelectorAll("a[href]").forEach((a) => {
    const h = a.getAttribute("href");
    if (h && IMAGE_EXT.test(h)) add(h);
  });
  return out;
}

// Tải ảnh bằng thẻ <img> (giống luồng tải ảnh của trình duyệt) rồi lấy ra blob.
// Dùng crossOrigin=anonymous để canvas không bị "taint"; cần host cho CORS.
function imgToBlob(url, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      fn(value);
    };
    const timer = setTimeout(() => {
      img.src = "";
      finish(reject, imageFetchError("TIMEOUT", uiTextIn(null, "het-thoi-gian-tai-anh-2"), { retryable: true }));
    }, timeoutMs);
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext("2d").drawImage(img, 0, 0);
        c.toBlob((b) => {
          if (b && b.size > 32) finish(resolve, b);
          else finish(reject, imageFetchError("EMPTY", uiTextIn(null, "anh-tai-ve-rong-2"), { retryable: false }));
        }, "image/png");
      } catch (e) {
        finish(reject, imageFetchError("CORS", uiTextIn(null, "khong-doc-duoc-pixel-anh-do-thieu-cors-2"), {
          retryable: false, cause: e,
        }));
      }
    };
    img.onerror = () => finish(reject, imageFetchError(
      "IMAGE_LOAD", uiTextIn(null, "khong-tai-duoc-anh-do-mang-url-sai-hoac-host-cha-2"), { retryable: true },
    ));
    img.src = url;
  });
}

async function fetchDirect(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res;
    try {
      res = await fetch(url, { mode: "cors", credentials: "omit", signal: ctrl.signal });
    } catch (err) {
      if (ctrl.signal.aborted || err?.name === "AbortError") {
        throw imageFetchError("TIMEOUT", uiTextIn(null, "het-thoi-gian-tai-anh-2"), { retryable: true, cause: err });
      }
      throw imageFetchError("NETWORK", uiTextIn(null, "khong-ket-noi-duoc-toi-may-chu-anh-mang-hoac-cor-2"), {
        retryable: true, cause: err,
      });
    }
    const type = (res.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
    if (!res.ok) {
      const error = imageHttpError(res.status, type);
      error.retryAfter = res.headers.get("retry-after");
      throw error;
    }
    if (type && !type.startsWith("image/")) {
      throw imageFetchError("NOT_IMAGE", uiTextIn(null, "url-tra-ve-noi-dung-khong-phai-anh-2"), { retryable: false });
    }
    const blob = await res.blob();
    if (blob.size < 32) throw imageFetchError("EMPTY", uiTextIn(null, "anh-tai-ve-rong-2"), { retryable: false });
    return blob;
  } finally {
    clearTimeout(timer);
  }
}

const weservUrl = (url) => `https://images.weserv.nl/?url=${encodeURIComponent(url)}`;
async function fetchImageBlob(url, useProxy) {
  const strategies = [];
  strategies.push(() => fetchDirect(url));
  if (useProxy) {
    strategies.push(
      async () => {
        try {
          return await fetchDirect(weservUrl(url));
        } catch (err) {
          err.service = "weserv";
          throw err;
        }
      },
      async () => {
        try {
          return await imgToBlob(weservUrl(url));
        } catch (err) {
          err.service = "weserv";
          throw err;
        }
      },
    );
  }
  strategies.push(() => imgToBlob(url));
  const errors = [];
  for (const run of strategies) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await run();
      } catch (err) {
        errors.push(err);
        if (!isRetryableImageError(err) || attempt >= 1) break;
        await new Promise((r) => setTimeout(r, retryDelayMs(err, attempt, err.retryAfter)));
      }
    }
  }
  throw imageFetchError("ALL", imageFailureMessage(errors, { proxyEnabled: useProxy }));
}

function openUrlModal() {
  els.urlStatus.textContent = "";
  els.urlStatus.classList.remove("error");
  if (!els.urlJinaKey.value) {
    try {
      els.urlJinaKey.value = localStorage.getItem("mt-jina-key") || "";
    } catch {
      /* ignore */
    }
  }
  els.urlModal.classList.remove("hidden");
  els.urlInput.focus();
}

function closeUrlModal() {
  els.urlModal.classList.add("hidden");
}

const CLEANUP_REVIEW_REASON_TEXT = {
  get ["fallback-mask"]() { return uiTextIn(null, "khong-tach-duoc-mat-na-bam-net-de-xuat-xoa-theo--2"); },
  get ["legacy-conflict"]() { return uiTextIn(null, "mat-na-bam-net-cham-net-ve-duoc-bao-ve-2"); },
  get ["no-supported-mask"]() { return uiTextIn(null, "khong-tao-duoc-mat-na-an-toan-2"); },
  get ["invalid-window"]() { return uiTextIn(null, "vung-can-tai-tao-khong-hop-le-2"); },
  get ["empty-model-mask"]() { return uiTextIn(null, "mat-na-dua-vao-model-bi-rong-2"); },
  get ["composite-failed"]() { return uiTextIn(null, "khong-ghep-duoc-ket-qua-tai-tao-2"); },
};

let cleanupReviewPage = null;
let cleanupReviewPreviousFocus = null;
let cleanupReviewRenderToken = 0;

function cleanupReviewRegions(page = activePage()) {
  return (page?.regions || []).filter((region) => region.cleanupReview?.status === "pending");
}

function clearCleanupReview(page) {
  for (const region of page?.regions || []) delete region.cleanupReview;
  if (typeof renderCleanupReviewEntry === "function") renderCleanupReviewEntry();
}

function refreshCleanupReviewPreview() {
  if (bgMode) return;
  if (typeof renderOverlay === "function") renderOverlay();
  if (state.display && state.display.compare && typeof renderResult === "function") renderResult();
}

function renderCleanupReviewEntry() {
  const button = els.btnCleanupReview;
  if (!button) return;
  const pending = cleanupReviewRegions(activePage()).length;
  button.classList.toggle("hidden", pending === 0);
  button.textContent = uiTemplate("duyet-nen-0", undefined, pending);
  button.disabled = busy || projectOpen.active;
}

function syncCleanupReviewButtons() {
  els.cleanupReviewList?.querySelectorAll("button[data-cleanup-action]").forEach((button) => {
    button.disabled = busy || projectOpen.active ||
      (button.dataset.requiresApplied === "true" && button.dataset.applied !== "true") ||
      (button.dataset.requiresPreview === "true" && button.dataset.previewReady !== "true") ||
      (button.dataset.requiresBaseline === "true" && !cleanupReviewPage?.cleanBlob);
  });
  renderCleanupReviewEntry();
}

function setCleanupReviewStatus(message = "", error = false) {
  if (!els.cleanupReviewStatus) return;
  els.cleanupReviewStatus.textContent = message;
  els.cleanupReviewStatus.classList.toggle("error", error);
}

function cleanupReviewReason(reason) {
  return CLEANUP_REVIEW_REASON_TEXT[reason] || uiTextIn(null, "thuat-toan-chua-chac-chan-o-vung-nay-2");
}

function cleanupReviewRasterMask(crop, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = crop.w;
  canvas.height = crop.h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  ctx.translate(-crop.x, -crop.y);
  draw(ctx);
  const data = ctx.getImageData(0, 0, crop.w, crop.h).data;
  const mask = new Uint8Array(crop.w * crop.h);
  for (let p = 0; p < mask.length; p++) mask[p] = data[p * 4 + 3] ? 1 : 0;
  return mask;
}

function cleanupReviewShapeCovers(page, oldShape, newShape) {
  const bounds = cleanupReviewShapeBounds(oldShape);
  if (!bounds) return false;
  const x = Math.max(0, Math.floor(bounds.x));
  const y = Math.max(0, Math.floor(bounds.y));
  const right = Math.min(page.width, Math.ceil(bounds.x + bounds.w));
  const bottom = Math.min(page.height, Math.ceil(bounds.y + bounds.h));
  if (right <= x || bottom <= y) return false;
  const crop = { x, y, w: right - x, h: bottom - y };
  const oldMask = cleanupReviewRasterMask(crop, (ctx) => {
    pathShape(ctx, oldShape);
    ctx.fill();
  });
  const newMask = cleanupReviewRasterMask(crop, (ctx) => {
    pathShape(ctx, newShape);
    ctx.fill();
  });
  for (let p = 0; p < oldMask.length; p++) if (oldMask[p] && !newMask[p]) return false;
  return true;
}

function cleanupReviewManualMask(page, crop) {
  const strokes = Array.isArray(page.cleanManualStrokes) ? page.cleanManualStrokes : [];
  if (!strokes.length) return null;
  let mask = null;
  const add = (draw) => {
    const next = cleanupReviewRasterMask(crop, draw);
    if (!mask) mask = next;
    else for (let p = 0; p < mask.length; p++) if (next[p]) mask[p] = 1;
  };
  const windows = strokes.filter((stroke) =>
    [stroke?.protectWindow?.x, stroke?.protectWindow?.y, stroke?.protectWindow?.w,
      stroke?.protectWindow?.h].every(Number.isFinite) && stroke.protectWindow.w > 0 &&
    stroke.protectWindow.h > 0);
  if (windows.length) add((ctx) => {
    ctx.fillStyle = "#fff";
    for (const stroke of windows) ctx.fillRect(
      stroke.protectWindow.x, stroke.protectWindow.y, stroke.protectWindow.w, stroke.protectWindow.h);
  });
  const windowed = new Set(windows);
  for (const blurred of [false, true]) {
    const part = strokes.filter((stroke) => !windowed.has(stroke) &&
      (stroke?.protectBlur === true) === blurred);
    if (!part.length) continue;
    add((ctx) => {
      if (blurred) ctx.filter = "blur(4px)";
      for (const stroke of part) drawStrokePath(ctx, stroke, 1);
      if (blurred) ctx.filter = "none";
    });
  }
  return mask;
}

function cleanupReviewProtectMask(page, region, crop) {
  let mask = cleanupReviewManualMask(page, crop);
  for (const other of page.regions || []) {
    if (other === region || other.cleanupReview?.status !== "kept") continue;
    const otherShape = other.cleanupReview.shape ?? shapeFor(other);
    const kept = cleanupReviewRasterMask(crop, (ctx) => {
      pathShape(ctx, otherShape);
      ctx.fill();
    });
    if (!mask) mask = kept;
    else for (let p = 0; p < mask.length; p++) if (kept[p]) mask[p] = 1;
  }
  return mask;
}

function cleanupReviewImageData(image, crop) {
  const canvas = document.createElement("canvas");
  canvas.width = crop.w;
  canvas.height = crop.h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
  return ctx.getImageData(0, 0, crop.w, crop.h).data;
}

function cleanupReviewImageAtPage(image, page) {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (width === page.width && height === page.height) return image;
  const canvas = document.createElement("canvas");
  canvas.width = page.width;
  canvas.height = page.height;
  canvas.getContext("2d").drawImage(image, 0, 0, page.width, page.height);
  return canvas;
}

function cleanupReviewComposedCanvas(page, region, baseImage, patchImage, shape) {
  const crop = cleanupReviewShapeCrop(page, shape);
  if (!crop || !shape) return null;
  const mask = cleanupReviewRasterMask(crop, (ctx) => {
    pathShape(ctx, shape);
    ctx.fill();
  });
  const protect = cleanupReviewProtectMask(page, region, crop);
  const base = cleanupReviewImageData(baseImage, crop);
  const patch = cleanupReviewImageData(patchImage, crop);
  const merged = mergeCleanupReviewPixels(
    base,
    patch,
    mask,
    protect,
  );
  let changed = false;
  let compared = 0;
  let candidatePresent = true;
  for (let p = 0; p < merged.length; p++) {
    if (merged[p] !== base[p]) { changed = true; break; }
  }
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p] || (protect && protect[p])) continue;
    compared++;
    const k = p * 4;
    if (base[k] !== patch[k] || base[k + 1] !== patch[k + 1] ||
        base[k + 2] !== patch[k + 2] || base[k + 3] !== patch[k + 3]) {
      candidatePresent = false;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = page.width;
  canvas.height = page.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(baseImage, 0, 0, page.width, page.height);
  ctx.putImageData(new ImageData(merged, crop.w, crop.h), crop.x, crop.y);
  return { canvas, changed, candidatePresent: compared > 0 && candidatePresent };
}

function applyCleanupReviewMutation(project, before, mutate) {
  persistSoon.cancel();
  commitSoon.cancel();
  recordSnapshot(before);
  mutate();
  recordSnapshot(cloneModel(project));
  projectDirty = true;
  void persistProject(project).catch(reportAutosaveError);
}

function cleanupReviewCard(page, region, index) {
  const card = document.createElement("div");
  card.className = "cleanup-review-card";
  card.dataset.regionId = region.id;
  const head = document.createElement("div");
  head.className = "cleanup-review-card-head";
  const title = document.createElement("span");
  title.className = "title";
  title.textContent = uiTemplate("vung-0-1", undefined, index + 1, (region.source || "").trim() || CLASS_LABEL_VI[region.cls] || uiTextIn(null, "vung-chu"));
  const reason = document.createElement("span");
  reason.className = "reason";
  reason.textContent = cleanupReviewReason(region.cleanupReview?.reason);
  head.append(title, reason);

  const figures = document.createElement("div");
  figures.className = "cleanup-review-figures";
  const figure = (label) => {
    const wrap = document.createElement("figure");
    wrap.className = "cleanup-review-figure";
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", label);
    const caption = document.createElement("figcaption");
    caption.textContent = label;
    wrap.append(canvas, caption);
    figures.append(wrap);
    return canvas;
  };
  const originalCanvas = figure(uiTextIn(null, "anh-goc-2"));
  const maskCanvas = figure(region.cleanupReview?.shape ? uiTextIn(null, "vung-de-xuat-2") : uiTextIn(null, "chua-co-mat-na-de-xuat-2"));
  const applied = region.cleanupReview?.applied === true && Boolean(page.cleanBlob) &&
    Boolean(region.cleanupReview?.shape);
  const resultCanvas = figure(applied
    ? uiTextIn(null, "ket-qua-hien-tai-2")
    : (page.cleanBlob ? uiTextIn(null, "nen-hien-tai-chua-ap-dung-de-xuat-2") : uiTextIn(null, "chua-ap-dung-anh-goc-2")));

  const actions = document.createElement("div");
  actions.className = "cleanup-review-actions";
  for (const [action, label, primary] of [
    ["keep", uiTextIn(null, "giu-ban-goc-2"), false],
    ["retry", uiTextIn(null, "thu-lai-tren-ban-sao-2"), false],
    ["accept", uiTextIn(null, "dung-ket-qua-2"), true],
  ]) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.cleanupAction = action;
    button.textContent = label;
    if (primary) button.className = "primary";
    if (action === "accept") {
      button.dataset.requiresApplied = "true";
      button.dataset.applied = String(applied);
      button.dataset.requiresPreview = "true";
      button.dataset.previewReady = "false";
      if (!applied) button.title = uiTextIn(null, "de-xuat-chua-duoc-ap-dung-hay-chay-xoa-chu-ai-ho-2");
    }
    if (action === "retry") {
      button.dataset.requiresBaseline = "true";
      if (!page.cleanBlob) button.title = uiTextIn(null, "chay-xoa-chu-ai-de-co-nen-sach-truoc-khi-thu-lai-2");
    }
    actions.append(button);
  }
  card.append(head, figures, actions);
  return { card, originalCanvas, maskCanvas, resultCanvas };
}

async function paintCleanupReviewCard(page, region, canvases, token) {
  const original = (await getPageImage(page)).img;
  const clean = page.cleanBlob
    ? cleanupReviewImageAtPage((await getCleanImage(page)).img, page)
    : original;
  if (token !== cleanupReviewRenderToken || cleanupReviewPage !== page ||
      !page.regions.includes(region)) return false;
  const crop = cleanupReviewShapeCrop(page, region.cleanupReview?.shape) ||
    cleanupReviewCrop(page, region);
  if (!crop) return false;
  const paint = (canvas, image, overlay) => {
    canvas.width = crop.w;
    canvas.height = crop.h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
    if (!overlay || !region.cleanupReview?.shape) return;
    ctx.save();
    ctx.translate(-crop.x, -crop.y);
    ctx.fillStyle = "rgba(225, 29, 72, 0.5)";
    pathShape(ctx, region.cleanupReview.shape);
    ctx.fill();
    ctx.restore();
  };
  paint(canvases.originalCanvas, original, false);
  paint(canvases.maskCanvas, original, true);
  paint(canvases.resultCanvas, clean, false);
  return true;
}

async function renderCleanupReview() {
  const page = cleanupReviewPage;
  const token = ++cleanupReviewRenderToken;
  if (!page || !state.pages.includes(page) || keepOriginalEnabled(page)) {
    closeCleanupReview(true);
    return;
  }
  const pending = cleanupReviewRegions(page);
  if (!pending.length) {
    const empty = document.createElement("p");
    empty.className = "cleanup-review-empty";
    empty.textContent = uiTextIn(null, "khong-con-vung-nao-can-duyet-nen-2");
    els.cleanupReviewList.replaceChildren(empty);
    syncCleanupReviewButtons();
    if (els.cleanupReviewModal.contains(document.activeElement) ||
        document.activeElement === document.body) {
      els.cleanupReviewDone?.focus({ preventScroll: true });
    }
    return;
  }
  const fragment = document.createDocumentFragment();
  const cards = [];
  for (const region of pending) {
    const index = page.regions.indexOf(region);
    const card = cleanupReviewCard(page, region, index);
    fragment.append(card.card);
    cards.push({ region, canvases: card });
  }
  els.cleanupReviewList.replaceChildren(fragment);
  syncCleanupReviewButtons();
  if (!els.cleanupReviewModal.contains(document.activeElement)) {
    els.cleanupReviewModal.querySelector(".modal-box")?.focus({ preventScroll: true });
  }
  const painted = await Promise.all(cards.map(async ({ region, canvases }) => {
    try {
      return (await paintCleanupReviewCard(page, region, canvases, token)) === true;
    } catch (err) {
      console.error(err);
      return false;
    }
  }));
  if (token !== cleanupReviewRenderToken || cleanupReviewPage !== page) return;
  for (const [index, { canvases }] of cards.entries()) {
    const accept = canvases.card.querySelector('button[data-cleanup-action="accept"]');
    if (accept && painted[index]) {
      accept.dataset.previewReady = "true";
      canvases.card.dataset.previewReady = "true";
    }
  }
  syncCleanupReviewButtons();
  if (painted.some((ok) => !ok)) {
    setCleanupReviewStatus(uiTextIn(null, "khong-hien-thi-duoc-day-du-anh-xem-truoc-cho-mot-2"), true);
  }
}

function openCleanupReview(pageArg = null, returnFocus = null) {
  const page = pageArg || activePage();
  if (!page || !state.pages.includes(page) || keepOriginalEnabled(page)) return;
  let active = returnFocus || document.activeElement;
  const inspector = document.getElementById("inspector");
  const pagesDrawer = document.getElementById("pages");
  const inspectorOpen = !!inspector?.classList.contains("open");
  const pagesOpen = !!pagesDrawer?.classList.contains("open");
  if (inspectorOpen && active && inspector.contains(active)) active = els.btnToggleInspector || null;
  else if (pagesOpen && active && pagesDrawer.contains(active)) active = els.btnTogglePages || null;
  if (inspectorOpen || pagesOpen) closeDrawers();
  cleanupReviewPreviousFocus = active && active !== document.body &&
    typeof active.focus === "function" ? active : null;
  cleanupReviewPage = page;
  cleanupReviewRenderToken++;
  setCleanupReviewStatus("");
  els.cleanupReviewModal?.classList.remove("hidden");
  els.cleanupReviewModal?.querySelector(".modal-box")?.focus({ preventScroll: true });
  void renderCleanupReview();
}

function closeCleanupReview(force = false) {
  if (!els.cleanupReviewModal || els.cleanupReviewModal.classList.contains("hidden")) return;
  if (!force && busy) return;
  const previous = cleanupReviewPreviousFocus;
  cleanupReviewPreviousFocus = null;
  els.cleanupReviewModal.classList.add("hidden");
  cleanupReviewPage = null;
  cleanupReviewRenderToken++;
  setCleanupReviewStatus("");
  if (previous && document.contains(previous) && typeof previous.focus === "function") {
    previous.focus({ preventScroll: true });
  }
}

function acceptCleanupReview(region) {
  const page = cleanupReviewPage;
  if (!page || busy || projectOpen.active || !page.regions.includes(region) ||
      region.cleanupReview?.status !== "pending") return;
  if (region.cleanupReview.applied !== true || !page.cleanBlob || !region.cleanupReview.shape) {
    setCleanupReviewStatus(uiTextIn(null, "de-xuat-nay-chua-duoc-ap-dung-hay-chay-xoa-chu-a-2"), true);
    return;
  }
  const card = [...(els.cleanupReviewList?.querySelectorAll(".cleanup-review-card") || [])]
    .find((element) => element.dataset.regionId === region.id);
  if (!card || card.dataset.previewReady !== "true") {
    setCleanupReviewStatus(uiTextIn(null, "dang-hien-thi-anh-xem-truoc-hay-doi-tai-xong-tru-2"), true);
    return;
  }
  const project = state;
  const before = cloneModel(project);
  applyCleanupReviewMutation(project, before, () => {
    region.cleanupReview = { ...region.cleanupReview, status: "accepted", unverifiedRaster: false };
  });
  renderRegionsList();
  void renderCleanupReview();
  setStatus(uiTextIn(null, "da-dung-ket-qua-xoa-chu-cho-vung-dang-duyet-2"), false, true);
}

async function cleanupReviewCleanImageForPage(page) {
  const clean = (await getCleanImage(page)).img;
  const width = clean.naturalWidth || clean.width;
  const height = clean.naturalHeight || clean.height;
  if (!Number.isSafeInteger(page.width) || !Number.isSafeInteger(page.height) ||
      width !== page.width || height !== page.height) {
    throw new Error(uiTextIn(null, "nen-da-xoa-cua-trang-co-kich-thuoc-khac-anh-goc--2"));
  }
  return clean;
}

async function keepCleanupReviewOriginal(region) {
  const page = cleanupReviewPage;
  if (!page || busy || projectOpen.active || !page.regions.includes(region) ||
      region.cleanupReview?.status !== "pending") return;
  if (page.cleanupReviewHistoryLost && !confirm(
    uiTextIn(null, "ban-sao-luu-nay-co-chinh-sua-co-nhung-lich-su-ba-3"),
  )) return;
  const project = state;
  const before = cloneModel(project);
  const imageBlob = page.imageBlob;
  const cleanBlob = page.cleanBlob;
  setBusy(true);
  setCleanupReviewStatus(uiTextIn(null, "dang-khoi-phuc-anh-goc-cho-vung-dang-chon-2"));
  let message = "";
  let error = false;
  try {
    if (region.cleanupReview.imported) {
      const archivedGeometry = region.cleanupReview.archivedGeometry;
      if (!archivedGeometry || archivedGeometry !== cleanupReviewRegionGeometry(region)) {
        throw new Error(uiTextIn(null, "khong-xac-dinh-duoc-vi-tri-vung-xoa-cu-cua-ban-s-2"));
      }
      const archivedShape = region.cleanupReview.archivedShape;
      if (page.cleanBlob && archivedShape) {
        const candidateShape = region.cleanupReview.shape ?? shapeFor(region);
        if (!isValidCleanupReviewShape(archivedShape)) {
          throw new Error(uiTextIn(null, "du-lieu-hinh-vung-xoa-cu-cua-ban-sao-luu-khong-h-2"));
        }
        if (!cleanupReviewShapeCovers(page, archivedShape, candidateShape)) {
          throw new Error(uiTextIn(null, "khong-xac-nhan-duoc-vung-khoi-phuc-bao-phu-toan--2"));
        }
      }
    }
    let restored = null;
    const shape = region.cleanupReview.shape ?? shapeFor(region);
    if (page.cleanBlob) {
      const original = (await getPageImage(page)).img;
      const clean = cleanupReviewImageAtPage(await cleanupReviewCleanImageForPage(page), page);
      const composed = cleanupReviewComposedCanvas(page, region, clean, original, shape);
      if (!composed?.canvas) throw new Error(uiTextIn(null, "khong-xac-dinh-duoc-vung-anh-can-khoi-phuc-2"));
      restored = await canvasToBlob(composed.canvas, "image/png");
      if (!restored?.size || restored.type !== "image/png") throw new Error(uiTextIn(null, "khong-tao-duoc-anh-nen-2"));
    }
    if (state !== project || !project.pages.includes(page) || page.imageBlob !== imageBlob ||
        page.cleanBlob !== cleanBlob || !page.regions.includes(region)) {
      throw new Error(uiTextIn(null, "trang-da-thay-doi-hay-thu-lai-2"));
    }
    applyCleanupReviewMutation(project, before, () => {
      if (restored) {
        page.cleanBlob = restored;
        dropCleanImage(page.id);
      }
      region.cleanupReview = {
        ...region.cleanupReview,
        status: "kept",
        shape: structuredClone(shape),
        unverifiedRaster: false,
      };
      if (restored) invalidateOverlappingCleanupReviews(page, region, shape);
      if (!page.cleanBlob &&
          !(page.regions || []).some((item) => item.cleanupReview?.status === "pending") &&
          typeof markCleanupRetry === "function") markCleanupRetry(page);
    });
    renderPages();
    renderResult();
    renderOverlay();
    renderBrush();
    renderRegionsList();
    message = uiTextIn(null, "da-giu-anh-goc-cho-vung-dang-duyet-2");
    setStatus(message, false, true);
  } catch (err) {
    console.error(err);
    message = uiTemplate("khong-giu-duoc-anh-goc-0", undefined, err.message);
    error = true;
    setStatus(message);
  } finally {
    setBusy(false);
  }
  await renderCleanupReview();
  if (cleanupReviewPage === page) setCleanupReviewStatus(message, error);
}

async function retryCleanupReview(region) {
  const page = cleanupReviewPage;
  if (!page || busy || projectOpen.active || !page.regions.includes(region) ||
      region.cleanupReview?.status !== "pending") return;
  if (!page.cleanBlob) {
    setCleanupReviewStatus(uiTextIn(null, "can-nen-sach-day-du-truoc-khi-thu-lai-hay-chay-x-2"), true);
    return;
  }
  if (!region.cleanupReview.geometry) {
    setCleanupReviewStatus(uiTextIn(null, "de-xuat-nay-chua-co-vi-tri-vung-dang-tin-cay-hay-2"), true);
    return;
  }
  if (region.cleanupReview.geometry !== cleanupReviewRegionGeometry(region)) {
    setCleanupReviewStatus(uiTextIn(null, "vung-da-di-chuyen-hoac-doi-hinh-sau-lan-xoa-truo-2"), true);
    return;
  }
  if (page.cleanupReviewHistoryLost && !confirm(
    uiTextIn(null, "ban-sao-luu-nay-co-chinh-sua-co-nhung-lich-su-ba-4"),
  )) return;
  const project = state;
  const before = cloneModel(project);
  const imageBlob = page.imageBlob;
  const cleanBlob = page.cleanBlob;
  const proposalKey = () => JSON.stringify([
    region.cls, region.shape, region.x, region.y, region.w, region.h, region.rot, region.quad,
    region.bubble, region.style?.eraseMode, region.style?.keep, region.style?.fill,
  ]);
  const startProposalKey = proposalKey();
  setBusy(true);
  setCleanupReviewStatus(uiTextIn(null, "dang-thu-lai-vung-nay-tren-ban-sao-2"));
  let message = "";
  let error = false;
  try {
    const original = (await getPageImage(page)).img;
    if (proposalKey() !== startProposalKey) throw new Error(uiTextIn(null, "vung-da-thay-doi-hay-thu-lai-2"));
    const copy = structuredClone(region);
    delete copy.cleanupReview;
    const result = await inpaintImage(original, [copy], {
      onProgress: ({ phase, ratio }) => {
        if (phase === "download") setCleanupReviewStatus(uiTemplate("dang-tai-model-xoa-chu-0-3", undefined, Math.round(ratio * 100)));
        else if (phase === "inpaint") setCleanupReviewStatus(uiTextIn(null, "dang-thu-lai-vung-dang-chon-tren-ban-sao-2"));
      },
    });
    const outcome = result.outcomes?.[0];
    if (result.processed !== 1 || result.skipped || !outcome?.shape || outcome.status === "skipped") {
      throw new Error(uiTextIn(null, "vung-nay-van-chua-tao-duoc-de-xuat-xoa-chu-an-to-2"));
    }
    if (state !== project || !project.pages.includes(page) || page.imageBlob !== imageBlob ||
        page.cleanBlob !== cleanBlob || !page.regions.includes(region) ||
        proposalKey() !== startProposalKey) {
      throw new Error(uiTextIn(null, "trang-da-thay-doi-hay-thu-lai-2"));
    }
    const base = page.cleanBlob
      ? cleanupReviewImageAtPage(await cleanupReviewCleanImageForPage(page), page)
      : original;
    const composed = cleanupReviewComposedCanvas(page, region, base, result.canvas, outcome.shape);
    if (!composed?.canvas) throw new Error(uiTextIn(null, "khong-ghep-duoc-ket-qua-thu-lai-2"));
    const retried = await canvasToBlob(composed.canvas, "image/png");
    if (!retried?.size || retried.type !== "image/png") throw new Error(uiTextIn(null, "khong-tao-duoc-anh-nen-2"));
    if (state !== project || !project.pages.includes(page) || page.imageBlob !== imageBlob ||
        page.cleanBlob !== cleanBlob || !page.regions.includes(region) ||
        proposalKey() !== startProposalKey) {
      throw new Error(uiTextIn(null, "trang-da-thay-doi-hay-thu-lai-2"));
    }
    if (region.cleanupReview.shape &&
        !cleanupReviewShapeCovers(page, region.cleanupReview.shape, outcome.shape)) {
      throw new Error(uiTextIn(null, "ket-qua-thu-lai-khong-bao-phu-vung-da-xoa-truoc--2"));
    }
    const applied = (composed.changed || composed.candidatePresent) && outcome.applied !== false;
    applyCleanupReviewMutation(project, before, () => {
      page.cleanBlob = retried;
      dropCleanImage(page.id);
      region.cleanupReview = {
        ...region.cleanupReview,
        status: "pending",
        reason: outcome.reason || "fallback-mask",
        applied,
        shape: structuredClone(outcome.shape),
      };
      region.cleanupReview.unverifiedRaster = !applied;
      if (applied || composed.changed) invalidateOverlappingCleanupReviews(page, region, outcome.shape);
    });
    renderPages();
    renderResult();
    if (typeof refreshCleanupReviewPreview === "function") refreshCleanupReviewPreview();
    renderBrush();
    renderRegionsList();
    message = uiTextIn(null, "da-thu-lai-tren-ban-sao-ket-qua-moi-dang-cho-ban-2");
    setStatus(message, false, true);
  } catch (err) {
    console.error(err);
    message = uiTemplate("khong-thu-lai-duoc-0", undefined, err.message);
    error = true;
    setStatus(message);
  } finally {
    setBusy(false);
  }
  await renderCleanupReview();
  if (cleanupReviewPage === page) setCleanupReviewStatus(message, error);
}


/* ---------------- Hồ sơ dịch & xưng hô ---------------- */
let profileDraft = null;
let profileActiveTab = "style";
let profileAssistantSummary = "";
let profileAssistantBusy = false;
let profileAssistantInstructionDraft = "";
let profileAssistantSamplesDraft = true;

function chapterNumberFor(chapter, index = state.chapters.indexOf(chapter)) {
  if (!chapter) return null;
  return Number.isInteger(chapter.number) ? chapter.number : Math.max(0, index) + 1;
}

function activeChapterNumber() {
  return chapterNumberFor(activeChapter(state));
}

function chapterNumberForPage(page) {
  for (let index = 0; index < (state.chapters || []).length; index++) {
    const chapter = state.chapters[index];
    if ((chapter.pages || []).includes(page)) return chapterNumberFor(chapter, index);
  }
  return activeChapterNumber();
}

async function reviewDialogueExceptions() {
  const chapter = activeChapter(state);
  const groups = groupProfileWarnings({
    chapters: chapter ? [chapter] : [],
    profile: state.translationProfile,
  });
  if (!groups.length) {
    setStatus(uiTextIn(null, "khong-con-canh-bao-xung-ho-hoac-glossary-can-duy-2"), false, true);
    return;
  }
  let accepted = 0;
  let deferredGroups = 0;
  for (const group of groups) {
    const rule = group.rule?.conflict
      ? uiTemplate("nhieu-quy-tac-chong-lan-0", undefined, group.rule.matchIds.join(", "))
      : group.rule
      ? uiTemplate("0-1-tu-xung-2-goi-3", undefined, group.rule.label || group.rule.id, group.rule.enforcement === "locked" ? uiTextIn(null, "khoa-cung") : uiTextIn(null, "uu-tien"), group.rule.selfTerm || "…", group.rule.addressTerm || "…")
        : uiTextIn(null, "khong-co-quy-tac-xung-ho-khop-rieng-2");
    const items = group.items.slice(0, 4).map((item) =>
      `• Ch.${item.chapterNumber} · ${item.warning.message || item.warning}`).join("\n");
    const more = group.items.length > 4 ? uiTemplate("n-va-0-canh-bao-khac", undefined, group.items.length - 4) : "";
    const accept = confirm(
      uiTemplate("nhom-doi-thoai-0-1-n", undefined, group.pairLabel, group.arcLabel) +
      uiTemplate("chi-duyet-canh-bao-trong-chuong-dang-mo-0", undefined, chapter.title || uiTemplate("chuong-0-8", undefined, chapterNumberFor(chapter, state.chapters.indexOf(chapter)))) +
      uiTemplate("quy-tac-dang-ap-dung-0-n-n-1-2-n-n", undefined, rule, items, more) +
      uiTemplate("ok-cap-ngoai-le-ro-rang-cho-0-canh-bao-trong-nho", undefined, group.items.length),
    );
    if (accept) accepted += acceptProfileWarningGroup(group);
    else deferredGroups++;
  }
  if (accepted) {
    commitHistory();
    let saved = true;
    try {
      await persistProject(state);
    } catch (error) {
      saved = false;
      reportAutosaveError(error);
    }
    renderFields();
    renderRegionsList();
    setStatus(
      saved
        ? uiTemplate(deferredGroups ? "da-luu-0-ngoai-le-doi-thoai-1-con-2-nhom-chua-xu-ly" : "da-luu-0-ngoai-le-doi-thoai", undefined, accepted, deferredGroups)
        : uiTemplate("da-cap-nhat-0-ngoai-le-trong-tab-hien-tai-nhung-", undefined, accepted),
      false, saved,
    );
    return;
  }
  setStatus(
    uiTemplate("chua-luu-ngoai-le-nao-con-0-nhom-can-xem-xet", undefined, deferredGroups),
    false, false,
  );
}

function fieldProfileWarningHtml(region) {
  const warnings = Array.isArray(region.validationWarnings) ? region.validationWarnings : [];
  return warnings.length
    ? `<div class="profile-warning-box"><b>${uiTextIn(null, "kiem-tra-quy-tac-ho-so")}</b><ul>${warnings
        .map((warning) => `<li>${escapeHtml(warning.message || warning)}${isProfileWarningExcepted(region, warning)
          ? uiTextIn(null, "da-co-ngoai-le") : ""}</li>`).join("")}</ul></div>`
    : "";
}

function refreshEditedAddressWarnings(region) {
  // Only replace the warning output, not the textarea (focus, native undo and IME).
  const output = els.fields.querySelector("#fldProfileWarnings");
  if (!output) return;
  const html = fieldProfileWarningHtml(region);
  const accept = els.fields.querySelector("#btnAcceptWarnings");
  const hidden = !actionableProfileWarnings(region).length;
  const changed = output.innerHTML !== html || accept.hidden !== hidden;
  if (output.innerHTML !== html) output.innerHTML = html;
  if (!region.profileStale) els.fields.querySelector("#fldProfileStale").replaceChildren();
  if (changed) {
    accept.hidden = hidden;
    const count = groupProfileWarnings({ chapters: state.chapters, profile: state.translationProfile }).length;
    const review = els.fields.querySelector("#btnDialogueExceptions");
    review.hidden = !count;
    review.textContent = uiTemplate("duyet-ngoai-le-doi-thoai-0", undefined, count);
  }
}

function revalidateRegion(region, chapterNumber = activeChapterNumber(), project = state) {
  if (!region) return [];
  const previous = JSON.stringify(region.validationWarnings || []);
  const next = validateRegionTranslation({
    profile: project.translationProfile,
    glossary: project.glossary,
    region,
    chapterNumber,
  });
  if (next.length) region.validationWarnings = next;
  else delete region.validationWarnings;
  if (JSON.stringify(next) !== previous) region.reviewAccepted = false;
  return region.validationWarnings;
}

function revalidateProject(project = state, { manualOnly = false } = {}) {
  for (let index = 0; index < (project.chapters || []).length; index++) {
    const chapter = project.chapters[index];
    const number = chapterNumberFor(chapter, index);
    for (const page of chapter.pages || []) {
      if (page.pending) continue;
      for (const region of page.regions || []) {
        if (!manualOnly || region.manual === true) revalidateRegion(region, number, project);
      }
    }
  }
}

function applyGlossaryImpact(before) {
  const profile = normalizeTranslationProfile(state.translationProfile);
  const plan = profileChangeImpact(profile, profile, {
    chapters: state.chapters || [],
    oldGlossary: before,
    newGlossary: state.glossary || [],
  });
  markProfileStale(plan);
  revalidateProject();
  if (activePage()) {
    renderRegionsList();
    renderFields();
  }
  return plan;
}

function quickPromoteToGlossary(region) {
  const src = (region?.source || "").trim();
  const dst = (region?.text || "").trim();
  if (!src || !dst) return;
  if (!Array.isArray(state.glossary)) state.glossary = [];
  const before = structuredClone(state.glossary);
  const existing = state.glossary.find((entry) => (entry.src || "").trim() === src);
  if (existing) {
    existing.dst = dst;
  } else {
    state.glossary.push({ src, dst, note: uiTextCanonical("luu-tu-trinh-dich-2"), enforcement: "soft" });
  }
  state.glossary = normalizeGlossaryEntries(state.glossary);
  applyGlossaryImpact(before);
  renderFields();
  renderRegionsList();
  schedulePersist();
  setStatus(uiTemplate("da-luu-0-vao-glossary-o-che-do-uu-tien-sua-sang-", undefined, src), false, true);
}

const valuesHtml = (map, selected) => Object.entries(map)
  .map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`)
  .join("");

function setProfileStatus(message, error = false) {
  if (!els.profileStatus) return;
  els.profileStatus.textContent = message || "";
  els.profileStatus.classList.toggle("error", error);
}

function profileDraftDirty() {
  return !!profileDraft && JSON.stringify(normalizeTranslationProfile(profileDraft)) !==
    JSON.stringify(normalizeTranslationProfile(state.translationProfile));
}

function renderProfileStylePane() {
  const style = profileDraft.style;
  els.profilePane.innerHTML = `
    <p class="profile-hint">${uiTextIn(null, "thiet-lap-chung-cho-bo-truyen-tung-loai-van-ban-co-the-ghi-de")}</p>
    <div class="profile-grid">
      <label>${uiTextIn(null, "phong-cach-chung")}<select id="profileStylePreset">${valuesHtml(STYLE_PRESETS, style.preset)}</select></label>
      <label>${uiTextIn(null, "muc-trang-trong")}<select id="profileFormality">${valuesHtml(FORMALITY_LEVELS, style.formality)}</select></label>
      <label>${uiTextIn(null, "do-bam-sat-nghia")}<select id="profileFidelity">${valuesHtml(FIDELITY_LEVELS, style.fidelity)}</select></label>
      <label>${uiTextIn(null, "muc-viet-hoa")}<select id="profileLocalization">${valuesHtml(LOCALIZATION_LEVELS, style.localization)}</select></label>
      <label>${uiTextIn(null, "hau-to-danh-xung-nhat")}<select id="profileHonorifics">${valuesHtml(HONORIFIC_MODES, style.honorifics)}</select></label>
    </div>
    <label>${uiTextIn(null, "ghi-chu-van-phong-tu-do")}
      <textarea id="profileStyleNotes" placeholder="${uiTextIn(null, "vd-truyen-hoc-duong-khau-ngu-tu-nhien-tranh-tu-han-viet-nang")}">${escapeHtml(style.notes)}</textarea>
    </label>
    <div class="profile-card-head">
      <div class="profile-section-title">${uiTextIn(null, "thiet-lap-rieng-theo-loai-van-ban")}</div>
      <button type="button" id="profileOpenGlossary">${uiTextIn(null, "mo-glossary")}</button>
    </div>
    <div class="profile-list">
      ${PROFILE_TEXT_TYPES.map((type) => {
        const item = style.textTypes[type];
        const choices = { inherit: uiTextIn(null, "ke-thua-cai-dat-chung"), ...STYLE_PRESETS };
        return `<div class="profile-card">
          <div class="profile-card-head"><b>${escapeHtml(PROFILE_TEXT_TYPE_LABELS[type])}</b></div>
          <div class="profile-grid">
            <label>${uiTextIn(null, "phong-cach")}<select data-profile-type="${type}" data-profile-type-field="preset">${valuesHtml(choices, item.preset)}</select></label>
            <label>${uiTextIn(null, "ghi-chu-rieng")}<input data-profile-type="${type}" data-profile-type-field="notes" value="${escapeHtml(item.notes)}" placeholder="${escapeHtml(uiTextIn(null, "tuy-chon-2"))}"/></label>
          </div>
        </div>`;
      }).join("")}
    </div>`;
  const bind = (id, key, event = "change") =>
    els.profilePane.querySelector(`#${id}`)?.addEventListener(event, (e) => {
      style[key] = e.target.value;
      setProfileStatus(uiTextIn(null, "co-thay-doi-chua-ap-dung-2"));
    });
  bind("profileStylePreset", "preset");
  bind("profileFormality", "formality");
  bind("profileFidelity", "fidelity");
  bind("profileLocalization", "localization");
  bind("profileHonorifics", "honorifics");
  bind("profileStyleNotes", "notes", "input");
  els.profilePane.querySelectorAll("[data-profile-type]").forEach((input) => {
    input.addEventListener(input.tagName === "SELECT" ? "change" : "input", () => {
      style.textTypes[input.dataset.profileType][input.dataset.profileTypeField] = input.value;
      setProfileStatus(uiTextIn(null, "co-thay-doi-chua-ap-dung-2"));
    });
  });
  els.profilePane.querySelector("#profileOpenGlossary")?.addEventListener("click", () => {
    openGlossary();
  });
}

function renderProfileCharactersPane() {
  const characters = profileDraft.characters;
  els.profilePane.innerHTML = `
    <p class="profile-hint">${uiTextIn(null, "chi-ten-la-bat-buoc-cac-truong-vai-tro-nhom-xa-hoi")}</p>
    <div class="profile-list">
      ${characters.length ? characters.map((character, index) => `
        <div class="profile-card" data-character-index="${index}">
          <div class="profile-card-head"><b>${escapeHtml(character.name || uiTemplate("nhan-vat-0-2", undefined, index + 1))}</b><button type="button" class="danger" data-del-character="${index}">${uiTextIn(null, "xoa-2")}</button></div>
          <div class="profile-grid">
            <label>${uiTextIn(null, "ten")}<input data-char-field="name" value="${escapeHtml(character.name)}"/></label>
            <label>${uiTextIn(null, "bi-danh-cach-nhau-bang-dau-phay")}<input data-char-field="aliases" value="${escapeHtml(character.aliases.join(", "))}"/></label>
            <label>${uiTextIn(null, "nhom-tuoi")}<input data-char-field="ageGroup" value="${escapeHtml(character.ageGroup)}" placeholder="${uiTextIn(null, "hoc-sinh-thieu-nien-truong-thanh")}"/></label>
            <label>${uiTextIn(null, "gioi-tinh")}<input data-char-field="gender" value="${escapeHtml(character.gender)}"/></label>
            <label>${uiTextIn(null, "vai-tro-quan-he-xa-hoi")}<input data-char-field="role" value="${escapeHtml(character.role)}" placeholder="${uiTextIn(null, "hoc-sinh-giao-vien-senpai")}"/></label>
            <label>${uiTextIn(null, "nhom-dung-cho-quy-tac-nguoi-nghe")}<select data-char-field="socialGroup"><option value="">${uiTextIn(null, "chua-chon")}</option>${valuesHtml(ADDRESS_GROUPS, character.socialGroup)}</select></label>
            <label>${uiTextIn(null, "muc-lich-su-mac-dinh")}<select data-char-field="politeness">${valuesHtml(POLITENESS_LEVELS, character.politeness)}</select></label>
            <label>${uiTextIn(null, "khau-ngu-vung-mien")}<input data-char-field="dialect" value="${escapeHtml(character.dialect)}"/></label>
          </div>
          <label>${uiTextIn(null, "ghi-chu-rieng")}<textarea data-char-field="notes">${escapeHtml(character.notes)}</textarea></label>
        </div>`).join("") : `<p class="muted">${uiTextIn(null, "chua-co-nhan-vat-ban-co-the-them-thu-cong-hoac-dung-tab-tro-ly-ai")}</p>`}
    </div>
    <div><button type="button" id="profileAddCharacter">${uiTextIn(null, "them-nhan-vat")}</button></div>`;
  els.profilePane.querySelectorAll("[data-character-index]").forEach((card) => {
    const index = Number(card.dataset.characterIndex);
    const character = characters[index];
    card.querySelectorAll("[data-char-field]").forEach((input) => {
      input.addEventListener(input.tagName === "SELECT" ? "change" : "input", () => {
        const field = input.dataset.charField;
        character[field] = field === "aliases"
          ? input.value.split(",").map((item) => item.trim()).filter(Boolean)
          : input.value;
        if (field === "name") card.querySelector("b").textContent = input.value || uiTemplate("nhan-vat-0", undefined, index + 1);
        setProfileStatus(uiTextIn(null, "co-thay-doi-chua-ap-dung-2"));
      });
    });
  });
  els.profilePane.querySelectorAll("[data-del-character]").forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.delCharacter);
      const removed = profileDraft.characters[index];
      profileDraft.characters.splice(index, 1);
      if (removed) {
        for (const rule of profileDraft.addressRules) {
          if (rule.speakerId === removed.id) rule.speakerId = "";
          if (rule.listenerId === removed.id) rule.listenerId = "";
        }
      }
      renderProfilePane();
    });
  });
  els.profilePane.querySelector("#profileAddCharacter")?.addEventListener("click", () => {
    profileDraft.characters.push({
      id: uid("char"), name: "", aliases: [], ageGroup: "", gender: "", role: "",
      socialGroup: "", politeness: "neutral", dialect: "", notes: "",
    });
    renderProfilePane();
    els.profilePane.querySelector("[data-char-field=\"name\"]")?.focus();
  });
}

function renderProfileAddressPane() {
  const characters = profileDraft.characters;
  const errors = profileValidationErrors(profileDraft);
  const characterOptions = (selected) => [
    uiTextIn(null, "moi-nhan-vat"),
    ...characters.map((character) => `<option value="${escapeHtml(character.id)}" ${character.id === selected ? "selected" : ""}>${escapeHtml(character.name || character.id)}</option>`),
  ].join("");
  const listenerOptions = (selected) => [
    uiTextIn(null, "theo-nhom-moi-nguoi"),
    ...characters.map((character) => `<option value="${escapeHtml(character.id)}" ${character.id === selected ? "selected" : ""}>${escapeHtml(character.name || character.id)}</option>`),
  ].join("");
  els.profilePane.innerHTML = `
    <p class="profile-hint">${uiTextIn(null, "uu-tien-cap-nguoi-noi-nguoi-nghe-cu-the")}</p>
    ${errors.length ? `<div class="profile-error-box"><b>${uiTextIn(null, "chua-the-ap-dung")}</b><ul>${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join("")}</ul></div>` : ""}
    <div class="profile-list">
      ${profileDraft.addressRules.length ? profileDraft.addressRules.map((rule, index) => `
        <div class="profile-card" data-rule-index="${index}">
          <div class="profile-card-head">
            <b>${escapeHtml(rule.label || uiTemplate("quy-tac-0", undefined, index + 1))}</b>
            <button type="button" class="danger" data-del-rule="${index}">${uiTextIn(null, "xoa-2")}</button>
          </div>
          <div class="profile-grid three">
            <label>${uiTextIn(null, "ten-giai-doan-ghi-chu-ngan")}<input data-rule-field="label" value="${escapeHtml(rule.label)}" placeholder="${uiTextIn(null, "vi-du-sau-khi-than-thiet")}"/></label>
            <label>${uiTextIn(null, "nguoi-noi")}<select data-rule-field="speakerId">${characterOptions(rule.speakerId)}</select></label>
            <label>${uiTextIn(null, "nguoi-nghe-cu-the")}<select data-rule-field="listenerId">${listenerOptions(rule.listenerId)}</select></label>
            <label>${uiTextIn(null, "hoac-nhom-nguoi-nghe")}<select data-rule-field="listenerGroup" ${rule.listenerId ? "disabled" : ""}><option value="">${uiTextIn(null, "khong-dung-nhom")}</option>${valuesHtml(ADDRESS_GROUPS, rule.listenerGroup)}</select></label>
            <label>${uiTextIn(null, "tu-xung-2")}<input data-rule-field="selfTerm" value="${escapeHtml(rule.selfTerm)}" placeholder="${uiTextIn(null, "to-minh-em")}"/></label>
            <label>${uiTextIn(null, "cach-goi-nguoi-nghe")}<input data-rule-field="addressTerm" value="${escapeHtml(rule.addressTerm)}" placeholder="${uiTextIn(null, "cau-ban-thay")}"/></label>
            <label>${uiTextIn(null, "muc-thuc-thi")}<select data-rule-field="enforcement">${valuesHtml(ENFORCEMENT_MODES, rule.enforcement)}</select></label>
            <label>${uiTextIn(null, "tu-chuong")}<input data-rule-field="startChapter" type="number" min="1" value="${rule.startChapter ?? ""}" placeholder="${uiTextIn(null, "khong-gioi-han")}"/></label>
            <label>${uiTextIn(null, "den-chuong")}<input data-rule-field="endChapter" type="number" min="1" value="${rule.endChapter ?? ""}" placeholder="${uiTextIn(null, "khong-gioi-han")}"/></label>
          </div>
        </div>`).join("") : `<p class="muted">${uiTextIn(null, "chua-co-quy-tac-xung-ho")}</p>`}
    </div>
    <div><button type="button" id="profileAddRule">${uiTextIn(null, "them-quy-tac-xung-ho")}</button></div>`;
  els.profilePane.querySelectorAll("[data-rule-index]").forEach((card) => {
    const index = Number(card.dataset.ruleIndex);
    const rule = profileDraft.addressRules[index];
    card.querySelectorAll("[data-rule-field]").forEach((input) => {
      input.addEventListener(input.tagName === "SELECT" ? "change" : "input", () => {
        const field = input.dataset.ruleField;
        if (field === "startChapter" || field === "endChapter") {
          const number = Number(input.value);
          rule[field] = input.value === "" ? null : (Number.isInteger(number) && number > 0 ? number : null);
        } else {
          rule[field] = input.value;
          if (field === "listenerId" && input.value) {
            rule.listenerGroup = "";
            const group = card.querySelector('[data-rule-field="listenerGroup"]');
            if (group) { group.value = ""; group.disabled = true; }
          }
          if (field === "listenerId" && !input.value) {
            const group = card.querySelector('[data-rule-field="listenerGroup"]');
            if (group) group.disabled = false;
          }
          if (field === "listenerGroup" && input.value) {
            rule.listenerId = "";
            const listener = card.querySelector('[data-rule-field="listenerId"]');
            if (listener) listener.value = "";
          }
        }
        setProfileStatus(uiTextIn(null, "co-thay-doi-chua-ap-dung-2"));
        if (field === "listenerId" || field === "listenerGroup" || field === "startChapter" || field === "endChapter") {
          // Re-render only after blur/change to keep typing focused for text fields.
          if (input.tagName === "SELECT") renderProfilePane();
        }
      });
    });
  });
  els.profilePane.querySelectorAll("[data-del-rule]").forEach((button) => {
    button.addEventListener("click", () => {
      profileDraft.addressRules.splice(Number(button.dataset.delRule), 1);
      renderProfilePane();
    });
  });
  els.profilePane.querySelector("#profileAddRule")?.addEventListener("click", () => {
    profileDraft.addressRules.push({
      id: uid("rule"), label: "", speakerId: "", listenerId: "", listenerGroup: "",
      selfTerm: "", addressTerm: "", enforcement: "soft", startChapter: null, endChapter: null,
    });
    renderProfilePane();
  });
}

function renderProfileChapterPane() {
  const chapter = activeChapter(state);
  if (!chapter) {
    els.profilePane.innerHTML = uiTextIn(null, "chua-co-chuong-dang-mo");
    return;
  }
  const entry = profileDraft.chapters[chapter.id] || { summary: "", castNotes: "", manualNotes: "" };
  els.profilePane.innerHTML = `
    <p class="profile-hint">${uiTemplate("ap-dung-cho-0-ai-co-the-cap-nhat-tom-tat-va-ghi-chu-nhan-vat", undefined, escapeHtml(chapterLabel(chapter)))}</p>
    <label>${uiTextIn(null, "ghi-chu-thu-cong-da-xac-nhan-uu-tien-cao-nhat")}
      <textarea id="profileChapterManual" placeholder="${uiTextIn(null, "vi-du-chuong-nay-lan-gian-hung-nen-tam-xung-tao-may")}">${escapeHtml(entry.manualNotes)}</textarea>
    </label>
    <label>${uiTextIn(null, "tom-tat-chuong-ban-nhap-ai-ngu-canh")}
      <textarea id="profileChapterSummary" placeholder="${uiTextIn(null, "tom-tat-nhung-su-kien-da-xay-ra-trong-chuong")}">${escapeHtml(entry.summary)}</textarea>
    </label>
    <label>${uiTextIn(null, "nhan-vat-co-mat-trang-thai-quan-he")}
      <textarea id="profileChapterCast" placeholder="${uiTextIn(null, "vi-du-hung-lan-ho-dang-cai-nhau-sau-buoi-hoc")}">${escapeHtml(entry.castNotes)}</textarea>
    </label>
    <div class="region-actions">
      <button type="button" id="profileDraftChapterAI">${uiTextIn(null, "ai-cap-nhat-ngu-canh-chuong")}</button>
    </div>`;
  const bind = (id, key) => els.profilePane.querySelector(`#${id}`)?.addEventListener("input", (e) => {
    profileDraft.chapters[chapter.id] = entry;
    entry[key] = e.target.value;
    setProfileStatus(uiTextIn(null, "co-thay-doi-chua-ap-dung-2"));
  });
  bind("profileChapterManual", "manualNotes");
  bind("profileChapterSummary", "summary");
  bind("profileChapterCast", "castNotes");
  els.profilePane.querySelector("#profileDraftChapterAI")?.addEventListener("click", () => {
    void runProfileAssistant({
      mode: "chapter",
      instruction: uiTextIn(null, "tom-tat-chuong-hien-tai-va-cap-nhat-nhan-vat-co--2"),
    });
  });
}

function collectProfileSamples() {
  const chapter = activeChapter(state);
  if (!chapter) return [];
  const samples = [];
  let size = 0;
  for (const page of chapter.pages || []) {
    if (page.pending) continue;
    for (const region of page.regions || []) {
      const parts = [];
      if ((region.source || "").trim()) parts.push(`SRC: ${region.source.trim()}`);
      if ((region.text || "").trim()) parts.push(`VI: ${region.text.trim()}`);
      if (!parts.length) continue;
      const line = parts.join(" | ");
      if (size + line.length > 14000 || samples.length >= 120) return samples;
      samples.push(line);
      size += line.length;
    }
  }
  return samples;
}

function renderProfileAssistantPane() {
  els.profilePane.innerHTML = `
    <p class="profile-hint">${uiTextIn(null, "ai-chi-tao-hoac-sua-ban-nhap-ho-so")}</p>
    ${profileAssistantSummary ? `<div class="profile-warning-box"><b>${uiTextIn(null, "de-xuat-ai-da-nap-vao-ban-nhap")}</b><br/>${escapeHtml(profileAssistantSummary)}</div>` : ""}
    <label>${uiTextIn(null, "yeu-cau-bang-ngon-ngu-tu-nhien")}
      <textarea id="profileAssistantInstruction" placeholder="${uiTextIn(null, "vi-du-them-hung-va-lan-la-hoc-sinh-cung-lop")}">${escapeHtml(profileAssistantInstructionDraft)}</textarea>
    </label>
    <label class="inline"><input type="checkbox" id="profileAssistantSamples" ${profileAssistantSamplesDraft ? "checked" : ""}/> ${uiTextIn(null, "gui-kem-chu-goc-ban-dich-cua-chuong-dang-mo-lam-bang-chung")}</label>
    <div class="region-actions">
      <button type="button" id="profileRunAssistant" class="primary" ${profileAssistantBusy ? "disabled" : ""}>${profileAssistantBusy ? uiTextIn(null, "ai-dang-soan") : uiTextIn(null, "ai-de-xuat-ho-so")}</button>
    </div>
    <p class="profile-hint">${uiTextIn(null, "can-gemini-api-key-da-nhap-trong-menu")}</p>`;
  const instructionInput = els.profilePane.querySelector("#profileAssistantInstruction");
  if (instructionInput) {
    // The HTML parser drops one leading LF immediately after a <textarea>
    // start tag, so restore the exact unsaved draft as a DOM property.
    instructionInput.value = profileAssistantInstructionDraft;
    instructionInput.addEventListener("input", (e) => {
      profileAssistantInstructionDraft = e.target.value;
    });
  }
  const samplesInput = els.profilePane.querySelector("#profileAssistantSamples");
  if (samplesInput) {
    samplesInput.checked = profileAssistantSamplesDraft;
    samplesInput.addEventListener("change", (e) => {
      profileAssistantSamplesDraft = e.target.checked;
    });
  }
  els.profilePane.querySelector("#profileRunAssistant")?.addEventListener("click", () => {
    void runProfileAssistant({
      mode: "profile",
      instruction: els.profilePane.querySelector("#profileAssistantInstruction")?.value || "",
      includeSamples: els.profilePane.querySelector("#profileAssistantSamples")?.checked !== false,
    });
  });
}

function renderProfileHistoryPane() {
  const rows = [...(state.profileHistory || [])].reverse();
  els.profilePane.innerHTML = `
    <p class="profile-hint">${uiTextIn(null, "moi-lan-ap-dung-tao-mot-moc-de-quay-lai")}</p>
    <div class="profile-list">
      ${rows.length ? rows.map((entry, reverseIndex) => {
        const originalIndex = state.profileHistory.indexOf(entry);
        const profile = normalizeTranslationProfile(entry.profile);
        return `<div class="profile-history-row">
          <div><b>${escapeHtml(entry.reason || uiTextIn(null, "thay-doi-ho-so"))}</b>
            <small>${escapeHtml(entry.at ? new Date(entry.at).toLocaleString(getActiveUiLocale() === "en" ? "en-US" : "vi-VN") : uiTextIn(null, "khong-ro-thoi-gian"))} · ${uiTemplate("0-nhan-vat-1-quy-tac", undefined, profile.characters.length, profile.addressRules.length)}</small>
          </div>
          <button type="button" data-restore-profile="${originalIndex}">${uiTextIn(null, "nap-vao-ban-nhap")}</button>
        </div>`;
      }).join("") : `<p class="muted">${uiTextIn(null, "chua-co-lich-su-ap-dung")}</p>`}
    </div>`;
  els.profilePane.querySelectorAll("[data-restore-profile]").forEach((button) => {
    button.addEventListener("click", () => {
      const entry = state.profileHistory[Number(button.dataset.restoreProfile)];
      if (!entry) return;
      profileDraft = normalizeTranslationProfile(entry.profile);
      profileActiveTab = "style";
      renderProfileModal();
      setProfileStatus(uiTextIn(null, "da-nap-phien-ban-cu-vao-ban-nhap-kiem-tra-roi-ba-2"), false);
    });
  });
}

function renderProfilePane() {
  if (!profileDraft) return;
  els.profileTabs?.querySelectorAll("[data-profile-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.profileTab === profileActiveTab);
  });
  if (profileActiveTab === "characters") return renderProfileCharactersPane();
  if (profileActiveTab === "address") return renderProfileAddressPane();
  if (profileActiveTab === "chapter") return renderProfileChapterPane();
  if (profileActiveTab === "assistant") return renderProfileAssistantPane();
  if (profileActiveTab === "history") return renderProfileHistoryPane();
  return renderProfileStylePane();
}

function renderProfileModal() {
  renderProfilePane();
}

function openProfileModal(tab = null) {
  if (!profileDraft) profileDraft = normalizeTranslationProfile(state.translationProfile);
  if (tab) profileActiveTab = tab;
  profileAssistantSummary = "";
  profileAssistantInstructionDraft = "";
  profileAssistantSamplesDraft = true;
  setProfileStatus(uiTextIn(null, "dang-chinh-ban-nhap-ho-so-2"));
  els.profileModal?.classList.remove("hidden");
  renderProfileModal();
}

function closeProfileModal({ force = false } = {}) {
  if (!els.profileModal || els.profileModal.classList.contains("hidden")) return;
  if (!force && profileDraftDirty() && !confirm(uiTextIn(null, "dong-ma-khong-ap-dung-cac-thay-doi-ho-so-dang-su-2"))) return;
  els.profileModal.classList.add("hidden");
  profileDraft = null;
  profileAssistantSummary = "";
  setProfileStatus("");
}

async function runProfileAssistant({ mode = "profile", instruction = "", includeSamples = true } = {}) {
  if (profileAssistantBusy) return;
  const key = (els.geminiKey.value || "").trim();
  if (!key) {
    setProfileStatus(uiTextIn(null, "chua-co-gemini-api-key-nhap-trong-menu-truoc-khi-2"), true);
    return;
  }
  const chapter = activeChapter(state);
  profileAssistantBusy = true;
  if (profileActiveTab === "assistant") renderProfilePane();
  setProfileStatus(uiTextIn(null, "gemini-dang-soan-ban-nhap-ho-so-2"));
  const before = normalizeTranslationProfile(profileDraft || state.translationProfile);
  try {
    const result = await geminiProfileAssistant({
      apiKey: key,
      model: els.geminiModel.value,
      profile: before,
      instruction,
      chapterId: mode === "chapter" && chapter ? chapter.id : "",
      chapterLabel: mode === "chapter" && chapter ? chapterLabel(chapter) : "",
      samples: includeSamples ? collectProfileSamples() : [],
      mode,
    });
    if (result.usage) addGeminiUsage(result.usage);
    profileDraft = preserveManualChapterNotes(before, mergeProfileDraft(before, result.proposal, {
      chapterId: mode === "chapter" && chapter ? chapter.id : "",
    }));
    profileAssistantSummary = profileDiffSummary(before, profileDraft);
    profileActiveTab = mode === "chapter" ? "chapter" : "assistant";
    renderProfileModal();
    setProfileStatus(uiTemplate("0-kiem-tra-cac-tab-roi-bam-ap-dung-thay-doi", undefined, profileAssistantSummary), false);
  } catch (err) {
    console.error(err);
    setProfileStatus(uiTemplate("khong-soan-duoc-ho-so-0", undefined, err.message), true);
  } finally {
    profileAssistantBusy = false;
    if (profileDraft) renderProfilePane();
  }
}

function applyProfileDraft() {
  if (!profileDraft) return;
  const next = normalizeTranslationProfile(profileDraft);
  const errors = profileValidationErrors(next);
  if (errors.length) {
    setProfileStatus(uiTemplate("chua-the-ap-dung-n-0", undefined, errors.join("\n")), true);
    profileActiveTab = errors.some((error) => error.includes(uiTextIn(null, "quy-tac-2"))) ? "address" : profileActiveTab;
    renderProfileModal();
    return;
  }
  const previous = normalizeTranslationProfile(state.translationProfile);
  if (JSON.stringify(previous) === JSON.stringify(next)) {
    setProfileStatus(uiTextIn(null, "ho-so-khong-co-thay-doi-2"));
    return;
  }
  const plan = profileChangeImpact(previous, next, {
    chapters: state.chapters || [],
    oldGlossary: state.glossary,
    newGlossary: state.glossary,
  });
  if (plan.affected.length || plan.manualPreserved) {
    const message = uiTemplate("ap-dung-thay-doi-ho-so-n-n", undefined) +
      uiTemplate("0-bong-bong-se-duoc-danh-dau-can-dich-lai-khong-", undefined, plan.affected.length) +
      uiTemplate("0-ban-dich-da-sua-tay-se-duoc-giu-nguyen", undefined, plan.manualPreserved);
    if (!confirm(message)) return;
  }
  const history = Array.isArray(state.profileHistory) ? state.profileHistory.slice(-9) : [];
  history.push({
    id: uid("rev"),
    at: new Date().toISOString(),
    reason: profileDiffSummary(previous, next),
    profile: structuredClone(previous),
  });
  state.profileHistory = history;
  state.translationProfile = next;
  markProfileStale(plan);
  revalidateProject();
  profileDraft = null;
  els.profileModal?.classList.add("hidden");
  schedulePersist();
  commitHistory();
  renderAll();
  refreshIcons();
  setStatus(
    uiTemplate("da-ap-dung-ho-so-dich-0-1-2", undefined, plan.affected.length ? " · " + uiTemplate("0-bong-bong-can-dich-lai", undefined, plan.affected.length) : "", plan.manualPreserved ? " · " + uiTemplate("giu-0-ban-sua-tay", undefined, plan.manualPreserved) : ""),
    false,
    true,
  );
}

function wireProfileModal() {
  if (!els.profileModal) return;
  els.profileTabs?.addEventListener("click", (e) => {
    const button = e.target.closest("[data-profile-tab]");
    if (!button) return;
    profileActiveTab = button.dataset.profileTab;
    setProfileStatus(uiTextIn(null, "dang-chinh-ban-nhap-ho-so-2"));
    renderProfilePane();
  });
  els.profileClose?.addEventListener("click", () => closeProfileModal());
  els.profileCancel?.addEventListener("click", () => closeProfileModal());
  els.profileApply?.addEventListener("click", applyProfileDraft);
  els.profileModal.addEventListener("click", (e) => {
    if (e.target === els.profileModal) closeProfileModal();
  });
}

/* ---------------- Bảng thuật ngữ & TM ---------------- */
function renderGlossary() {
  const rows = els.glossaryRows;
  if (!rows) return;
  if (!state.glossary) state.glossary = [];
  rows.innerHTML = "";
  state.glossary.forEach((g, i) => {
    const baseline = structuredClone(state.glossary || []);
    let impactApplied = false;
    const markImpact = () => {
      if (impactApplied) return;
      impactApplied = true;
      applyGlossaryImpact(baseline);
    };
    const row = document.createElement("div");
    row.className = "glossary-row";
    const src = document.createElement("input");
    src.value = g.src || "";
    src.placeholder = uiTextIn(null, "nguon-goc-2");
    const dst = document.createElement("input");
    dst.value = g.dst || "";
    dst.placeholder = uiTextIn(null, "ban-dich-3");
    const note = document.createElement("input");
    note.value = g.note || "";
    note.placeholder = uiTextIn(null, "ghi-chu-2");
    const mode = document.createElement("select");
    mode.title = uiTextIn(null, "uu-tien-ai-duoc-bien-doi-theo-ngu-canh-khoa-cung-2");
    for (const [value, label] of Object.entries(ENFORCEMENT_MODES)) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      option.selected = g.enforcement === "locked" ? value === "locked" : value === "soft";
      mode.appendChild(option);
    }
    const del = document.createElement("button");
    del.className = "danger";
    del.textContent = uiTextIn(null, "k-6");
    del.title = uiTextIn(null, "xoa-dong-2");
    src.addEventListener("input", () => {
      g.src = src.value;
      markImpact();
      persistSoon();
    });
    dst.addEventListener("input", () => {
      g.dst = dst.value;
      markImpact();
      persistSoon();
    });
    note.addEventListener("input", () => {
      g.note = note.value;
      persistSoon();
    });
    mode.addEventListener("change", () => {
      g.enforcement = mode.value;
      markImpact();
      persistSoon();
    });
    del.addEventListener("click", () => {
      const before = structuredClone(state.glossary || []);
      state.glossary.splice(i, 1);
      applyGlossaryImpact(before);
      renderGlossary();
      schedulePersist();
    });
    row.append(src, dst, note, mode, del);
    rows.appendChild(row);
  });
}
function renderTM() {
  if (!els.tmList) return;
  const q = normSeg(els.tmSearch ? els.tmSearch.value : "");
  const all = state.tm || [];
  const list = q ? all.filter((e) => normSeg(e.src).includes(q) || normSeg(e.dst).includes(q)) : all.slice();
  const MAX = 300;
  const shown = list.slice().reverse().slice(0, MAX);
  els.tmList.innerHTML = "";
  if (els.tmCount) els.tmCount.textContent = uiTemplate("0-cap", undefined, list.length);
  if (!shown.length) {
    els.tmList.innerHTML = uiTextIn(null, "chua-co-cau-nao-trong-tm");
    return;
  }
  shown.forEach((entry) => {
    const idx = all.indexOf(entry);
    const row = document.createElement("div");
    row.className = "tm-row";
    const src = document.createElement("input");
    src.value = entry.src || "";
    const dst = document.createElement("input");
    dst.value = entry.dst || "";
    const del = document.createElement("button");
    del.className = "danger";
    del.textContent = uiTextIn(null, "k-6");
    del.title = uiTextIn(null, "xoa-cap-nay-2");
    src.addEventListener("input", () => {
      entry.src = src.value;
      persistSoon();
    });
    dst.addEventListener("input", () => {
      entry.dst = dst.value;
      persistSoon();
    });
    del.addEventListener("click", () => {
      state.tm.splice(idx, 1);
      renderTM();
      schedulePersist();
    });
    row.append(src, dst, del);
    els.tmList.appendChild(row);
  });
  if (list.length > MAX) {
    const more = document.createElement("p");
    more.className = "muted";
    more.style.padding = "4px 6px";
    more.textContent = uiTemplate("va-0-cap-nua-dung-o-tim-de-loc", undefined, list.length - MAX);
    els.tmList.appendChild(more);
  }
}
function setGlossaryTab(tab) {
  const g = tab === "glossary";
  els.tabBtnGlossary.classList.toggle("active", g);
  els.tabBtnTm.classList.toggle("active", !g);
  els.tabGlossary.classList.toggle("hidden", !g);
  els.tabTm.classList.toggle("hidden", g);
  if (!g) renderTM();
}
function openGlossary() {
  renderGlossary();
  if (els.tmEnabled) els.tmEnabled.checked = state.settings.useTM !== false;
  els.glossaryStatus.textContent = "";
  els.glossaryModal.classList.remove("hidden");
  setGlossaryTab("glossary");
}
function closeGlossary() {
  els.glossaryModal.classList.add("hidden");
}
function importGlossaryText(text) {
  if (!state.glossary) state.glossary = [];
  const before = structuredClone(state.glossary);
  let n = 0;
  for (const line of String(text).split(/\r?\n/)) {
    const parts = line.split(/->|\t/);
    if (parts.length < 2) continue;
    const src = parts[0].trim();
    const dst = parts[1].trim();
    const note = (parts[2] || "").trim();
    if (!src || !dst) continue;
    state.glossary.push({ src, dst, note, enforcement: "soft" });
    n++;
  }
  applyGlossaryImpact(before);
  renderGlossary();
  schedulePersist();
  return n;
}

function persistJinaKey() {
  const key = (els.urlJinaKey.value || "").trim();
  if (!key) return;
  try {
    localStorage.setItem("mt-jina-key", key);
  } catch {
    /* ignore */
  }
}

// Chỉ trích danh sách ảnh (không tải). Dùng chung cho cả "Lấy URL ảnh" và "Tải ảnh".
async function collectImageEntries(entries) {
  const images = [];
  const failed = [];
  for (const url of entries) {
    if (looksLikeImageUrl(url) || !els.urlJina.checked) {
      images.push({ url, fromChapter: false });
      continue;
    }
    els.urlStatus.textContent = uiTemplate("dang-doc-trang-jina-n-0", undefined, url);
    try {
      const found = await scrapeChapter(url);
      if (!found.length) failed.push(uiTemplate("0-khong-tim-thay-anh-truyen", undefined, url));
      found.forEach((iu) => images.push({ url: iu, fromChapter: true }));
    } catch (err) {
      failed.push(`${url} — ${err.message}`);
    }
    await nextFrame();
  }
  return { images, failed };
}

async function extractImageUrls() {
  await bootReady;
  const entries = extractUrls(els.urlInput.value).sort(cmpUrl);
  if (!entries.length) {
    els.urlStatus.textContent = uiTextIn(null, "khong-tim-thay-url-hop-le-2");
    els.urlStatus.classList.add("error");
    return;
  }
  persistJinaKey();
  els.urlFetch.disabled = true;
  els.urlExtract.disabled = true;
  els.urlStatus.classList.remove("error");
  setBusy(true);
  try {
    const { images, failed } = await collectImageEntries(entries);
    const urls = [...new Set(images.map((i) => i.url))].sort(cmpUrl);
    els.urlInput.value = urls.join("\n");
    els.urlStatus.textContent =
      uiTemplate("da-lay-0-url-anh-bam-tai-anh-de-tai-ve", undefined, urls.length) + (failed.length ? uiTemplate("nloi-0", undefined, failed.join("; ")) : "");
    setStatus(uiTemplate("da-lay-0-url-anh", undefined, urls.length), false, true);
  } finally {
    els.urlFetch.disabled = false;
    els.urlExtract.disabled = false;
    setBusy(false);
  }
}

async function addFromUrls() {
  await bootReady;
  const entries = extractUrls(els.urlInput.value).sort(cmpUrl);
  if (!entries.length) {
    els.urlStatus.textContent = uiTextIn(null, "khong-tim-thay-url-hop-le-2");
    els.urlStatus.classList.add("error");
    return;
  }
  const chapterBefore = state.activeChapterId;
  ensureManualChapter(state);
  if (state.activeChapterId !== chapterBefore) {
    renderChaptersUI();
    renderActive();
    renderPages();
  }
  persistJinaKey();

  els.urlFetch.disabled = true;
  els.urlExtract.disabled = true;
  els.urlStatus.classList.remove("error");
  setBusy(true);
  // 1) Gom danh sách ảnh cần tải (nếu là URL trang thì đọc bằng Jina)
  const { images, failed } = await collectImageEntries(entries);

  // 2) Tải từng ảnh (song song có giới hạn, vẫn giữ đúng thứ tự)
  const slots = new Array(images.length).fill(null);
  let cursor = 0;
  let done = 0;
  const CONCURRENCY = 3;
  const worker = async () => {
    for (;;) {
      const i = cursor++;
      if (i >= images.length) return;
      const item = images[i];
      try {
        const blob = await fetchImageBlob(item.url, els.urlProxy.checked);
        const page = await createPageFromBlob(blob, nameFromUrl(item.url), item.url);
        if (!(item.fromChapter && Math.max(page.width, page.height) < 260)) slots[i] = page;
      } catch (err) {
        failed.push(`${item.url} — ${err.message}`);
      }
      done++;
      els.urlStatus.textContent = uiTemplate("dang-tai-anh-0-1", undefined, done, images.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, images.length || 1) }, worker));

  let firstId = null;
  let ok = 0;
  for (const page of slots) {
    if (!page) continue;
    state.pages.push(page);
    if (!firstId) firstId = page.id;
    ok++;
  }

  if (firstId && (!state.activeId || !state.pages.some((p) => p.id === state.activeId))) {
    state.activeId = firstId;
  }
  const chap = entries.find((u) => !looksLikeImageUrl(u));
  maybeNameProject(chap ? baseName(nameFromUrl(chap)) : "");
  setBusy(false);
  els.urlFetch.disabled = false;
  els.urlExtract.disabled = false;
  await renderActive();
  renderPages();
  schedulePersist();
  if (!failed.length) {
    setStatus(uiTemplate("da-them-0-trang-2", undefined, ok), false, true);
    closeUrlModal();
  } else {
    els.urlStatus.textContent = uiTemplate("xong-0-trang-loi-n", undefined, ok) + failed.join("\n");
    els.urlStatus.classList.add("error");
    setStatus(uiTemplate("da-them-0-trang-mot-so-loi", undefined, ok));
  }
  nudgeStart();
}

async function copyText(text) {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

async function copyPageUrl(id) {
  const page = state.pages.find((p) => p.id === id);
  if (!page?.sourceUrl) return;
  const ok = await copyText(page.sourceUrl);
  setStatus(ok ? uiTextIn(null, "da-sao-chep-url-2") : uiTextIn(null, "khong-sao-chep-duoc-thieu-quyen-2"), false, ok);
}

function removePage(id) {
  if (projectOpen.active || !state.pages.some((p) => p.id === id && !p.pending)) return;
  const page = state.pages.find((p) => p.id === id);
  if (page && page.regions.some((r) => r.text)) {
    if (!confirm(uiTextIn(null, "trang-nay-co-ban-dich-chua-xuat-xoa-2"))) return;
  }
  state.pages = state.pages.filter((p) => p.id !== id);
  dropPageImage(id);
  dropCleanImage(id);
  if (state.activeId === id) state.activeId = state.pages[0]?.id || null;
  if (selectedId && !activePage()?.regions.some((r) => r.id === selectedId)) selectedId = null;
  renderActive();
  renderPages();
  schedulePersist();
}

/* ---------------- Projects ---------------- */

async function saveProject() {
  const project = state;
  const epoch = saveIndicator.epoch();
  setStatus(uiTextIn(null, "dang-luu-2"), true);
  try {
    const saved = await persistProject(project, { explicit: true });
    if (epoch === saveIndicator.epoch()) setStatus(saved
      ? uiTextIn(null, "da-luu-vao-trinh-duyet-2")
      : uiTextIn(null, "con-thay-doi-cho-luu-2"), false, saved);
  } catch (e) {
    if (epoch === saveIndicator.epoch()) setStatus(uiTemplate("loi-luu-0", undefined, e.message));
  }
}

async function newProject() {
  const outgoing = state;
  const epoch = saveIndicator.epoch();
  settlePendingTm(outgoing);
  if (hasAuthoredWorkspaceContent(outgoing) || saveIndicator.view().unsaved) {
    try {
      await persistProject(outgoing);
      if (epoch !== saveIndicator.epoch() || (saveIndicator.view().unsaved &&
          !(outgoing === refusedRestoreDraft && !hasAuthoredWorkspaceContent(outgoing)))) {
        setStatus(uiTextIn(null, "project-dang-mo-con-thay-doi-cho-luu-hay-luu-lai-3"));
        return;
      }
    } catch (err) {
      if (err?.name === "QuotaExceededError") {
        setStatus(uiTextIn(null, "khong-du-cho-luu-project-hien-tai-hay-xuat-hoac--2"));
        return;
      }
      setStatus(uiTemplate("khong-luu-duoc-project-hien-tai-0", undefined, err.message));
      return;
    }
  }
  const hasMemory = (state.glossary || []).length || (state.tm || []).length || (state.styles || []).length;
  const keepMemory = hasMemory
    ? confirm(
        uiTextIn(null, "giu-lai-bang-thuat-ngu-bo-nho-dich-tm-kieu-chu-n-2"),
      )
    : false;
  const carryGlossary = keepMemory ? structuredClone(state.glossary || []) : [];
  const carryTm = keepMemory ? structuredClone(state.tm || []) : [];
  const carryStyles = keepMemory ? structuredClone(state.styles || []) : [];
  const carryPalette = keepMemory ? structuredClone(state.palette || []) : [];
  const next = makeProject({ name: "", source: { kind: "local" } });
  next.glossary = carryGlossary;
  next.tm = carryTm;
  next.styles = carryStyles;
  next.palette = carryPalette;
  await activateProject(next, uiTextIn(null, "da-tao-project-moi-them-anh-de-bat-dau-2"));
  schedulePersist();
}

async function exportCurrentPageProject() {
  if (pageActionsBlocked() || drag || currentStroke || drawStart) {
    setStatus(uiTextIn(null, "hay-ket-thuc-thao-tac-dang-thuc-hien-truoc-khi-x-2"));
    return;
  }
  const project = state;
  const epoch = saveIndicator.epoch();
  const generation = saveIndicator.generation();
  setBusy(true);
  try {
    const { snapshot, isCurrent } = captureSinglePage(project);
    const page = snapshot.chapters[0].pages[0];
    setStatus(uiTextIn(null, "dang-dong-goi-project-trang-hien-tai-2"), true);
    await verifySinglePageRasters(snapshot);
    const blob = await exportWorkspaceProject(snapshot);
    if (epoch !== saveIndicator.epoch() || generation !== saveIndicator.generation() || !isCurrent(state) || drag || currentStroke || drawStart) {
      setStatus(uiTextIn(null, "trang-da-thay-doi-trong-khi-xuat-hay-thu-lai-2"));
      return;
    }
    download(blob, `${baseName(page.name || "page")}.mtproj`);
    const incomplete = page.cleanupReviewRecoveryOmitted || page.cleanupReviewHistoryLost ||
      page.cleanManualStrokes?.length;
    setStatus(incomplete
      ? uiTextIn(null, "da-xuat-project-trang-lich-su-net-cu-co-the-khon-2")
      : uiTextIn(null, "da-xuat-project-trang-hien-tai-2"), false, !incomplete);
  } catch (e) {
    setStatus(uiTemplate("khong-xuat-duoc-project-trang-0", undefined, e.message));
  } finally {
    setBusy(false);
  }
}
async function exportProjectFile() {
  if (!state.chapters?.length) return;
  if (busy || projectOpen.active) {
    setStatus(uiTextIn(null, "dang-co-tac-vu-xu-ly-khac-chua-dong-goi-project-2"));
    return;
  }
  setBusy(true);
  setStatus(uiTextIn(null, "dang-dong-goi-project-2"), true);
  try {
    const blob = await exportWorkspaceProject(state);
    download(blob, `${baseName(state.name || "project")}.mtproj`);
    setStatus(uiTextIn(null, "da-xuat-project-2"), false, true);
    // Export does not write the browser library or acknowledge its saves.
  } catch (e) {
    setStatus(uiTemplate("loi-0", undefined, e.message));
  } finally {
    setBusy(false);
  }
}

async function loadProjectFile(file) {
  await bootReady;
  if (busy || drag || currentStroke || drawStart || !projectOpen.begin()) return;
  const wasInert = document.body.inert;
  document.body.inert = true;
  setBusy(true);
  setStatus(uiTextIn(null, "dang-mo-project-2"), true);
  let committed = false;
  try {
    const next = await prepareSavedProject(file, async (archive) => {
      const candidate = await importWorkspaceProject(archive, undefined, {
        forLocalStorage: true,
        onProgress: (page, total) => setStatus(uiTemplate("dang-kiem-tra-anh-0-1", undefined, page, total), true),
      });
      if (!candidate.settings.style) candidate.settings.style = defaultStyle(24);
      if (!candidate.styles) candidate.styles = [];
      if (!candidate.palette) candidate.palette = [];
      if (typeof revalidateProject === "function") revalidateProject(candidate, { manualOnly: true });
      return candidate;
    }, persistProject, async () => {
      projectOpen.seal();
      settlePendingTm(state);
      // The previous workspace remains recoverable until replacement commits.
      try {
        await persistProject(state);
      } catch (err) {
        if (err?.name === "QuotaExceededError") {
          throw new Error(uiTextIn(null, "khong-du-cho-luu-project-hien-tai-hay-xuat-proje-2"), { cause: err });
        }
        throw err;
      }
    });
    committed = true;

    // Publish the saved project and its new undo history together,
    // before allowing UI work or any delayed save to observe it.
    persistSoon.cancel();
    persistOnly.cancel();
    const previous = state;
    projectOpen.publish();
    state = next;
    saveIndicator.activate(state);
    enforceTranslationFontPolicy();
    els.pagesList.replaceChildren();
    els.regionList.replaceChildren();
    els.fields.replaceChildren();
    els.overlay.replaceChildren();
    els.resultRegions.replaceChildren();
    els.pageImg.removeAttribute("src");
    els.pageInfo.textContent = "";
    selectedId = null;
    projectDirty = false;
    resetHistory();
    const oldPages = typeof projectRealPages === "function" ? projectRealPages(previous) : (previous.pages || []);
    for (const p of oldPages) {
      dropPageImage(p.id);
      dropCleanImage(p.id);
    }
    els.projectName.value = state.name || "";
    if (typeof renderChaptersUI === "function") renderChaptersUI();
    renderGlobalFields();
    applyCompareUI();
    applyToolsPos();
    if (resultRaf !== null) cancelAnimationFrame(resultRaf);
    resultRaf = null;
    clearResultRaster();
    await renderPages();
    await renderActive({ throwOnError: true });
    if (typeof setLastProjectId === "function") setLastProjectId(state.id).catch(() => {});
    const openedCount = typeof projectRealPages === "function" ? projectRealPages(state).length : state.pages.length;
    const importWarnings = [...new Set([
      ...(state.importWarnings || []),
      ...(typeof cleanupRecoveryWarningMessages === "function"
        ? cleanupRecoveryWarningMessages(state) : []),
    ])];
    if (importWarnings.length) {
      setStatus(uiTemplate("da-mo-0-trang-canh-bao-1-hay-giu-ban-sao-luu-goc", undefined, openedCount, importWarnings.join(" ")));
    } else {
      setStatus(uiTemplate("da-mo-0-trang", undefined, openedCount), false, true);
    }
    if (typeof retryDeferredRecovery === "function" && state.deferredRecovery?.length) {
      void retryDeferredRecovery(state);
    }
  } catch (e) {
    console.error(e);
    const detail = e?.message || uiTextIn(null, "khong-the-doc-hoac-luu-project-2");
    setStatus(committed
      ? uiTemplate("da-luu-project-moi-nhung-chua-hien-thi-duoc-0", undefined, detail)
      : uiTemplate("loi-mo-project-0-2", undefined, detail));
  } finally {
    const pending = projectOpen.finish();
    document.body.inert = wasInert;
    setBusy(false);
    if (pending.includes("save")) void schedulePersist();
    else {
      if (pending.includes("metadata")) persistOnly();
      if (pending.includes("history")) commitSoon();
    }
  }
}

/* ---------------- UI wiring ---------------- */

function closeDrawers() {
  document.getElementById("pages")?.classList.remove("open");
  document.getElementById("inspector")?.classList.remove("open");
  els.backdrop?.classList.add("hidden");
}
// Bảng màu dùng chung project
let paletteTarget = null;
let paletteAnchor = null;
function applyColorTo(targetId, color) {
  const input = document.getElementById(targetId);
  if (!input) return;
  input.value = color;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
function openPalette(targetId, btn) {
  if (!els.palettePop) return;
  paletteTarget = targetId;
  paletteAnchor = btn;
  const colors = [...new Set((state.palette || []).map((c) => normalizeHexColor(c, null)).filter(Boolean))];
  els.palettePop.innerHTML = uiTextIn(null, "k-7");
  const entries = document.createDocumentFragment();
  if (!colors.length) {
    const empty = document.createElement("span");
    empty.className = "p-empty";
    empty.textContent = uiTextIn(null, "chua-co-mau-bam-2");
    entries.appendChild(empty);
  }
  for (const color of colors) {
    const entry = document.createElement("span");
    entry.className = "p-wrap";
    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.className = "p-swatch";
    swatch.dataset.color = color;
    swatch.style.setProperty("--sw", color);
    swatch.title = uiTemplate("ap-mau-0", undefined, color);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "p-del";
    remove.dataset.del = color;
    remove.title = uiTextIn(null, "xoa-mau-khoi-palette-2");
    remove.textContent = uiTextIn(null, "k-6");
    entry.append(swatch, remove);
    entries.appendChild(entry);
  }
  els.palettePop.prepend(entries);
  els.palettePop.classList.remove("hidden");
  const r = btn.getBoundingClientRect();
  const w = els.palettePop.offsetWidth, h = els.palettePop.offsetHeight;
  const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
  els.palettePop.style.left = left + "px";
  els.palettePop.style.top = top + "px";
}
function closePalette() {
  els.palettePop?.classList.add("hidden");
  paletteTarget = null;
  paletteAnchor = null;
}

function toggleDrawer(which) {
  const el = document.getElementById(which);
  if (!el) return;
  const willOpen = !el.classList.contains("open");
  closeDrawers();
  if (willOpen) {
    el.classList.add("open");
    els.backdrop?.classList.remove("hidden");
  }
}

function wire() {
  if (els.appVersion) els.appVersion.textContent = `v${APP_VERSION}`;
  if (els.menuVersion) {
    const buildLabel = typeof BUILD_COMMIT === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(BUILD_COMMIT)
      ? ` · ${BUILD_COMMIT.slice(0, 12)}` : "";
    els.menuVersion.textContent = `Manga Translator v${APP_VERSION}${buildLabel}`;
  }
  refreshHistoryLabels();
  buildZoomSelect();
  $("btnAddImages").addEventListener("click", () => els.fileInput.click());
  $("btnAddUrl").addEventListener("click", openUrlModal);
  els.urlCancel.addEventListener("click", closeUrlModal);
  els.urlFetch.addEventListener("click", addFromUrls);
  els.urlExtract.addEventListener("click", extractImageUrls);

  wireProfileModal();
  els.btnProfile?.addEventListener("click", () => openProfileModal());
  els.btnGlossary.addEventListener("click", openGlossary);
  els.btnAuto.addEventListener("click", runAuto);
  els.btnAutoAll.addEventListener("click", queueAutoAll);
  els.queueStop.addEventListener("click", cancelQueue);
  els.btnHelp.addEventListener("click", openHelp);
  els.helpClose.addEventListener("click", closeHelp);
  els.glossaryClose.addEventListener("click", closeGlossary);
  els.glossaryAdd.addEventListener("click", () => {
    if (!state.glossary) state.glossary = [];
    state.glossary.push({ src: "", dst: "", note: "", enforcement: "soft" });
    renderGlossary();
    const last = els.glossaryRows.lastElementChild?.querySelector("input");
    last?.focus();
    schedulePersist();
  });
  els.glossaryImport.addEventListener("click", () => {
    const n = importGlossaryText(els.glossaryPaste.value);
    els.glossaryStatus.textContent = uiTemplate("da-nhap-0-dong", undefined, n);
    els.glossaryPaste.value = "";
  });
  els.tabBtnGlossary.addEventListener("click", () => setGlossaryTab("glossary"));
  els.tabBtnTm.addEventListener("click", () => setGlossaryTab("tm"));
  els.tmSearch.addEventListener("input", () => renderTM());
  els.tmEnabled.addEventListener("change", () => {
    state.settings.useTM = els.tmEnabled.checked;
    persistSoon();
  });
  els.tmClear.addEventListener("click", () => {
    if (!(state.tm || []).length) return;
    if (!confirm(uiTextIn(null, "xoa-toan-bo-bo-nho-dich-tm-2"))) return;
    state.tm = [];
    renderTM();
    schedulePersist();
    setStatus(uiTextIn(null, "da-xoa-tm-2"), false, true);
  });
  els.urlModal.addEventListener("click", (e) => {
    if (e.target === els.urlModal) closeUrlModal();
  });
  if (els.btnKey) els.btnKey.addEventListener("click", openKeyModal);
  if (els.keySave) els.keySave.addEventListener("click", saveKeyModal);
  if (els.keyCancel) els.keyCancel.addEventListener("click", closeKeyModal);
  if (els.keyModal) els.keyModal.addEventListener("click", (e) => { if (e.target === els.keyModal) closeKeyModal(); });
  if (els.keyInput) els.keyInput.addEventListener("keydown", (e) => { if (e.key === "Enter") saveKeyModal(); });
  if (els.btnTogglePages) els.btnTogglePages.addEventListener("click", () => toggleDrawer("pages"));
  if (els.btnToggleInspector) els.btnToggleInspector.addEventListener("click", () => toggleDrawer("inspector"));
  if (els.backdrop) els.backdrop.addEventListener("click", closeDrawers);
  if (els.toolsPos) els.toolsPos.addEventListener("change", () => {
    state.settings.toolsPos = els.toolsPos.value;
    applyToolsPos();
    persistSoon();
  });
  if (els.btnToolsCollapse) els.btnToolsCollapse.addEventListener("click", () => {
    const panel = document.querySelector(".cb-panel");
    if (panel) panel.classList.toggle("collapsed");
  });
  if (els.fields) {
    els.fields.addEventListener("click", (e) => {
      const pb = e.target.closest(".palette-btn");
      if (pb) {
        e.preventDefault();
        openPalette(pb.dataset.target, pb);
        return;
      }
      const sw = e.target.closest(".swatch");
      if (!sw) return;
      applyColorTo(sw.dataset.target, sw.dataset.color);
    });
  }
  if (els.palettePop) {
    els.palettePop.addEventListener("click", (e) => {
      const del = e.target.closest(".p-del");
      if (del) {
        e.preventDefault();
        state.palette = (state.palette || []).filter((c) => normalizeHexColor(c, null) !== del.dataset.del);
        schedulePersist();
        if (paletteAnchor) openPalette(paletteTarget, paletteAnchor);
        return;
      }
      const sw = e.target.closest(".p-swatch");
      if (!sw) return;
      applyColorTo(paletteTarget, sw.dataset.color);
      closePalette();
    });
    els.palettePop.addEventListener("change", (e) => {
      const inp = e.target.closest(".p-add-input");
      if (!inp) return;
      const color = normalizeHexColor(inp.value);
      if (!state.palette) state.palette = [];
      if (!state.palette.some((c) => normalizeHexColor(c, null) === color)) state.palette.push(color);
      schedulePersist();
      applyColorTo(paletteTarget, color);
      if (paletteAnchor) openPalette(paletteTarget, paletteAnchor);
    });
  }
  document.addEventListener("click", (e) => {
    if (!els.palettePop || els.palettePop.classList.contains("hidden")) return;
    if (e.target.closest("#palettePop") || e.target.closest(".palette-btn")) return;
    closePalette();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!els.urlModal.classList.contains("hidden")) closeUrlModal();
    if (els.keyModal && !els.keyModal.classList.contains("hidden")) closeKeyModal();
    if (els.profileModal && !els.profileModal.classList.contains("hidden")) closeProfileModal();
    if (els.cleanupReviewModal && !els.cleanupReviewModal.classList.contains("hidden")) closeCleanupReview();
    if (els.glossaryModal && !els.glossaryModal.classList.contains("hidden")) closeGlossary();
    if (els.helpModal && !els.helpModal.classList.contains("hidden")) closeHelp();
    els.topMenu.classList.add("hidden");
  });
  document.querySelectorAll("#legend .legend-item").forEach((el) => {
    el.addEventListener("click", () => {
      const f = el.dataset.filter;
      state.display.filter = state.display.filter === f ? null : f;
      updateLegendUI();
      renderPages();
      setStatus(state.display.filter ? uiTemplate("dang-loc-0", undefined, LEGEND_NAME[f] ?? "") : uiTextIn(null, "bo-loc-2"));
    });
  });
  $("btnDetect").addEventListener("click", () => runDetect());
  $("btnOcr").addEventListener("click", () => runOcr());
  $("btnInpaint").addEventListener("click", () => runInpaint());
  $("btnInpaintUndo").addEventListener("click", undoInpaint);
  els.btnCleanupReview?.addEventListener("click", () => openCleanupReview());
  els.cleanupReviewClose?.addEventListener("click", () => closeCleanupReview());
  els.cleanupReviewDone?.addEventListener("click", () => closeCleanupReview());
  els.cleanupReviewModal?.addEventListener("click", (e) => {
    if (e.target === els.cleanupReviewModal) closeCleanupReview();
  });
  els.cleanupReviewModal?.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const focusable = [...els.cleanupReviewModal.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), ' +
      'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )].filter((element) => !element.hidden && element.getClientRects().length > 0);
    if (!focusable.length) {
      e.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable.at(-1);
    const dialog = els.cleanupReviewModal.querySelector(".modal-box");
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog ||
        !els.cleanupReviewModal.contains(document.activeElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
      e.preventDefault();
      first.focus();
    }
  });
  els.cleanupReviewList?.addEventListener("click", (e) => {
    const button = e.target.closest("button[data-cleanup-action]");
    if (!button) return;
    const card = button.closest("[data-region-id]");
    const page = cleanupReviewPage;
    const region = page?.regions.find((item) => item.id === card?.dataset.regionId);
    if (!region) return;
    if (button.dataset.cleanupAction === "accept") acceptCleanupReview(region);
    else if (button.dataset.cleanupAction === "keep") void keepCleanupReviewOriginal(region);
    else if (button.dataset.cleanupAction === "retry") void retryCleanupReview(region);
  });
  $("btnBrush").addEventListener("click", () => setBrushMode(!brushMode));
  els.brushDone.addEventListener("click", () => setBrushMode(false));
  els.brushApply.addEventListener("click", applyBrush);
  $("brushApplyFlat").addEventListener("click", applyFlatBrush);
  els.brushClear.addEventListener("click", () => {
    const page = activePage();
    if (page) page.brushMask = null;
    syncPageKeepUI();
    renderBrush();
    schedulePersist();
  });
  els.brushStrokeUndo.addEventListener("click", () => {
    const page = activePage();
    const strokes = page && page.brushMask && page.brushMask.strokes;
    if (strokes && strokes.length) {
      strokes.pop();
      syncPageKeepUI();
      renderBrush();
      schedulePersist();
    }
  });
  $("btnTranslate").addEventListener("click", () => runTranslate());
  $("btnSave").addEventListener("click", saveProject);
  $("btnRetrySave").addEventListener("click", () => {
    if (!busy && !projectOpen.active) void saveProject();
  });
  $("btnNewProject").addEventListener("click", newProject);
  $("btnUndo").addEventListener("click", undo);
  $("btnRedo").addEventListener("click", redo);  $("btnOpen").addEventListener("click", () => els.projectInput.click());
  $("btnExportProject").addEventListener("click", exportProjectFile);
  $("btnExportPageProject").addEventListener("click", exportCurrentPageProject);
  $("btnExportPng").addEventListener("click", exportPng);
  $("btnExportZip").addEventListener("click", exportZip);
  $("btnExportZipAll").addEventListener("click", exportZipAll);
  els.btnLibrary.addEventListener("click", openLibrary);
  els.libraryClose.addEventListener("click", closeLibrary);
  els.libraryModal.addEventListener("click", (e) => { if (e.target === els.libraryModal) closeLibrary(); });
  els.libraryNew.addEventListener("click", () => { closeLibrary(); newProject(); });
  els.libraryOpenFile.addEventListener("click", () => els.projectInput.click());
  for (const select of [els.chapterSelect, els.chapterSelectMain]) {
    select?.addEventListener("change", () => changeChapter(select.value));
  }
  els.btnNewChapter.addEventListener("click", addChapterInteractive);
  els.btnRenameChapter.addEventListener("click", renameChapterInteractive);
  els.btnDeleteChapter.addEventListener("click", deleteChapterInteractive);
  els.btnKeepPage?.addEventListener("click", togglePageKeep);
  els.btnResetPage.addEventListener("click", resetActivePage);
  els.transferClose.addEventListener("click", closeTransferModal);
  els.transferCancel.addEventListener("click", closeTransferModal);
  els.transferModal.addEventListener("click", (e) => { if (e.target === els.transferModal) closeTransferModal(); });
  els.transferImport.addEventListener("click", startTransferImport);
  els.transferSelectAll.addEventListener("click", () => {
    if (!transferManifest || transferBusy) return;
    transferSelected = new Set(transferManifest.chapters.map((chapter) => chapter.id));
    renderTransferPicker();
  });
  els.transferSelectNone.addEventListener("click", () => {
    if (transferBusy) return;
    transferSelected = new Set();
    renderTransferPicker();
  });
  els.transferSelectMissing.addEventListener("click", () => {
    if (!transferManifest || transferBusy) return;
    transferSelected = new Set(transferManifest.chapters
      .filter((chapter) => readerChapterState(transferProject, chapter.id).key !== "complete")
      .map((chapter) => chapter.id));
    renderTransferPicker();
  });
  $("btnAddRegion").addEventListener("click", () => {
    if (keepOriginalEnabled(activePage())) {
      setStatus(uiTextIn(null, "trang-dang-duoc-giu-nguyen-bo-che-do-giu-nguyen--17"));
      return;
    }
    drawMode = !drawMode;
    $("btnAddRegion").classList.toggle("primary", drawMode);
    setStatus(drawMode ? uiTextIn(null, "keo-tren-anh-de-ve-vung-dich-moi-2") : uiTextIn(null, "san-sang-3"));
  });
  els.btnTheme.addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });

  const positionMenu = () => {
    const r = els.btnMenu.getBoundingClientRect();
    els.topMenu.style.top = `${r.bottom + 6}px`;
    els.topMenu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    els.topMenu.style.left = "auto";
  };
  const closeMenu = () => els.topMenu.classList.add("hidden");
  els.btnMenu.addEventListener("click", (e) => {
    e.stopPropagation();
    if (els.topMenu.classList.contains("hidden")) {
      positionMenu();
      els.topMenu.classList.remove("hidden");
    } else {
      closeMenu();
    }
  });
  els.topMenu.addEventListener("click", (e) => {
    if (e.target.closest("button")) closeMenu();
  });
  document.addEventListener("click", (e) => {
    if (!els.topMenu.classList.contains("hidden") && !els.topMenu.contains(e.target)) closeMenu();
  });

  els.fileInput.addEventListener("change", (e) => {
    const files = Array.from(e.target.files || []);
    els.fileInput.value = "";
    addFiles(files);
  });
  els.projectInput.addEventListener("change", (e) => {
    if (e.target.files[0]) loadProjectFile(e.target.files[0]);
    els.projectInput.value = "";
  });
  window.addEventListener("hashchange", handleTransferHash);
  window.addEventListener("hashchange", () => {
    void bootReady.then(() => handleReaderFeedbackHash());
  });

  els.threshold.addEventListener("input", () => {
    els.thresholdVal.textContent = Number(els.threshold.value).toFixed(2);
    state.settings.threshold = Number(els.threshold.value);
    persistSoon();
  });
  els.ocrLang.addEventListener("change", () => {
    if(state.settings.ocrLang!==els.ocrLang.value)clearProjectOcrEvidence(state);
    state.settings.ocrLang = els.ocrLang.value;
    persistSoon();
  });
  els.projectName.addEventListener("input", () => {
    state.name = els.projectName.value;
    persistSoon();
  });
  els.transDir.addEventListener("change", () => {
    state.settings.transDir = els.transDir.value;
    const src = els.transDir.value.split("-")[0];
    const map = { en: "eng", vi: "vie" };
    if (map[src] && els.ocrLang.value !== map[src]) {
      clearProjectOcrEvidence(state);
      els.ocrLang.value = map[src];
      state.settings.ocrLang = map[src];
    }
    enforceTranslationFontPolicy();
    void refreshLocalFontOptions();
    renderGlobalFields();
    opUI();
    persistSoon();
  });
  els.ocrModeRegion.addEventListener("change", () => {
    const mode=els.ocrModeRegion.checked?"region":"page";
    if(state.settings.ocrMode!==mode)clearProjectOcrEvidence(state);
    state.settings.ocrMode = mode;
    persistSoon();
  });
  els.autoFontToggle?.addEventListener("change", () => {
    setAutoFontSetting(els.autoFontToggle.checked);
  });
  els.webgpuToggle?.addEventListener("change", () => {
    state.settings.webgpu = els.webgpuToggle.checked;
    applyEnginePref();
    resetOrtSessions();
    persistSoon();
    setStatus(
      state.settings.webgpu
        ? uiTextIn(null, "da-bat-webgpu-model-se-chay-lai-tren-gpu-o-lan-t-2")
        : uiTextIn(null, "da-tat-webgpu-dung-cpu-wasm-2"),
      false,
      true,
    );
  });
  els.transProvider.addEventListener("change", () => {
    state.settings.transProvider = els.transProvider.value;
    updateTransProviderUI();
    if (state.settings.transProvider === "gemini") refreshGeminiModels();
    persistSoon();
  });
  els.geminiModel.addEventListener("change", () => {
    state.settings.geminiModel = els.geminiModel.value;
    applySuggestedLimits(els.geminiModel.value);
    persistSoon();
  });
  els.geminiKey.addEventListener("input", () => {
    try {
      localStorage.setItem("mt-gemini-key", els.geminiKey.value);
    } catch {
      /* ignore */
    }
    updateTransProviderUI();
  });
  els.geminiKey.addEventListener("change", () => { refreshGeminiModels(); updateTransProviderUI(); });
  const saveLimits = () => {
    state.settings.geminiLimits = {
      rpm: Number(els.limRpm.value) || 5,
      tpm: Number(els.limTpm.value) || 250000,
      rpd: Number(els.limRpd.value) || 20,
    };
    updateGeminiUsageUI();
    persistSoon();
  };
  els.limRpm.addEventListener("change", saveLimits);
  els.limTpm.addEventListener("change", saveLimits);
  els.limRpd.addEventListener("change", saveLimits);
  els.showRegionLabels.checked = showRegionLabels;
  els.showRegionLabels.addEventListener("change", () => {
    showRegionLabels = els.showRegionLabels.checked;
    try { localStorage.setItem("mt-showRegionLabels", String(showRegionLabels)); }
    catch { /* The choice still applies to this session. */ }
    renderOverlay();
  });
  els.showBoxes.addEventListener("change", () => {
    state.display.showBoxes = els.showBoxes.checked;
    if (els.cShowBoxes) els.cShowBoxes.checked = els.showBoxes.checked;
    renderOverlay();
  });
  if (els.cShowBoxes) {
    els.cShowBoxes.addEventListener("change", () => {
      state.display.showBoxes = els.cShowBoxes.checked;
      els.showBoxes.checked = els.cShowBoxes.checked;
      renderOverlay();
    });
  }

  els.compareToggle.addEventListener("change", () => {
    state.display.compare = els.compareToggle.checked;
    applyCompareUI();
    renderOverlay();
    if (state.display.compare) {
      applyScale();
      renderResult();
    }
  });
  if (els.cZoomIn) els.cZoomIn.addEventListener("click", () => $("zoomIn").click());
  if (els.cZoomOut) els.cZoomOut.addEventListener("click", () => $("zoomOut").click());
  if (els.cFit) {
    els.cFit.addEventListener("click", () => {
      state.display.fit = true;
      state.display.scale = 1;
      applyScale();
      syncZoomSelect();
      renderOverlay();
    });
  }
  setupScrollSync();

  $("zoomIn").addEventListener("click", () => {
    state.display.fit = false;
    state.display.scale = clamp(state.display.scale * 1.2, 0.05, 8);
    applyScale();
    renderOverlay();
  });
  $("zoomOut").addEventListener("click", () => {
    state.display.fit = false;
    state.display.scale = clamp(state.display.scale / 1.2, 0.05, 8);
    applyScale();
    renderOverlay();
  });
  els.zoomSelect.addEventListener("change", () => {
    const v = els.zoomSelect.value;
    if (v === "fit") state.display.fit = true;
    else {
      state.display.fit = false;
      state.display.scale = clamp(Number(v) || 1, 0.05, 8);
    }
    applyScale();
    renderOverlay();
  });
  // Ctrl/Cmd + lăn chuột để zoom
  els.stageScroll.addEventListener(
    "wheel",
    (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      state.display.fit = false;
      state.display.scale = clamp(state.display.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.05, 8);
      applyScale();
      renderOverlay();
    },
    { passive: false },
  );

  window.addEventListener("resize", debounce(() => {
    if (state.display.fit) {
      applyScale();
      renderOverlay();
    } else if (state.display.compare) scheduleResult();
  }, 120));

  // drag & drop
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth++;
    els.dropzone.classList.add("active");
  });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) els.dropzone.classList.remove("active");
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    els.dropzone.classList.remove("active");
    if (!projectOpen.active && e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  });

  window.addEventListener("beforeunload", () => {
    try {
      navigator.sendBeacon?.("");
    } catch {}
  });
}

/* ---------------- Boot ---------------- */

function setupScrollSync() {
  const a = els.stageScroll;
  const b = els.resultScroll;
  const isRtl = (el) => getComputedStyle(el).direction === "rtl";
  // Chrome RTL (mô hình âm): scrollLeft = 0 (mép phải) .. -max (mép trái)
  const readX = (el) => {
    const max = Math.max(1, el.scrollWidth - el.clientWidth);
    return isRtl(el) ? clamp((max + el.scrollLeft) / max, 0, 1) : clamp(el.scrollLeft / max, 0, 1);
  };
  // Bỏ qua sự kiện scroll do CHÍNH TA vừa bơm vào pane đích (chặn vòng lặp echo -> hết nháy).
  const suppressUntil = new WeakMap();
  const link = (src, dst) => () => {
    if (els.paneResult.classList.contains("hidden")) return;
    const now = performance.now();
    if ((suppressUntil.get(src) || 0) > now) return;
    const maxSx = Math.max(1, src.scrollWidth - src.clientWidth);
    const maxDx = Math.max(0, dst.scrollWidth - dst.clientWidth);
    const frac = readX(src);
    const tl = isRtl(dst) ? Math.round((frac - 1) * maxDx) : Math.round(frac * maxDx);
    const maxSy = Math.max(1, src.scrollHeight - src.clientHeight);
    const maxDy = Math.max(0, dst.scrollHeight - dst.clientHeight);
    const tt = Math.round((src.scrollTop / maxSy) * maxDy);
    let changed = false;
    if (Math.abs(dst.scrollLeft - tl) > 1) { dst.scrollLeft = tl; changed = true; }
    if (Math.abs(dst.scrollTop - tt) > 1) { dst.scrollTop = tt; changed = true; }
    if (changed) suppressUntil.set(dst, now + 120);
  };
  a.addEventListener("scroll", link(a, b));
  b.addEventListener("scroll", link(b, a));
}

const VIETNAMESE_FONT_PROBE = String.fromCodePoint(...VIETNAMESE_TEXT_CODEPOINTS);

async function loadAppFonts() {
  if (!document.fonts?.load) return;
  const names = [...new Set(FONT_FAMILIES.map((f) => fontFamilyName(f.value)))];
  const jobs = [];
  for (const name of names) {
    jobs.push(document.fonts.load(`400 24px "${name}"`, VIETNAMESE_FONT_PROBE).catch(() => {}));
    jobs.push(document.fonts.load(`700 24px "${name}"`, VIETNAMESE_FONT_PROBE).catch(() => {}));
  }
  await Promise.all(jobs);
  if (document.fonts.ready) await document.fonts.ready;
}

async function boot() {
  try {
    applyTheme(document.documentElement.dataset.theme || "light");
    wire();
    initUiLocale();
    restoreGeminiCooldown();
    setInterval(updateGeminiUsageUI, 5000);
    await loadAppFonts();
    let refusedLocalIdentity = false;
    const onWorkspaceUpgradeBlocked = () => setStatus(
      uiTextIn(null, "khong-the-nang-cap-kho-project-vi-mot-tab-manga--2"));
    globalThis.addEventListener?.("workspace-upgrade-blocked", onWorkspaceUpgradeBlocked);
    let restored = null;
    try {
      restored = await restoreWorkspace().catch((e) => {
        refusedLocalIdentity = isWorkspaceIdentityConflict(e);
        console.warn(e);
        return null;
      });
    } finally {
      globalThis.removeEventListener?.("workspace-upgrade-blocked", onWorkspaceUpgradeBlocked);
    }
    if (restored) {
      await activateProject(restored, uiTemplate("da-khoi-phuc-0-trang-tu-lan-truoc", undefined, projectRealPages(restored).length));
    } else if (refusedLocalIdentity) {
      await activateProject(state, "", { rememberSelection: false });
      setStatus(uiTextIn(null, "project-da-luu-co-ma-trang-bi-trung-project-va-l-2"));
    } else {
      await activateProject(state, "");
    }
    void handleTransferHash();
    if (typeof handleReaderFeedbackHash === "function") void handleReaderFeedbackHash();
    els.webgpuToggle.checked = state.settings.webgpu !== false;
    applyEnginePref();
    applyToolsPos();
    resetHistory();
    refreshIcons();
  } finally {
    bootDone();
  }
}

boot();
