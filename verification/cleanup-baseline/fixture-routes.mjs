import {readdir,realpath,readFile,lstat} from 'node:fs/promises';
import {resolve,join,relative,sep,isAbsolute} from 'node:path';

// Enumerate canonical fixture assets before accepting requests. The HTTP
// target is used solely as a key, never as a filesystem path.
export async function fixtureRoutes(repo,workspace=false){
  if(!isAbsolute(repo)||await realpath(repo)!==repo)throw Error('Expected canonical fixture root');
  const map=new Map();
  async function load(file){
    if(!(await lstat(file)).isFile()||await realpath(file)!==file||!file.startsWith(repo+sep))
      throw Error('Noncanonical fixture resource');
    return readFile(file);
  }
  async function walk(dir){
    if(!(await lstat(dir)).isDirectory()||await realpath(dir)!==dir)throw Error('Noncanonical fixture directory');
    for(const entry of await readdir(dir,{withFileTypes:true})){
      const file=join(dir,entry.name);
      if(entry.isDirectory()&&/^[A-Za-z0-9_-]+$/.test(entry.name))await walk(file);
      else if(/^[A-Za-z0-9_-]+\.m?js$/.test(entry.name))
        map.set('/'+relative(repo,file).split(sep).join('/'),await load(file));
    }
  }
  await walk(resolve(repo,'src'));
  await walk(resolve(repo,'verification','cleanup-baseline'));
  if(workspace){
    map.set('/verification/formal/workspace-page-id-probe.mjs',await load(resolve(repo,'verification/formal/workspace-page-id-probe.mjs')));
    map.set('/vendor/jszip-3.10.2-jszip.min.js',await load(resolve(repo,'node_modules/jszip/dist/jszip.min.js')));
  }
  return map;
}
