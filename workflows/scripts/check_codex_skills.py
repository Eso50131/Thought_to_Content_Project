"""Read the local Codex skill catalog. No chat, model call or Vault access."""
from pathlib import Path
import argparse
import json
import queue
import shutil
import subprocess
import threading
import time

ROOT = Path(__file__).resolve().parents[1]


def inspect_skills(cwd, proxy=False, p3_only=False):
    groups = json.loads((ROOT / 'manifest.json').read_text('utf-8'))['groups']
    expected = set(groups['knowledge'] + ([] if p3_only else groups['content']))
    if len(expected) != (5 if p3_only else 11):
        raise RuntimeError('Missing workflow manifest')
    exe = shutil.which('codex.exe') or shutil.which('codex')
    if not exe:
        raise RuntimeError('Codex CLI missing from PATH')
    proc = subprocess.Popen([exe, 'app-server', 'proxy' if proxy else '--stdio'],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            text=True, encoding='utf-8', creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    messages = queue.Queue()

    def read():
        for line in proc.stdout:
            try:
                messages.put(json.loads(line))
            except ValueError:
                continue
        messages.put(None)

    def send(method, params, ident=None):
        req = {'method':method, 'params':params}
        if ident is not None:
            req['id'] = ident
        proc.stdin.write(json.dumps(req)+'\n')
        proc.stdin.flush()
        if ident is None:
            return
        end = time.monotonic() + 20
        while time.monotonic() < end:
            try:
                msg = messages.get(timeout=0.25)
            except queue.Empty:
                continue
            if msg is None:
                raise RuntimeError('Codex app-server did not respond. Check CLI version and transport.')
            if msg.get('id') == ident:
                if 'error' in msg:
                    raise RuntimeError(msg['error'].get('message','RPC error'))
                return msg['result']
        raise TimeoutError(method)

    threading.Thread(target=read, daemon=True).start()
    try:
        send('initialize', {'clientInfo':{'name':'ttc_skill_check','version':'1.0.1'},
                            'capabilities':{'experimentalApi':True}}, 1)
        send('initialized', {})
        result = send('skills/list', {'cwds':[str(cwd.resolve())], 'forceReload':True}, 2)
        item = result['data'][0]
        selected = [s for s in item.get('skills', []) if s.get('name') in expected]
        ok = True
        for name in sorted(expected):
            matches = [s for s in selected if s['name'] == name]
            valid = len(matches) == 1 and matches[0].get('enabled') is True
            ok &= valid
            print('OK' if valid else 'CHECK', name, ', '.join(str(s.get('scope','')) for s in matches))
        print(f'{len(selected)} registrations, {len(expected)} expected, {len(item.get("errors",[]))} catalog warnings')
        return ok
    finally:
        proc.stdin.close()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.terminate()
            proc.wait(timeout=5)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cwd', type=Path, default=Path.cwd())
    parser.add_argument('--proxy', action='store_true', help='Use an available desktop control socket')
    parser.add_argument('--p3-only', action='store_true')
    args = parser.parse_args()
    try:
        raise SystemExit(0 if inspect_skills(args.cwd,args.proxy,args.p3_only) else 1)
    except (RuntimeError, TimeoutError, OSError) as error:
        raise SystemExit(str(error))
