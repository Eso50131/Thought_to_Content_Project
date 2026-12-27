"""Build three component archives from tracked files and verified Bridge output."""
from pathlib import Path
from hashlib import sha256
import json
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'release'
OUT.mkdir(exist_ok=True)
tracked = subprocess.check_output(['git', 'ls-files', '-z'], cwd=ROOT).decode().split('\x00')
checksums = []


def package(name, folder, files):
    archive = OUT / (name + '.zip')
    with zipfile.ZipFile(archive, 'w') as handle:
        for item in sorted(files):
            src = folder / item
            if not src.resolve().is_relative_to(folder.resolve()) or src.is_symlink():
                raise ValueError(item)
            info = zipfile.ZipInfo(item, (2026, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            handle.writestr(info, src.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(archive) as check:
        if check.testzip() or len(check.namelist()) != len(set(files)):
            raise RuntimeError(name)
    checksums.append(sha256(archive.read_bytes()).hexdigest()+'  '+archive.name)
    print(archive.name, len(files), 'files')


def sources(folder):
    return [s.removeprefix(folder+'/') for s in tracked if s.startswith(folder+'/')]


bridge = ROOT/'bridge'
if (bridge/'manifest.json').read_bytes() != (bridge/'dist/manifest.json').read_bytes():
    raise SystemExit('Run npm --prefix bridge run verify first.')
package('Thought-Hub-Bridge', bridge/'dist',
        ['main.js', 'manifest.json', 'styles.css', 'THIRD_PARTY_NOTICES.md'])
capture = [n for n in sources('capture') if n.startswith(('assets/', 'src/')) or
           ('/' not in n and n.endswith(('.html','.js','.css','manifest.json','README.md')))]
if 'manifest.json' not in capture:
    raise SystemExit('Capture manifest missing')
package('Thought-Capture-Edge', ROOT/'capture', capture)
workflows = [n for n in sources('workflows') if n.startswith(('skills/','templates/','scripts/')) or
             n in ('README.md','manifest.json','requirements.txt','LICENSE-P3','mobile-design.md')]
groups = json.loads((ROOT/'workflows/manifest.json').read_text(encoding='utf-8'))['groups']
for skill in groups['knowledge'] + groups['content']:
    if f'skills/{skill}/SKILL.md' not in workflows:
        raise RuntimeError(f'Skill missing: {skill}')
package('Thought-to-Content-Skills', ROOT/'workflows', workflows)
(OUT/'SHA256SUMS.txt').write_text('\n'.join(checksums)+'\n',encoding='ascii',newline='\n')
