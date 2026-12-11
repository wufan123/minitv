"""Bootstrap the dedicated test runner, always through scripts/release.py run."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import tarfile

from deploy_workbench_test import ROOT, WORK, call
from release_authority import ReleaseAuthority


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--authorize-github", action="store_true")
    parser.add_argument("--bundle", type=Path)
    parser.add_argument("--install-runner", action="store_true")
    parser.add_argument("--github-token-file", type=Path, help="Temporary local CLI token for publishing a source bundle")
    args = parser.parse_args()
    if args.github_token_file and (not args.bundle or args.install_runner):
        parser.error("--github-token-file requires --bundle and cannot be combined with --install-runner")
    if not os.environ.get("MINITV_RELEASE_TOKEN") or not os.environ.get("MINITV_RELEASE_VERSION"):
        raise RuntimeError("Invoke this script only through scripts/release.py run --target ci-bootstrap")
    WORK.mkdir(parents=True, exist_ok=True)
    records = WORK / "release-ledger.tar.gz"
    with tarfile.open(records, "w:gz") as archive:
        for path in (ROOT / "deployments" / "releases").glob("*.json"):
            archive.add(path, arcname=path.name)
    call("upload", str(ROOT / "scripts" / "release_authority_server.py"), "/var/tmp/minitv-release-authority.py", "--force")
    call("upload", str(ROOT / "scripts" / "test_release_authority.py"), "/var/tmp/minitv-authority-tests.py", "--force")
    call("upload", str(records), "/var/tmp/minitv-release-ledger.tar.gz", "--force")
    initialize = r'''
import pathlib,os,shutil,tarfile
base=pathlib.Path('/opt/minitv-release')
base.mkdir(mode=0o755,exist_ok=True)
for name in ('records','requests'): (base/name).mkdir(mode=0o700,exist_ok=True)
temporary=base/'release_authority_server.next.py'
shutil.copyfile('/var/tmp/minitv-release-authority.py',temporary)
temporary.chmod(0o755)
os.replace(temporary,base/'release_authority_server.py')
shutil.copyfile('/var/tmp/minitv-authority-tests.py',base/'test_release_authority.py')
with tarfile.open('/var/tmp/minitv-release-ledger.tar.gz') as archive:
 for entry in archive.getmembers():
  name=pathlib.PurePosixPath(entry.name)
  if not entry.isfile() or len(name.parts)!=1 or name.suffix!='.json': raise RuntimeError('Unexpected ledger entry')
  target=base/'records'/entry.name
  if not target.exists():
   target.write_bytes(archive.extractfile(entry).read());target.chmod(0o600)
print('Release authority installed; historical versions preserved')
'''
    print(call("exec", "-c", "python3 - <<'PY'\n" + initialize + "\nPY")["stdout"], flush=True)
    authority = ReleaseAuthority(60, {"target": "ci-bootstrap"}, token=os.environ["MINITV_RELEASE_TOKEN"])
    authority.acquire(os.environ["MINITV_RELEASE_VERSION"], fixed=True)
    checks = call("exec", "-c", "python3 /opt/minitv-release/test_release_authority.py", "--timeout", "60")
    print(checks["stdout"] + checks.get("stderr", ""), flush=True)
    if args.authorize_github:
        authorize = r'''
import os,pathlib,subprocess,time
if subprocess.run(['bash','-lc','command -v gh'],capture_output=True).returncode:
 subprocess.run(['apt-get','update'],check=True,stdout=subprocess.DEVNULL)
 subprocess.run(['apt-get','install','-y','gh'],check=True,stdout=subprocess.DEVNULL)
if subprocess.run(['gh','auth','status'],capture_output=True).returncode==0:
 print('GitHub is already authorized')
 print(subprocess.check_output(['gh','api','user','--jq','.login'],text=True))
else:
 base=pathlib.Path('/opt/minitv-release')
 with (base/'github-auth.log').open('w') as log:
  process=subprocess.Popen(['gh','auth','login','--hostname','github.com','--git-protocol','https','--web','--scopes','repo,workflow'],
   stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,start_new_session=True,
   env={**os.environ,'GH_BROWSER':'/bin/true','GH_PROMPT_DISABLED':'1'})
 (base/'github-auth.pid').write_text(str(process.pid))
 time.sleep(3)
 print((base/'github-auth.log').read_text())
'''
        print(call("exec", "-c", "python3 - <<'PY'\n" + authorize + "\nPY", "--timeout", "240", timeout=260)["stdout"], flush=True)
    if args.bundle:
        if args.github_token_file:
            call("upload", str(args.github_token_file), "/var/tmp/minitv-ci-github-token.json", "--force")
        call("upload", str(args.bundle), "/var/tmp/minitv-ci-source.bundle", "--force")
        publish = r'''
import json,pathlib,subprocess
temporary_auth=USE_TEMPORARY_AUTH
token_file=pathlib.Path('/var/tmp/minitv-ci-github-token.json')
username=None
if temporary_auth:
 token_file.chmod(0o600)
 token=json.loads(token_file.read_text())['token']
 result=subprocess.run(['gh','auth','login','--hostname','github.com','--git-protocol','https','--with-token'],input=token+'\n',capture_output=True,text=True)
 if result.returncode:
  token_file.unlink(missing_ok=True)
  raise RuntimeError('Temporary GitHub CLI authorization failed: '+result.stderr.replace(token,'[REDACTED]'))
 username=subprocess.check_output(['gh','api','user','--jq','.login'],text=True).strip()
base=pathlib.Path('/opt/minitv-ci/bootstrap-repo')
try:
 if not base.exists():
  subprocess.run(['git','clone','--filter=blob:none','--no-checkout','https://github.com/wufan123/minitv.git',str(base)],check=True)
 subprocess.run(['gh','auth','setup-git'],check=True)
 subprocess.run(['git','fetch','origin','develop'],cwd=base,check=True)
 subprocess.run(['git','fetch','/var/tmp/minitv-ci-source.bundle','develop:refs/heads/minitv-bootstrap'],cwd=base,check=True)
 subprocess.run(['git','merge-base','--is-ancestor','origin/develop','minitv-bootstrap'],cwd=base,check=True)
 result=subprocess.run(['git','push','origin','minitv-bootstrap:develop'],cwd=base,capture_output=True,text=True)
 if result.returncode: raise RuntimeError('Fast-forward GitHub push failed: '+result.stderr)
 print('Published develop to GitHub')
finally:
 if temporary_auth:
  subprocess.run(['gh','auth','logout','--hostname','github.com','--user',username],capture_output=True)
  token_file.unlink(missing_ok=True)
'''.replace('USE_TEMPORARY_AUTH', repr(bool(args.github_token_file)))
        print(call("exec", "-c", "python3 - <<'PY'\n" + publish + "\nPY", "--timeout", "300", timeout=320)["stdout"], flush=True)
    if args.install_runner:
        install = r'''
import hashlib,json,os,pathlib,subprocess,tarfile,urllib.request
base=pathlib.Path('/opt/minitv-ci/runner')
base.mkdir(parents=True,exist_ok=True,mode=0o700)
if not (base/'config.sh').exists():
 release=json.loads(subprocess.check_output(['gh','api','repos/actions/runner/releases/latest'],text=True))
 asset=next(asset for asset in release['assets'] if asset['name'].startswith('actions-runner-linux-x64-') and asset['name'].endswith('.tar.gz'))
 archive=base/'runner.tar.gz'
 with urllib.request.urlopen(asset['browser_download_url'],timeout=90) as response,archive.open('wb') as stream:
  while True:
   chunk=response.read(1048576)
   if not chunk: break
   stream.write(chunk)
 if asset.get('digest','').startswith('sha256:'):
  if hashlib.sha256(archive.read_bytes()).hexdigest()!=asset['digest'].split(':',1)[1]:raise RuntimeError('Runner checksum mismatch')
 with tarfile.open(archive) as package:package.extractall(base,filter='data')
 subprocess.run(['bash','bin/installdependencies.sh'],cwd=base,check=True,stdout=subprocess.DEVNULL)
if not (base/'.runner').exists():
 token=json.loads(subprocess.check_output(['gh','api','--method','POST','repos/wufan123/minitv/actions/runners/registration-token'],text=True))['token']
 result=subprocess.run(['bash','config.sh','--url','https://github.com/wufan123/minitv','--token',token,'--name','minitv-test-manila',
  '--labels','minitv-test','--work','_work','--unattended'],cwd=base,capture_output=True,text=True,env={**os.environ,'RUNNER_ALLOW_RUNASROOT':'1'})
 if result.returncode:raise RuntimeError('Runner registration failed: '+(result.stdout+result.stderr).replace(token,'[REDACTED]'))
 print('Runner registered: minitv-test-manila')
if not (base/'.service').exists(): subprocess.run(['bash','svc.sh','install','root'],cwd=base,check=True)
subprocess.run(['bash','svc.sh','start'],cwd=base,check=True)
print('Dedicated cloud runner started')
'''
        print(call("exec", "-c", "python3 - <<'PY'\n" + install + "\nPY", "--timeout", "900", timeout=940)["stdout"], flush=True)


if __name__ == "__main__":
    main()
