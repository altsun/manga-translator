import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,mkdir,writeFile,rm,rmdir,realpath,symlink,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {fixtureRoutes} from '../verification/cleanup-baseline/fixture-routes.mjs';
import {projectFixtureHtml} from '../verification/fixture-html.mjs';
import {verifyGeneratedHtml} from '../verification/offline-page-check/check.mjs';
const root=new URL('../',import.meta.url);
const index=readFileSync(new URL('index.html',root),'utf8');
// Independent literal public generated envelope, not a generated HTML artifact.
const PREFIX="<!doctype html><html lang=vi><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none'; script-src 'sha256-DIGEST' blob:; connect-src 'none'; img-src 'none'; style-src 'none'; object-src 'none'; worker-src 'none'; child-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'\"><title>Kiểm tra Manga Translator ngoại tuyến</title><h1>Kiểm tra trang 13–14 (chỉ đọc, ngoại tuyến)</h1><p>Mở file HTML này trong Chrome. Cậu có thể ngắt Wi-Fi để yên tâm hơn, nhưng không bắt buộc. Chọn file .mtproj đang có; không cần xuất file mới. Không tải ảnh lên, lưu sửa đổi, hay gọi AI.</p><p>Kết quả chỉ là số đo mặt nạ và tái tạo phẳng ở từng vùng độc lập. Không đánh giá khỏi lem/chất lượng thật khi thiếu nhãn độc lập; không đo ảnh JPEG/WebP, vùng chồng, lớp cọ hoặc đường chạy model.</p><label>File dự án <input id=project type=file accept=.mtproj></label><pre id=result role=status></pre><p>Mã nguồn Manga Translator cố định tại ff54c5c5c6ec8f2c33f99110f9c7a78c423d5bba</p>";
const makeHtml=(body='console.log("synthetic");')=>PREFIX.replace('DIGEST',createHash('sha256').update(body).digest('base64'))+'<script>'+body+'</script></html>';
async function mutated(file,old,replacement){
 const src=readFileSync(new URL(file,root),'utf8');assert.equal(src.split(old).length,2);
 return import('data:text/javascript,'+encodeURIComponent(src.replace(old,replacement)));
}
test('fixture projection preserves known application assets and rejects unexpected markup',async()=>{
 const actual=projectFixtureHtml(index),withStub=projectFixtureHtml(index,{lucide:true});
 // The independent literal oracle describes whole approved resource tags,
 // not substring absence or a general HTML sanitizer.
 const expectedFont='https://fonts.googleapis.com/css2?family=Baloo+2:wght@400;700&family=Be+Vietnam+Pro:wght@400;600;700&family=Comic+Neue:wght@400;700&family=Fuzzy+Bubbles:wght@400;700&family=Itim&family=M+PLUS+Rounded+1c:wght@400;700&family=Mali:wght@400;700&family=Noto+Sans:wght@400;600;700&family=Noto+Sans+JP:wght@400;700&family=Nunito:wght@400;700&family=Pangolin&family=Patrick+Hand&family=Playpen+Sans:wght@400;700&family=Quicksand:wght@400;700&family=Shantell+Sans:wght@400;700&display=swap';
 const removed=[
  '<link rel="preconnect" href="https://fonts.googleapis.com" />',
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />',
  `<link
    href="https://fonts.googleapis.com/css2?family=Baloo+2:wght@400;700&family=Be+Vietnam+Pro:wght@400;600;700&family=Comic+Neue:wght@400;700&family=Fuzzy+Bubbles:wght@400;700&family=Itim&family=M+PLUS+Rounded+1c:wght@400;700&family=Mali:wght@400;700&family=Noto+Sans:wght@400;600;700&family=Noto+Sans+JP:wght@400;700&family=Nunito:wght@400;700&family=Pangolin&family=Patrick+Hand&family=Playpen+Sans:wght@400;700&family=Quicksand:wght@400;700&family=Shantell+Sans:wght@400;700&display=swap"
    rel="stylesheet"
    crossorigin="anonymous"
  />`,
  '<script crossorigin="anonymous" src="https://cdn.jsdelivr.net/npm/lucide@1.54.0/dist/umd/lucide.min.js"></script>'
 ];
 function expectedProjection(input, tags=removed){
  let result=input.replaceAll('\r\n','\n');
  for(const tag of tags){
   const pieces=result.split(tag);assert.equal(pieces.length,2);
   result=pieces.join('');
  }
  return result;
 }
 const expected=expectedProjection(index);
 assert.equal(actual.fontHref,expectedFont);
 assert.equal(actual.html,expected);
 for(const tag of removed){
  const incomplete=expectedProjection(index,removed.filter(x=>x!==tag));
  assert.notEqual(incomplete,expected);
  assert.throws(()=>assert.equal(incomplete,actual.html));
 }
 assert.equal(withStub.html.replace('<script src="/fixture-lucide.js"></script>',''),actual.html);
 for(const branch of ['google++;remove.push(t);continue;','gstatic++;remove.push(t);continue;','font++;remove.push(t);continue;','cdn++;remove.push(t);continue;']){
  const omitted=await mutated('verification/fixture-html.mjs',branch,branch.replace('remove.push(t);',''));
  assert.throws(()=>assert.equal(omitted.projectFixtureHtml(index).html,expected));
  assert.equal(omitted.projectFixtureHtml(index).fontHref,expectedFont);
 }

 const negatives=[
  index.replace('</head>','<link rel="stylesheet" href="https://example.invalid/fixture.css"></head>'),
  index.replace('</head>','<script src="./src/extra.js"></script></head>'),
  index.replace('</head>','<meta http-equiv="refresh" content="1"></head>'),
  index.replace('</head>','<base href="./"></head>'),
  index.replace('rel="preconnect"','rel="preconnect" rel="stylesheet"'),
  index.replace('https://fonts.gstatic.com','https://example.invalid'),
  index.replace('localStorage.getItem','localStorage.invalid'),
  index.replace('<img id="pageImg"','<img src="fixture.png" id="pageImg"'),
  index.replace('</head>','<link'),
  index.replace('</head>',''),
  index.replace('</head>','</head></head>'),
  index.replace('<script type="module" src="./src/main.js"></script>','')];
 for(const html of negatives)assert.throws(()=>projectFixtureHtml(html));
 assert.throws(()=>projectFixtureHtml(index.replace('</head>','<link rel="preconnect" href="https://fonts.googleapis.com" /></head>')));
 const m=await mutated('verification/fixture-html.mjs','[google,gstatic,font,cdn,theme,main,style].some(n=>n!==1)','false');
 assert.doesNotThrow(()=>m.projectFixtureHtml(index.replace('</head>','<link rel="preconnect" href="https://fonts.googleapis.com" /></head>')));
 assert.equal(m.projectFixtureHtml(index).html,actual.html);
 const commentNegative=['<!-- harmless --!><p>text</p><!-- -->','<!-- nested <!-- inner -->','<!-->text<!-- -->','<!--->text<!-- -->','<!-- harmless -- text -->'];
 for(const comment of commentNegative)assert.throws(()=>projectFixtureHtml(index.replace('</head>',comment+'</head>')));
 assert.doesNotThrow(()=>projectFixtureHtml(index.replace('</head>','<!-- harmless comment --> </head>')));
 const cm=await mutated('verification/fixture-html.mjs',"if(comment.startsWith('>')||comment.startsWith('->')||comment.includes('<!--')||comment.includes('--')||comment.endsWith('<!-'))fail();",'void 0;');
 assert.doesNotThrow(()=>cm.projectFixtureHtml(index.replace('</head>',commentNegative[0]+'</head>')));
 assert.equal(cm.projectFixtureHtml(index).html,actual.html);

});
test('strict generated envelope binds the exact public CSP and one script',async()=>{
 const good=makeHtml();assert.equal(verifyGeneratedHtml(good).script,'console.log("synthetic");');
 const negatives=[good.replace('<h1>','<h2>'),good.replace("connect-src 'none'",'connect-src https:'),
  good.replace('type=file','type=text'),good.replace('</label>','</label><img>'),
  good.replace('</html>','<p>extra</p></html>'),good.replace('synthetic','different'),
  makeHtml('console.log("</script>");'),good.replace('<script>','<script type="module">'),
  good.replace('<script>','<script><script>')];
 for(const html of negatives)assert.throws(()=>verifyGeneratedHtml(html));
 const m=await mutated('verification/offline-page-check/check.mjs',"assert.equal(normalized,EXPECTED_PREFIX,'unexpected generated markup or CSP policy');",'void 0;');
 assert.doesNotThrow(()=>m.verifyGeneratedHtml(negatives[0]));
 assert.equal(m.verifyGeneratedHtml(good).script,verifyGeneratedHtml(good).script);
});
test('prevalidated route map has exact keys and fixed workspace assets',async t=>{
 const dir=await realpath(await mkdtemp(join(tmpdir(),'mt-verifier-routes-')));
 try{
  for(const sub of ['src','src/sub','verification/cleanup-baseline','verification/formal','node_modules/jszip/dist'])await mkdir(join(dir,sub),{recursive:true});
  for(const file of ['src/a.js','src/sub/b.mjs','src/ignore.css','verification/cleanup-baseline/probe.mjs','verification/formal/workspace-page-id-probe.mjs','node_modules/jszip/dist/jszip.min.js'])await writeFile(join(dir,file),'synthetic');
  const ordinary=await fixtureRoutes(dir),workspace=await fixtureRoutes(dir,true);
  assert.deepEqual([...ordinary.keys()].sort(),['/src/a.js','/src/sub/b.mjs','/verification/cleanup-baseline/probe.mjs']);
  assert.deepEqual([...workspace.keys()].sort(),[...ordinary.keys(),'/verification/formal/workspace-page-id-probe.mjs','/vendor/jszip-3.10.2-jszip.min.js'].sort());
  for(const k of ['/src/missing.js','/src/%61.js','/src/a.js?x=1','/vendor/jszip-3.10.2-jszip.min.js'])assert.equal(ordinary.get(k),undefined);
  const m=await mutated('verification/cleanup-baseline/fixture-routes.mjs','if(workspace){','if(true){');
  assert.equal((await m.fixtureRoutes(dir)).size,workspace.size);assert.equal((await m.fixtureRoutes(dir,true)).size,workspace.size);
  await mkdir(join(dir,'src/fake.js'));
  await assert.rejects(()=>fixtureRoutes(dir));
  await rmdir(join(dir,'src/fake.js'));
  try{await symlink(join(dir,'src/a.js'),join(dir,'src/alias.js'),'file');}
  catch(e){if(e.code==='EPERM'||e.code==='EACCES'){t.diagnostic('symlink witness NOT RUN: host permission');return;}throw e;}
  await assert.rejects(()=>fixtureRoutes(dir));
 }finally{await rm(dir,{recursive:true,force:false});}
});

test('hosted diagnostic staging copies the complete verifier and importing it is inert',async()=>{
 const files=['build.mjs','core.js','diagnostic.js','check.mjs','check-chrome.mjs'];
 const workflow=readFileSync(new URL('.github/workflows/ci.yml',root),'utf8');
 assert.ok(workflow.includes('cp verification/offline-page-check/{'+files.join(',')+'} "$staging/"'));
 const dir=await realpath(await mkdtemp(join(tmpdir(),'mt-verifier-staging-')));
 try{
  for(const file of files)await copyFile(new URL('verification/offline-page-check/'+file,root),join(dir,file));
  const checker=pathToFileURL(join(dir,'check.mjs')).href;
  const run=()=>spawnSync(process.execPath,['--input-type=module','-e','const m=await import('+JSON.stringify(checker)+');if(typeof m.verifyGeneratedHtml!=="function")throw Error("missing verifier");'],{cwd:dir,encoding:'utf8'});
  const good=run();assert.equal(good.status,0,good.stderr);assert.equal(good.stdout,'');
  const file=join(dir,'check.mjs');
  await writeFile(file,'import "./html-envelope.mjs";\n'+readFileSync(file,'utf8'));
  const bad=run();assert.notEqual(bad.status,0);assert.match(bad.stderr,/ERR_MODULE_NOT_FOUND/);
 }finally{await rm(dir,{recursive:true,force:false});}
});
