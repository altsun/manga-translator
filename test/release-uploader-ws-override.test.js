import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const dir=new URL('../verification/release-auto-publisher/uploader/',import.meta.url);
const read=name=>JSON.parse(readFileSync(new URL(name,dir),'utf8'));
const baseHash='b12a77b4a43a2817b2a918ec6c0538f0f08d0af7deda739f6a22ecf009b01388';
const patch={version:'8.23.4',resolved:'https://registry.npmjs.org/ws/-/ws-8.23.4.tgz',integrity:'sha512-fCvBW950sCPQdxt9hnxMvBNfEuoVX+yoX47AfFV1lrNkH2UVa51ek9M44MbNYqJ8yL6akB3JNdzSYGjeDv3DMw=='};
const old={version:'8.23.1',resolved:'https://registry.npmjs.org/ws/-/ws-8.23.1.tgz',integrity:'sha512-1rzWDSN0NOi3tpwgHsQExjWRoKUGtjCkJ2gZRaaRtzhYLboMytOI9pj9PU7yCgY37auqdd4OyLofZDbkeuZmPA=='};
const literal={name:'manga-translator-release-uploader',version:'1.0.0',private:true,dependencies:{wrangler:'4.176.1'},overrides:{'miniflare@5.20261217.0':{ws:'8.23.4'}}};
// Independent byte oracle: reconstruct reviewed pre-override lock by
// replacing only three approved scalar values. All other rows are frozen.
function verify(pkg,lock){
 assert.deepEqual(pkg,literal);
 const rows=lock.packages;
 assert.equal(Object.keys(rows).length-1,136);
 assert.equal(rows['node_modules/wrangler'].dependencies.miniflare,'5.20261217.0');
 assert.equal(rows['node_modules/miniflare'].dependencies.ws,'8.23.1');
 for(const [k,v] of Object.entries(patch))assert.equal(rows['node_modules/ws'][k],v);
 const reconstructed=structuredClone(lock);
 Object.assign(reconstructed.packages['node_modules/ws'],old);
 assert.equal(createHash('sha256').update(JSON.stringify(reconstructed,null,2)+'\n').digest('hex'),baseHash);
 // Independent literal current-version and neighboring-patch oracle.
 // The two advisory groups end exclusively at patch 4 and patch 2.
 const floors=[4,4,2,2];
 const cases=[[0,[true,true,true,true]],[1,[true,true,true,true]],
              [2,[true,true,false,false]],[3,[true,true,false,false]],
              [4,[false,false,false,false]],[5,[false,false,false,false]]];
 for(const [patchNumber,want] of cases)assert.deepEqual(floors.map(f=>patchNumber<f),want);
 assert.equal(Number(rows['node_modules/ws'].version.split('.')[2]),4);
 assert.deepEqual(floors.map(f=>4<f),cases[4][1]);
}
test('uploader override preserves every unrelated locked byte',()=>{
 const pkg=read('package.json'),lock=read('package-lock.json');
 verify(pkg,lock);
 const mutants=[
  (p,l)=>delete p.overrides,(p,l)=>p.overrides={ws:'8.23.4'},
  (p,l)=>p.overrides['miniflare@5.20261217.0'].ws='8.23.3',
  (p,l)=>p.overrides.other={ws:'8.23.4'},
  (p,l)=>l.packages['node_modules/ws'].version='8.23.3',
  (p,l)=>l.packages['node_modules/ws'].integrity=old.integrity,
  (p,l)=>l.packages['node_modules/ws'].resolved=old.resolved,
  (p,l)=>l.packages['node_modules/miniflare'].dependencies.ws='8.23.4',
  (p,l)=>l.packages['node_modules/wrangler'].version='4.176.2',
  (p,l)=>l.packages['node_modules/ws'].engines.node='>=12',
  (p,l)=>delete l.packages['node_modules/@types/ws'],
 ];
 for(const change of mutants){const p=structuredClone(pkg),l=structuredClone(lock);change(p,l);assert.throws(()=>verify(p,l));}
 verify(pkg,lock);
});
