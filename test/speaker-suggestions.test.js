import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  evaluateSpeakerSuggestions,
  suggestSpeakerAssignments,
} from "../src/speaker-suggestions.js";

const fixture = JSON.parse(readFileSync(new URL("../verification/speaker-suggestions/fixtures.json", import.meta.url), "utf8"));

test("speaker and listener suggestions are evaluated and abstain separately", () => {
  const result = evaluateSpeakerSuggestions({ pages: fixture.pages, labels: fixture.labels });
  assert.equal(result.metrics.speaker.total, 12);
  assert.equal(result.metrics.listener.total, 12);
  assert.equal(result.metrics.speaker.answered, 8);
  assert.equal(result.metrics.speaker.correct, 7);
  assert.equal(result.metrics.listener.answered, 3);
  assert.equal(result.metrics.listener.correct, 2);
  assert.ok(result.metrics.listener.abstained > result.metrics.listener.answered);
});

test("uncertain speaker types and multi-character panels stay unknown", () => {
  const byId = new Map(suggestSpeakerAssignments(fixture.pages)
    .map((item) => [item.regionId, item]));
  assert.equal(byId.get("r5").abstained, true);
  assert.equal(byId.get("r5").reason, "off-panel");
  assert.equal(byId.get("r6").reason, "multi-character-panel");
  assert.equal(byId.get("r10").reason, "group-speech");
  assert.equal(byId.get("r8").speakerRole, "narrator");
  assert.equal(byId.get("r8").speakerId, null);
  const high = suggestSpeakerAssignments(fixture.pages, { threshold: 2 });
  assert.ok(high.filter((item) => item.speakerId).length === 0);
  assert.ok(high.some((item) => item.speakerRole === "narrator"));
});
