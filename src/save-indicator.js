import { uiTextIn } from "./ui-locale.js";
// A receipt concerns only the editor epoch and generation captured when the
// write was requested. The storage queue may capture later bytes; never infer
// that a later edit was included in the committed snapshot.
export function createSaveIndicator(notify = () => {}) {
  let active = null;
  let epoch = 0;
  let generation = 0;
  let committed = -1;
  let failure = null;
  let pending = new Set();

  function view() {
    const saved = committed === generation;
    const status = failure ? "failed" : pending.size ? "saving"
      : saved ? "saved" : generation ? "dirty" : "unconfirmed";
    return { status, failure, unsaved: generation > 0 && !saved, retry: !pending.size && (Boolean(failure) || generation > 0 && !saved) };
  }
  function publish() { notify(view()); }
  function activate(project) {
    active = project;
    epoch++;
    generation = 0;
    committed = -1;
    failure = null;
    pending = new Set();
    publish();
  }
  function touch(project) {
    if (project !== active) return;
    generation++;
    publish();
  }
  function begin(project) {
    if (project !== active) return null;
    const ticket = Object.freeze({ epoch, generation: ++generation });
    pending.add(ticket);
    publish();
    return ticket;
  }
  function settle(ticket, ...rejection) {
    if (!ticket || ticket.epoch !== epoch || !pending.delete(ticket)) return false;
    if (rejection.length) {
      if (ticket.generation > committed) failure = rejection[0] || new Error(uiTextIn(null, "khong-luu-duoc-project"));
    } else {
      committed = Math.max(committed, ticket.generation);
      // An older completion may not clear failure or certify a newer edit.
      if (ticket.generation === generation) failure = null;
    }
    publish();
    return view().status === "saved";
  }
  return { activate, touch, begin, settle, view, epoch: () => epoch, generation: () => generation, owns: ticket => ticket?.epoch === epoch };
}
