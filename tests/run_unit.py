"""Runs tests.html headless. Usage: python3 tests/run_unit.py <repo folder>"""
import os
import sys, subprocess, time
from playwright.sync_api import sync_playwright
root = sys.argv[1]
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '--bind', '127.0.0.1'], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.7)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        pg = b.new_page()
        pg.goto('http://127.0.0.1:8765/tests.html')
        pg.wait_for_function('window.__testResults', timeout=30000)
        r = pg.evaluate('window.__testResults')
        print(r['pass'], 'passed', r['fail'], 'failed', r['total'], 'total')
        for x in r['results']:
            if not x['ok']: print('FAIL', x['name'], x.get('error'))
        b.close()
finally:
    srv.terminate()
