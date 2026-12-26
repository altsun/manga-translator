// Pure invocation plan for the reviewed Pages uploader. No process execution,
// credential acquisition or production authority is provided by this module.
import {isAbsolute, resolve, dirname, basename} from 'node:path';
import {lstatSync, realpathSync, readdirSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const project = 'manga-translator-altsun';
const account = 'ec172c1b004ae8ef507d8b0c3c46afda';
const need = (condition, message) => { if (!condition) throw Error(message); };
const sha256 = b => createHash('sha256').update(b).digest('hex');
const oid = s => typeof s === 'string' && /^(?!0{40}$)[a-f0-9]{40}$/u.test(s);
const digest = s => typeof s === 'string' && /^[a-f0-9]{64}$/u.test(s);
const asset = s => ['index.html','_headers'].includes(s) || /^(src|vendor)\/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,126}$/u.test(s) && !s.endsWith('.');
const version = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u;
function plainDirectory(p) {
  need(typeof p === 'string' && isAbsolute(p) && resolve(p) === p && realpathSync(p) === p && lstatSync(p).isDirectory(), 'Expected private canonical directory');
}
export function lockedUploader(packageData,lock) {
  const packages=lock?.packages;
  need(packageData?.private === true && packageData?.dependencies?.wrangler === '4.176.1' && Object.keys(packageData.dependencies).length === 1 && lock.lockfileVersion===3 && packages?.['']?.dependencies?.wrangler==='4.176.1', 'Uploader pin changed');
  need(packages['node_modules/wrangler']?.version==='4.176.1' && packages['node_modules/wrangler']?.integrity==='sha512-17/fz09aJKNA2PEiitcJMbwgDmUaiX6kFqvBKBsK5w6oCZBcb+rtVD1vvlcqFaZ91HiXCOhK6GnW24LTigo6uw==', 'Uploader registry identity changed');
  for (const [name, p] of Object.entries(packages)) {
    if (!name) continue;
    need(/^node_modules\//u.test(name) && !p.link && typeof p.resolved==='string' && p.resolved.startsWith('https://registry.npmjs.org/') && /^sha512-[A-Za-z0-9+/]+={0,2}$/u.test(p.integrity), 'Uploader dependency lacks pinned registry integrity');
  }
  return Object.keys(packages).length-1;
}
export function uploadPlan({scratch, stage, cli, node, sourceSha, releaseVersion, manifest}) {
  need(oid(sourceSha)&&typeof releaseVersion==='string'&&version.test(releaseVersion), 'Invalid release identity');
  plainDirectory(scratch); plainDirectory(stage);
  need(dirname(stage)===scratch&&basename(stage)==='checked-static', 'Stage must be a direct checked private child');
  need((lstatSync(scratch).mode&0o077)===0, 'Scratch is not private');
  // Only the exact materialized static archive directory may be present.
  // No application config, .env, git worktree, functions or cwd aliases.
  need(readdirSync(scratch).length===1&&readdirSync(scratch)[0]==='checked-static', 'Unexpected sibling inputs');
  const expected=Object.keys(manifest??{}).sort();
  need(expected.length>=4&&expected.length<=128&&expected.every(k=>asset(k)&&digest(manifest[k]))&&['index.html','_headers','src/build-info.js','src/version.js'].every(k=>expected.includes(k)), 'Invalid inspected manifest');
  const entries=[];let total=0;
  for(const leaf of readdirSync(stage,{withFileTypes:true})) {
    if(leaf.isDirectory()) {
      need(['src','vendor'].includes(leaf.name), 'Unexpected directory');
      for(const child of readdirSync(resolve(stage,leaf.name),{withFileTypes:true})) {
        need(child.isFile(), 'Nonregular nested input');entries.push(leaf.name+'/'+child.name);
      }
    } else {need(leaf.isFile(),'Nonregular input');entries.push(leaf.name);}
  }
  need(JSON.stringify(entries.sort())===JSON.stringify(expected), 'Materialized inventory mismatch');
  for(const rel of entries) {
    const p=resolve(stage,rel),s=lstatSync(p);
    need(s.isFile()&&s.nlink===1&&realpathSync(p)===p&&s.size<=8*1024*1024,'Invalid materialized input');
    total+=s.size;need(total<=32*1024*1024&&sha256(readFileSync(p))===manifest[rel], 'Materialized byte mismatch');
  }
  need(readFileSync(resolve(stage,'src/build-info.js'),'utf8')===`export const BUILD_COMMIT = "${sourceSha}";\n`&&readFileSync(resolve(stage,'src/version.js'),'utf8')===`export const APP_VERSION = "${releaseVersion}";\n`, 'Static release identity mismatch');
  need(isAbsolute(node)&&realpathSync(node)===node&&lstatSync(node).isFile()&&isAbsolute(cli)&&realpathSync(cli)===cli&&lstatSync(cli).isFile()&&cli.endsWith('/node_modules/wrangler/bin/wrangler.js'), 'Unexpected pinned CLI entry');
  return Object.freeze({command:node,args:Object.freeze([cli,'pages','deploy',stage,'--project-name',project,'--branch','fork-main','--commit-hash',sourceSha,'--commit-message',`chore(release): bump version to ${releaseVersion}`,'--commit-dirty=false','--no-bundle','--upload-source-maps=false']),cwd:scratch,account,timeoutMs:120000,publicationApproved:false});
}
