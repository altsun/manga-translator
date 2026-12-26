// Output is a fixed literal vocabulary. Error messages, external responses,
// causes, stacks, environment, credentials, URLs and child stdout/stderr
// never enter a publication diagnostic.
export const phases=Object.freeze([
  'HOSTED_CONTEXT','LOCAL_SOURCE','WORKFLOW_JOB_CENSUS','VERSION_CI_RECHECK',
  'PUBLISHER_RUN_OBSERVATION','PAGES_CANONICAL_BASELINE','PRIOR_BRIDGE',
  'CANDIDATE_BRIDGE','CANDIDATE_MANIFEST','PROVIDER_CENSUS','UPLOADER_TOOLCHAIN',
  'FINAL_PREFLIGHT','UPLOAD','POST_UPLOAD','BEFORE_ROLLBACK','ROLLBACK','AFTER_ROLLBACK',
  'ASSET_INITIAL_CHECK','ASSET_UPLOAD','ASSET_REGISTER','ASSET_FINAL_CHECK'
]);
export const categories=Object.freeze([
  'IDENTITY','REQUEST','HTTP_4XX','HTTP_5XX','HTTP_OTHER','MALFORMED_RESPONSE',
  'PROVIDER_REJECTED','MISSING_SET_NONEMPTY','ASSET_TRANSPORT','TOOLCHAIN',
  'ATTESTATION','MATERIALIZATION','INTERNAL'
]);
export const bridgePhases=Object.freeze([
  'HOSTED_CONTEXT','REQUEST','GH_TOOLCHAIN','SOURCE_INVENTORY','PRIOR_PUBLIC_BYTES',
  'PRIOR_ATTESTATION','CANDIDATE_TRANSPORT','CANDIDATE_ATTESTATION','MATERIALIZATION'
]);
const tags=new WeakMap();
export function fixedError(category,bridgePhase) {
  const e=new Error('Release observation refused');
  tags.set(e,{category:categories.includes(category)?category:'INTERNAL',
    ...(bridgePhases.includes(bridgePhase)?{bridgePhase}:{})});
  return e;
}
export function isFixedError(error) {return !!error&&typeof error==='object'&&tags.has(error);}
export function httpError(status) {
  return fixedError(Number.isInteger(status)&&status>=400&&status<500?'HTTP_4XX':
    Number.isInteger(status)&&status>=500&&status<600?'HTTP_5XX':'HTTP_OTHER');
}
// A child may produce arbitrary stderr. Admit exactly one small JSON object
// with only the fixed schema and enum values; never echo input or parse stack.
export function childDiagnostic(stderr) {
  try {
    if(typeof stderr!=='string'&&!Buffer.isBuffer(stderr))return null;
    if(Buffer.byteLength(stderr)>256)return null;
    const s=typeof stderr==='string'?stderr:stderr.toString('utf8');
    const o=JSON.parse(s);
    if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).sort().join(',')!=='category,phase,schema'||
       o.schema!=='manga-release-diagnostic-v1'||!bridgePhases.includes(o.phase)||!categories.includes(o.category))return null;
    const exact=JSON.stringify({category:o.category,phase:o.phase,schema:o.schema});
    if(s!==exact&&s!==exact+'\n')return null;
    return fixedError(o.category,o.phase);
  }catch{return null;}
}
export function createDiagnostic() {
  let phase='HOSTED_CONTEXT',fallback='IDENTITY';
  return {
    mark(p,c='INTERNAL') {
      phase=phases.includes(p)?p:'HOSTED_CONTEXT';
      fallback=phases.includes(p)&&categories.includes(c)?c:'INTERNAL';
    },
    hold(error) {
      const tagged=error&&typeof error==='object'?tags.get(error):undefined;
      return {result:'hold',phase,category:tagged?.category??fallback,
        ...(tagged?.bridgePhase?{bridgePhase:tagged.bridgePhase}:{})};
    }
  };
}
export function diagnosticFor(phase,error,fallback) {
  const d=createDiagnostic();d.mark(phase,fallback);return d.hold(error);
}
