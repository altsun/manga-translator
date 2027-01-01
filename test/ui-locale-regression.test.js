import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as locale from "../src/ui-locale.js";
import { validateRegionTranslation, profileValidationErrors, profileWarningKey } from "../src/translation-profile.js";

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
function slice(source, start, end) {
  const i = source.indexOf(start), j = source.indexOf(end, i);
  assert.ok(i >= 0 && j > i);
  return source.slice(i, j);
}
function exercise(source) {
  const writes = [];
  const values = new Map([["mt-theme","dark"],["mt-ui-locale","vi"]]);
  const store = { getItem: key => values.get(key), setItem(key,value) {writes.push([key,value]);values.set(key,value);} };
  const page = {width:64,height:32,regions:[],keepOriginal:true,status:"kept"};
  const chapter = {id:"ch",kind:"manual",title:"",number:null,pages:[page]};
  const state = {chapters:[chapter], pages:chapter.pages,activeChapterId:"ch",display:{fit:true,scale:1}};
  const before = JSON.stringify(state);
  const option = {value:"ch",textContent:"old"};
  const option2 = {value:"ch",textContent:"old"};
  const choice = {value:"vi", addEventListener(name, callback){assert.equal(name,"change");this.change=callback;}};
  const fit = {textContent:"old"};
  const els = {uiLocale:choice,btnTheme:{},chapterSelect:{options:[option],value:"ch"},
    chapterSelectMain:{options:[option2],value:"ch"},chapterStatus:{},btnKeepPage:{},
    btnKeepPageLabel:{},pageInfo:{},zoomSelect:{querySelector(selector){assert.equal(selector,'option[value="fit"]');return fit;}}};
  const doc={documentElement:{lang:"vi",dataset:{theme:"dark"}},querySelectorAll:()=>[]};
  const env={...locale,els,state,document:doc,localStorage:store,
    readUiLocale:()=>locale.readUiLocale(store),writeUiLocale:v=>locale.writeUiLocale(v,store),
    window:{},activePage:()=>page,activeChapter:()=>chapter,chapterMissingCount:()=>0,
    chapterPageCount:()=>1,keepOriginalEnabled:p=>p?.keepOriginal===true,pageStatus:p=>p.status};
  const code=slice(source,"function refreshIcons()", "let state = makeProject()")
    +slice(source,"function chapterLabel(", "function cleanupRecoveryWarningMessages(")
    +slice(source,"function refreshPageKeepLabels(", "function leavePageEditModes(")
    +slice(source,"function updatePageInfo(", "/* ---------------- Detection");
  runInNewContext(code+"\ninitUiLocale();",env);
  assert.deepEqual(writes,[],"locale storage writes at initialization");
  for (const [lang,label,chapterLabel,status,info,zoom,theme] of [
    ["en","Kept original","Manual · Manual chapter","1 pages","64×32px · keeping the original page · 1 pages kept as original","Fit to frame","Light background"],
    ["vi","Đang giữ gốc","Nhập tay · Chương nhập tay","1 trang","64×32px · giữ nguyên trang gốc · 1 trang giữ gốc","Vừa khung","Nền sáng"],
  ]) {
    choice.value=lang;choice.change();
    assert.equal(doc.documentElement.lang,lang);
    assert.equal(els.btnKeepPageLabel.textContent,label,"keep label");
    assert.equal(option.textContent,chapterLabel,"chapter options");assert.equal(option2.textContent,chapterLabel,"chapter options");
    assert.equal(els.chapterStatus.textContent,status);
    assert.equal(els.pageInfo.textContent,info,"page info");assert.equal(fit.textContent,zoom,"fit label");
    assert.ok(els.btnTheme.innerHTML.endsWith(theme),els.btnTheme.innerHTML);
    assert.equal(els.chapterSelect.value,"ch");assert.equal(els.chapterSelectMain.value,"ch");
    assert.equal(JSON.stringify(state),before);
  }
  assert.deepEqual(writes,[["mt-ui-locale","en"],["mt-ui-locale","vi"]],"locale storage writes");
}
test("actual locale change handler changes only locale storage and refreshes dynamic presentation",()=>{
  // The source may be checked out as LF or CRLF. Exercise each actual
  // source variant, including its own line-ending-matched mutations.
  const lf=main.replaceAll("\r\n","\n");
  assert.ok(!lf.includes("\r"),"unsupported bare CR in source");
  const crlf=lf.replaceAll("\n","\r\n");
  assert.ok(main===lf || main===crlf,"unexpected mixed source line endings");
  const mutations=[
    ['renderThemeLabel(document.documentElement.dataset.theme === "dark" ? "dark" : "light");','applyTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");',"locale storage writes"],
    ['  refreshChapterLocale();\n  refreshPageKeepLabels();','  refreshPageKeepLabels();',"chapter options"],
    ['  refreshPageKeepLabels();\n  updatePageInfo();','  updatePageInfo();',"keep label"],
    ['  updatePageInfo();\n  const fit','  const fit',"page info"],
    ['if (fit) fit.textContent = uiTextIn(null, "vua-khung-3");','void fit;',"fit label"],
  ];
  // Reproduce the original Windows failure: a literal LF multiline
  // anchor is present once in LF but absent from CRLF.
  assert.equal(lf.split(mutations[1][0]).length,2);
  assert.equal(crlf.split(mutations[1][0]).length,1);
  for(const [source,eol] of [[lf,"\n"],[crlf,"\r\n"]]){
    exercise(source);
    for(const [old,changed,reason] of mutations){
      const anchor=old.replaceAll("\n",eol);
      const replacement=changed.replaceAll("\n",eol);
      assert.equal(source.split(anchor).length,2,"exactly one mutation target");
      const mutant=source.replace(anchor,replacement);
      assert.notEqual(mutant,source,"mutation must alter actual source");
      assert.throws(()=>exercise(mutant),error=>error?.name==="AssertionError"&&error.message.includes(reason),reason);
    }
  }
});

test("canonical warnings retain exact literal arguments, scope and identity in both locales",()=>{
  const region={source:"A",text:"C",speakerId:"a",listenerId:"b",appliedSelfTerm:"wrong",appliedAddressTerm:"bad"};
  const profile={characters:[{id:"a",name:"A"},{id:"b",name:"B"}],addressRules:[
    {id:"rule",label:"Rule",speakerId:"a",listenerId:"b",selfTerm:"self",addressTerm:"other",enforcement:"locked"}
  ]};
  const glossary=[{src:"A",dst:"B",enforcement:"locked"}];
  const input={region,profile,glossary,chapterNumber:1};
  const before=JSON.stringify(input), results=[];
  for(const lang of ["vi","en"]) {
    locale.setActiveUiLocale(lang);
    const warnings=validateRegionTranslation(input);
    assert.deepEqual(warnings.map(w=>w.message),[
      "Thuật ngữ khóa cứng “A” phải dùng “B”.",
      "Cách tự xưng “wrong” trái quy tắc khóa cứng (self).",
      "Cách gọi “bad” trái quy tắc khóa cứng (other).",
    ]);
    results.push(warnings.map(profileWarningKey));
    const invalid={...profile,addressRules:[{...profile.addressRules[0],startChapter:9,endChapter:2}]};
    assert.deepEqual(profileValidationErrors(invalid),["Quy tắc “Rule”: chương bắt đầu lớn hơn chương kết thúc."]);
    const conflicting={...profile,addressRules:[profile.addressRules[0],{...profile.addressRules[0],id:"two"}]};
    const conflict=validateRegionTranslation({...input,profile:conflicting,glossary:[]});
    assert.equal(conflict[0].message,"Nhiều quy tắc xưng hô cùng độ cụ thể đang chồng lấn.");
    results.at(-1).push(profileWarningKey(conflict[0]));
    assert.equal(JSON.stringify(input),before);
  }
  assert.deepEqual(results[0],results[1]);
  locale.setActiveUiLocale("vi");
});

test("the actual old canonical placeholder and locale-dependent identity defects reject literal oracle", async()=>{
  const url=new URL("../src/translation-profile.js",import.meta.url);
  const source=readFileSync(url,"utf8").replace(/from "(\.\/[^"]+)"/g,(_,p)=>'from '+JSON.stringify(new URL(p,url).href));
  const anchors=[
    ['uiTemplateCanonical("thuat-ngu-khoa-cung-0-phai-dung-1", entry.src, entry.dst)','uiTemplateCanonical("thuat-ngu-khoa-cung-0-phai-dung-1", undefined, entry.src, entry.dst)'],
    ['message: uiTextCanonical("nhieu-quy-tac-xung-ho-cung-do-cu-the-dang-chong-"),','message: uiTextIn(null, "nhieu-quy-tac-xung-ho-cung-do-cu-the-dang-chong-"),'],
  ];
  for(const [i,[old,changed]] of anchors.entries()) {
    assert.equal(source.split(old).length,2);
    const mutant=await import("data:text/javascript,"+encodeURIComponent(source.replace(old,changed)));
    const profile={characters:[{id:"a",name:"A"},{id:"b",name:"B"}],addressRules:[
      {id:"one",speakerId:"a",listenerId:"b",selfTerm:"self",addressTerm:"other",enforcement:"locked"},
      {id:"two",speakerId:"a",listenerId:"b",selfTerm:"self",addressTerm:"other",enforcement:"locked"},
    ]};
    const input={profile,region:{source:"A",text:"C",speakerId:"a",listenerId:"b"},glossary:[{src:"A",dst:"B",enforcement:"locked"}]};
    locale.setActiveUiLocale("en");
    const correct=validateRegionTranslation(input), actual=mutant.validateRegionTranslation(input);
    assert.equal(actual.length,correct.length); // valid path remains reachable
    assert.throws(()=>assert.equal(actual[i].message,correct[i].message),{name:"AssertionError"});
  }
  locale.setActiveUiLocale("vi");
});

test("all remaining canonical warning call sites have independent literal witnesses",()=>{
  const characters=[{id:"a",name:"A"},{id:"b",name:"B"}];
  const rule={id:"r",label:"Rule",speakerId:"a",listenerId:"b",selfTerm:"tớ",addressTerm:"cậu",enforcement:"locked"};
  for(const lang of ["vi","en"]){
    locale.setActiveUiLocale(lang);
    const invalid={characters,addressRules:[{...rule,speakerId:"unknown-a",listenerId:"unknown-b",selfTerm:"",addressTerm:""}]};
    assert.deepEqual(profileValidationErrors(invalid),[
      "Quy tắc “Rule”: không tìm thấy người nói.",
      "Quy tắc “Rule”: không tìm thấy người nghe.",
      "Quy tắc “Rule” cần ít nhất một cách tự xưng hoặc gọi người nghe.",
      "Quy tắc khóa cứng “Rule” cần đủ cả tự xưng và cách gọi.",
    ]);
    assert.deepEqual(profileValidationErrors({characters,addressRules:[rule,{...rule,id:"r2",label:"Other"}]}),[
      "Hai quy tắc cùng phạm vi đang chồng lấn: “Rule” và “Other”.",
    ]);
    const profile={characters,addressRules:[rule]};
    const manual={manual:true,speakerId:"a",listenerId:"b",source:"I owe you",text:"Tao nợ mày"};
    assert.deepEqual(validateRegionTranslation({profile,region:manual}).map(w=>w.message),[
      "Cách tự xưng “tao” trái quy tắc khóa cứng (tớ).",
      "Cách gọi người nghe “mày” trái quy tắc khóa cứng (cậu).",
    ]);
    assert.deepEqual(validateRegionTranslation({profile,region:{...manual,text:"“Chưa rõ"}}).map(w=>w.message),[
      "Chưa xác minh cách tự xưng sau khi sửa bản dịch.",
      "Chưa xác minh cách gọi người nghe sau khi sửa bản dịch.",
    ]);
  }
  locale.setActiveUiLocale("vi");
});
