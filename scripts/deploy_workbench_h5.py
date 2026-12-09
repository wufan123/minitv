"""Publish only H5 assets and switch index last, under scripts/release.py run."""
import hashlib
import json
import secrets
import subprocess
import tarfile
from pathlib import Path

from deploy_workbench_demo import ROOT, WORK, call

dist = ROOT / "h5" / "dist"
index = dist / "index.html"
if not index.is_file():
    raise SystemExit("Build h5 first")
archive = WORK / "minitv-h5-update.tar.gz"
with tarfile.open(archive, "w:gz") as out:
    for entry in sorted(dist.iterdir()):
        out.add(entry, arcname=entry.name)
sha = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, text=True).strip()
name = "h5-" + sha + "-" + secrets.token_hex(4)
remote = "/var/tmp/" + name + ".tar.gz"
call("upload", str(archive), remote)
program = r'''
import hashlib,json,os,pathlib,shutil,tarfile,urllib.request
name=NAME
source=pathlib.Path(ARCHIVE)
staging=pathlib.Path('/var/tmp')/name
staging.mkdir(mode=0o700)
with tarfile.open(source) as archive:
    for member in archive.getmembers():
        relative=pathlib.PurePosixPath(member.name)
        if relative.is_absolute() or '..' in relative.parts or member.issym() or member.islnk():
            raise RuntimeError('Unsafe frontend archive entry')
        target=staging/member.name
        if member.isdir(): target.mkdir(parents=True,exist_ok=True)
        elif member.isfile():
            target.parent.mkdir(parents=True,exist_ok=True)
            target.write_bytes(archive.extractfile(member).read())
site=pathlib.Path('/opt/minitv-demo/current/site').resolve()
if not str(site).startswith('/opt/minitv-demo/releases/'):
    raise RuntimeError('Unexpected frontend deployment target')
backup=pathlib.Path('/opt/minitv-demo/frontend-backups')/name
backup.mkdir(parents=True,mode=0o700)
shutil.copy2(site/'index.html',backup/'index.html')
for entry in staging.iterdir():
    if entry.name=='index.html': continue
    if entry.name in ('admin','demo'): raise RuntimeError('H5 update would overwrite a different application')
    if entry.is_dir(): shutil.copytree(entry,site/entry.name,dirs_exist_ok=True)
    else: shutil.copy2(entry,site/entry.name)
next_index=site/'.index-next.html'
shutil.copy2(staging/'index.html',next_index)
next_index.chmod(0o644)
os.replace(next_index,site/'index.html')
try:
    request=urllib.request.Request('http://127.0.0.1/',headers={'Host':'47.86.26.136'})
    served=urllib.request.urlopen(request,timeout=10).read()
    if hashlib.sha256(served).hexdigest()!=DIGEST:
        raise RuntimeError('Published index verification failed')
except Exception:
    shutil.copy2(backup/'index.html',next_index)
    os.replace(next_index,site/'index.html')
    raise
print(json.dumps({'published':name,'backup':str(backup),'index_sha256':DIGEST}))
'''.replace("NAME", repr(name)).replace("ARCHIVE", repr(remote)).replace("DIGEST", repr(hashlib.sha256(index.read_bytes()).hexdigest()))
result = call("exec", "-c", "python3 - <<'PY'\n" + program + "\nPY", "--timeout", "120")
print(result["stdout"])
