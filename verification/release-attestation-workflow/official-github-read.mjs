// Shared read-only fixed GitHub transport, embedded verbatim in the staged signer.
const API='https://api.github.com';
const MAX_BYTES=2*1024*1024, TIMEOUT_MS=4500;
const require=(yes,message)=>{if(!yes)throw Error(message);};
export function fixedGithubRead(token,transport=fetch){
  require(typeof token==='string'&&token.length>=16&&token.length<=4096&&!/[\s\x00-\x1f\x7f]/u.test(token),'Missing approved GitHub reader credential');
  // No caller-controlled target; exact repository and the observed endpoint
  // family, numeric run/attempt ids and immutable SHA only. No other REST verb.
  const pathRe=/^\/repos\/altsun\/manga-translator(?:\/git\/commits\/[a-f0-9]{40}|\/branches\/fork-main|\/actions\/runs\?head_sha=[a-f0-9]{40}&event=push&per_page=100|\/actions\/runs\/[1-9][0-9]*\/attempts\/[1-9][0-9]*\/jobs\?per_page=100|\/actions\/runs\/[1-9][0-9]*(?:\/artifacts\?per_page=100)?|\/actions\/artifacts\/[1-9][0-9]*|\/actions\/workflows\/release-attestation\.yml)?(?![\s\S])/u;
  return async path=>{
    require(typeof path==='string'&&pathRe.test(path),'Unexpected GitHub operation');
    const target=API+path, signal=AbortSignal.timeout(TIMEOUT_MS);
    let reader,abort;
    try{
      return await Promise.race([new Promise((_,reject)=>{abort=()=>reject(Error("Official GitHub observation timed out"));signal.addEventListener("abort",abort,{once:true});}), (async()=>{
      const response=await transport(target,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',signal,
        headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28'}});
      signal.throwIfAborted();
      require(response?.status===200&&!response.redirected&&response.url===target&&response.body,'Official GitHub observation unavailable');
      const ct=response.headers.get('content-type')??'';
      require(/^application\/json(?:;.*)?$/iu.test(ct),'Non-JSON official response');
      const length=response.headers.get('content-length');
      require(length===null||/^(?:0|[1-9][0-9]{0,8})$/u.test(length)&&Number(length)<=MAX_BYTES,'Official response exceeds bound');
      reader=response.body.getReader();let n=0;const chunks=[];
      while(true){const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;require(value instanceof Uint8Array&&value.length<=MAX_BYTES-n&&chunks.length<2048,'Official response exceeds bound');chunks.push(value);n+=value.length;}
      require(n>0,'Empty official response');
      // HTTP gzip may supply compressed Content-Length while Fetch supplies
      // decoded bytes. The actual decoded-byte bound remains authoritative.
      const bytes=new Uint8Array(n);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      })()]);
    }catch{throw Error('Official GitHub observation unavailable');}
    finally{if(abort)signal.removeEventListener("abort",abort);if(reader){void reader.cancel().catch(()=>{});reader.releaseLock();}}
  };
}
