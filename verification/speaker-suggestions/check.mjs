import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SPEAKER_SUGGESTION_VERSION,
  evaluateSpeakerSuggestions,
  suggestSpeakerAssignments,
} from "../../src/speaker-suggestions.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(join(here, "fixtures.json"), "utf8"));
const ordered = evaluateSpeakerSuggestions({
  pages: fixture.pages, labels: fixture.labels, usePanelOrder: true,
});
const arrayOrder = evaluateSpeakerSuggestions({
  pages: fixture.pages, labels: fixture.labels, usePanelOrder: false,
});
assert.equal(ordered.version, SPEAKER_SUGGESTION_VERSION);
assert.ok(ordered.metrics.speaker.total > 0);
assert.ok(ordered.metrics.listener.total === ordered.metrics.speaker.total);
assert.ok(ordered.metrics.speaker.answered > 0);
assert.ok(ordered.metrics.speaker.abstained > 0, "uncertain cases abstain");
assert.ok(ordered.metrics.listener.answered > 0);
assert.ok(ordered.metrics.listener.abstained > ordered.metrics.listener.answered,
  "listener inference abstains separately from speaker attribution");
const byId = new Map(ordered.suggestions.map((item) => [item.regionId, item]));
assert.equal(byId.get("r5").abstained, true, "off-panel speech stays unknown");
assert.equal(byId.get("r5").reason, "off-panel");
assert.equal(byId.get("r6").abstained, true, "three-character panel stays unknown");
assert.equal(byId.get("r8").speakerRole, "narrator");
assert.equal(byId.get("r10").abstained, true, "group speech stays unknown");
assert.equal(byId.get("r10").reason, "group-speech");
assert.ok(byId.get("r1").abstained, "first dialogue has no speaker context");
assert.equal(ordered.metrics.speaker.correct <= ordered.metrics.speaker.answered, true);
assert.equal(ordered.metrics.listener.correct <= ordered.metrics.listener.answered, true);
assert.ok(ordered.metrics.speaker.accuracy !== null && ordered.metrics.listener.accuracy !== null);
assert.equal(ordered.metrics.listener.accuracy <= 1, true);
assert.equal(suggestSpeakerAssignments(fixture.pages, {
  usePanelOrder: false, threshold: 2,
}).filter((item) => item.speakerId || item.speakerRole === "narrator").length,
  suggestSpeakerAssignments(fixture.pages, {
    usePanelOrder: false, threshold: 2,
  }).filter((item) => item.speakerRole === "narrator").length,
  "a high threshold still leaves deterministic narration special");
const changedCases = ordered.suggestions.filter((item) => {
  const other = arrayOrder.suggestions.find((candidate) => candidate.regionId === item.regionId);
  return JSON.stringify(item) !== JSON.stringify(other);
}).map((item) => item.regionId);
assert.ok(changedCases.length > 0, "panel-order ablation changes decisions and is reported");
console.log(JSON.stringify({
  fixture: fixture.origin,
  versions: SPEAKER_SUGGESTION_VERSION,
  panelOrder: ordered.metrics,
  arrayOrder: arrayOrder.metrics,
  panelOrderChangedCases: changedCases,
  decisions: {
    offpanel: byId.get("r5").reason,
    group: byId.get("r10").reason,
    narration: byId.get("r8").speakerRole,
    multiCharacter: byId.get("r6").reason,
  },
}, null, 2));
