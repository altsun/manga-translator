import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wrapText } from "../../src/regions.js";

// Finite independent oracle: literal eligible boundaries for the two known
// name spellings (mi-ya-ko-no-jo-u; mi-ya-ko-no), and every letter boundary
// with >=3 letters per side for a non-romaji synthetic stem. The remaining
// suffix pieces are deliberately short, so there is at most one new cut.
const fixtures = [
  { stem:"Miyakonojou",separator:"-",suffix:"san",cuts:[4,6,8] },
  { stem:"MIYAKONO",separator:"-",suffix:"JOU-SAN.",cuts:[4] },
  { stem:"Miyakonojou",separator:"\u2010",suffix:"san.",cuts:[4,6,8] },
  { stem:"abcdefghij",separator:"-",suffix:"xyz",cuts:[3,4,5,6,7] },
  { stem:"abcdefg",separator:"-",suffix:"san",cuts:[] },
  { stem:"\u041f\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u0438\u0435",separator:"-",suffix:"\u043c\u0438\u0440.",cuts:[] },
];
const meter=(letter,hyphen)=>({measureText(text){return {width:[...text].reduce(
  (total,ch)=>total+(ch==="-"||ch==="\u2010"?hyphen:letter),0)}}});
function verify(implementation){
  let worlds=0,admit=0,refuse=0,ordinary=0;
  for(const {stem,separator,suffix,cuts} of fixtures)
  for(const letter of [5,8,10])for(const hyphen of [3,5,7])
  for(const width of [20,30,35,40,45,50,60,70,80,100,120,150]){
    const ctx=meter(letter,hyphen),raw=stem+separator+suffix;
    const widthOf=t=>ctx.measureText(t).width;
    const eligible=cuts.filter(c=>widthOf(stem.slice(0,c)+"-")<=width&&
      widthOf(stem.slice(c)+separator)<=width);
    const added=eligible.map(c=>stem.slice(0,c)+"-"+stem.slice(c)+separator+suffix);
    const output=implementation(ctx,[raw],width,true),joined=output.join("");
    if(widthOf(stem+separator)>width&&eligible.length){
      assert.ok(added.includes(joined),"feasible legal fragment cut selected");
      assert.ok(output.every(line=>widthOf(line)<=width),"all lines fit finite-width oracle");
      assert.ok(eligible.some(c=>output[0]===stem.slice(0,c)+"-"),
        "inserted separator is at an admitted line boundary");
      admit++;
    }else{
      assert.equal(joined,raw,"no unexpected extra hyphen, dropped glyph or punctuation");
      if(widthOf(stem+separator)>width)refuse++;else ordinary++;
    }
    assert.equal(implementation(ctx,[raw],width,false).join(""),raw,
      "ordinary/manual wrapping never inserts a separator");
    worlds++;
  }
  // Unmatched hyphens are not trusted terminal compound separators; a
  // seven-letter stem cannot use its literal separator as an eighth letter.
  for(const raw of ["abcdefghij-","-abcdefghij","abcdefg-san","abc--defghij"])
    assert.equal(implementation(meter(10,5),[raw],45,true).join(""),raw);
  // Destination band, not just current band, must admit the right half.
  const ctx=meter(10,5);
  assert.equal(implementation(ctx,["MIYAKONO-JOU-SAN."],i=>[45,25,80,80][i]??0,true).join(""),
    "MIYAKONO-JOU-SAN.");
  assert.deepEqual(implementation(ctx,["MIYAKONO-JOU-SAN."],i=>[45,45,80,80][i]??0,true),
    ["MIYA-","KONO-","JOU-SAN."]);
  // At the new UTF-16 work cap, a long generic Latin fragment can split;
  // one unit beyond it preserves the old whole fragment (no new work).
  for(const length of [128,129]){
    const stem="b".repeat(length-1),raw=stem+"-san";
    const joined=implementation(meter(1,1),[raw],70,true).join("");
    if(length===128)assert.equal(joined.replace(/^b+-/,m=>m.slice(0,-1)),raw);
    else assert.equal(joined,raw,"over-budget fragment remains indivisible");
  }
  assert.ok(admit&&refuse&&ordinary,"non-vacuous valid, refused and unchanged worlds");
  return {worlds,admit,refuse,ordinary};
}
const result=verify(wrapText);
const url=new URL("../../src/regions.js",import.meta.url);
const canonical=readFileSync(url,"utf8").replaceAll("\r\n","\n");
const mutations=[
  ["place(part, allowHyphenation && part.length <= MAX_COMPOUND_FRAGMENT_LENGTH &&\n        LATIN_COMPOUND_FRAGMENT.test(part), index < parts.length - 1);","place(part);"],
  ["LATIN_COMPOUND_FRAGMENT.test(part)","true"],
  ["part.length <= MAX_COMPOUND_FRAGMENT_LENGTH","true"],
  ["const contentLength = units.length - (compoundEnd ? 1 : 0);","const contentLength = units.length;"],
  ["const right = units.slice(cut).join(\"\");","const right = units.slice(cut, compoundEnd ? -1 : undefined).join(\"\");"],
];
for(const [label,source] of [["LF",canonical],["CRLF",canonical.replaceAll("\n","\r\n")]]){
  for(const [old,replacement] of mutations){
    const clean=source.replaceAll("\r\n","\n");
    assert.equal(clean.split(old).length,2,"unique non-vacuous actual source mutation");
    const code=clean.replace(old,replacement).replace(/from "(\.\/[^"]+)"/g,
      (_,specifier)=>`from "${new URL(specifier,url)}"`);
    const execution=label==="CRLF"?code.replaceAll("\n","\r\n"):code;
    assert.equal(execution.replaceAll("\r\n","\n"),code,"canonical mutant identity");
    if(label==="CRLF"){
      assert.notEqual(execution,code,"CRLF execution bytes must differ from LF");
      assert.ok(execution.includes("\r\n")&&!execution.replaceAll("\r\n","").includes("\n"),
        "all actual execution line endings are CRLF");
    }else assert.ok(execution.includes("\n")&&!execution.includes("\r"),"actual LF execution bytes");
    const changed=await import(`data:text/javascript;base64,${Buffer.from(execution).toString("base64")}#${label}`);
    assert.throws(()=>verify(changed.wrapText),assert.AssertionError,"actual mutant must violate finite oracle");
  }
}
console.log("Compound-name wrap:",JSON.stringify(result),"five actual mutants x LF/CRLF rejected.");
