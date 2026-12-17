"""axe-core scan of the main screens, light and dark. Usage: npm i axe-core; python3 tests/a11y_axe.py <repo folder>"""
import os, sys, subprocess, time, json
from playwright.sync_api import sync_playwright
root = sys.argv[1]
AXE = open(os.environ.get('AXE', 'node_modules/axe-core/axe.min.js')).read()
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '--bind', '127.0.0.1'], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.7)
SETUP = """async () => { saveSettings({onboarded:true}); const a=addItem({text:'Read 20 pages',type:'habit',categoryId:null}); addItem({text:'Drink water',type:'habit',categoryId:null,timesPerDay:8}); addItem({text:'Call the bank',type:'task'}); await writeQueue; toggleItem(a.id); render(); }"""
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        tot = {}
        for scheme in ['light', 'dark']:
            pg = b.new_page(viewport={'width': 393, 'height': 852}, color_scheme=scheme)
            pg.goto('http://127.0.0.1:8765/index.html'); pg.wait_for_function('typeof booted !== "undefined" && booted')
            pg.evaluate(SETUP); time.sleep(3)
            for h in ['#/', '#/lists', '#/habits', '#/skills', '#/review', '#/settings', '#/achievements']:
                pg.evaluate(f"() => go('{h}')"); time.sleep(0.6)
                pg.evaluate(AXE)
                r = pg.evaluate("async () => (await axe.run(document, { runOnly: ['wcag2a','wcag2aa','best-practice'] })).violations.map(v => ({id: v.id, impact: v.impact, n: v.nodes.length, ex: v.nodes.slice(0,2).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary||'').split('\\n')[1])}))")
                for v in r:
                    k = (v['id'], v['impact'])
                    tot.setdefault(k, []).append((scheme, h, v['n'], v['ex']))
            pg.close()
        for k, vs in sorted(tot.items(), key=lambda x: -sum(v[2] for v in x[1])):
            print(k, 'total nodes', sum(v[2] for v in vs)); print('   ', vs[0])
        b.close()
finally: srv.terminate()
