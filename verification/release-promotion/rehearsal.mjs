import { verifyCiReceipt } from '../../scripts/release-preflight.mjs';

// Offline orchestration only. Providers are injected; no token or API implementation.
export async function rehearse({ candidate, baseline, oldRef, requireVersionOnly }, io) {
  const same = (a,b) => a.runId === b.runId && a.attempt === b.attempt && a.jobId === b.jobId;
  const observe = async () => {
    const s = await io.observe();
    if (s.served !== baseline || s.target !== oldRef) throw new Error('Baseline or target changed');
    return verifyCiReceipt(candidate, s.receipt);
  };
  const proposed = await observe();
  if (requireVersionOnly() !== true) throw new Error('Release plan rejected');
  if (await io.approve({ candidate, baseline, oldRef, ...proposed }) !== true) throw new Error('Not approved');
  const approved = await observe();
  if (!same(proposed, approved)) throw new Error('CI changed after approval');
  await io.withSandboxCredential(async credential => {
    const final = await observe();
    if (!same(approved, final) || requireVersionOnly() !== true) throw new Error('Final snapshot changed');
    await io.compareAndAdvance({ oldRef, candidate, credential });
  });
}
