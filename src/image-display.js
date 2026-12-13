// A request remains current only until the next render, including a same-page reload.
export function createImageDisplayGate() {
  let current;
  let shown;
  return {
    begin(page) {
      shown = null;
      current = { page, blob: page?.imageBlob };
      return current;
    },
    isCurrent(ticket, active) {
      return current === ticket && ticket.page === active && ticket.blob === active?.imageBlob;
    },
    commit(ticket, active, image) {
      if (!this.isCurrent(ticket, active)) return false;
      shown = { ticket, image };
      return true;
    },
    imageFor(active, display) {
      if (!shown || !this.isCurrent(shown.ticket, active) || !display.complete ||
          display.currentSrc !== shown.image.src) return null;
      return shown.image;
    },
  };
}
