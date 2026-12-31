// Random work in two signed-in tabs and on a second device at once: nothing lost, everyone agrees with the account.
// SEEDS=1,2,3 ROUNDS=45 (default). OLD_TOO=1 adds a fourth copy on an older version (argument 3).
// Real Chrome, a real Postgres with supabase/setup.sql, made-up data only.
//   KIT=<folder with node_modules/pg and playwright-core> CHROME=/usr/bin/google-chrome \
//   node tests/stress.cjs [folder of the version to test] "" [folder of an older version]
// Run it where the internet can't be reached. Postgres: socket /tmp, port 54329, user postgres (see supa_standin.js).
const http = require('http'), fs = require('fs'), path = require('path'), KIT = process.env.KIT;
const { chromium } = require(KIT + '/node_modules/playwright-core'), SB = require('./supa_standin.js');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..')), ONLY = (process.argv[3] || '').split(',').filter(Boolean), OLD = process.argv[4] ? path.resolve(process.argv[4]) : null;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const kindVal = (f, n) => (f === 'notes' ? 'N' + n : f === 'tier' ? 1 + n % 5 : `0${n % 10}:15`);
const sleep = ms => new Promise(r => setTimeout(r, ms)), results = [];
const until = async (f, ms = 7000) => { const e = Date.now() + ms; let v; while (Date.now() < e) { try { v = await f(); if (v) return v; } catch (x) { /* again */ } await sleep(80); } return v; };

(async () => {
  const sb = await SB.start(); await sb.addUser('test@example.com', 'pw');
  const serve = root => new Promise(done => {
    const s = http.createServer((q, r) => {
      let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
      if (p === '/config.js') { r.writeHead(200, { 'Content-Type': 'text/javascript' }); return r.end(`window.HABITS_CONFIG={supabaseUrl:'${sb.url}',supabasePublishableKey:'${sb.key}'};`); }
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(root, p);
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(fs.readFileSync(f));
    }).listen(0, '127.0.0.1', () => done({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() }));
  });
  const web = await serve(ROOT), oldWeb = OLD ? await serve(OLD) : null;
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  let errs = [], ctxs = [];
  // A device: its own storage. dialogs: what every confirm() said.
  const device = async (clockOffset) => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }); ctxs.push(c); c.dialogs = [];
    await c.addInitScript(off => {
      window.__full = false; const o = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function () { if (window.__full) throw new DOMException('Storage full', 'QuotaExceededError'); return o.apply(this, arguments); };
      window.__said = []; const see = () => { if (document.body) new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.classList && n.classList.contains('toast')) window.__said.push(n.textContent); }))).observe(document.body, { childList: true }); else setTimeout(see, 1); }; see();
      window.__shift = off || 0; const D = Date; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + window.__shift); } static now() { return D.now() + window.__shift; } };
    }, clockOffset || 0);
    return c;
  };
  const open = async (c, url) => {
    const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => { c.dialogs.push(d.message()); d.accept(); });
    await p.goto(url || web.url); await p.waitForFunction(() => typeof booted !== 'undefined' && booted);
    await p.evaluate(() => {
      window.mk = (id, x) => Game.normalizeItem(Object.assign({ id, text: id, type: 'habit', repeat: { kind: 'daily' }, categoryId: null, sortOrder: 1, tier: 2, createdAt: '2026-01-01T12:00:00.000Z' }, x || {}), todayKey());
      window.comp = (id, item, back, x) => Game.normalizeCompletion(Object.assign({ id, itemId: item, dayKey: Game.addDays(todayKey(), -back), xp: 25, tier: 2, kind: 'habit', at: new Date(Date.now() - back * 864e5 - 36e5).toISOString() }, x || {}));
      window.seed = async (items, comps, more) => { S.items.push(...items); S.completions.push(...(comps || [])); recompute(); await persist([...items.map(x => ({ store: 'items', put: x })), ...(comps || []).map(x => ({ store: 'completions', put: x })), ...((more || []))]); S.settings.onboarded = true; await persist([{ store: 'settings', put: S.settings }]); render(); };
      window.disk = async s => (await DB.getAll(s)); window.idle = ms => new Promise(r => setTimeout(r, ms || 60));
      window.boxOf = id => document.querySelector(`#app [data-act="toggle"][data-id="${id}"]`);
    });
    return p;
  };
  const signIn = (p, plan) => p.evaluate(async plan => { const r = await Sync.signIn('test@example.com', 'pw'); if (r === 'choose') await Sync.join(plan || 'download'); S.settings.onboarded = true; await persist([{ store: 'settings', put: S.settings }]); while (Sync.running) await idle(30); await Sync.run(); render(); return r; }, plan);
  const sync = async (...ps) => { for (const p of ps) await p.evaluate(async () => { for (let i = 0; i < 100 && (Sync.running || Sync.again); i++) await idle(40); await Sync.run(); await writeQueue; for (let i = 0; i < 100 && Sync.running; i++) await idle(40); }); };
  const net = (c, on) => c.setOffline(!on);
  const pair = async (items, comps, url2) => { const c1 = await device(), p = await open(c1); await p.evaluate(([i, c]) => seed(i.map(x => mk(x.id, x)), c.map(x => comp(...x))), [items, comps || []]); await signIn(p); const c2 = await device(), q = await open(c2, url2); await signIn(q); return { c1, p, c2, q }; };
  const full = (p, v) => p.evaluate(v => { window.__full = v; }, v);
  const kept = p => p.evaluate(async () => JSON.stringify(((await disk('secrets')).find(x => x.id === 'replaced') || {}).list || []));
  const cloud = (store, id) => sb.rows(`where store='${store}'${id ? ` and id='${id}'` : ''}`);
  const check = async (id, what, f) => {
    if (ONLY.length && !ONLY.includes(id)) return;
    await sb.wipe(); sb.setDelay(0); sb.setDown(false); errs = [];
    let ok = false, info = '';
    try { const r = await f(); [ok, info] = Array.isArray(r) ? r : [r, '']; } catch (e) { info = 'ERR ' + String(e.message).split('\n')[0].slice(0, 200); }
    if (errs.length) { ok = false; info += ' page errors: ' + errs.slice(0, 2).join(' | '); }
    for (const c of ctxs.splice(0)) await c.close().catch(() => {});
    results.push({ id, what, ok: !!ok, info: String(info) }); console.log(`${ok ? 'pass' : 'FAIL'} ${id.padEnd(4)} ${what}${ok && !process.env.V ? '' : '   [' + String(info).slice(0, 420) + ']'}`);
  };


  for (const seed0 of (process.env.SEEDS || '1,2,3').split(',').map(Number)) await check('S' + seed0, `seed ${seed0}: two tabs and a second device, ${process.env.ROUNDS || 45} rounds${oldWeb && process.env.OLD_TOO ? ', an older version too' : ''}`, async () => {
    let seed = seed0; const R = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const A = ['a', 'b', 'd'], base = ['shared', 'ha', 'hb', 'hd'].map(id => ({ id }));
    const { c1, p, c2, q } = await pair(base); const t2 = await open(c1); const T = [p, t2, q]; let old = null;
    if (oldWeb && process.env.OLD_TOO) { const c3 = await device(); old = await open(c3, oldWeb.url); await signIn(old); }
    const want = { items: new Set(base.map(x => x.id)), comps: new Set(), gone: new Set(), text: {}, shared: {}, set: {} }; let k = 0;
    const FIELD = ['notes', 'tier', 'remindAt'], SET = ['weeklyGoal', 'nudgeAt', 'plannerSetupDismissed'];
    for (let r = 0; r < +(process.env.ROUNDS || 45); r++) {
      await Promise.all(T.map(async (t, ti) => {
        k++; const n = k, kind = Math.floor(R() * 7), me = A[ti];
        if (kind === 0) { const id = `n${n}`; want.items.add(id); return t.evaluate(async id => { const x = mk(id, { type: 'task', repeat: null }); S.items.push(x); await persist([{ store: 'items', put: x }]); }, id); }
        if (kind === 1) { const v = kindVal(FIELD[ti], n); want.shared[FIELD[ti]] = v; return t.evaluate(async ([f, v]) => { updateItem('shared', { [f]: v }); await writeQueue; }, [FIELD[ti], v]); }
        if (kind === 2) { const id = `x${n}`; want.comps.add(id); return t.evaluate(async ([id, h, n]) => { const c = comp(id, h, 400 + n); S.completions.push(c); await persist([{ store: 'completions', put: c }]); recompute(); }, [id, 'h' + me, n]); }
        if (kind === 3) { want.text['h' + me] = 'T' + n; return t.evaluate(async ([id, v]) => { updateItem(id, { notes: v }); await writeQueue; }, ['h' + me, 'T' + n]); }
        if (kind === 4) { const v = SET[ti] === 'weeklyGoal' ? 50 + (n % 6) * 10 : SET[ti] === 'nudgeAt' ? `1${n % 10}:30` : n % 2 === 0; want.set[SET[ti]] = v; return t.evaluate(async ([f, v]) => { saveSettings({ [f]: v }); await writeQueue; }, [SET[ti], v]); }
        if (kind === 5) { const mine = [...want.comps].filter(c => !want.gone.has(c) && +c.slice(1) % 3 === n % 3 && (+c.slice(1) - 1) % 3 === ti); const c = mine[0]; if (!c) return; const had = await t.evaluate(async c => { if (!S.completions.some(x => x.id === c)) return false; removeCompletions([c]); await writeQueue; return true; }, c); if (had) want.gone.add(c); return; }
        return t.evaluate(async h => { toggleItem(h, null); await writeQueue; }, 'h' + me).then(() => { want.tog = want.tog || {}; want.tog['h' + me] = !want.tog['h' + me]; });
      }));
      if (old && R() < .4) { const id = `o${r}`; want.comps.add(id); await old.evaluate(async ([id, n]) => { const c = comp(id, 'shared', 900 + n); S.completions.push(c); await persist([{ store: 'completions', put: c }]); recompute(); }, [id, r]); }
      if (R() < .4) for (const t of T) t.evaluate(() => { Sync.run(); }).catch(() => {});
      if (R() < .15) { await net(c2, false); setTimeout(() => net(c2, true).catch(() => {}), 500); }
      await sleep(R() * 250);
    }
    await net(c2, true); await sleep(600); const all = old ? [...T, old] : T; for (let i = 0; i < 4; i++) { for (const t of all) await t.evaluate(() => { Sync.retryMs = 0; }); await sync(...all); await sleep(150); }
    const see = (t, from) => t.evaluate(async from => { const I = from === 'disk' ? await disk('items') : S.items, C = from === 'disk' ? await disk('completions') : S.completions, st = from === 'disk' ? (await disk('settings'))[0] : S.settings; const s = I.find(i => i.id === 'shared') || {}; return { items: I.map(i => i.id).sort().join(), comps: C.map(c => c.id).sort().join(), shared: [s.notes, s.tier, s.remindAt].join('|'), text: ['ha', 'hb', 'hd'].map(h => (I.find(i => i.id === h) || {}).notes).join('|'), set: [st.weeklyGoal, st.nudgeAt, st.plannerSetupDismissed].join('|'), xp: C.reduce((a, c) => a + c.xp, 0) }; }, from);
    const got = []; for (const t of T) got.push(await see(t, 'mem'), await see(t, 'disk')); if (old) got.push(await see(old, 'mem'));
    const day = await p.evaluate(() => todayKey()); for (const h of Object.keys(want.tog || {})) if (want.tog[h]) want.comps.add(`c-${h}-${day}`);
    const w = { items: [...want.items].sort().join(), comps: [...want.comps].filter(c => !want.gone.has(c)).sort().join() };
    const acc = await sb.rows('where not deleted'), accI = acc.filter(r => r.store === 'items').map(r => r.id).sort().join(), accC = acc.filter(r => r.store === 'completions').map(r => r.id).sort().join();
    const same = got.every(g => JSON.stringify(g) === JSON.stringify(got[0])), lost = w.items === got[0].items && w.comps === got[0].comps && accI === w.items && accC === w.comps;
    const vals = [['notes', 0], ['tier', 1], ['remindAt', 2]].every(([f, i]) => want.shared[f] === undefined || String(want.shared[f]) === got[0].shared.split('|')[i]) && ['ha', 'hb', 'hd'].every((h, i) => !want.text[h] || want.text[h] === got[0].text.split('|')[i]) && SET.every((f, i) => want.set[f] === undefined || String(want.set[f]) === got[0].set.split('|')[i]);
    const diff = (a, b) => a.split(',').filter(x => !b.split(',').includes(x));
    return [same && lost && vals, JSON.stringify({ same, lost, vals, missing: [diff(w.items, got[0].items), diff(w.comps, got[0].comps)], extra: [diff(got[0].items, w.items), diff(got[0].comps, w.comps)], acc: [diff(w.comps, accC), diff(accC, w.comps)], want: [want.shared, want.text, want.set], got: got.map(g => [g.shared, g.text, g.set].join(' ; ')), n: [want.items.size, want.comps.size, want.gone.size] })];
  });
  await b.close(); web.close(); if (oldWeb) oldWeb.close(); await sb.stop();
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad} of ${results.length} pass`);
  if (process.env.JSON_OUT) fs.writeFileSync(process.env.JSON_OUT, JSON.stringify(results, null, 1));
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
