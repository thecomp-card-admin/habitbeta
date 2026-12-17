"""Checks the service worker installs and the app cold-starts offline. Usage: python3 tests/sw_offline.py <repo folder>"""
import sys, subprocess, time
from playwright.sync_api import sync_playwright
root = sys.argv[1]
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '--bind', '127.0.0.1'], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.7)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = b.new_context()
        pg = ctx.new_page(); bad = []
        pg.on('response', lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)
        pg.goto('http://127.0.0.1:8765/index.html'); time.sleep(4)
        st = pg.evaluate("async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? { active: !!r.active, installing: !!r.installing, waiting: !!r.waiting } : null }")
        keys = pg.evaluate("async () => await caches.keys()")
        print('registration', st, 'caches', keys); print('404s', bad)
        if st and st['active']:
            ctx.set_offline(True)
            try:
                pg.reload(); time.sleep(2); print('offline reload title:', pg.title(), '| booted:', pg.evaluate("typeof booted !== 'undefined' && booted"))
            except Exception as e: print('offline reload failed', str(e)[:120])
        b.close()
finally: srv.terminate()
