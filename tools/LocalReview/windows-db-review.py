"""Run a database-backed UI smoke test with a disposable Windows review instance."""
import argparse
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--api', type=Path, required=True, help='Framework-dependent API publish directory')
parser.add_argument('--web', type=Path, required=True, help='Angular development browser output')
parser.add_argument('--pg-bin', type=Path, default=Path('C:/Program Files/PostgreSQL/17/bin'))
args = parser.parse_args()
if not (args.web / 'index.html').is_file() or not (args.api / 'AiBlogResearch.WebApi.dll').is_file():
    parser.error('Expected published API and built browser assets')
browser_env = os.environ.copy()
if not browser_env.get('PLAYWRIGHT_CORE'):
    resolved = subprocess.run(['node', '-p', "require.resolve('playwright-core')"],
                              cwd=Path.cwd(), capture_output=True, text=True, encoding='utf-8')
    if resolved.returncode:
        parser.error('Cannot resolve playwright-core in the invoking Angular workspace; '
                     'install it there or set PLAYWRIGHT_CORE to its absolute path.')
    browser_env['PLAYWRIGHT_CORE'] = resolved.stdout.strip()
with tempfile.TemporaryDirectory(prefix='evolution-db-review-') as temp:
    root = Path(temp)
    db = root / 'db'
    api = root / 'api'
    shutil.copytree(args.api, api)
    password = secrets.token_hex(32)
    pwfile = root / 'init-password'
    pwfile.write_text(password, encoding='ascii')
    def pg(name, *options):
        subprocess.run([args.pg_bin / (name + '.exe'), *options], check=True, stdout=subprocess.DEVNULL)
    try:
        pg('initdb', '-D', db, '-U', 'review', '-A', 'scram-sha-256', '--encoding=UTF8', '--locale=C', '--pwfile', pwfile)
    finally:
        pwfile.unlink(missing_ok=True)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    pg('pg_ctl', '-D', db, '-l', root / 'pg.log', '-o', f'-h 127.0.0.1 -p {port}', '-w', 'start')
    try:
        env = dict(os.environ, APPDATA=str(root), ASPNETCORE_ENVIRONMENT='Development', ASPNETCORE_WEBROOT=str(args.web.resolve()),
                   ASPNETCORE_URLS='http://127.0.0.1:0', Hosting__ServeClient='true', LiveData__Enabled='false',
                   Jwt__SigningKey=secrets.token_hex(32), Seed__Profile='install', Tenancy__FallbackDomain='review.test',
                   AllowedHosts='127.0.0.1;review.test', CollaborationChat__Provider='OpenAI',
                   CollaborationChat__Model='browser-review', CollaborationChat__ApiKey='local-review-placeholder',
                   ConnectionStrings__Postgres=f'Host=127.0.0.1;Port={port};Database=postgres;Username=review;Password={password};SSL Mode=Disable')
        log = root / 'api.log'
        with log.open('wb') as output:
            proc = subprocess.Popen(['dotnet', 'AiBlogResearch.WebApi.dll'], cwd=api, env=env, stdout=output, stderr=output)
            try:
                for _ in range(240):
                    match = re.search(r'Now listening on: (http://127\.0\.0\.1:\d+)', log.read_text(errors='replace'))
                    if match:
                        break
                    if proc.poll() is not None:
                        raise RuntimeError('API startup failed: ' + ' '.join(re.findall(r'[\w.]+Exception', log.read_text(errors='replace'))[:6]))
                    time.sleep(0.5)
                else:
                    raise TimeoutError('Waiting for the review API')
                url = match[1]
                with urlopen(url + '/health', timeout=15) as health:
                    assert health.status == 200
                subprocess.run(['node', Path(__file__).with_name('review.mjs').resolve(), url, '--windows-tags'],
                               cwd=root, env=browser_env, check=True)
            finally:
                proc.terminate()
                proc.wait(timeout=20)
    finally:
        pg('pg_ctl', '-D', db, '-m', 'fast', '-w', 'stop')
