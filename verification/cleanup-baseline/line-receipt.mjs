import { verdict, wouldPublish } from './score.mjs';

// Preserve the routing evidence without conflating abstention with damage.
export function describeSide(receipt, pixels, mask, unavailableReason) {
  const outcome = verdict(receipt, pixels);
  const reason = receipt === null ? unavailableReason :
    wouldPublish(receipt) ? null : receipt.skipped > 0 ? 'pipeline-skipped' : 'pipeline-no-output';
  return { receipt, reason, outcome, pixels, mask };
}
