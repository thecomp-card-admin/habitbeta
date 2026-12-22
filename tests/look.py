"""Look checks (1.6.0): contrast, sideways overflow, Bud's stages, the Light/Dark switch, no sync or data change.
Usage: python3 tests/look.py <repo folder> [folder for screenshots]"""
import os, sys, subprocess, time
from playwright.sync_api import sync_playwright
root = sys.argv[1]; shots = sys.argv[2] if len(sys.argv) > 2 else None
PORT = '8767'
srv = subprocess.Popen([sys.executable, '-m', 'http.server', PORT, '--bind', '127.0.0.1'], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.7)
fails = 0
def check(name, ok, d=''):
    global fails
    if not ok: fails += 1
    print(('PASS ' if ok else 'FAIL ') + name + (' (%s)' % (d,) if d and not ok else ''))
CONTRAST = r"""() => {
  const px = c => { const cv = document.createElement('canvas'); cv.width = cv.height = 1; const x = cv.getContext('2d', { willReadFrequently: true }); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const back = e => { const st = []; for (; e; e = e.parentElement) { const c = px(getComputedStyle(e).backgroundColor); if (c[3] > 0) { st.push(c); if (c[3] === 1) break; } } return st.reverse().reduce((b, c) => over(c, b), [255, 255, 255, 1]); };
  const out = new Set(), w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) {
    const t = n.textContent.trim(), e = n.parentElement;
    if (!t || !e || !/[A-Za-z0-9]/.test(t) || /SCRIPT|STYLE|OPTION/.test(e.tagName) || e.closest('svg') || e.closest('[disabled], .m-badge, .beta-badge')) continue;
    const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(), s = getComputedStyle(e);
    if (!b.width || s.visibility === 'hidden') continue;
    const bg = back(e), a = lum(over(px(s.color), bg)), z = lum(bg), k = (Math.max(a, z) + .05) / (Math.min(a, z) + .05), size = parseFloat(s.fontSize), big = size >= 24 || (size >= 18.6 && +s.fontWeight >= 700);
    if (k < (big ? 3 : 4.5)) out.add(t.slice(0, 24) + ' ' + k.toFixed(2) + ' .' + e.className);
  }
  return [...out];
}"""
WIDE = """() => [...document.querySelectorAll('#app *, .sheet *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && !e.closest('svg') && (r.right > innerWidth + 1 || r.left < -1); }).map(e => e.className || e.tagName).slice(0, 5)"""
SEED = """async () => {
  const tk = todayKey(), wd = Game.weekdayOf(tk);
  saveSettings({ onboarded: true });
  const day = addCategory({ name: 'Weekdays', color: 'blue', icon: '📅' }); if (day) updateCategory(day.id, { days: [1, 2, 3, 4, 5, 6, 0] });
  const mk = (text, skill, n) => addItem({ text, type: 'habit', categoryId: null, timesPerDay: n || 1, skillId: skill });
  const a = [mk('Drink water', 'sk_vitality', 8), mk('10 exam questions', 'sk_learning'), mk('Lift', 'sk_strength'), mk('Read 10 pages before bed and write one line about it', 'sk_learning')];
  addItem({ text: 'Call the bank', type: 'task', due: tk }); addItem({ text: 'Renew passport', type: 'task', due: Game.addDays(tk, -2) });
  window.__h = a.map(x => x.id); await writeQueue; render(); return S.skills.map(s => s.id);
}"""
SCREENS = ['#/', '#/lists', '#/habits', '#/skills', '#/skill/sk_learning', '#/review', '#/achievements', '#/settings', '#/list/today', '#/list/all']
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        for w, h in ((390, 844), (360, 640), (1280, 900)):
            for look in ('light', 'dark'):
                ctx = b.new_context(viewport={'width': w, 'height': h}, color_scheme='light', reduced_motion='reduce'); pg = ctx.new_page(); errs = []
                pg.on('pageerror', lambda e: errs.append(str(e)))
                pg.goto(f'http://127.0.0.1:{PORT}/index.html'); pg.wait_for_function('typeof booted !== "undefined" && booted')
                pg.evaluate("v => CompLook.set(v)", look)
                bad = pg.evaluate(CONTRAST); check(f'{w} {look} welcome: contrast', not bad, bad); check(f'{w} {look} welcome: fits', not pg.evaluate(WIDE), pg.evaluate(WIDE))
                if shots: pg.screenshot(path=f'{shots}/h_{w}_{look}_welcome.png')
                ids = pg.evaluate(SEED); pg.evaluate("() => { toggleItem(__h[1]); toggleItem(__h[0]); render(); }"); pg.wait_for_timeout(400)
                bad = pg.evaluate(CONTRAST); check(f'{w} {look} after a check-off: contrast', not bad, bad)
                pg.wait_for_timeout(5200)
                for s in SCREENS:
                    pg.evaluate(f"() => go('{s}')"); pg.wait_for_timeout(180)
                    bad = pg.evaluate(CONTRAST); check(f'{w} {look} {s}: contrast', not bad, bad)
                    wide = pg.evaluate(WIDE); check(f'{w} {look} {s}: fits', not wide, wide)
                    if shots: pg.screenshot(path=f"{shots}/h_{w}_{look}_{s.replace('#/','').replace('/','-') or 'home'}.png")
                pg.evaluate("() => Sheet.push(itemSheet(__h[0]))"); pg.wait_for_timeout(250)
                bad = pg.evaluate(CONTRAST); check(f'{w} {look} habit sheet: contrast', not bad, bad)
                if shots: pg.screenshot(path=f'{shots}/h_{w}_{look}_sheet.png')
                check(f'{w} {look}: no page errors', not errs, errs[:3]); ctx.close()
        # Bud, the switch, and proof that the look leaves data and sync alone
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, color_scheme='dark'); pg = ctx.new_page()
        pg.goto(f'http://127.0.0.1:{PORT}/index.html'); pg.wait_for_function('typeof booted !== "undefined" && booted')
        look = lambda: pg.evaluate("document.documentElement.dataset.look")
        check('Auto follows a dark device', look() == 'dark'); pg.emulate_media(color_scheme='light'); pg.wait_for_timeout(60); check('Auto follows a light device', look() == 'light')
        pg.evaluate(SEED); before = pg.evaluate("JSON.stringify(S.settings)")
        pg.evaluate("() => go('#/settings')"); pg.wait_for_selector('#look button'); pg.click('#look [data-v=dark]'); check('Settings > Dark', look() == 'dark')
        check('the look is not a synced setting', pg.evaluate("JSON.stringify(S.settings)") == before)
        pg.reload(); pg.wait_for_function('booted'); check('Dark is kept after a reload', look() == 'dark')
        pg.evaluate("() => go('#/habits')"); pg.wait_for_selector('.hero .bud')
        bud = lambda: pg.evaluate("[document.querySelector('.hero .bud').getAttribute('aria-label'), document.querySelectorAll('.hero .leaf').length, !!document.querySelector('.hero .bloom'), document.querySelector('.hero .hn').textContent]")
        check('Bud sleeps at 0 of 4', bud()[1:] == [0, False, '0 of 4'], bud())
        hs = pg.evaluate("S.items.filter(i => i.type === 'habit').map(i => [i.id, i.timesPerDay || 1])")
        for i, (id_, n) in enumerate(hs):
            for _ in range(n): pg.click(f'.hcard[data-habit="{id_}"] .hrow .checkwrap'); pg.wait_for_timeout(40)
            v = bud(); want = [i + 1, i == len(hs) - 1, 'All done' if i == len(hs) - 1 else f'{i + 1} of 4']
            check(f'Bud after {i + 1}: {want}', v[1:] == want, v)
        check('Bud for 20 things stays at 8 leaves and only blooms at the end', pg.evaluate("[budHTML(1,20),budHTML(19,20),budHTML(20,20)].map(x => [(x.match(/class=\"leaf/g)||[]).length, x.includes('bloom')].join())") == ['1,false', '7,false', '8,true'])
        if shots: pg.wait_for_timeout(6000); pg.screenshot(path=f'{shots}/h_bloom.png')
        b.close()
finally: srv.terminate()
print('all checks passed' if not fails else '%d failed' % fails); sys.exit(1 if fails else 0)
