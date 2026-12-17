"""Integration checks for the desk hub link against a local mock hub (tests/desk_mock_hub.py).
Usage: python3 tests/desk_integration.py <repo folder>   (needs: pip install playwright; a Chrome/Chromium)
CHROME env var: browser path (default /usr/bin/google-chrome)."""
import sys, os, subprocess, time, json, urllib.request
from playwright.sync_api import sync_playwright
ROOT = sys.argv[1]
APP = 'http://127.0.0.1:8765/index.html'
HUB = 'http://127.0.0.1:8766/test-path-words'
KEY = 'habits-test-key-123'
results = []
def check(name, ok, info=''):
    results.append((name, bool(ok), info)); print(('PASS ' if ok else 'FAIL ') + name + (('  [' + str(info) + ']') if info and not ok else ''))
def ctl(path, data=None):
    req = urllib.request.Request('http://127.0.0.1:8766/__ctl/' + path, data=json.dumps(data).encode() if data is not None else None, method='POST' if data is not None else 'GET')
    return json.loads(urllib.request.urlopen(req).read())
def hub_log(): return ctl('state')['log']
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '--bind', '127.0.0.1'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
hub = subprocess.Popen([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'desk_mock_hub.py'), '8766'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
SETUP = """async () => {
  saveSettings({ onboarded: true });
  const w = addItem({ text: 'Drink water', type: 'habit', categoryId: null, timesPerDay: 8 });
  const r = addItem({ text: 'Read 20 pages', type: 'habit', categoryId: null });
  const l = addItem({ text: 'Lift', type: 'habit', categoryId: null });
  const t = addItem({ text: 'Call the bank about card', type: 'task' });
  await writeQueue; render();
  return { w: w.id, r: r.id, l: l.id, t: t.id };
}"""
def fg(page):
    page.evaluate("() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }")
def posts(log): return [e for e in log if e['m'] == 'POST' and e['p'].endswith('api/in/habits')]
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        ctx = b.new_context(viewport={'width': 393, 'height': 852})
        page = ctx.new_page()
        hubreq, consolelog, pageerr = [], [], []
        page.on('request', lambda r: hubreq.append(r.url) if r.url.startswith('http://127.0.0.1:8766/') else None)
        page.on('console', lambda m: consolelog.append(m.text))
        page.on('pageerror', lambda e: pageerr.append(str(e)))
        page.on('dialog', lambda d: d.accept())
        page.goto(APP); page.wait_for_function('typeof booted !== "undefined" && booted')
        ids = page.evaluate(SETUP)
        # 1. Blank Hub URL sends nothing
        page.evaluate(f"() => {{ toggleItem('{ids['w']}'); toggleItem('{ids['r']}'); }}"); fg(page); time.sleep(2.5)
        check('blank Hub URL: zero hub requests', len(hubreq) == 0 and len(hub_log()) == 0, hubreq)
        check('blank Hub URL: check-offs saved', page.evaluate("() => S.completions.length") == 2)
        # 2. Link through Settings → Linked apps
        page.evaluate("() => go('#/settings')"); page.wait_for_selector('#hub-url')
        page.fill('#hub-url', HUB); page.fill('#hub-key', KEY); page.click('[data-act="hub-save"]'); time.sleep(2.5)
        log = hub_log()
        methods = [(e['m'], e['p'].split('/')[-1]) for e in log if e['m'] != 'OPTIONS']
        check('link: pass does cmds, events, then one POST', methods == [('GET', 'cmds'), ('GET', 'events'), ('POST', 'habits')], methods)
        check('link: preflight seen (custom header)', any(e['m'] == 'OPTIONS' for e in log))
        check('link: every call sends the key and JSON content type on POST', all(e['key_ok'] for e in log if e['m'] != 'OPTIONS') and posts(log)[0]['ctype'] == 'application/json')
        body = json.loads(posts(log)[0]['body'])
        check('payload: v1 fields + h[].i + gym + rem + acks', set(body) == {'v', 'kind', 'day', 'at', 'lvl', 'into', 'need', 'xp', 'h', 'gym', 'rem', 'acks'} and all(set(h) - {'r'} == {'i', 'n', 'd', 'c', 't', 's'} for h in body['h']) and set(body['rem']) == {'eve', 'tz'}, list(body))
        check('payload: no task text, settings or link secrets', not any(s in posts(log)[0]['body'] for s in ['Call the bank', 'test-path-words', KEY, 'dayStartHour', 'supabase']))
        txt = page.inner_text('body')
        check('settings: URL and key never shown', 'test-path-words' not in txt and KEY not in txt and 'Saved' in page.inner_html('#app'))
        page.evaluate("() => go('#/')"); time.sleep(0.3)
        # 3. One POST per burst, under 3 KB
        ctl('reset')
        page.evaluate(f"() => {{ toggleItem('{ids['w']}'); toggleItem('{ids['w']}'); toggleItem('{ids['w']}'); toggleItem('{ids['l']}'); }}"); time.sleep(2.6)
        ps = posts(hub_log())
        check('burst of 4 check-offs → exactly one POST', len(ps) == 1, len(ps))
        check('POST body under 3,000 bytes', ps and ps[0]['bytes'] < 3000, ps and ps[0]['bytes'])
        b2 = json.loads(ps[0]['body']) if ps else {}
        hw = next((h for h in b2.get('h', []) if h['i'] == ids['w']), {})
        check('payload reflects counts (water 4/8)', hw.get('c') == 4 and hw.get('t') == 8 and hw.get('d') is False, hw)
        check('gym block: Lift streak 1, week 1', b2.get('gym', {}).get('liftStreak') == 1 and b2.get('gym', {}).get('week') == 1, b2.get('gym'))
        # 3b. Unchanged state → no extra POST on foreground
        ctl('reset'); fg(page); time.sleep(1.5)
        check('foreground with nothing new: polls, no POST', len(posts(hub_log())) == 0 and any(e['p'].endswith('cmds') for e in hub_log()))
        # 4. Tap-to-check commands
        tk = page.evaluate("() => todayKey()")
        ctl('reset'); ctl('set', {'cmds': [
            {'v': 1, 'kind': 'habit_cmd', 'id': 'desk-a1', 'item': ids['r'], 'op': 'uncheck', 'day': tk, 'at': 1},
            {'v': 1, 'kind': 'habit_cmd', 'id': 'desk-a2', 'item': ids['w'], 'op': 'check', 'day': tk, 'at': 2},
            {'v': 1, 'kind': 'habit_cmd', 'id': 'desk-old', 'item': ids['w'], 'op': 'check', 'day': '2020-01-01', 'at': 0}]})
        fg(page); time.sleep(2.0)
        st = page.evaluate(f"() => ({{ r: S.completions.filter(c => c.itemId === '{ids['r']}' && c.dayKey === todayKey()).length, w: S.completions.filter(c => c.itemId === '{ids['w']}').length, a2: S.completions.filter(c => c.id === 'desk-a2').length }})")
        check('command uncheck applied', st['r'] == 0, st)
        check('command check applied with command id as completion id', st['w'] == 5 and st['a2'] == 1, st)
        ps = posts(hub_log())
        check('publish after commands carries acks (not the other-day one)', ps and json.loads(ps[-1]['body'])['acks'] == ['desk-a1', 'desk-a2'], ps and json.loads(ps[-1]['body'])['acks'])
        ctl('set', {'fail': None}); before = page.evaluate("() => S.completions.length")
        ctl('reset'); ctl('set', {'cmds': [{'v': 1, 'kind': 'habit_cmd', 'id': 'desk-a2', 'item': ids['w'], 'op': 'check', 'day': tk, 'at': 2}, {'v': 1, 'kind': 'habit_cmd', 'id': 'desk-a1', 'item': ids['r'], 'op': 'uncheck', 'day': tk, 'at': 1}]})
        fg(page); time.sleep(1.8)
        check('same commands applied twice → nothing changes', page.evaluate("() => S.completions.length") == before)
        check('acks are not resent once delivered', all(json.loads(x['body'])['acks'] == [] for x in posts(hub_log())))
        # reload: applied set persists
        page.reload(); page.wait_for_function('typeof booted !== "undefined" && booted'); time.sleep(2.0)
        check('after reload the applied set still blocks repeats', page.evaluate("() => S.completions.length") == before)
        # 5. CBE Lift credit
        ctl('reset'); ctl('set', {'events': [{'sessionId': 'sessA', 'date': tk, 'day': 'Legs', 'hits': 4, 'targets': 5, 'newCbes': 1, 'rx': 1797487106}], 'cmds': []})
        page.evaluate(f"() => {{ const ids = S.completions.filter(c => c.itemId === '{ids['l']}').map(c => c.id); removeCompletions(ids); }}"); time.sleep(0.3)
        fg(page); time.sleep(2.0)
        lc = page.evaluate(f"() => S.completions.filter(c => c.itemId === '{ids['l']}').map(c => c.id)")
        check('CBE event credits Lift as cbe-<sessionId>', lc == ['cbe-sessA'], lc)
        ctl('reset'); ctl('set', {'events': [{'sessionId': 'sessA', 'date': tk, 'rx': 1797487106}]})
        fg(page); time.sleep(1.5)
        evq = [e['q'] for e in hub_log() if e['p'].endswith('events')]
        check('events polled with since=<highest rx>', evq == ['since=1797487106'], evq)
        page.evaluate("() => { Desk.st.rx = 0; }"); fg(page); time.sleep(1.5)
        lc2 = page.evaluate(f"() => S.completions.filter(c => c.itemId === '{ids['l']}').length")
        check('same CBE event again (rx reset) → still one record', lc2 == 1, lc2)
        # 6. Two devices / sync: a remote copy of the same deterministic record merges into one
        ctl('reset')
        rec = page.evaluate("() => JSON.parse(JSON.stringify(S.completions.find(c => c.id === 'desk-a2')))")
        page.evaluate("async (rec) => { await Sync.applyRows([{ store: 'completions', id: rec.id, data: Object.assign({}, rec, { at: new Date().toISOString() }), deleted: false, updated_at: Date.now() + 5000, device: 'zzz-other', schema_version: Game.SCHEMA_VERSION }]); }", rec)
        check('same completion from another device → one record', page.evaluate("() => S.completions.filter(c => c.id === 'desk-a2').length") == 1)
        page.evaluate(f"async () => {{ await Sync.applyRows([{{ store: 'completions', id: 'remote-x1', data: {{ id: 'remote-x1', itemId: '{ids['r']}', categoryId: null, skillId: null, kind: 'habit', dayKey: todayKey(), at: new Date().toISOString(), tier: 1, xp: 10, text: 'Read 20 pages' }}, deleted: false, updated_at: Date.now() + 6000, device: 'zzz-other', schema_version: Game.SCHEMA_VERSION }}]); }}"); time.sleep(2.2)
        ps = posts(hub_log())
        rh = next((h for h in json.loads(ps[-1]['body'])['h'] if h['i'] == ids['r']), {}) if ps else {}
        check('check-off arriving through sync is published', len(ps) == 1 and rh.get('d') is True, (len(ps), rh))
        # 7. Failed hub never breaks a check-off
        for mode in ['500', 'drop']:
            ctl('reset'); ctl('set', {'fail': mode}); n0 = page.evaluate("() => S.completions.length")
            page.evaluate(f"() => toggleItem('{ids['w']}')"); time.sleep(2.4)
            ok = page.evaluate("() => S.completions.length") == n0 + 1
            stored = page.evaluate("async () => (await DB.getAll('completions')).length") == n0 + 1
            check(f'hub {mode}: check-off still saved', ok and stored)
        check('hub failure shows in Settings status, not as an error', page.evaluate("() => Desk.statusText()") != 'Linked')
        ctl('set', {'fail': None}); ctl('reset'); fg(page); time.sleep(2.0)
        check('hub back: next pass republishes', len(posts(hub_log())) == 1)
        # 8. Offline
        ctx.set_offline(True); n0 = page.evaluate("() => S.completions.length")
        page.evaluate(f"() => toggleItem('{ids['w']}')"); time.sleep(2.2)
        check('offline: check-off works', page.evaluate("() => S.completions.length") == n0 + 1 and page.evaluate("async () => (await DB.getAll('completions')).length") == n0 + 1)
        ctx.set_offline(False); time.sleep(2.0)
        # 9. Secrets: not in backups, sync rows, logs or toasts
        bk = page.evaluate("() => JSON.stringify(Game.buildBackup(gameState(), APP_VERSION, nowIso()))")
        check('backup excludes Hub URL and key', 'test-path-words' not in bk and KEY not in bk)
        check('secrets store never syncs', page.evaluate("() => !Game.SYNC_STORES.includes('secrets')"))
        check('console never logs the URL or key', not any(('test-path-words' in m or KEY in m) for m in consolelog), [m for m in consolelog if 'path' in m][:3])
        check('no uncaught page errors', not pageerr, pageerr[:3])
        # 10. Unlink → silence
        page.evaluate("() => Desk.unlink()"); ctl('reset'); time.sleep(0.3)
        page.evaluate(f"() => toggleItem('{ids['r']}')"); fg(page); time.sleep(2.2)
        check('unlink: zero hub requests', len(hub_log()) == 0)
        check('unlink: secrets removed from the device', page.evaluate("async () => (await DB.getAll('secrets')).filter(s => s.id.startsWith('desk')).length") == 0)
        b.close()
finally:
    srv.terminate(); hub.terminate()
fails = [r for r in results if not r[1]]
print(f"\n{len(results) - len(fails)}/{len(results)} passed")
sys.exit(1 if fails else 0)
