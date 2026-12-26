// Ubuntu publisher verification; fake CLI is NEVER executed.
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,realpathSync,rmSync,symlinkSync,linkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {lockedUploader,uploadPlan} from './plan.mjs';
const must=(x,m)=>{if(!x)throw Error(m);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const readJson=name=>JSON.parse(readFileSync(new URL(name,import.meta.url)));
const pkg=readJson('package.json'),lock=readJson('package-lock.json');
const count=lockedUploader(pkg,lock);must(count===136,'Pinned denominator changed');
const rejects=fn=>{try{fn();return false;}catch{return true;}};
for(const change of [p=>p.dependencies.wrangler='latest',p=>p.dependencies.bad='1.0.0'])must(rejects(()=>{const p=structuredClone(pkg);change(p);lockedUploader(p,lock);}), 'Mutated pin was accepted');
for(const change of [l=>l.packages['node_modules/wrangler'].integrity='sha512-AAAA',l=>l.packages['node_modules/wrangler'].resolved='http://registry.npmjs.org/fake',l=>delete l.packages['node_modules/wrangler'].integrity])must(rejects(()=>{const l=structuredClone(lock);change(l);lockedUploader(pkg,l);}), 'Mutated lock was accepted');
if(process.platform==='win32'){console.log('136 lock entries, 5 negative lock controls; POSIX stage checks not applicable');process.exit(0);}
const root=realpathSync(mkdtempSync(join(tmpdir(),'mt-uploader-'))),sourceSha='a'.repeat(40),releaseVersion='0.14.111';
const cli=join(root,'node_modules/wrangler/bin/wrangler.js');mkdirSync(join(root,'node_modules/wrangler/bin'),{recursive:true});writeFileSync(cli,'throw Error("fake CLI must never execute")');
const literal={'index.html':'index','_headers':'headers','src/version.js':'export const APP_VERSION = "0.14.111";\n','src/build-info.js':`export const BUILD_COMMIT = "${sourceSha}";\n`};
let good=0,bad=0;
try {
for(let world=0;world<64;world++) {
  const scratch=join(root,`run-${world}`),stage=join(scratch,'checked-static');mkdirSync(scratch,{mode:0o700});mkdirSync(stage,{mode:0o700});mkdirSync(join(stage,'src'));
  for(const [name,bytes] of Object.entries(literal))writeFileSync(join(stage,name),bytes);
  const manifest=Object.fromEntries(Object.entries(literal).map(([k,b])=>[k,sha(b)]));
  const input={scratch,stage,cli,node:realpathSync(process.execPath),sourceSha,releaseVersion,manifest};
  if(world&1)input.sourceSha='0'.repeat(40);
  if(world&2)input.releaseVersion='0.14.112';
  if(world&4)writeFileSync(join(stage,'index.html'),'other');
  if(world&8)mkdirSync(join(scratch,'functions'));
  if(world&16)writeFileSync(join(stage,'unknown.js'),'extra');
  if(world&32)delete manifest._headers;
  if(world===0){const p=uploadPlan(input);must(JSON.stringify(p.args)===JSON.stringify([cli,'pages','deploy',stage,'--project-name','manga-translator-altsun','--branch','fork-main','--commit-hash','a'.repeat(40),'--commit-message','chore(release): bump version to 0.14.111','--commit-dirty=false','--no-bundle','--upload-source-maps=false'])&&p.cwd===scratch&&p.account==='ec172c1b004ae8ef507d8b0c3c46afda'&&p.timeoutMs===120000&&p.publicationApproved===false,'Wrong fixed CLI plan');good++;}
  else {must(rejects(()=>uploadPlan(input)),`Unexpected admission ${world}`);bad++;}
}
for(const [i,make] of [stage=>{rmSync(join(stage,'index.html'));symlinkSync(join(root,'node_modules/wrangler/bin/wrangler.js'),join(stage,'index.html'));},stage=>{linkSync(join(stage,'index.html'),join(root,'linked'));}].entries()) {
 const scratch=join(root,`negative-${i}`),stage=join(scratch,'checked-static');mkdirSync(scratch,{mode:0o700});mkdirSync(stage);mkdirSync(join(stage,'src'));for(const [k,b] of Object.entries(literal))writeFileSync(join(stage,k),b);make(stage);
 const manifest=Object.fromEntries(Object.entries(literal).map(([k,b])=>[k,sha(b)]));must(rejects(()=>uploadPlan({scratch,stage,cli,node:realpathSync(process.execPath),sourceSha,releaseVersion,manifest})),'Link accepted');
}
console.log(`${count} exact locked registry entries, 5 negative lock controls, ${good} positive / ${bad} negative bounded stage worlds, 2 link negatives; fake CLI not executed`);
} finally {rmSync(root,{recursive:true,force:true});}
