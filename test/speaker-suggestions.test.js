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
  assert.equal(result.metrics.speaker.answered, 6);
  assert.equal(result.metrics.speaker.correct, 6);
  assert.equal(result.metrics.listener.answered, 1);
  assert.equal(result.metrics.listener.correct, 1);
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

test("an abstained off-panel/group/non-dialogue region clears the turn context", () => {
  const pages = [{
    panels: [
      { id: "p1", x: 0, y: 0, characters: ["a"], regions: [{ id: "r1", kind: "dialogue" }] },
      { id: "p2", x: 0, y: 1, characters: ["a", "b"], regions: [
        { id: "r2", kind: "offpanel" },
        { id: "r3", kind: "dialogue" },
      ] },
    ],
  }];
  const byId = new Map(suggestSpeakerAssignments(pages).map((item) => [item.regionId, item]));
  assert.equal(byId.get("r1").speakerId, "a");
  assert.equal(byId.get("r2").abstained, true);
  assert.equal(byId.get("r3").abstained, true);
  assert.equal(byId.get("r3").speakerId, null);
  assert.equal(byId.get("r3").listenerId, null);
});
