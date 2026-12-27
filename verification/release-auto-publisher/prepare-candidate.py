"""Read-only exact current candidate archive + attestation verification boundary.

Consumes the retained same-run transport; never rebuilds or executes app code.
No credential acquisition or production mutation. Fixture runner only today.
"""
import importlib.util
import io
import stat
import tempfile
import zipfile
from pathlib import Path

def load(name):
    spec=importlib.util.spec_from_file_location(name, Path(__file__).resolve().with_name(name+".py"))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
baseline=load("prior-baseline")
inspect=load("inspect-subject")
need=baseline.need
sha=baseline.digest

def prepare_candidate(source,expected_run,expected_tree,expected_version,transport,transport_sha,subject_sha,stage,invoke,mark=lambda *_:None):
    mark("CANDIDATE_TRANSPORT","IDENTITY")
    need(type(expected_run) is int and 0<expected_run<=9007199254740991 and
         source.tree==expected_tree and source.candidate is None,"Wrong exact candidate identity")
    mark("CANDIDATE_TRANSPORT","ASSET_TRANSPORT")
    need(type(transport) is bytes and 0<len(transport)<=34*1024*1024 and sha(transport)==transport_sha,
         "Wrong exact transport identity")
    with zipfile.ZipFile(io.BytesIO(transport)) as archive:
        files=archive.infolist()
        need(len(files)==1 and files[0].filename=="manga-static.tar" and not files[0].is_dir() and
            0<files[0].file_size<=34*1024*1024 and (files[0].external_attr>>16&0o170000) in (0,stat.S_IFREG),
            "Invalid retained transport")
        with archive.open(files[0]) as f:
            subject=f.read(34*1024*1024+1)
        need(len(subject)==files[0].file_size,"Transport subject size mismatch")
    mark("SOURCE_INVENTORY","IDENTITY")
    version,committed,vendor=source.inventory()
    need(version==expected_version,"Candidate version differs from committed version")
    mark("CANDIDATE_TRANSPORT","ASSET_TRANSPORT")
    entries=inspect.inspect(subject,sorted(set(committed)|set(vendor)),subject_sha)
    need(all(entries[k]==v for k,v in committed.items()),"Attested archive differs from committed source")
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)/"manga-static.tar"
        with p.open("xb") as f:f.write(subject)
        mark("CANDIDATE_ATTESTATION","ATTESTATION")
        verified,run_id=baseline.verify_attestation(p,source.source,invoke,expected_run)
    # Caller supplies fresh private direct child for locked uploader. No
    # materialization before the verification boundary accepts.
    mark("MATERIALIZATION","MATERIALIZATION")
    need(Path(stage).name=="checked-static","Wrong candidate stage name")
    manifest=inspect.materialize(entries,Path(stage))
    return {"result":"exact-current-subject-verifier-boundary","sourceSha":source.source,"sourceTree":source.tree,
            "version":version,"runId":run_id,"attempt":1,"subjectSha":verified,"transportSha":transport_sha,
            "manifest":manifest,"publicationApproved":False}
