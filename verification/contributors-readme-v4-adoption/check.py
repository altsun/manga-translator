"""Offline, exact Manga Translator fork V4 adoption receipt. All network behavior is mocked."""
from __future__ import annotations

import argparse
import base64
import hashlib
import itertools
import json
from pathlib import Path
import subprocess
import types
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
BASE = "bcbac4650862ab39b94381d4c1464b69995e3118"
PIN = "2651b5e5a634947c759a4534d78b4f9a7813f5cb"
WORKFLOW_BLOB = "86653ca430f0d792d247169bb8cb61863900aadd"
FIXTURE_BLOB = "6bce0c0f239e7702868619a27257cff102d62e6d"
REPO, RID = "altsun/manga-translator", 1469579118
PATHS = ("README.md", "README.vi.md")
ACK = b"<!-- agent-ops:contributors:acknowledged-ids=203031792,343280189 -->"
START = b"<!-- agent-ops:contributors:start -->"
END = b"<!-- agent-ops:contributors:end -->"
MARKERS = b"\n".join((ACK, START, END, b"", b""))
BODY = b"- [@ziYou-cc](https://github.com/ziYou-cc) ([#117](https://github.com/altsun/manga-translator/pull/117)) <!-- contributor-id:225318095 -->"
BASE_HASHES = {
    "README.md": "29047326d68a01576dfdb25a11e2225596a5dab2c74c71511d096c96421f4506",
    "README.vi.md": "7e68361871a9ed6c6ca2a318d760233b8d799d62c131cb1a2619b0106ebf4e38",
}
ADOPTED_HASHES = {
    "README.md": "1a5f5dc9a6ce0760d5c798fef575e6bdfbfa4e4ccf225d35f887b7c0706ae5fe",
    "README.vi.md": "043ec36eb11a1a4ceb2cec3e7b2689cdee2ed3b852997bf4140a4e86fd61a9aa",
}
EXPECTED_AUTHORS = {
    343280189: ("jinshanshan1237", 98), 203031792: ("YousufJumani", 101),
    225318095: ("ziYou-cc", 117),
}
PREDICATES = (
    "github.repository == 'altsun/manga-translator'",
    "github.repository_id == '1469579118'",
    "github.ref == 'refs/heads/fork-main'",
    "github.event_name == 'workflow_dispatch'",
    "github.actor_id == '23631165'",
    "github.triggering_actor == 'altsun'",
    "github.run_attempt == '1'",
)
MODE = "(toJSON(inputs.write_pr) == 'false' || (toJSON(inputs.write_pr) == 'true' && vars.MT_CONTRIBUTOR_WRITER_PILOT_SHA == github.sha))"


def require(ok, why):
    if not ok:
        raise ValueError(why)


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args])


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def blob(raw):
    return hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()


def check_caller(text):
    guard = "    if: ${{ " + " && ".join((*PREDICATES, MODE)) + " }}"
    expected = [
        "name: Contributors README one-time pilot", "on:", "  workflow_dispatch:",
        "    inputs:", "      write_pr:",
        "        description: Explicitly propose one contributor README draft PR",
        "        type: boolean", "        required: true", "        default: false",
        "permissions: {}", "jobs:", "  pilot:", guard, "    permissions:",
        "      contents: write", "      pull-requests: write",
        "    uses: altsun/agent-ops/.github/workflows/contributors-readme.yml@" + PIN,
        "    with:", "      write_pr: ${{ toJSON(inputs.write_pr) == 'true' }}",
    ]
    require(text.splitlines() == expected, "caller_scope_or_pin")


def caller_controls(text):
    check_caller(text)
    # Abstract typed condition, not a GitHub expression evaluator. Independent
    # oracle enumerates exactly three valid mode/flag combinations when all
    # seven identity/event predicates hold.
    model_accept = set()
    oracle = {( (True,)*7, mode, flag) for mode, flag in (("false",0),("false",1),("true",1))}
    for bits, mode, flag in itertools.product(itertools.product((False,True),repeat=7),
                                             ("false","true","string","null"), (0,1)):
        if all(bits) and (mode=="false" or (mode=="true" and flag==1)):
            model_accept.add((bits,mode,flag))
    require(model_accept==oracle, "gate_oracle")
    changes = [(x+" && ", "") for x in PREDICATES] + [
        ("vars.MT_CONTRIBUTOR_WRITER_PILOT_SHA == github.sha", "true"),
        (PIN, "main"), ("default: false","default: true"),
        ("  workflow_dispatch:","  schedule:\n    - cron: '0 0 * * *'\n  workflow_dispatch:"),
        ("permissions: {}","permissions: write-all"),
    ]
    for old,new in changes:
        require(text.count(old)==1, "caller_mutation_anchor")
        try: check_caller(text.replace(old,new,1))
        except ValueError as e: require(str(e)=="caller_scope_or_pin","caller_mutation_reason")
        else: raise ValueError("caller_mutation_survived")
    return {"worlds":1024,"admitted":3,"fp":0,"fn":0,"mutants":len(changes)}


def source_bytes(central):
    path = ".github/workflows/contributors-readme.yml"
    raw = git(central,"show",PIN+":"+path)
    require(blob(raw)==WORKFLOW_BLOB,"central_workflow_blob")
    mark = b"          python3 - <<'PY'\n"
    require(raw.count(mark)==1,"central_script_marker")
    lines=raw.split(mark)[1].splitlines()
    require(lines[-1]==b"          PY" and all(not x or x.startswith(b"          ") for x in lines[:-1]),"central_script_boundary")
    source=b"\n".join(x[10:] if x else b"" for x in lines[:-1])+b"\n"
    f=git(central,"show",PIN+":verification/contributors-readme/check.py")
    require(blob(f)==FIXTURE_BLOB,"central_fixture_blob")
    return source, f


def load(source, name):
    ns=types.ModuleType(name)
    ns.__file__=__file__
    exec(compile(source,name,"exec"),ns.__dict__)
    return ns


def exact_readmes():
    adopted={}
    for path in PATHS:
        old=git(ROOT,"show",BASE+":"+path)
        new=git(ROOT,"show",":"+path)
        require(digest(old)==BASE_HASHES[path] and digest(new)==ADOPTED_HASHES[path],"exact_readme_identity")
        require(new.count(MARKERS)==1 and new.replace(MARKERS,b"",1)==old,"historical_bytes")
        # The acknowledged links are literal known-answer pairs from the
        # independently observed merged PR author census, not inferred IDs.
        for login,num in (("jinshanshan1237",98),("YousufJumani",101)):
            require(f"https://github.com/{login}".encode() in old and
                    f"https://github.com/{REPO}/pull/{num}".encode() in old,"historical_link")
        adopted[path]=new
    return adopted


def exercise(source, fixture_source, adopted):
    gen=load(source,"pinned_v4")
    fix=load(fixture_source,"pinned_central_fixture")
    fix.REPO,fix.RID,fix.BASE=REPO,RID,BASE
    require(gen.REPOS[REPO]==(RID,"fork-main",True,PATHS),"central_scope")
    want={p:raw.replace(START+b"\n"+END,START+b"\n"+BODY+b"\n"+END,1) for p,raw in adopted.items()}
    ns=gen.__dict__

    class MTFixture(fix.Fixture):
        def __init__(self, docs, **kw):
            super().__init__(ns, **kw)
            self.docs=dict(docs)
            self.rows=[fix.row(num,uid,login) for uid,(login,num) in EXPECTED_AUTHORS.items()]
            self.rows += [fix.row(107,203031792,"YousufJumani"),fix.row(1,23631165,"altsun"),
                          fix.row(2,901,"robot-user","Bot"),fix.row(3,902,"excluded",merged=False)]
            self.rows.sort(key=lambda r:r["number"])
            for row in self.rows:
                row["base"]["ref"]="fork-main"

        def preflight_read(self, stage, repo):
            data=super().preflight_read(stage,repo)
            if stage=="repository" and "data" in data:
                data["data"]["repository"]["defaultBranchRef"]["name"]="fork-main"
            return data

        def request(self, route, method="GET", body=None, missing=False):
            path=urlsplit(route).path
            if method=="GET" and path==f"/repos/{REPO}":
                data,link=super().request(route,method,body,missing)
                data.update(fork=self.fault!="wrong_fork",default_branch="fork-main")
                return data,link
            if method=="GET" and path.endswith("/git/ref/heads/fork-main"):
                data,link=super().request(route.replace("/git/ref/heads/fork-main","/git/ref/heads/main"),method,body,missing)
                data["ref"]="refs/heads/fork-main"
                return data,link
            if method=="POST" and path==f"/repos/{REPO}/pulls":
                require(body["head"]=="automation/contributors-readme" and body["base"]=="fork-main"
                        and body["draft"] is True,"fork_draft_destination")
                self.writes.append((method,path,body))
                return {"number":100,"draft":True,"head":{"sha":fix.COMMIT,"ref":"automation/contributors-readme","repo":{"id":RID}},
                        "base":{"ref":"fork-main","repo":{"id":RID}}},""
            if method=="GET" and path.endswith("/git/trees/"+fix.TREE):
                return {"sha":fix.TREE,"truncated":False,"tree":[
                    {"path":p,"type":"blob","mode":"100644","sha":blob(raw)}
                    for p,raw in self.docs.items()]},""
            for p,raw in self.docs.items():
                if method=="GET" and path.endswith("/contents/"+p):
                    return {"type":"file","path":p,"encoding":"base64","sha":blob(raw),
                            "size":len(raw),"content":base64.b64encode(raw).decode()},""
            if method=="POST" and path=="/graphql":
                self.writes.append((method,path,body))
                q=body["variables"]["input"]
                require(self.branch==BASE and q["expectedHeadOid"]==BASE and
                        q["branch"]=={"repositoryNameWithOwner":REPO,"branchName":"automation/contributors-readme"},
                        "commit_identity")
                self.additions={a["path"]:base64.b64decode(a["contents"]) for a in q["fileChanges"]["additions"]}
                require(len(q["fileChanges"]["additions"])==2 and self.additions==want,"atomic_bilingual_commit")
                self.branch=fix.COMMIT
                return {"data":{"createCommitOnBranch":{"commit":{"oid":fix.COMMIT}}}},""
            data,link=super().request(route,method,body,missing)
            if (method=="GET" and path==f"/repos/{REPO}/pulls"
                    and "state=open" in urlsplit(route).query and isinstance(data,list)):
                for row in data:
                    if "base" in row:
                        row["base"]["ref"]="fork-main"
            return data,link

    def run(f, write):
        return gen.reconcile(f,REPO,"workflow_dispatch","refs/heads/fork-main",BASE,write)
    f=MTFixture(adopted)
    require(gen.census(f.rows,RID,"fork-main")[1]==EXPECTED_AUTHORS,"literal_eligible_author_set")
    require(run(f,False)=={"status":"PREVIEW","contributors":3,"files":2} and not f.writes,"preview_zero_writes")
    f=MTFixture(adopted)
    result=run(f,True)
    require(result=={"status":"PR_CREATED","contributors":3,"files":2,"pr":100}
            and [x[:2] for x in f.writes]==[("POST",f"/repos/{REPO}/git/refs"),("POST","/graphql"),("POST",f"/repos/{REPO}/pulls")]
            and f.additions==want,"ordered_bilingual_write")
    f=MTFixture(want)
    require(run(f,True)=={"status":"NO_CHANGE","contributors":3,"files":0} and not f.writes,"no_change_replay")
    bad_docs=[
        {**adopted,"README.vi.md":adopted["README.vi.md"].replace(END,b"")},
        {**adopted,"README.md":adopted["README.md"].replace(ACK,ACK+b"\n"+ACK)},
        {**adopted,"README.vi.md":adopted["README.vi.md"].replace(b"203031792,343280189",b"203031792,999999999")},
        {**adopted,"README.vi.md":adopted["README.vi.md"].replace(START+b"\n",START+b"\r\n")},
    ]
    reasons=("ack_marker_inside_generated_block","missing_or_duplicate_ack_marker",
             "acknowledged_author_unverified","mixed_readme_line_endings")
    for docs,reason in zip(bad_docs,reasons):
        f=MTFixture(docs)
        try: run(f,True)
        except gen.Hold as e: require(str(e)==reason and not f.writes,"negative_bilingual_reason:"+str(e))
        else: raise ValueError("negative_bilingual_admitted")
    for mode,reason in (("duplicate","duplicate_pr"),("unknown_author","author_unknown"),("open_overlap","open_pr_readme_overlap")):
        # Unknown-author in central fixture replaces first merged owner row.
        f=MTFixture(adopted,fault=mode)
        try: run(f,True)
        except gen.Hold as e: require(str(e)==reason and not f.writes,"negative_census_reason:"+str(e))
        else: raise ValueError("negative_census_admitted")
    f=MTFixture(adopted)
    try: gen.reconcile(f,REPO,"workflow_dispatch","refs/heads/main",BASE,True)
    except gen.Hold as e: require(str(e)=="caller_ref" and not f.writes,"upstream_main_rejected")
    else: raise ValueError("upstream_main_admitted")
    f=MTFixture(adopted,fault="wrong_fork")
    try: run(f,True)
    except gen.Hold as e: require(str(e)=="repository_scope" and not f.writes,"nonfork_scope_rejected")
    else: raise ValueError("nonfork_scope_admitted")
    f=MTFixture(adopted)
    f.rows[0]["base"]["ref"]="main"
    try: run(f,True)
    except gen.Hold as e: require(str(e)=="pr_scope" and not f.writes,"upstream_pr_rejected")
    else: raise ValueError("upstream_pr_admitted")
    old=b'need(ref == "refs/heads/"+base and oid(sha), "caller_ref")'
    require(source.count(old)==1,"fork_ref_mutant_anchor")
    mut=load(source.replace(old,b'need(oid(sha), "caller_ref")',1),"skip_fork_ref")
    f=MTFixture(adopted)
    require(mut.reconcile(f,REPO,"workflow_dispatch","refs/heads/main",BASE,False)==
            {"status":"PREVIEW","contributors":3,"files":2} and not f.writes,"fork_ref_mutant_witness")
    # Actual source mutation skips the second language: malformed VI is falsely
    # admitted in PREVIEW and only one file is proposed. No provider calls.
    old=b"    for path in files:\n        raw = readme"
    require(source.count(old)==1,"bilingual_mutant_anchor")
    mut=load(source.replace(old,b"    for path in files[:1]:\n        raw = readme",1),"skip_vi")
    f=MTFixture(bad_docs[0])
    require(mut.reconcile(f,REPO,"workflow_dispatch","refs/heads/fork-main",BASE,False)==
            {"status":"PREVIEW","contributors":3,"files":1} and not f.writes,"bilingual_mutant_witness")
    old=b'if uid == OWNER_ID or kind == "Bot" or login.endswith("[bot]"):'
    require(source.count(old)==1,"exclude_mutant_anchor")
    mut=load(source.replace(old,b'if login.endswith("[bot]"):',1),"exclude_owner_bot")
    f=MTFixture(adopted)
    require(set(mut.census(f.rows,RID,"fork-main")[1])-set(EXPECTED_AUTHORS)=={23631165,901},"exclude_mutant_witness")
    old=b'merged = row["merged_at"]'
    require(source.count(old)==1,"unmerged_mutant_anchor")
    mut=load(source.replace(old,b'merged = row["merged_at"] or "2026-12-01T00:00:00Z"',1),"admit_unmerged")
    require(set(mut.census(f.rows,RID,"fork-main")[1])-set(EXPECTED_AUTHORS)=={902},"unmerged_mutant_witness")
    return {"positive":3,"negative":10,"source_mutants":4,"actual_writer_calls":0,
            "future_files":{p:digest(raw) for p,raw in want.items()}}


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--central-repo",type=Path,required=True,help="Existing local public Agent Ops checkout containing the exact pinned objects; no fetch")
    args=ap.parse_args()
    caller=git(ROOT,"show",":.github/workflows/contributors-readme.yml").decode()
    scope=caller_controls(caller)
    adopted=exact_readmes()
    source,fixture=source_bytes(args.central_repo)
    proof=exercise(source,fixture,adopted)
    print(json.dumps({"caller":scope,"central_replay":proof},sort_keys=True))


if __name__=="__main__":
    main()
