"""Replace test samples only under scripts/release.py run's shared release lock."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import secrets

from deploy_workbench_test import call


def replace_samples(directory: Path) -> None:
    sources = [directory / f"sample-{index}.mp4" for index in range(1, 4)]
    for source in sources:
        if not source.is_file():
            raise RuntimeError(f"Missing input video: {source.name}")
    hashes = {source.name: hashlib.sha256(source.read_bytes()).hexdigest() for source in sources}
    stage = "/var/tmp/minitv-test-media-" + secrets.token_hex(8)
    call("exec", "-c", f"install -d -m 700 {stage}")
    for source in sources:
        print(f"Uploading {source.name} ({source.stat().st_size / 1048576:.1f} MiB)", flush=True)
        call("upload", str(source), stage + "/" + source.name)
    program = r'''
import hashlib,json,math,os,pathlib,shutil,subprocess
stage=pathlib.Path(STAGE)
expected=HASHES
base=pathlib.Path('/opt/minitv-test')
media=base/'media'
compose=['docker','compose','--env-file',str(base/'.env'),'-f',str(base/'current/deploy/test/compose.yml'),'exec','-T','api','python','-']
prepared=[]
for index in range(1,4):
    original=stage/f'sample-{index}.mp4'
    if hashlib.sha256(original.read_bytes()).hexdigest()!=expected[original.name]:
        raise RuntimeError('Uploaded sample checksum mismatch')
    probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(original)]))
    video=next(s for s in probe['streams'] if s.get('codec_type')=='video')
    audio=[s for s in probe['streams'] if s.get('codec_type')=='audio']
    compatible=video['codec_name']=='h264' and video.get('pix_fmt')=='yuv420p' and all(s['codec_name']=='aac' for s in audio)
    target=stage/f'prepared-{index}.mp4'
    command=['ffmpeg','-hide_banner','-loglevel','error','-i',str(original),'-map','0:v:0','-map','0:a?']
    if compatible:
        command+=['-c','copy']
    else:
        command+=['-c:v','libx264','-threads','2','-preset','fast','-crf','20','-pix_fmt','yuv420p','-g','48','-c:a','aac']
    subprocess.run(command+['-movflags','+faststart',str(target)],check=True)
    probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(target)]))
    video=next(s for s in probe['streams'] if s.get('codec_type')=='video')
    prepared.append({'index':index,'duration_seconds':math.ceil(float(probe['format']['duration'])),
                     'duration':float(probe['format']['duration']),'width':video['width'],'height':video['height'],
                     'size_bytes':target.stat().st_size,'codec':video['codec_name'],'converted':not compatible,
                     'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'source_sha256':expected[original.name]})
    print(json.dumps({'prepared_sample':prepared[-1]}),flush=True)
backup=media/'backups'/stage.name
backup.mkdir(parents=True,mode=0o700)
read_code="""
import json
from sqlalchemy import select
from app.db import get_engine,make_session_factory
from app.modules.content.models import Episode
rows=[]
with make_session_factory(get_engine())() as db:
 for index in range(1,4):
  episodes=list(db.scalars(select(Episode).where(Episode.bunny_video_id.like(f'demo-{index}-%'))))
  if not episodes: raise RuntimeError('No episodes reference demo sample '+str(index))
  for episode in episodes:
   rows.append({k:getattr(episode,k) for k in ['id','bunny_video_id','duration_seconds','width','height','size_bytes','mime']})
print(json.dumps(rows))
"""
before=subprocess.run(compose,input=read_code,text=True,capture_output=True,check=True)
(backup/'episodes-before.json').write_text(before.stdout)
(backup/'replacement.json').write_text(json.dumps(prepared,indent=2))
for index in range(1,4):
    old=media/f'sample-{index}.mp4'
    if not old.is_file(): raise RuntimeError('Existing sample missing')
    shutil.copy2(old,backup/old.name)
replaced=[]
try:
    for sample in prepared:
        index=sample['index']
        target=media/f'sample-{index}.mp4'
        temporary=media/f'.sample-{index}.next.mp4'
        shutil.copyfile(stage/f'prepared-{index}.mp4',temporary)
        temporary.chmod(0o644)
        if hashlib.sha256(temporary.read_bytes()).hexdigest()!=sample['sha256']:
            raise RuntimeError('Prepared sample checksum mismatch')
        os.replace(temporary,target)
        replaced.append(target)
    update_code="""
import json
from sqlalchemy import select
from app.db import get_engine,make_session_factory
from app.modules.content.models import Episode
from app.modules.playback.service import bump_generation
samples=json.loads(METADATA)
affected=[]
with make_session_factory(get_engine())() as db:
 for sample in samples:
  episodes=list(db.scalars(select(Episode).where(Episode.bunny_video_id.like('demo-'+str(sample['index'])+'-%'))))
  if not episodes: raise RuntimeError('No matching demo episodes')
  for episode in episodes:
   for key in ['duration_seconds','width','height','size_bytes']: setattr(episode,key,sample[key])
   episode.mime='video/mp4'
   affected.append(episode.id)
 for episode_id in affected: bump_generation(episode_id)
 db.commit()
print(json.dumps({'updated_episodes':len(affected)}))
""".replace('METADATA',repr(json.dumps(prepared)))
    result=subprocess.run(compose,input=update_code,text=True,capture_output=True)
    if result.returncode: raise RuntimeError(result.stderr)
    print(result.stdout.strip())
except Exception:
    for target in replaced:
        temporary=target.with_name('.'+target.name+'.restore')
        shutil.copy2(backup/target.name,temporary)
        os.replace(temporary,target)
    raise
print(json.dumps({'backup':str(backup),'samples':prepared}))
'''.replace("STAGE", repr(stage)).replace("HASHES", repr(hashes))
    print("Validating and preparing browser-compatible samples; preserving backups", flush=True)
    result = call("exec", "-c", "python3 - <<'PY'\n" + program + "\nPY", "--timeout", "900", timeout=1000)
    print(result["stdout"], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-dir", type=Path, required=True)
    replace_samples(parser.parse_args().source_dir)
