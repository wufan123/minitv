"""Apply Bunny settings and deploy the existing Manila test API through release.py."""

from __future__ import annotations

import json
import argparse
import os
from pathlib import Path
import secrets
import subprocess
import sys

from deploy_workbench_test import ROOT, WORK, call


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-transcode-check", action="store_true", help="Activate configuration while provider encoding is pending; playback remains unverified")
    args = parser.parse_args()
    if not os.environ.get("MINITV_RELEASE_TOKEN"):
        raise RuntimeError("Run only via python scripts/release.py run --target aliyun-test")
    env = ROOT / ".env"
    values = dict(line.split("=", 1) for line in env.read_text(encoding="utf-8-sig").splitlines()
                  if line.startswith("BUNNY_") and "=" in line)
    if values.get("BUNNY_MODE") != "real" or not values.get("BUNNY_STREAM_READONLY_API_KEY"):
        raise RuntimeError("Configure local Bunny credentials first")
    WORK.mkdir(parents=True, exist_ok=True)
    name = "minitv-bunny-" + secrets.token_hex(8)
    private = WORK / (name + ".json")
    private.write_text(json.dumps(values), encoding="utf-8")
    private.chmod(0o600)
    remote = "/var/tmp/" + name + ".json"
    program = r'''
import json,os,pathlib,shutil
base=pathlib.Path('/opt/minitv-test')
env=base/'.env'
payload=pathlib.Path(PAYLOAD)
values=json.loads(payload.read_text())
if any(not key.startswith('BUNNY_') or not isinstance(value,str) or '\n' in value for key,value in values.items()):
    raise RuntimeError('Unexpected media configuration')
before=env.read_text()
backup=base/'media-config-backups'/NAME
backup.mkdir(parents=True,mode=0o700)
shutil.copy2(env,backup/'runtime.env')
(backup/'runtime.env').chmod(0o600)
lines=[];remaining=dict(values)
for line in before.splitlines():
    key=line.partition('=')[0]
    if key in values:
        lines.append(key+'='+values[key]);remaining.pop(key,None)
    else:lines.append(line)
lines.extend(key+'='+value for key,value in remaining.items())
temporary=base/('.env-'+NAME)
temporary.write_text('\n'.join(lines)+'\n');temporary.chmod(0o600)
os.replace(temporary,env)
payload.unlink()
print(json.dumps({'media_variables':len(values),'backup':str(backup),'existing_database_and_demo_settings':'preserved'}))
'''.replace("PAYLOAD", repr(remote)).replace("NAME", repr(name))
    try:
        call("upload", str(private), remote)
        result = call("exec", "-c", "python3 - <<'PY'\n" + program + "\nPY", "--timeout", "60")
        print(result["stdout"], flush=True)
        try:
            subprocess.run([sys.executable, str(ROOT / "scripts/deploy_workbench_test.py"), "--verify-via-workbench"], check=True)
            checks = r'''
import base64,json,pathlib,subprocess,tempfile
compose=['docker','compose','--env-file','/opt/minitv-test/.env','-f','/opt/minitv-test/current/deploy/test/compose.yml','exec','-T','api']
subprocess.run(compose+['pytest','-q','tests/test_bunny_integration.py','tests/test_bunny_webhook.py','tests/test_demo_mode.py'],check=True)
with tempfile.TemporaryDirectory(prefix='minitv-media-check-') as temporary:
 sample=pathlib.Path(temporary)/'test.mp4'
 subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=360x640:rate=12','-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-t','5','-c:v','libx264','-threads','1','-preset','ultrafast','-crf','30','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',str(sample)],check=True)
 clip=sample.read_bytes()
 print('Standard MP4 test bytes:',len(clip),flush=True)
code=r"""
import base64,hashlib,hmac,json,os,pathlib,tempfile,time,urllib.request,urllib.parse
from app.modules.common import bunny
video_id=None
try:
 with tempfile.TemporaryDirectory() as directory:
  sample=pathlib.Path(directory)/'test.mp4';sample.write_bytes(base64.b64decode(CLIP))
  video_id=bunny.create_stream_video('[MiniTV integration check - temporary]')
  bunny.stream_upload(video_id,sample)
  print('Live Stream upload: OK',flush=True)
  deadline=time.monotonic()+300
  previous=None
  manifest=None
  while time.monotonic()<deadline:
   remote=bunny.stream_video(video_id)
   state=(remote.get('status'),remote.get('encodeProgress'),remote.get('availableResolutions'))
   if state!=previous:
    print('Transcode state:',json.dumps(state),flush=True);previous=state
   if remote.get('status') == 4:
    signed=bunny.sign_stream_playback(video_id)['url']
    status,headers,body=bunny._http('GET',signed)
    print('Signed manifest HTTP:',status,flush=True)
    if status==200 and body.startswith(b'#EXTM3U'):
     manifest=body.decode();break
   if remote.get('status')==5:raise RuntimeError('Live Stream encoding failed')
   time.sleep(5)
  if manifest is None:raise RuntimeError('Live Stream manifest not ready within 300 seconds')
  print('Signed HLS manifest: OK',flush=True)
  lines=[line for line in manifest.splitlines() if line and not line.startswith('#')]
  if not lines:raise RuntimeError('Empty HLS manifest')
  variant=urllib.parse.urljoin(signed,lines[0])
  status,headers,body=bunny._http('GET',variant)
  if status!=200:raise RuntimeError('HLS rendition request failed')
  if body.startswith(b'#EXTM3U'):
   segments=[line for line in body.decode().splitlines() if line and not line.startswith('#')]
   if not segments:raise RuntimeError('Empty rendition')
   status,headers,body=bunny._http('GET',urllib.parse.urljoin(variant,segments[0]),headers={'Range':'bytes=0-1023'})
   if status not in (200,206) or not body:raise RuntimeError('HLS segment request failed')
  print('Signed HLS rendition and segment: OK',flush=True)
  status,_,_=bunny._http('GET',f'https://{bunny.stream_cdn_host()}/{video_id}/playlist.m3u8')
  if status!=403:raise RuntimeError('Unsigned video was not rejected')
  print('Unsigned video denied: OK',flush=True)
  status,_,_=bunny._http('GET',f'https://iframe.mediadelivery.net/embed/{os.environ["BUNNY_STREAM_LIBRARY_ID"]}/{video_id}')
  if status!=403:raise RuntimeError('Unsigned embed was not rejected')
  status,_,_=bunny._http('GET',bunny.stream_embed_url(video_id)['embed_url'])
  if status!=200:raise RuntimeError('Signed admin embed request failed')
  print('Admin embed authentication: OK',flush=True)
  payload={'VideoLibraryId':int(os.environ['BUNNY_STREAM_LIBRARY_ID']),'VideoGuid':video_id,'Status':9}
  raw=json.dumps(payload).encode()
  signature=hmac.new(os.environ['BUNNY_STREAM_READONLY_API_KEY'].encode(),raw,hashlib.sha256).hexdigest()
  headers={'Content-Type':'application/json','X-BunnyStream-Signature':signature,'X-BunnyStream-Signature-Version':'v1','X-BunnyStream-Signature-Algorithm':'hmac-sha256'}
  status,_,body=bunny._http('POST','http://127.0.0.1:18110/v1/bunny/callback',data=raw,headers=headers)
  if status!=200 or not json.loads(body).get('ignored'):raise RuntimeError('Native callback verification failed')
  print('Deployed native callback: OK',flush=True)
finally:
 if video_id:
  bunny.delete_stream_video(video_id)
  print('Temporary Stream video removed',flush=True)
""".replace('CLIP',repr(base64.b64encode(clip).decode()))
result=subprocess.run(compose+['python','-'],input=code,text=True,capture_output=True)
print(result.stdout,flush=True)
if result.returncode:
 # Suppress stack traces that could contain signed resource URLs.
 error=result.stderr.splitlines()[-1] if result.stderr else 'unknown'
 print('Last verification error:',error if error.startswith('RuntimeError:') else error.partition(':')[0],flush=True)
 raise RuntimeError('Live media verification failed; see the last successful check above')
'''
            if args.skip_transcode_check:
                checks = r'''
import subprocess
compose=['docker','compose','--env-file','/opt/minitv-test/.env','-f','/opt/minitv-test/current/deploy/test/compose.yml','exec','-T','api']
subprocess.run(compose+['pytest','-q','tests/test_bunny_integration.py','tests/test_bunny_webhook.py','tests/test_demo_mode.py'],check=True)
code=r"""
import base64,hashlib,hmac,json,os,uuid
from app.modules.common import bunny
from app.db import get_engine,make_session_factory
from app.modules.content.models import Drama,Episode
from app.modules.playback.service import authorize
from sqlalchemy import select
payload={'VideoLibraryId':int(os.environ['BUNNY_STREAM_LIBRARY_ID']),'VideoGuid':str(uuid.uuid4()),'Status':9}
raw=json.dumps(payload).encode()
headers={'Content-Type':'application/json','X-BunnyStream-Signature':hmac.new(os.environ['BUNNY_STREAM_READONLY_API_KEY'].encode(),raw,hashlib.sha256).hexdigest(),'X-BunnyStream-Signature-Version':'v1','X-BunnyStream-Signature-Algorithm':'hmac-sha256'}
status,_,body=bunny._http('POST','http://127.0.0.1:18110/v1/bunny/callback',data=raw,headers=headers)
if status!=200 or not json.loads(body).get('ignored'):raise RuntimeError('Native callback check failed')
print('Deployed native callback authentication: OK',flush=True)
with make_session_factory(get_engine())() as db:
 episode=db.scalar(select(Episode).join(Drama,Drama.id==Episode.drama_id).where(Episode.bunny_video_id=='demo-1-1',Episode.status=='published',Drama.status=='published'))
 if episode:
  auth=authorize(db,drama_id=episode.drama_id,episode_id=episode.id,user_id=None)
  status,_,body=bunny._http('GET',auth['url'].replace('http://8.220.191.169:3001','http://127.0.0.1:18110'))
  if status!=200 or not body:raise RuntimeError('Existing demo playback check failed')
  print('Existing demo playback: OK',flush=True)
path='healthcheck/'+str(uuid.uuid4())+'.png'
data=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=')
try:
 bunny.storage_upload(path,data,'image/png')
 status,_,body=bunny._http('GET',bunny.image_url(path))
 if status!=200 or body!=data:raise RuntimeError('Live cover CDN check failed')
 status,_,body=bunny._http('GET',bunny.sign_image_url(path)['url'])
 if status!=200 or body!=data:raise RuntimeError('Live signed resource check failed')
 print('Storage upload and public/signed CDN: OK',flush=True)
finally:bunny.storage_delete(path)
for video_id,video in bunny.list_stream_videos().items():
 if video.get('title') in {'[MiniTV integration check - temporary]','[MiniTV integration smoke test - temporary]'}:
  bunny.delete_stream_video(video_id)
print('Temporary integration videos removed',flush=True)
print('Provider transcoding and HLS playback remain unverified',flush=True)
"""
result=subprocess.run(compose+['python','-'],input=code,text=True,capture_output=True)
print(result.stdout,flush=True)
if result.returncode:raise RuntimeError('Media configuration checks failed')
'''
            result = call("exec", "-c", "python3 - <<'PY'\n" + checks + "\nPY", "--timeout", "540")
            print(result["stdout"], flush=True)
        except BaseException:
            restore = (
                f"install -m 600 /opt/minitv-test/media-config-backups/{name}/runtime.env /opt/minitv-test/.env\n"
                "docker compose --env-file /opt/minitv-test/.env -f /opt/minitv-test/current/deploy/test/compose.yml up -d api"
            )
            call("exec", "-c", restore, "--timeout", "120")
            raise
    finally:
        private.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
