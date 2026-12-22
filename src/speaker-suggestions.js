export const SPEAKER_SUGGESTION_VERSION = 1;

function orderedPanels(page, usePanelOrder) {
  const panels = [...(page.panels || [])];
  if (!usePanelOrder) return panels;
  return panels.sort((a, b) =>
    (Number(a.y) || 0) - (Number(b.y) || 0) ||
    (Number(b.x) || 0) - (Number(a.x) || 0) ||
    String(a.id).localeCompare(String(b.id)));
}

function orderedRegions(panel) {
  return [...(panel.regions || [])].sort((a, b) =>
    (Number(a.order) || 0) - (Number(b.order) || 0));
}

function unknown(regionId, reason) {
  return {
    regionId, speakerId: null, listenerId: null, speakerRole: null,
    abstained: true, reason, confidence: 0,
  };
}

// Suggestions are intentionally conservative. A confident character suggestion
// needs a one-character panel or a two-character turn taking context; group,
// off-panel and non-dialogue speech stay unknown rather than becoming an
// address-rule proposal. Listener inference is evaluated separately below.
export function suggestSpeakerAssignments(pages, {
  usePanelOrder = true, threshold = 0.8,
} = {}) {
  const suggestions = [];
  for (const page of pages || []) {
    let lastSpeaker = null;
    for (const panel of orderedPanels(page, usePanelOrder)) {
      const cast = Array.isArray(panel.characters) ? panel.characters.filter(Boolean) : [];
      for (const region of orderedRegions(panel)) {
        const kind = region.kind || "dialogue";
        if (kind === "narration") {
          suggestions.push({
            regionId: region.id, speakerId: null, listenerId: null,
            speakerRole: "narrator", abstained: false, reason: "narration", confidence: 1,
          });
          continue;
        }
        if (kind === "group") {
          suggestions.push(unknown(region.id, "group-speech"));
          lastSpeaker = null;
          continue;
        }
        if (kind === "offpanel") {
          suggestions.push(unknown(region.id, "off-panel"));
          lastSpeaker = null;
          continue;
        }
        if (kind !== "dialogue") {
          suggestions.push(unknown(region.id, "non-dialogue"));
          lastSpeaker = null;
          continue;
        }
        let speakerId = null, confidence = 0, reason = "";
        if (cast.length === 1) {
          speakerId = cast[0];
          confidence = 0.92;
          reason = "single-character-panel";
        } else if (cast.length === 2 && lastSpeaker && cast.includes(lastSpeaker)) {
          speakerId = cast.find((id) => id !== lastSpeaker) || null;
          confidence = 0.84;
          reason = "two-character-turn";
        } else if (cast.length > 2) {
          reason = "multi-character-panel";
        } else if (!lastSpeaker) {
          reason = "no-speaker-context";
        } else {
          reason = "ambiguous-cast";
        }
        if (!speakerId || confidence < threshold) {
          lastSpeaker = null;
          suggestions.push(unknown(region.id, reason || "low-confidence"));
          continue;
        }
        let listenerId = null;
        if (cast.length === 2 && lastSpeaker && lastSpeaker !== speakerId) {
          listenerId = lastSpeaker;
        }
        suggestions.push({
          regionId: region.id, speakerId, listenerId, speakerRole: "character",
          abstained: false, reason, confidence,
        });
        lastSpeaker = speakerId;
      }
    }
  }
  return suggestions;
}

export function evaluateSpeakerSuggestions({
  pages, labels, usePanelOrder = true, threshold = 0.8,
} = {}) {
  const suggestions = suggestSpeakerAssignments(pages, { usePanelOrder, threshold });
  const metrics = {
    speaker: { total: 0, answered: 0, correct: 0, abstained: 0 },
    listener: { total: 0, answered: 0, correct: 0, abstained: 0 },
  };
  for (const suggestion of suggestions) {
    const truth = labels?.[suggestion.regionId];
    if (!truth) continue;
    for (const field of ["speaker", "listener"]) {
      const bucket = metrics[field];
      bucket.total++;
      const expected = field === "speaker"
        ? (truth.speakerRole === "narrator" ? "narrator" : truth.speakerId || null)
        : truth.listenerId || null;
      const predicted = field === "speaker"
        ? (suggestion.speakerRole === "narrator" ? "narrator" : suggestion.speakerId)
        : suggestion.listenerId;
      if (predicted == null) {
        bucket.abstained++;
      } else {
        bucket.answered++;
        if (predicted === expected) bucket.correct++;
      }
    }
  }
  for (const bucket of Object.values(metrics)) {
    bucket.accuracy = bucket.answered ? bucket.correct / bucket.answered : null;
    bucket.abstentionRate = bucket.total ? bucket.abstained / bucket.total : 0;
  }
  return { version: SPEAKER_SUGGESTION_VERSION, usePanelOrder, threshold, metrics, suggestions };
}
