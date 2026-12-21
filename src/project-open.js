// Old-project autosaves can still run during detached preparation. Only
// the commit handoff and the initial render defer timers.
export function createProjectOpenGate() {
  let phase = "idle";
  const deferred = new Set();
  return {
    get active() { return phase !== "idle"; },
    get awaitingDisplay() { return phase === "published"; },
    get hasDeferred() { return deferred.size > 0; },
    begin() {
      if (phase !== "idle") return false;
      phase = "preparing";
      return true;
    },
    seal() {
      phase = "saving";
    },
    publish() {
      deferred.clear();
      phase = "published";
    },
    defer(kind) {
      if (phase !== "saving" && phase !== "published") return false;
      deferred.add(kind);
      return true;
    },
    finish() {
      phase = "idle";
      const pending = [...deferred];
      deferred.clear();
      return pending;
    },
  };
}

export async function prepareSavedProject(file, prepare, save, checkpoint = () => {}) {
  const candidate = await prepare(file);
  await checkpoint();
  await save(candidate);
  return candidate;
}
