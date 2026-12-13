// Project-open owns the transition while the old project is still live.
// Delayed saves belong to the old project and only resume on failure.
export function createProjectOpenGate() {
  let isOpen = false;
  const deferred = new Set();
  return {
    get active() { return isOpen; },
    begin() {
      if (isOpen) return false;
      isOpen = true;
      return true;
    },
    defer(kind) {
      if (!isOpen) return false;
      deferred.add(kind);
      return true;
    },
    finish(committed) {
      isOpen = false;
      const pending = committed ? [] : [...deferred];
      deferred.clear();
      return pending;
    },
  };
}

export async function prepareSavedProject(file, prepare, save) {
  const candidate = await prepare(file);
  await save(candidate);
  return candidate;
}
