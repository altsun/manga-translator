// Read-only prepare job entry point. It qualifies the exact protected
// version-only source against the existing release ledger, dual exact CI and
// original attested artifact metadata, then emits bounded handoff values.
// It cannot build, sign, tag, create a release or deploy anything.
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { fixedGithubRead } from '../release-attestation-workflow/live-ci-read.mjs';
import { resolveReceipt, localReceiptVerifier } from './receipt-adapter.mjs';
import { PolicyError, safeReason } from './policy.mjs';
import {
  validateHostedContext,
  sourceFromCheckout,
  prepareObservation,
  handoffOutputs,
} from './hosted-lib.mjs';

// Dependency seams are local synthetic test inputs only; CLI always invokes
// the fixed defaults and no workflow input can substitute a reader.
export async function runPrepare(env = process.env, {
  sourceReader = sourceFromCheckout,
  readerFactory = fixedGithubRead,
  receiptReader = resolveReceipt,
  receiptVerifierFactory = localReceiptVerifier,
} = {}) {
  validateHostedContext(env, 'prepare');
  const source = sourceReader(env);
  const get = readerFactory(env.GITHUB_TOKEN);
  const receipt = env.MANGA_RELEASE_RECEIPT_ENABLED === 'true' ? await receiptReader(env,source,get,receiptVerifierFactory(env)) : null;
  const observation = await prepareObservation({
    env,
    source,
    get,
    ...(receipt ? {publicBaseline:receipt.baseline,observeRun:receipt.observeRun} : {}),
    role: 'prepare',
  });
  if (typeof env.GITHUB_OUTPUT !== 'string' || !env.GITHUB_OUTPUT) {
    throw new PolicyError('GITHUB_OUTPUT_MISSING', 'Missing hosted step handoff');
  }
  appendFileSync(env.GITHUB_OUTPUT, handoffOutputs(observation)+(receipt ?
    'receipt_id='+receipt.receiptId+'\nreceipt_transport_sha='+receipt.receiptTransportSha+'\nreceipt_sha='+receipt.receiptSha+'\noriginal_subject_sha='+receipt.originalSubjectSha+'\n' : ''), { encoding: 'utf8' });
  return observation;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    await runPrepare(process.env);
    console.log('Exact source, CI and original artifact metadata observed; no publication authority.');
  } catch (error) {
    console.error(JSON.stringify({
      result: 'hold',
      phase: 'PREPARE_ENTRY',
      reason: safeReason(error),
    }));
    process.exitCode = 1;
  }
}
