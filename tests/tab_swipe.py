"""Swipe between tabs (1.5.1). Usage: python3 tests/tab_swipe.py <repo folder>"""
import os, sys, subprocess, time
from playwright.sync_api import sync_playwright
root = sys.argv[1]
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8766', '--bind', '127.0.0.1'], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.7)
fails = 0
def check(name, ok, d=''):
    global fails
    print(('PASS ' if ok else 'FAIL ') + name + (' (%s)' % d if d else ''))
    if not ok: fails += 1
SWIPE = """([sel, dx, dy, x0]) => { const el = document.querySelector(sel); const r = el.getBoundingClientRect();
  const x = x0 != null ? x0 : r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 60);
  const ev = (t, cx, cy) => { const tt = new Touch({ identifier: 1, target: el, clientX: cx, clientY: cy });
    el.dispatchEvent(new TouchEvent(t, { bubbles: true, cancelable: true, touches: t === 'touchend' ? [] : [tt], changedTouches: [tt] })); };
  ev('touchstart', x, y); ev('touchend', x + dx, y + dy); }"""
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
        pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('http://127.0.0.1:8766/index.html')
        pg.wait_for_function('typeof booted !== "undefined" && booted')
        pg.evaluate("""async () => { saveSettings({ onboarded: true }); addItem({ text: 'Drink water', type: 'habit', categoryId: null }); await writeQueue; render(); }""")
        pg.wait_for_selector('.tabbar .tab.on')
        tabs = pg.eval_on_selector_all('.tabbar .tab', 'els => els.map(e => e.dataset.tab)')
        cur = lambda: pg.eval_on_selector('.tabbar .tab.on', 'e => e.dataset.tab')
        start = cur()
        def sw(sel, dx, dy=0, x0=None):
            pg.evaluate(SWIPE, [sel, dx, dy, x0]); pg.wait_for_timeout(250); return cur()
        check('swipe left -> next tab', sw('.content', -150) == tabs[tabs.index(start) + 1], str(tabs))
        check('swipe right -> back', sw('.content', 150) == start)
        check('swipe right on the first tab stays', sw('.content', 150) == start if tabs.index(start) == 0 else True)
        check('short swipe ignored', sw('.content', -40) == start)
        check('vertical swipe ignored', sw('.content', -80, 90) == start)
        check('edge swipe ignored (iOS back)', sw('.content', -150, 0, 10) == start)
        check('swipe on the tab bar ignored', sw('.tabbar', -150) == start)
        pg.goto('http://127.0.0.1:8766/index.html#/habits'); pg.wait_for_timeout(500)
        row = pg.query_selector('.swipe')
        if row:
            before = cur(); sw('.swipe', -150)
            check('swipe on a habit row stays a row swipe (no tab change)', cur() == before)
        check('no page errors', not errs, ' | '.join(errs))
        b.close()
finally:
    srv.terminate()
print('all checks passed' if not fails else '%d failed' % fails)
sys.exit(1 if fails else 0)
