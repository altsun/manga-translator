// Explicit offline test of an already-installed synthetic uploader, not CI or deploy.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createRequire}=require('node:module'),{once}=require('node:events'),{spawnSync}=require('node:child_process');
const root=process.argv[2];
assert(root&&path.isAbsolute(root)&&process.argv.length===3&&process.versions.node==='24.22.3');
for(const file of ['package.json','package-lock.json'])assert.deepEqual(fs.readFileSync(path.join(root,file)),fs.readFileSync(path.join(__dirname,file)));
const req=createRequire(path.join(root,'package.json'));
const mf=req('miniflare/package.json'),wr=req('wrangler/package.json'),fromMf=createRequire(req.resolve('miniflare'));
assert.equal(wr.version,'4.176.1');assert.equal(mf.version,'5.20261217.0');assert.equal(mf.dependencies.ws,'8.23.1');assert.equal(fromMf('ws/package.json').version,'8.23.4');
(async()=>{
 const {WebSocketServer,WebSocket}=fromMf('ws'),server=new WebSocketServer({host:'127.0.0.1',port:0});
 await once(server,'listening');server.on('connection',socket=>socket.on('message',data=>socket.send(data)));
 const client=new WebSocket('ws://127.0.0.1:'+server.address().port);
 try{await once(client,'open');client.send('synthetic-uploader');const [data]=await once(client,'message');assert.equal(data.toString(),'synthetic-uploader');}
 finally{client.close();await once(client,'close');await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));}
 const {Miniflare}=req('miniflare');
 const worker=new Miniflare({host:'127.0.0.1',port:0,cf:false,telemetry:{enabled:false},enableDevRegistry:false,
  workers:[{config:{name:'synthetic-uploader',compatibilityDate:'2026-01-01',manifest:{mainModule:'worker.js',modulesRoot:root,modules:{'worker.js':{type:'esm',contents:'export default {fetch(){return new Response("synthetic-uploader")}}'}}}},dev:{rootPath:root,outboundService:{type:'fetcher',handler:()=>{throw Error('no outbound')}}}}]});
 try{const res=await worker.dispatchFetch('http://127.0.0.1/synthetic');assert.equal(res.status,200);assert.equal(await res.text(),'synthetic-uploader');}
 finally{await worker.dispose();}
 const dir=fs.mkdtempSync(path.join(root,'synthetic-cli-home-'));
 const guard=path.join(dir,'no-network.cjs');
 fs.writeFileSync(guard,`const refuse=()=>{throw Error('SYNTHETIC_NETWORK_DENIED')};const net=require('node:net');net.Socket.prototype.connect=refuse;net.connect=refuse;net.createConnection=refuse;for(const mod of ['node:http','node:https']){const m=require(mod);m.request=refuse;m.get=refuse;}globalThis.fetch=refuse;const dns=require('node:dns');dns.lookup=refuse;dns.resolve=refuse;require('node:dgram').createSocket=refuse;\n`);
 const system=process.env.SystemRoot;
 const env={SystemRoot:system,WINDIR:system,PATH:path.dirname(process.execPath)+';'+path.join(system,'System32'),HOME:dir,USERPROFILE:dir,APPDATA:dir,LOCALAPPDATA:dir,TEMP:dir,TMP:dir,CI:'true',WRANGLER_SEND_METRICS:'false',NODE_OPTIONS:'--require '+guard};
 const r=spawnSync(process.execPath,[path.join(root,'node_modules/wrangler/bin/wrangler.js'),'--version'],{cwd:dir,env,encoding:'utf8',timeout:30000,windowsHide:true});
 assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/4\.176\.1/);assert(!r.stderr.includes('SYNTHETIC_NETWORK_DENIED'));
 console.log('LOCAL_WS_MINIFLARE_V5_AND_WRANGLER_VERSION_PASS');
})().catch(e=>{console.error(e.name,e.message);process.exitCode=1});
