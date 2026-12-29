#!/usr/bin/env python3
"""Bounded L1 contributor README verification, no network or user data."""
import re
import subprocess
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
REPO='altsun/manga-translator'
BRANCH='fork-main'
BASE='9093d057e224bbe7fe317d86277db9a77a027ddc'
RECORDS=[('jinshanshan1237', 98, '97039c8589a7380260c6042dc0c6202409b88fba', '3dce3c2eca563341d7838afeee8d85a09f869af4'), ('YousufJumani', 101, 'a85b803a33de3bcb205dc6f9c2dca1dc41fe2da1', '32871e502321809c466b0d054f6b44a39b267433'), ('YousufJumani', 107, '93689691196a03f54eba80cc3d71b00dc8e798d7', '9093d057e224bbe7fe317d86277db9a77a027ddc')]
DOCS={'README.md': ('## Contributors to this fork', '- [@jinshanshan1237](https://github.com/jinshanshan1237) — documentation on preview quality and native PNG export ([#98](https://github.com/altsun/manga-translator/pull/98)).', '- [@YousufJumani](https://github.com/YousufJumani) — English and Vietnamese editor shortcut documentation and Greek/Cyrillic automatic uppercase tests ([#101](https://github.com/altsun/manga-translator/pull/101), [#107](https://github.com/altsun/manga-translator/pull/107)).'), 'README.vi.md': ('## Người đóng góp cho fork này', '- [@jinshanshan1237](https://github.com/jinshanshan1237) — tài liệu về chất lượng preview và xuất PNG gốc ([#98](https://github.com/altsun/manga-translator/pull/98)).', '- [@YousufJumani](https://github.com/YousufJumani) — tài liệu phím tắt trình biên tập bằng tiếng Anh và tiếng Việt, cùng kiểm thử tự động viết hoa chữ Hy Lạp/Cyrillic ([#101](https://github.com/altsun/manga-translator/pull/101), [#107](https://github.com/altsun/manga-translator/pull/107)).')}
UNCHANGED={'README.en.md': '[Contributors to this fork](./README.md#contributors-to-this-fork)'}
NEW='YousufJumani'

def check(ok,reason):
    if not ok:
        raise AssertionError(reason)

def git(*args):
    return subprocess.check_output(["git","-C",str(ROOT),*args])

def baseline(path):
    return git("show",BASE+":"+path).decode("utf8").replace("\r\n","\n")

def verify(current,before,heading,anchor,newline):
    # The only permitted transformation is the additive reviewed row.
    check(current.count(newline+"\n")==1,"new contributor row must appear once")
    check(current.replace(newline+"\n","",1)==before,"historical README text changed")
    check(current.count(heading+"\n")==1,"section identity")
    check(anchor+"\n"+newline+"\n" in current,"row placement")
    section=current.split(heading+"\n",1)[1].split("\n## ",1)[0]
    entries=re.findall(r"^- \[@([^]]+)\]\(https://github\.com/([^/)]+)\)(.*)$",section,re.M)
    handles=[login for login,_,_ in entries]
    expected_handles=list(dict.fromkeys(record[0] for record in RECORDS))
    check(handles==expected_handles and len(handles)==len(set(handles)),"unique contributor identities")
    observed=[]
    for login,url_login,suffix in entries:
        check(login==url_login,"account URL identity")
        for number,repo,target in re.findall(r"\[#(\d+)\]\(https://github\.com/([^/)]+/[^/)]+)/pull/(\d+)\)",suffix):
            check(repo==REPO and number==target,"PR URL scope")
            observed.append((login,int(number)))
    check(observed==[(login,number) for login,number,_,_ in RECORDS],"exact merged PR attribution")
    check(len(observed)==len(set(observed)),"no duplicate PR")
    return True

def reject(current,before,heading,anchor,line,reason):
    try:
        verify(current,before,heading,anchor,line)
    except AssertionError as exc:
        check(str(exc)==reason,"wrong negative-control reason: "+str(exc))
    else:
        raise AssertionError("negative control accepted: "+reason)

for filename,(heading,anchor,line) in DOCS.items():
    before=baseline(filename)
    current=(ROOT/filename).read_text(encoding="utf8")
    check(verify(current,before,heading,anchor,line),"positive control")
    reject(before,before,heading,anchor,line,"new contributor row must appear once")
    reject(current.replace(line,line+"\n"+line),before,heading,anchor,line,"new contributor row must appear once")
    reject(current.replace("https://github.com/"+NEW,"https://github.com/unrelated-synthetic",1),
           before,heading,anchor,line,"new contributor row must appear once")
    reject(current.replace(line,line.replace(REPO+"/pull/","unrelated/synthetic/pull/")),
           before,heading,anchor,line,"new contributor row must appear once")
    reject(current+"\nUnexpected synthetic unrelated edit\n",before,heading,anchor,line,"historical README text changed")
    # Independently constructed mutated expected entry still must not pass
    # exact account/PR table even if it is the only inserted row.
    wrong=line.replace("https://github.com/"+NEW,"https://github.com/unrelated-synthetic")
    reject(before.replace(anchor+"\n",anchor+"\n"+wrong+"\n"),before,heading,anchor,wrong,"account URL identity")
    wrong=line.replace(REPO+"/pull/","unrelated/synthetic/pull/")
    reject(before.replace(anchor+"\n",anchor+"\n"+wrong+"\n"),before,heading,anchor,wrong,"PR URL scope")
for filename,anchor in UNCHANGED.items():
    current=(ROOT/filename).read_text(encoding="utf8")
    check(current==baseline(filename) and current.count(anchor)==1,"English redirect preserved")
for login,number,head,merged in RECORDS:
    check(re.fullmatch(r"[0-9a-f]{40}",head) and re.fullmatch(r"[0-9a-f]{40}",merged),"pinned revision")
    check(subprocess.run(["git","-C",str(ROOT),"merge-base","--is-ancestor",merged,BASE],
                         check=False).returncode==0,"merge ancestry")
print(f"L1 contributor attribution PASS; {len(DOCS)} positive, {len(DOCS)*7} reason-specific negative controls; "
      f"{len(RECORDS)} exact merged-record ancestries; {len(UNCHANGED)} unchanged README redirect(s); no network")
