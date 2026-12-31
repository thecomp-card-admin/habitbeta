// Habits' own faults, one check each (H = the 29-30 Dec 2026 code check, C = Claude's own, T = found while fixing, R M P X = found by the reviewer).
// Real Chrome, a real Postgres with supabase/setup.sql, made-up data only.
//   KIT=<folder with node_modules/pg and playwright-core> CHROME=/usr/bin/google-chrome \
//   node tests/faults.cjs [folder of the version to test] [only,these] [folder of an older version, for the O checks]
// Run it where the internet can't be reached. Postgres: socket /tmp, port 54329, user postgres (see supa_standin.js).
const http = require('http'), fs = require('fs'), path = require('path'), KIT = process.env.KIT;
const { chromium } = require(KIT + '/node_modules/playwright-core'), SB = require('./supa_standin.js');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..')), ONLY = (process.argv[3] || '').split(',').filter(Boolean), OLD = process.argv[4] ? path.resolve(process.argv[4]) : null;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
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

  // ---- failed saves
  await check('H1', 'a restore that can’t be saved changes nothing, says so, and deletes nothing in the account', async () => {
    const { p } = await pair([{ id: 'h' }], [['c1', 'h', 0], ['c2', 'h', 1]]);
    const bk = await p.evaluate(() => { const x = Game.buildBackup(S, '1', nowIso()); x.completions = []; if (x.counts) x.counts.completions = 0; return JSON.stringify(x); });
    await full(p, true); await p.evaluate(async bk => { window.__said.length = 0; await importBackupFile({ text: async () => bk }); await idle(300); }, bk);
    const r = await p.evaluate(async () => ({ mem: S.completions.length, disk: (await disk('completions')).length, said: __said.join(' | ') }));
    await sync(p); await full(p, false); await sync(p); await sleep(300);
    const live = (await cloud('completions')).filter(x => !x.deleted).length;
    return [r.mem === 2 && r.disk === 2 && !/restored/i.test(r.said) && r.said && live === 2, JSON.stringify([r, live])];
  });
  await check('H1b', 'a check-off that can’t be saved is never called saved, and is saved once there is room', async () => {
    const c = await device(), p = await open(c); await p.evaluate(() => seed([mk('h')])); await full(p, true);
    await p.evaluate(async () => { __said.length = 0; toggleItem('h', null); addItem({ text: 'Rent', type: 'task' }); toast('Added “Rent”'); await idle(500); });
    const a = await p.evaluate(async () => ({ said: __said.filter(x => /added|saved(?! this)/i.test(x)), bar: (document.querySelector('#notsaved') || {}).innerText || '', disk: (await disk('completions')).length }));
    await full(p, false); await p.evaluate(async () => { const x = document.querySelector('[data-act=save-retry]'); if (x) x.click(); else toggleItem('none', null); await idle(400); });
    const d = await p.evaluate(async () => [(await disk('completions')).length, (await disk('items')).some(i => i.text === 'Rent'), !!document.querySelector('#notsaved')]);
    return [!a.said.length && /not saved/i.test(a.bar) && d[0] === 1 && d[1] && !d[2], JSON.stringify([a, d])];
  });
  await check('H1c', 'records that come in while storage is full arrive later, none is skipped', async () => {
    const { p, q } = await pair([{ id: 'h' }]);
    await p.evaluate(() => { addItem({ text: 'Rent', type: 'task' }); toggleItem('h', null); }); await sync(p);
    await full(q, true); await sync(q); await full(q, false); await q.evaluate(() => { Sync.retryMs = 0; }); await sync(q); await sync(q);
    const cur = await q.evaluate(async () => { const st = (await disk('secrets')).find(x => x.id === 'syncState'); return Date.parse(st.cursor); });
    const n = await q.evaluate(async () => [(await disk('items')).some(i => i.text === 'Rent'), (await disk('completions')).length, S.completions.length]);
    return [n[0] && n[1] === 1 && n[2] === 1, JSON.stringify([n, cur])];
  });
  await check('H1d', 'an uncheck that isn’t saved doesn’t take the check-off out of the account', async () => {
    const { p } = await pair([{ id: 'h' }], [['c1', 'h', 0]]);
    await full(p, true); await p.evaluate(async () => { toggleItem('h', null); await idle(300); }); await sync(p); await p.evaluate(() => Sync.run()); await sleep(300);
    const live = (await cloud('completions', 'c1')).filter(x => !x.deleted).length, disk = await p.evaluate(async () => (await disk('completions')).length);
    return [live === 1 && disk === 1, `account ${live}, device ${disk}`];
  });
  // ---- history
  await check('H2', 'habit turned into a task: unticking it takes off one check-off, and it can be ticked again', async () => {
    const c = await device(), p = await open(c);
    const r = await p.evaluate(async () => {
      await seed([mk('h')], Array.from({ length: 30 }, (_, i) => comp('c' + i, 'h', i + 1)));
      toggleItem('h', null); updateItem('h', { type: 'task', repeat: null }); const a = S.completions.length; toggleItem('h', null); await writeQueue; const n = S.completions.length, done = Game.isDone(itemById('h'), Game.byId(S.items), IDX, todayKey());
      toggleItem('h', null); await writeQueue; return [a, n, done, S.completions.length, Game.isDone(itemById('h'), Game.byId(S.items), IDX, todayKey()), (await disk('completions')).length];
    });
    return [JSON.stringify(r) === '[31,30,false,31,true,31]', JSON.stringify(r)];
  });
  await check('H3', 'tapping a box that looks empty never removes a check-off that just came in', async () => {
    const { p, q } = await pair([{ id: 'h', text: 'Read' }]);
    await q.evaluate(async () => { go('#/list/all'); await idle(200); document.querySelector('#newitem').focus(); });
    await p.evaluate(() => toggleItem('h', null)); await sync(p); await sync(q);
    const r = await q.evaluate(async () => { const e = boxOf('h'), was = !!e.querySelector('.check.done'); e.click(); await writeQueue; await idle(100); return [was, S.completions.length, !!boxOf('h').querySelector('.check.done')]; });
    return [r[1] === 1 && r[2], JSON.stringify(r)];
  });
  // ---- restore
  await check('H4', 'a backup with a part missing or damaged is refused and nothing changes', async () => {
    const c = await device(), p = await open(c);
    const r = await p.evaluate(async () => {
      const rv = Game.normalizeReview({ kind: 'annual', year: 2026, answers: { wentWell: 'Ran 10k' } }); S.reviews.push(rv); await seed([mk('h')], [comp('c1', 'h', 0), comp('c2', 'h', 1)], [{ store: 'reviews', put: rv }]);
      const good = JSON.stringify(Game.buildBackup(gameState(), '1', nowIso())), bad = [];
      for (const part of ['reviews', 'completions', 'achievements', 'skills', 'settings']) { const x = JSON.parse(good); delete x[part]; bad.push([part, JSON.stringify(x)]); }
      { const x = JSON.parse(good); delete x.completions[0].dayKey; bad.push(['damaged check-off', JSON.stringify(x)]); }
      { const x = JSON.parse(good); x.items[0] = null; bad.push(['damaged item', JSON.stringify(x)]); }
      bad.push(['cut off', good.slice(0, -40)]);
      const out = [];
      for (const [n, t] of bad) { await importBackupFile({ text: async () => t }); await writeQueue; if (S.completions.length !== 2 || S.reviews.length !== 1 || !S.items.length || (await disk('reviews')).length !== 1) out.push(n); }
      await importBackupFile({ text: async () => good }); await writeQueue;
      return [out, S.completions.length, S.reviews.length, S.reviews[0] && S.reviews[0].answers.wentWell];
    });
    return [!r[0].length && r[1] === 2 && r[2] === 1 && r[3] === 'Ran 10k', JSON.stringify(r)];
  });
  await check('H4b', 'a restore says how much would go', async () => {
    const c = await device(), p = await open(c);
    await p.evaluate(async () => { await seed([mk('h')], [comp('c1', 'h', 0)]); const bk = JSON.stringify(Game.buildBackup(gameState(), '1', nowIso())); toggleItem('h', null, Game.addDays(todayKey(), 0)); toggleItem('h', null); const n = [comp('x1', 'h', 3), comp('x2', 'h', 4)]; S.completions.push(...n); await persist(n.map(x => ({ store: 'completions', put: x }))); addItem({ text: 'Rent', type: 'task' }); await writeQueue; await importBackupFile({ text: async () => bk }); });
    const t = c.dialogs.join('\n'); return [/3 check-offs|2 check-offs/.test(t.split('not in the backup')[1] || '') && /1 item/.test(t.split('not in the backup')[1] || ''), t.slice(-160)];
  });
  for (const pick of ['backup', 'account']) await check(pick === 'backup' ? 'H9' : 'H9b', `a restore done offline ends as the ${pick}, not a mix`, async () => {
    const { c1, p, q } = await pair([{ id: 'h' }, { id: 'g' }], [['c1', 'h', 2]]);
    const bk = await p.evaluate(() => JSON.stringify(Game.buildBackup(gameState(), '1', nowIso())));
    await p.evaluate(async () => { updateItem('h', { text: 'Later name' }); toggleItem('g', null); await writeQueue; }); await sync(p); await sync(q);
    await net(c1, false); await q.evaluate(async () => { toggleItem('h', null); addItem({ text: 'Added elsewhere', type: 'task' }); updateItem('g', { notes: 'from the other device' }); await writeQueue; }); await sync(q);
    const acc = (await sb.rows('where not deleted')).map(r => r.store + r.id).sort().join();
    await p.evaluate(async bk => { await importBackupFile({ text: async () => bk }); await writeQueue; }, bk);
    await net(c1, true); await p.evaluate(() => { Sync.retryMs = 0; Sync.run(); });
    await until(() => p.evaluate(() => !!document.querySelector('[data-act=sync-restore]')), 3000);
    await p.evaluate(pick => { const x = document.querySelector(`[data-act=sync-restore][data-v=${pick}]`); if (x) x.click(); }, pick); await sleep(500); await sync(p); await sync(q); await sync(p);
    const see = t => t.evaluate(async () => JSON.stringify([(await disk('items')).map(i => i.text + '/' + i.notes).sort(), (await disk('completions')).map(x => x.id).sort().length, S.items.length, S.completions.length]));
    const [a, d] = [await see(p), await see(q)], want = pick === 'backup' ? '[["g/","h/"],1,2,1]' : '[["Added elsewhere/","Later name/","g/from the other device"],3,3,3]';
    return [a === want && d === want, `${a} ${d} want ${want} (account was ${acc.length})`];
  });
  // ---- editors
  await check('H5', 'saving an old open core value keeps what another device changed', async () => {
    const { p, q } = await pair([{ id: 'h' }]);
    await p.evaluate(async () => { saveSettings({ coreValues: [Game.normalizeCoreValue({ id: 'v1', name: 'Calm', questions: 'Old' }, new Set())] }); await writeQueue; }); await sync(p); await sync(q);
    await q.evaluate(async () => { go('#/review'); await idle(150); Sheet.push(valueSheet('v1')); await idle(100); });
    await p.evaluate(async () => { saveSettings({ coreValues: [Object.assign({}, S.settings.coreValues[0], { questions: 'New' }), Game.normalizeCoreValue({ id: 'v2', name: 'Craft', questions: '' }, new Set())] }); await writeQueue; }); await sync(p); await sync(q);
    await q.evaluate(async () => { document.querySelector('[data-act=sheet-right]').click(); await idle(300); }); await sync(q); await sync(p);
    const r = await p.evaluate(() => S.settings.coreValues.map(v => v.name + ':' + v.questions).join()); return [r === 'Calm:New,Craft:', r];
  });
  await check('H5b', 'saving an old open achievement keeps a rule changed on another device', async () => {
    const { p, q } = await pair([{ id: 'h' }]);
    await p.evaluate(async () => { saveAchievement(Game.normalizeRecord('achievements', { name: 'Mine', kind: 'count', metric: 'completions', threshold: 40 }, 'a1')); await writeQueue; }); await sync(p); await sync(q);
    await q.evaluate(async () => { go('#/achievements'); await idle(150); Sheet.push(achievementSheet('a1')); await idle(100); const n = document.querySelector('#a-icon'); n.value = '🎯'; });
    await p.evaluate(async () => { saveAchievement(Object.assign({}, S.achievements.find(a => a.id === 'a1'), { threshold: 90 })); await writeQueue; }); await sync(p); await sync(q);
    await q.evaluate(async () => { document.querySelector('[data-act=sheet-right]').click(); await idle(300); }); await sync(q); await sync(p);
    const r = await p.evaluate(() => { const a = S.achievements.find(a => a.id === 'a1'); return a.threshold + a.icon; }); return [r === '90🎯', r];
  });
  await check('H5c', 'different fields of one item changed offline on two devices: both stay', async () => {
    const { c1, p, c2, q } = await pair([{ id: 'h', text: 'Read', notes: '' }]);
    await net(c1, false); await net(c2, false); await p.evaluate(async () => { updateItem('h', { notes: 'chapter 4' }); await writeQueue; }); await sleep(30); await q.evaluate(async () => { updateItem('h', { tier: 5 }); await writeQueue; });
    await net(c1, true); await sync(p); await net(c2, true); await sync(q); await sync(p);
    const see = t => t.evaluate(() => { const i = itemById('h'); return i.notes + '|' + i.tier; }), a = await see(p), d = await see(q); return [a === 'chapter 4|5' && d === a, a + ' / ' + d];
  });
  await check('H5d', 'the same field changed on both: the newer wins, and the older can be read and put back', async () => {
    const { c1, p, c2, q } = await pair([{ id: 'h', text: 'Read', notes: '' }]);
    await net(c1, false); await net(c2, false); await p.evaluate(async () => { updateItem('h', { notes: 'older note' }); await writeQueue; }); await sleep(40); await q.evaluate(async () => { updateItem('h', { notes: 'newer note' }); await writeQueue; });
    await net(c2, true); await sync(q); await net(c1, true); await sync(p); await sync(q);
    const n = [await p.evaluate(() => itemById('h').notes), await q.evaluate(() => itemById('h').notes)], k = await kept(p) + await kept(q);
    const back = await p.evaluate(async () => { go('#/settings'); await idle(200); const o = document.querySelector('[data-act=replaced-open]'); if (!o) return 'no list'; o.click(); await idle(150); const t = document.querySelector('.sheet').innerText; document.querySelector('[data-act=replaced-back]').click(); await idle(200); return [/older note/.test(t), itemById('h').notes].join(); });
    return [n[0] === 'newer note' && n[1] === 'newer note' && /older note/.test(k) && back === 'true,older note', JSON.stringify([n, k, back])];
  });
  await check('H5e', 'one device deletes, one edits: the later one wins, and a lost edit is kept to read', async () => {
    const { c1, p, c2, q } = await pair([{ id: 'x', type: 'task', repeat: null, text: 'X' }, { id: 'y', type: 'task', repeat: null, text: 'Y' }]);
    await net(c1, false); await net(c2, false);
    await p.evaluate(async () => { deleteItem('x'); updateItem('y', { notes: 'edited first' }); await writeQueue; }); await sleep(40); await q.evaluate(async () => { updateItem('x', { notes: 'edited later' }); deleteItem('y'); await writeQueue; });
    await net(c1, true); await sync(p); await net(c2, true); await sync(q); await sync(p); await sync(q);
    const see = t => t.evaluate(() => S.items.map(i => i.id + ':' + i.notes).join()), a = await see(p), d = await see(q), k = await kept(p) + await kept(q); return [a === 'x:edited later' && d === a && /edited first/.test(k), JSON.stringify([a, d, k.length])];
  });
  // ---- typed text
  await check('H6', 'notes being typed survive a redraw (coming back to the app)', async () => {
    const c = await device(), p = await open(c); await p.evaluate(async () => { await seed([mk('h')]); go('#/habits'); await idle(150); Sheet.push(itemSheet('h')); await idle(150); });
    await p.click('#f-notes'); await p.keyboard.type('call about the refund'); await p.evaluate(async () => { document.dispatchEvent(new Event('visibilitychange')); render(); await idle(200); });
    const r = await p.evaluate(() => [document.querySelector('#f-notes').value, itemById('h').notes]); await p.keyboard.type('!'); await sleep(100);
    const t = await p.evaluate(() => document.querySelector('#f-notes').value); return [r[0] === 'call about the refund' && t === 'call about the refund!', JSON.stringify([r, t])];
  });
  await check('H6b', 'notes being typed survive the day turning over', async () => {
    const c = await device(), p = await open(c); await p.evaluate(async () => { await seed([mk('h')]); go('#/habits'); await idle(150); Sheet.push(itemSheet('h')); await idle(150); });
    await p.click('#f-notes'); await p.keyboard.type('half a sent'); await p.evaluate(async () => { __shift += 864e5; softRender(); await idle(150); }); await p.keyboard.type('ence');
    const t = await p.evaluate(() => (document.activeElement || {}).value + '|' + document.querySelector('#f-notes').value); return [t === 'half a sentence|half a sentence', t];
  });
  await check('C3', 'notes and title typed, then the app closed: saved', async () => {
    const c = await device(), p = await open(c); await p.evaluate(async () => { await seed([mk('h', { text: 'Read' })]); go('#/habits'); await idle(150); Sheet.push(itemSheet('h')); await idle(150); });
    await p.click('#f-text'); await p.keyboard.press('End'); await p.keyboard.type(' more'); await p.click('#f-notes'); await p.keyboard.type('pick up at five');
    await p.evaluate(async () => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); await idle(250); }); await p.close({ runBeforeUnload: false });
    const q = await open(c), r = await q.evaluate(() => itemById('h').text + '|' + itemById('h').notes); return [r === 'Read more|pick up at five', r];
  });
  await check('T8', 'a check-off, an uncheck and a note, and the page closed in the same instant: all there next time', async () => {
    const c = await device(), p = await open(c); await p.evaluate(async () => { await seed([mk('h', { text: 'Read' }), mk('g')], [comp('c1', 'g', 0)]); go('#/habits'); await idle(150); Sheet.push(itemSheet('h')); await idle(150); }); let bad = 0;
    await p.fill('#f-notes', 'one more thing'); await p.evaluate(() => { toggleItem('h', null); toggleItem('g', null); location.reload(); }); await sleep(400); await p.waitForFunction(() => typeof booted !== 'undefined' && booted); await sleep(200);
    const r = await p.evaluate(async () => [itemById('h').notes, S.completions.map(x => x.itemId).join(), Object.keys(localStorage).filter(k => /unsaved/.test(k)).length]); return [JSON.stringify(r) === '["one more thing","h",0]', JSON.stringify(r)];
  });
  await check('H6c', 'a new reminder’s title and notes survive closing the app before Add', async () => {
    const c = await device(), p = await open(c); await p.evaluate(async () => { await seed([mk('h')]); go('#/lists'); await idle(150); Sheet.push(quickAddSheet(null)); await idle(150); });
    await p.fill('#qa-text', 'Call the bank'); await p.fill('#qa-notes', 'ask about the fee'); await p.close();
    const q = await open(c), r = await q.evaluate(async () => { go('#/lists'); await idle(150); Sheet.push(quickAddSheet(null)); await idle(150); const v = document.querySelector('#qa-text').value + '|' + document.querySelector('#qa-notes').value; document.querySelector('[data-act=sheet-right]').click(); await idle(200); const n = S.items.find(i => i.text === 'Call the bank'); Sheet.push(quickAddSheet(null)); await idle(150); return [v, n && n.notes, document.querySelector('#qa-text').value]; });
    return [r[0] === 'Call the bank|ask about the fee' && r[1] === 'ask about the fee' && r[2] === '', JSON.stringify(r)];
  });
  // ---- first sign-in and the desk
  await check('H7', 'first sign-in: a renamed starter list counts as yours and keeps its name', async () => {
    const c1 = await device(), p = await open(c1); await p.evaluate(() => seed([mk('h')])); await signIn(p);
    const c2 = await device(), q = await open(c2); await q.evaluate(async () => { updateCategory('list_reminders', { name: 'Errands' }); await writeQueue; });
    const r = await signIn(q, 'merge'); await sync(q); await sync(p);
    const see = t => t.evaluate(() => S.categories.map(x => x.name).sort().join()), a = await see(p), d = await see(q); return [r === 'choose' && a === 'Errands' && d === a, JSON.stringify([r, a, d])];
  });
  await check('H7b', 'renamed here and in the account: both lists are there, with their own items', async () => {
    const c1 = await device(), p = await open(c1); await p.evaluate(async () => { await seed([mk('h', { categoryId: 'list_reminders' })]); updateCategory('list_reminders', { name: 'Home' }); await writeQueue; }); await signIn(p);
    const c2 = await device(), q = await open(c2); await q.evaluate(async () => { updateCategory('list_reminders', { name: 'Errands' }); addItem({ text: 'Stamps', type: 'task', categoryId: 'list_reminders' }); await writeQueue; });
    await signIn(q, 'merge'); await sync(q); await sync(p);
    const see = t => t.evaluate(() => S.categories.map(x => x.name + ':' + S.items.filter(i => i.categoryId === x.id).map(i => i.text)).sort().join(';')), a = await see(p), d = await see(q); return [a === 'Errands:Stamps;Home:h' && d === a, JSON.stringify([a, d])];
  });
  const desk = (q, cmds) => q.evaluate(async cmds => {
    Desk.cfg = { id: 'deskHub', url: 'http://x/', key: 'k' }; Desk.st = Desk.blankState(); Desk.send = async () => true; window.__cmds = cmds;
    Desk.call = async (m, path) => ({ ok: true, json: path === 'api/app/cmds' ? { cmds: __cmds.filter(c => !Desk.st.acks.includes(c.id)) } : { events: [] } }); await Desk.pass(); return Desk.st.acks.slice();
  }, cmds);
  await check('H8', 'a desk uncheck waits for its check-off to arrive', async () => {
    const { p, q } = await pair([{ id: 'h' }]); const day = await q.evaluate(() => todayKey());
    await p.evaluate(async () => { toggleItem('h', null); await writeQueue; }); await sync(p); await sleep(1100); const at = Math.floor(Date.now() / 1000);
    await q.evaluate(() => { const o = Sync.fetchChanges.bind(Sync); Sync.fetchChanges = async (...a) => { await new Promise(r => { window.__go = r; }); return o(...a); }; const race = Promise.race; window.__race = race; Promise.race = x => race.call(Promise, [...x, new Promise(r => setTimeout(r, 200))]); });
    const early = await desk(q, [{ v: 1, kind: 'habit_cmd', id: 'desk-u1', item: 'h', op: 'uncheck', day, at }]);
    await q.evaluate(async () => { Sync.fetchChanges = Object.getPrototypeOf(Sync).fetchChanges || Sync.fetchChanges; for (let i = 0; i < 30; i++) { if (window.__go) window.__go(); await idle(50); } });
    await until(() => q.evaluate(() => { if (window.__go) window.__go(); return Desk.st.acks.length && !S.completions.length; }), 4000);
    await q.evaluate(async () => { const t = Desk.pass(); for (let i = 0; i < 20; i++) { if (window.__go) window.__go(); await idle(50); } await t; });
    const r = await q.evaluate(() => [S.completions.length, Desk.st.acks]); return [r[0] === 0 && r[1].includes('desk-u1'), JSON.stringify([early, r])];
  });
  await check('H8b', 'a waiting desk uncheck never removes a check-off made after it', async () => {
    const { q } = await pair([{ id: 'h' }]); const day = await q.evaluate(() => todayKey()), at = Math.floor(Date.now() / 1000) - 5;
    const cmd = [{ v: 1, kind: 'habit_cmd', id: 'desk-u2', item: 'h', op: 'uncheck', day, at }]; await desk(q, cmd);
    const r = await q.evaluate(async () => { Desk.st.acks = []; Desk.st.applied = {}; toggleItem('h', null); await writeQueue; await Desk.pass(); return [S.completions.length, Desk.st.acks]; }); return [r[0] === 1 && r[1].includes('desk-u2'), JSON.stringify(r)];
  });
  // ---- numbers
  await check('H10', 'one task checked off on two devices counts once', async () => {
    const { c1, p, c2, q } = await pair([{ id: 't', type: 'task', repeat: null, tier: 3 }]);
    await net(c1, false); await net(c2, false); await p.evaluate(async () => { toggleItem('t', null); await writeQueue; }); await sleep(30); await q.evaluate(async () => { toggleItem('t', null); await writeQueue; });
    await net(c1, true); await sync(p); await net(c2, true); await sync(q); await sync(p);
    const see = t => t.evaluate(() => S.completions.length + '/' + TOTALS.overall), a = await see(p), d = await see(q); return [a === '1/50' && d === a, a + ' ' + d];
  });
  await check('C1', 'one habit checked on two devices counts once, and one tap unchecks it', async () => {
    const { c1, p, c2, q } = await pair([{ id: 'h' }]);
    await net(c1, false); await net(c2, false); await p.evaluate(async () => { toggleItem('h', null); await writeQueue; }); await sleep(30); await q.evaluate(async () => { toggleItem('h', null); await writeQueue; });
    await net(c1, true); await sync(p); await net(c2, true); await sync(q); await sync(p);
    const xp = await p.evaluate(() => TOTALS.overall); await p.evaluate(async () => { toggleItem('h', null); await writeQueue; }); await sync(p); await sync(q);
    const n = await q.evaluate(() => S.completions.length); return [xp === 25 && n === 0, `XP ${xp}, left after one tap ${n}`];
  });
  await check('C1b', 'a habit checked in the app and on the desk before they synced counts once', async () => {
    const { c1, p, q } = await pair([{ id: 'h' }]);
    await net(c1, false); await p.evaluate(async () => { toggleItem('h', null); await writeQueue; });
    await q.evaluate(async () => { applyDeskCommand({ id: 'desk-9', item: 'h', op: 'check' }, todayKey()); await writeQueue; }); await sync(q); await net(c1, true); await sync(p); await sync(q); await sync(p);
    const see = t => t.evaluate(() => S.completions.length + '/' + TOTALS.overall), a = await see(p), d = await see(q); return [a === '1/25' && d === a, a + ' ' + d];
  });
  await check('C1c', 'water, 8 a day: 3 on the phone and 2 on the laptop are 5; more than 8 stay 8', async () => {
    const { c1, p, c2, q } = await pair([{ id: 'w', timesPerDay: 8, tier: 1 }]);
    const tap = (t, n) => t.evaluate(async n => { for (let i = 0; i < n; i++) toggleItem('w', null); await writeQueue; }, n), see = t => t.evaluate(() => S.completions.length + '/' + TOTALS.overall);
    await net(c1, false); await net(c2, false); await tap(p, 3); await tap(q, 2); await net(c1, true); await sync(p); await net(c2, true); await sync(q); await sync(p); const a = [await see(p), await see(q)].join();
    await net(c1, false); await net(c2, false); await tap(p, 3); await tap(q, 2); await net(c1, true); await sync(p); await net(c2, true); await sync(q); await sync(p); await sync(q); const d = [await see(p), await see(q)].join();
    return [a === '5/50,5/50' && d === '8/80,8/80', a + ' then ' + d];
  });
  await check('C1d', 'a target lowered today keeps what was done under the higher one', async () => {
    const { p, q } = await pair([{ id: 'w', timesPerDay: 8, tier: 1 }]);
    await p.evaluate(async () => { for (let i = 0; i < 6; i++) toggleItem('w', null); await writeQueue; updateItem('w', { timesPerDay: 4 }); await writeQueue; }); await sync(p); await sync(q); await sync(p);
    const r = [await p.evaluate(() => S.completions.length), await q.evaluate(() => S.completions.length)]; return [r.join() === '6,6', r.join()];
  });
  await check('C2', 'adding a day to a habit doesn’t rewrite its streak', async () => {
    const c = await device(), p = await open(c);
    const r = await p.evaluate(async () => { const cs = []; let d = 1; while (cs.length < 40) { const k = Game.addDays(todayKey(), -d), w = Game.weekdayOf(k); if (w >= 1 && w <= 5) cs.push(comp('c' + d, 'h', d)); d++; } await seed([mk('h', { repeat: { kind: 'custom', days: [1, 2, 3, 4, 5] } })], cs); const a = Game.habitStreak(itemById('h'), IDX, todayKey()).current; updateItem('h', { repeat: { kind: 'custom', days: [1, 2, 3, 4, 5, 6] } }); await writeQueue; const b = Game.habitStreak(itemById('h'), IDX, todayKey()).current; updateItem('h', { timesPerDay: 3 }); await writeQueue; return [a, b, Game.habitStreak(itemById('h'), IDX, todayKey()).current]; });
    return [r[0] === 40 && r[1] === 40 && r[2] === 40, JSON.stringify(r)];
  });
  await check('H11', 'a skill set to None stays None when the habit is checked off', async () => {
    const c = await device(), p = await open(c); const r = await p.evaluate(async () => { await seed([mk('j', { text: 'Journal before bed', skillId: 'sk_clarity', skillSource: 'auto' })]); setItemSkill('j', null); toggleItem('j', null); await writeQueue; return [itemById('j').skillId, itemById('j').skillSource, S.completions[0].skillId]; }); return [JSON.stringify(r) === '[null,"user",null]', JSON.stringify(r)];
  });
  await check('H12', 'a check-off from a device that didn’t know the new skill counts toward the new skill', async () => {
    const { p, c2, q } = await pair([{ id: 'j', text: 'Read', skillId: 'sk_learning', skillSource: 'user' }]);
    await net(c2, false); await q.evaluate(async () => { toggleItem('j', null); await writeQueue; }); await p.evaluate(async () => { setItemSkill('j', 'sk_clarity'); await writeQueue; }); await sync(p); await net(c2, true); await sync(q); await sync(p); await sync(q);
    const see = t => t.evaluate(() => JSON.stringify(TOTALS.bySkill)), a = await see(p), d = await see(q); return [a === '{"sk_clarity":25}' && d === a, a + ' ' + d];
  });
  await check('H15', 'an achievement reached by two devices together unlocks', async () => {
    const { c1, p, c2, q } = await pair(Array.from({ length: 10 }, (_, i) => ({ id: 't' + i, type: 'task', repeat: null })));
    await net(c1, false); await net(c2, false); await p.evaluate(async () => { for (let i = 0; i < 9; i++) toggleItem('t' + i, null); await writeQueue; }); await q.evaluate(async () => { toggleItem('t9', null); await writeQueue; });
    await net(c1, true); await sync(p); await net(c2, true); await sync(q); await sync(p); await sync(q);
    const see = t => t.evaluate(() => S.achievements.filter(a => a.unlockedAt).map(a => a.seedKey).sort().join()), a = await see(p), d = await see(q), dup = await p.evaluate(() => S.achievements.length - new Set(S.achievements.map(x => x.seriesId + x.tier)).size); return [/getting-started,task-slayer/.test(a) && d === a && !dup, a + ' / ' + d + ' doubles ' + dup];
  });
  // ---- the rest
  await check('H13', 'an open sub-task in a done task stays findable', async () => {
    const c = await device(), p = await open(c); const r = await p.evaluate(async () => { await seed([mk('p', { type: 'task', repeat: null, categoryId: 'list_reminders' }), mk('c', { type: 'task', repeat: null, parentId: 'p', categoryId: 'list_reminders' })]); toggleItem('p', null); toggleItem('c', null); await writeQueue; const out = []; for (const h of ['#/list/all', '#/list/list_reminders']) { go(h); await idle(150); sticky = new Set(); render(); out.push(!!boxOf('c')); } toggleItem('c', null); sticky = new Set(); render(); out.push(!!boxOf('p')); return out; }); return [JSON.stringify(r) === '[true,true,false]', JSON.stringify(r)];
  });
  await check('H14', 'a task added to Today after the day turned over is due today', async () => {
    const c = await device(), p = await open(c); await p.evaluate(async () => { await seed([mk('h')]); go('#/list/today'); await idle(150); document.querySelector('#newitem').focus(); __shift += 864e5; softRender(); });
    await p.fill('#newitem', 'Call'); await p.press('#newitem', 'Enter'); const r = await p.evaluate(async () => { await writeQueue; return [S.items.find(i => i.text === 'Call').due, todayKey()]; }); return [r[0] === r[1], r.join(' today ')];
  });
  await check('H16', 'six years of 20 daily habits: one tap on the Habits page', async () => {
    const c = await device(), p = await open(c); const r = await p.evaluate(async () => { const it = Array.from({ length: 20 }, (_, i) => mk('p' + i, { text: 'Habit ' + i, sortOrder: i })), cs = []; for (let i = 0; i < 20; i++) for (let k = 1; k < 2190; k++) cs.push(comp(i + '_' + k, 'p' + i, k)); S.items.push(...it); S.completions.push(...cs); S.settings.onboarded = true; recompute(); runAchievementChecks(); location.hash = '#/habits'; render(); await idle(300); const t = []; for (let i = 0; i < 7; i++) { const s = performance.now(); toggleItem('p' + i, null); t.push(performance.now() - s); await idle(120); } return Math.round(t.sort((a, b) => a - b)[3]); }); return [r < 160, r + ' ms'];
  });
  // ---- found while fixing
  await check('T1', 'two tabs save different things about one item in the same instant, 40 times: both stay', async () => {
    const c = await device(), p = await open(c); await p.evaluate(() => seed([mk('h')])); const q = await open(c); let lost = 0;
    for (let i = 1; i <= 40; i++) { await Promise.all([p.evaluate(async i => { updateItem('h', { notes: 'n' + i }); await writeQueue; }, i), q.evaluate(async i => { updateItem('h', { tier: 1 + i % 5 }); await writeQueue; }, i)]); await sleep(15); const d = await p.evaluate(async () => { const x = (await disk('items'))[0]; return x.notes + x.tier; }); if (d !== 'n' + i + (1 + i % 5)) lost++; }
    return [lost === 0, `lost ${lost} of 40`];
  });
  await check('T2', 'a second tab shows, and doesn’t undo, what the first one did', async () => {
    const c = await device(), p = await open(c); await p.evaluate(() => seed([mk('h', { text: 'Read' }), mk('g')])); const q = await open(c);
    await p.evaluate(async () => { updateItem('h', { text: 'Read more' }); toggleItem('h', null); await writeQueue; }); await sleep(250); const seen = await q.evaluate(() => itemById('h').text + S.completions.length);
    await q.evaluate(async () => { updateItem('h', { notes: 'x' }); toggleItem('h', null, null, false); await writeQueue; }); await sleep(200); const r = await p.evaluate(async () => { const i = (await disk('items')).find(x => x.id === 'h'); return [i.text, i.notes, (await disk('completions')).length]; }); return [seen === 'Read more1' && JSON.stringify(r) === '["Read more","x",1]', seen + JSON.stringify(r)];
  });
  await check('T3', 'the phone closes the database: the next save opens it again', async () => {
    const c = await device(), p = await open(c); const r = await p.evaluate(async () => { await seed([mk('h')]); (await DB.open()).close(); toggleItem('h', null); await writeQueue; await idle(200); const d = await new Promise(r => { const q = indexedDB.open(DB.NAME); q.onsuccess = () => { const g = q.result.transaction('completions').objectStore('completions').getAll(); g.onsuccess = () => r(g.result.length); }; }); return d; }); return [r === 1, r];
  });
  await check('T4', 'two devices upload at once: the one that landed first isn’t lost', async () => {
    const { p, q } = await pair([{ id: 'h', text: 'Read', notes: '' }]); let bad = 0;
    for (let i = 1; i <= 12; i++) { await Promise.all([p.evaluate(async i => { updateItem('h', { notes: 'n' + i }); await writeQueue; Sync.run({ pushOnly: true }); }, i), q.evaluate(async i => { updateItem('h', { tier: 1 + i % 5 }); await writeQueue; Sync.run({ pushOnly: true }); }, i)]); await sleep(120); await sync(p); await sync(q); await sync(p); await sync(q); const [r] = await cloud('items', 'h'); if (r.data.notes !== 'n' + i || r.data.tier !== 1 + i % 5) bad++; }
    return [bad === 0, `lost ${bad} of 12`];
  });
  await check('T5', 'an uncheck and a skill change at the same time: the check-off doesn’t come back', async () => {
    const { c1, p, c2, q } = await pair([{ id: 'h', skillId: 'sk_learning', skillSource: 'user' }], [['c1', 'h', 0]]);
    await net(c1, false); await net(c2, false); await p.evaluate(async () => { toggleItem('h', null); await writeQueue; }); await sleep(40); await q.evaluate(async () => { setItemSkill('h', 'sk_clarity'); await writeQueue; });
    await net(c1, true); await sync(p); await net(c2, true); await sync(q); await sync(p); await sync(q); const r = [await p.evaluate(() => S.completions.length), await q.evaluate(() => S.completions.length)]; return [r.join() === '0,0', r.join()];
  });
  await check('T6', 'two settings changed on two devices: both stay', async () => {
    const { c1, p, c2, q } = await pair([{ id: 'h' }]); await net(c1, false); await net(c2, false); await p.evaluate(async () => { saveSettings({ weeklyGoal: 60 }); await writeQueue; }); await sleep(30); await q.evaluate(async () => { saveSettings({ nudgeAt: null, pages: { planner: true, habits: true, review: false } }); await writeQueue; });
    await net(c1, true); await sync(p); await net(c2, true); await sync(q); await sync(p); const see = t => t.evaluate(() => [S.settings.weeklyGoal, S.settings.nudgeAt, S.settings.pages.review].join()), a = await see(p), d = await see(q); return [a === '60,,false' && a === d, a + ' ' + d];
  });
  await check('T7', 'two answers of one review written on two devices: both stay', async () => {
    const { c1, p, c2, q } = await pair([{ id: 'h' }]); await net(c1, false); await net(c2, false);
    const w = (t, k, v) => t.evaluate(async ([k, v]) => { const r = getReview('annual', 2026); r.answers[k] = v; await Promise.resolve(saveReview(r)); await writeQueue; }, [k, v]); await w(p, 'wentWell', 'ran'); await sleep(30); await w(q, 'notWell', 'sleep');
    await net(c1, true); await sync(p); await net(c2, true); await sync(q); await sync(p); const see = t => t.evaluate(() => { const a = getReview('annual', 2026).answers; return a.wentWell + a.notWell; }), a = await see(p), d = await see(q); return [a === 'ransleep' && a === d, a + ' ' + d];
  });
  // ---- found by the reviewer of 1.7 (30 Dec 2026)
  const cnt = t => t.evaluate(() => S.completions.length + ' check-offs, ' + TOTALS.overall + ' XP');
  await check('R1', 'history from before 1.7 (3 a day, lowered to 1 back then) survives a skill change', async () => {
    const comps = []; for (let d = 1; d <= 10; d++) for (let k = 0; k < 3; k++) comps.push([`w${d}_${k}`, 'h', d, { at: undefined }]);
    const { p, q } = await pair([{ id: 'h', text: 'Water', timesPerDay: 1 }], comps);
    const before = [await cnt(p), await cnt(q)];
    await p.evaluate(async () => { setItemSkill('h', 'sk_vitality'); await writeQueue; }); await sync(p); await sync(q); await sync(p);
    const after = [await cnt(p), await cnt(q)], live = (await cloud('completions')).filter(x => !x.deleted).length;
    return [after[0] === before[0] && after[1] === before[1], JSON.stringify({ before, after, live })];
  });
  await check('R1b', '1.7 only: 3 check-ins today, then lowered to 1 a day', async () => {
    const { p, q } = await pair([{ id: 'h', text: 'Water', timesPerDay: 3 }]);
    await p.evaluate(async () => { for (let i = 0; i < 3; i++) { toggleItem('h', null); await writeQueue; } updateItem('h', { timesPerDay: 1 }); await writeQueue; });
    const b4 = await cnt(p); await sync(p); await sync(q); await sync(p); const a = [await cnt(p), await cnt(q)];
    return [a[0] === b4 && a[1] === b4, JSON.stringify({ b4, a })];
  });
  await check('R1c', 'merge duplicates: history the same on every device after', async () => {
    const comps = []; for (let d = 1; d <= 5; d++) comps.push([`a${d}`, 'h', d], [`b${d}`, 'g', d]);
    const { p, q } = await pair([{ id: 'h', text: 'Pray' }, { id: 'g', text: 'Pray', sortOrder: 2 }], comps);
    await p.evaluate(async () => { mergeHabits(['h', 'g']); await writeQueue; }); const b4 = await cnt(p); await sync(p); await sync(q); await sync(p);
    const a = [await cnt(p), await cnt(q)]; return [a[0] === b4 && a[1] === b4, JSON.stringify({ b4, a })];
  });
  await check('R2', 'notes left focused on the laptop, phone changes them later, laptop clicks elsewhere', async () => {
    const { p, q } = await pair([{ id: 'h', text: 'Read', notes: '' }]);
    await q.evaluate(async () => { go('#/habits'); await idle(150); Sheet.push(itemSheet('h')); await idle(150); });
    await q.click('#f-notes'); await q.keyboard.type('draft'); await sleep(900); await sync(q); await sync(p);
    await p.evaluate(async () => { updateItem('h', { notes: 'draft, then the long version from the phone' }); await writeQueue; }); await sync(p); await sync(q);
    const mid = await q.evaluate(() => itemById('h').notes);
    await q.click('[data-act=sheet-right]'); await sleep(400); await sync(q); await sync(p);
    const r = [await p.evaluate(() => itemById('h').notes), await q.evaluate(() => itemById('h').notes)], k = await kept(q) + await kept(p);
    return [/long version/.test(r[0]) || /long version/.test(k), JSON.stringify({ mid, r, kept: k })];
  });
  await check('R2t', 'same with the title', async () => {
    const { p, q } = await pair([{ id: 'h', text: 'Read', notes: '' }]);
    await q.evaluate(async () => { go('#/habits'); await idle(150); Sheet.push(itemSheet('h')); await idle(150); });
    await q.click('#f-text'); await q.keyboard.press('End'); await q.keyboard.type(' x');
    await p.evaluate(async () => { addItem({ text: 'ping', type: 'task' }); await writeQueue; }); await sync(p); await sync(q); await sync(q); await sync(p);
    await p.evaluate(async () => { updateItem('h', { text: 'Read War and Peace' }); await writeQueue; }); await sync(p); await sync(q);
    const mid = await q.evaluate(() => itemById('h').text);
    await q.click('[data-act=sheet-right]'); await sleep(400); await sync(q); await sync(p);
    const r = await p.evaluate(() => itemById('h').text), k = await kept(q) + await kept(p);
    return [/Peace/.test(r) || /Peace/.test(k), JSON.stringify({ mid, r, kept: k })];
  });
  await check('R3', 'restore waiting for a choice (Later), another import opened and cancelled', async () => {
    const { c1, p, q } = await pair([{ id: 'h' }, { id: 'g' }], [['c1', 'h', 2]]);
    const bk = await p.evaluate(() => JSON.stringify(Game.buildBackup(gameState(), '1', nowIso())));
    await p.evaluate(async () => { updateItem('h', { text: 'Later name' }); toggleItem('g', null); await writeQueue; }); await sync(p); await sync(q);
    await net(c1, false);
    await p.evaluate(async bk => { await importBackupFile({ text: async () => bk }); await writeQueue; }, bk); await sleep(50);
    await q.evaluate(async () => { toggleItem('h', null); addItem({ text: 'Added elsewhere', type: 'task' }); await writeQueue; }); await sync(q);
    await net(c1, true); await p.evaluate(() => { Sync.retryMs = 0; return Sync.run(); });
    const asked = await until(() => p.evaluate(() => !!document.querySelector('[data-act=sync-restore]')), 3000);
    await p.evaluate(async () => { document.querySelector('[data-act=sheet-left]').click(); await idle(200); });
    const st = await p.evaluate(() => Sync.status);
    await p.evaluate(async bk => { window.confirm = () => false; await importBackupFile({ text: async () => bk }); await writeQueue; Sync.retryMs = 0; await Sync.run(); await idle(300); }, bk);
    const asked2 = await p.evaluate(() => [Sync.status, !!Sync.restore, !!document.querySelector('[data-act=sync-restore]')]);
    await sync(p); await sync(q); await sync(p);
    const see = t => t.evaluate(() => JSON.stringify([S.items.map(i => i.text).sort(), S.completions.map(x => x.itemId).sort()])), r = [await see(p), await see(q)];
    return [asked2[1] || asked2[2], JSON.stringify({ asked, st, asked2, r })];
  });
  await check('R4', 'restore, Later, more work, then the choice: it says that work would go too', async () => {
    const { c1, p, q } = await pair([{ id: 'h' }, { id: 'g' }], [['c1', 'h', 2]]);
    const bk = await p.evaluate(() => JSON.stringify(Game.buildBackup(gameState(), '1', nowIso())));
    await net(c1, false); await p.evaluate(async bk => { await importBackupFile({ text: async () => bk }); await writeQueue; }, bk);
    await q.evaluate(async () => { addItem({ text: 'Added elsewhere', type: 'task' }); await writeQueue; }); await sync(q);
    await net(c1, true); await p.evaluate(() => { Sync.retryMs = 0; return Sync.run(); });
    await until(() => p.evaluate(() => !!document.querySelector('[data-act=sync-restore]')), 3000);
    await p.evaluate(async () => { document.querySelector('[data-act=sheet-left]').click(); await idle(200); toggleItem('h', null); toggleItem('g', null); addItem({ text: 'New after restore', type: 'task', notes: 'typed later' }); await writeQueue; });
    const txt = await p.evaluate(async () => { document.querySelector('[data-act=restore-ask]') ? document.querySelector('[data-act=restore-ask]').click() : askRestore(true); await idle(200); const t = document.querySelector('.sheet').innerText; document.querySelector('[data-act=sync-restore][data-v=account]').click(); await idle(700); return t; });
    const r = await p.evaluate(() => [S.items.map(i => i.text).sort(), S.completions.length]), k = await kept(p);
    return [/3 changes you made here since then/.test(txt) || r[0].includes('New after restore'), JSON.stringify({ r, k, txt })];
  });
  await check('R5', 'a change undone while its save is on its way stays undone', async () => {
    const c = await device(), p = await open(c); await p.evaluate(() => seed([mk('h', { tier: 2 })]));
    const r = await p.evaluate(async () => { const out = []; for (const gap of [0, 1, 2, 3, 4, 6, 8]) { updateItem('h', { tier: 2 }); await writeQueue; updateItem('h', { tier: 5 }); await Promise.resolve(); for (let i = 0; i < 6; i++) await Promise.resolve(); if (gap) await new Promise(r => setTimeout(r, gap - 1)); const fl = !!Store.flying; updateItem('h', { tier: 2 }); await writeQueue; await idle(30); out.push([gap, fl, itemById('h').tier, (await disk('items'))[0].tier]); } return out; });
    return [r.every(x => x[2] === 2 && x[3] === 2), JSON.stringify(r)];
  });
  await check('R6', 'erase all after a save that failed: nothing comes back', async () => {
    const c = await device(), p = await open(c); await p.evaluate(() => seed([mk('h')])); await full(p, true);
    await p.evaluate(async () => { addItem({ text: 'Private thing', type: 'task', notes: 'secret' }); await idle(300); });
    await full(p, false); await p.evaluate(() => { clearTimeout(Store.timer); window.__full = false; });
    await p.evaluate(() => { eraseAll(); }).catch(() => {}); await sleep(1500); await p.waitForFunction(() => typeof booted !== 'undefined' && booted);
    const r = await p.evaluate(() => [S.items.map(i => i.text + '/' + i.notes), Object.keys(localStorage)]); return [r[0].length === 0, JSON.stringify(r)];
  });
  await check('R8', 'first sign-in, merge: the same year review, a different answer on each', async () => {
    const c1 = await device(), p = await open(c1); await p.evaluate(async () => { const r = Game.normalizeReview({ kind: 'annual', year: 2026, answers: { notWell: 'Slept too little' }, updatedAt: '2026-12-01T00:00:00.000Z' }); S.reviews.push(r); await seed([mk('h')], [], [{ store: 'reviews', put: r }]); }); await signIn(p);
    const c2 = await device(), q = await open(c2); await q.evaluate(async () => { const r = Game.normalizeReview({ kind: 'annual', year: 2026, answers: { wentWell: 'Ran 10k' }, updatedAt: '2026-12-20T00:00:00.000Z' }); S.reviews.push(r); await seed([mk('z')], [], [{ store: 'reviews', put: r }]); });
    const pl = await signIn(q, 'merge'); await sync(q); await sync(p); const see = t => t.evaluate(() => JSON.stringify(S.reviews.map(r => r.answers))), r = [await see(p), await see(q)], k = await kept(p) + await kept(q);
    return [/Slept/.test(r[0] + k) && /Ran/.test(r[0] + k), JSON.stringify({ pl, r, k })];
  });
  await check('M2', 'merge: the same core value made on both, notes written for it here', async () => {
    const mkv = async (t, id, txt) => t.evaluate(async ([id, txt]) => { await seed([mk('i' + id)]); saveSettings({ coreValues: [Game.normalizeCoreValue({ id, name: 'Health', questions: 'q ' + id }, new Set())] }); const r = Game.normalizeReview({ kind: 'integrity', year: 2026, answers: { values: { [id]: txt } }, updatedAt: nowIso() }); S.reviews.push(r); await persist([{ store: 'reviews', put: r }]); }, [id, txt]);
    const c1 = await device(), p = await open(c1); await mkv(p, 'va', 'from the account'); await signIn(p); const c2 = await device(), q = await open(c2); await sleep(30); await mkv(q, 'vb', 'from this device'); await signIn(q, 'merge'); await sync(q); await sync(p);
    const r = await q.evaluate(async () => { RV.tab = 'integrity'; RV.year = 2026; go('#/review'); await idle(200); return [S.settings.coreValues.map(v => v.id), S.reviews.map(r => r.answers.values), [...document.querySelectorAll('[data-rq^="value:"]')].map(t => t.value)]; });
    return [/from this device/.test(JSON.stringify(r[2])) || /from this/.test(await kept(q)), JSON.stringify([r, await kept(q)])];
  });
  await check('M4', 'sign out in one tab: the other tab stops too', async () => {
    const { c1, p } = await pair([{ id: 'h' }]); const t = await open(c1); await sync(t); await p.evaluate(() => Sync.signOut()); await sleep(200);
    await t.evaluate(async () => { updateItem('h', { notes: 'after sign out' }); await writeQueue; Sync.retryMs = 0; await Sync.run(); await idle(200); });
    const n = (await cloud('items', 'h'))[0].data.notes, s = await t.evaluate(() => [Sync.status, Sync.active()]); return [n !== 'after sign out' && !s[1], JSON.stringify([n, s])];
  });
  await check('M6', 'switch account: nothing of the first account in the second, settings too', async () => {
    const { p } = await pair([{ id: 'h' }]); await sb.addUser('third@example.com', 'pw3'); await p.evaluate(async () => { saveSettings({ weeklyGoal: 100, nudgeAt: '09:15' }); await writeQueue; }); await sync(p);
    await p.evaluate(async () => { await Sync.signOut(); await Sync.signIn('third@example.com', 'pw3'); await Sync.join('switch'); await idle(300); await Sync.run(); }); const uid = (await sb.rows("")).map(r => r.user_id + '|' + r.store + r.id).filter(x => /items|completions/.test(x)); const r = await p.evaluate(() => [S.items.length, S.settings.weeklyGoal, S.settings.nudgeAt, S.categories.length]);
    return [r[0] === 0 && r[1] !== 100, JSON.stringify([r, uid.length])];
  });
  await check('M7', 'merging duplicates keeps the streak the kept habit had', async () => {
    const c = await device(), p = await open(c); const r = await p.evaluate(async () => {
      const wd = Game.weekdayOf(todayKey()), cs = []; for (let i = 0; i < 6; i++) cs.push(comp('a' + i, 'h', i * 7));
      await seed([mk('h', { text: 'Pray', repeat: { kind: 'weekly', days: [wd] } }), mk('g', { text: 'Pray', repeat: { kind: 'weekly', days: [(wd + 1) % 7] }, createdAt: nowIso(), sortOrder: 2 })], cs); const b = Game.habitStreak(itemById('h'), IDX, todayKey()).current; mergeHabits(['h', 'g']); await writeQueue; return [b, Game.habitStreak(itemById('h'), IDX, todayKey()).current]; });
    return [r[1] >= r[0], JSON.stringify(r)];
  });
  await check('M8', 'sign out and erase after a failed save', async () => {
    const { p } = await pair([{ id: 'h' }]); await full(p, true); await p.evaluate(async () => { addItem({ text: 'Private thing', type: 'task' }); await idle(200); }); 
    await p.evaluate(() => { Sheet.push(syncSignOutSheet()); setTimeout(() => signOutChoice('erase'), 50); }); await sleep(2500); await p.waitForFunction(() => typeof booted !== 'undefined' && booted); await sleep(300);
    const r = await p.evaluate(() => [S.items.map(i => i.text), Sync.st && Sync.st.userId, Object.keys(localStorage)]); return [!r[0].length, JSON.stringify(r)];
  });
  await check('P1', 'laptop’s note synced; phone (not pulled yet) edits the same note and leaves the app: the lost one is kept', async () => {
    const { p, q } = await pair([{ id: 'h', text: 'Read', notes: '' }]);
    await q.evaluate(async () => { updateItem('h', { notes: 'long note written on the laptop' }); await writeQueue; }); await sync(q); await sleep(30);
    await p.evaluate(async () => { updateItem('h', { notes: 'phone note' }); await writeQueue; Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); await idle(500); });
    await sync(q); await sync(p); await sync(q);
    const r = [await p.evaluate(() => itemById('h').notes), await q.evaluate(() => itemById('h').notes)], k = await kept(p) + await kept(q); return [/laptop/.test(r.join() + k), JSON.stringify([r, k])];
  });
  await check('X4', 'one device merges duplicates, the other (offline) ticks the copy that goes', async () => {
    const { p, c2, q } = await pair([{ id: 'h', text: 'Pray' }, { id: 'g', text: 'Pray', sortOrder: 2 }], [['a', 'h', 1], ['b', 'g', 2]]); await net(c2, false); await p.evaluate(async () => { mergeHabits(['h', 'g']); await writeQueue; }); await sync(p); await q.evaluate(async () => { toggleItem('g', null); await writeQueue; }); await net(c2, true); await sync(q); await sync(p); await sync(q);
    const see = t => t.evaluate(() => JSON.stringify([S.items.map(i => i.id), S.completions.map(c => c.id + '>' + c.itemId).sort(), Game.isDone(itemById('h'), Game.byId(S.items), IDX, todayKey()), Game.habitStreak(itemById('h'), IDX, todayKey()).current, TOTALS.overall])), a = await see(p), d = await see(q); return [a === d && /true/.test(a), a + d];
  });
  await check('X4b', 'as X4, the copy has a skill (so ticking changes no item)', async () => {
    const { p, c2, q } = await pair([{ id: 'h', text: 'Pray', skillId: 'sk_clarity', skillSource: 'user' }, { id: 'g', text: 'Pray', sortOrder: 2, skillId: 'sk_clarity', skillSource: 'user' }], [['a', 'h', 1, { skillId: 'sk_clarity' }], ['b', 'g', 2, { skillId: 'sk_clarity' }]]); await net(c2, false); await p.evaluate(async () => { mergeHabits(['h', 'g']); await writeQueue; }); await sync(p); await q.evaluate(async () => { toggleItem('g', null); await writeQueue; }); await net(c2, true); await sync(q); await sync(p); await sync(q);
    const see = t => t.evaluate(() => JSON.stringify([S.items.map(i => i.id), S.completions.map(c => c.id + '>' + c.itemId).sort(), 'done today: ' + Game.isDone(itemById('h'), Game.byId(S.items), IDX, todayKey()), Game.habitStreak(itemById('h'), IDX, todayKey()).current, TOTALS.overall])), a = await see(p), d = await see(q); return [a === d && /today: true/.test(a), a + d];
  });
  await check('X7', 'clocks a day apart: edits, unticks and re-ticks follow the order they were made in', async () => {
    const c1 = await device(0), p = await open(c1); await p.evaluate(() => seed([mk('h')])); await signIn(p); const c2 = await device(-3 * 36e5), q = await open(c2); await signIn(q); const out = [];
    await p.evaluate(async () => { updateItem('h', { notes: 'one' }); toggleItem('h', null); await writeQueue; }); await sync(p); await sync(q);
    await q.evaluate(async () => { updateItem('h', { notes: 'two' }); toggleItem('h', null); await writeQueue; }); await sync(q); await sync(p); out.push(await p.evaluate(() => itemById('h').notes + S.completions.length));
    await q.evaluate(async () => { toggleItem('h', null); await writeQueue; }); await sync(q); await sync(p); await sync(q); out.push(await p.evaluate(() => S.completions.length), await q.evaluate(() => S.completions.length)); return [JSON.stringify(out) === '["two0",1,1]', JSON.stringify(out)];
  });
  await check('X8', 'duplicates merged, then a backup from before the merge restored: both habits are back, each with its own check-offs', async () => {
    const { p, q } = await pair([{ id: 'h', text: 'Pray' }, { id: 'g', text: 'Pray', sortOrder: 2 }], [['a', 'h', 1], ['b', 'g', 2]]); const bk = await p.evaluate(() => JSON.stringify(Game.buildBackup(gameState(), '1', nowIso())));
    await p.evaluate(async () => { mergeHabits(['h', 'g']); await writeQueue; }); await sync(p); await sync(q); const merged = await q.evaluate(() => S.items.length);
    await p.evaluate(async bk => { await importBackupFile({ text: async () => bk }); await writeQueue; }, bk); await sleep(100); await sync(p); await sync(q); await sync(p);
    const see = t => t.evaluate(() => JSON.stringify([S.items.map(i => i.id).sort(), S.completions.map(c => c.id + '>' + c.itemId).sort()])), r = [await see(p), await see(q)], w = '[["g","h"],["a>h","b>g"]]';
    return [merged === 1 && r[0] === w && r[1] === w, JSON.stringify([merged, r])];
  });
  // ---- with an older version on the other device
  if (oldWeb) {
    await check('O1', 'an older version on the other device: edits go both ways, different fields both stay', async () => {
      const { p, c1, q } = await pair([{ id: 'h', text: 'Read', notes: '' }, { id: 'g' }], [['c1', 'h', 1]], oldWeb.url);
      await p.evaluate(async () => { updateItem('h', { notes: 'new app' }); toggleItem('g', null); await writeQueue; }); await sync(p); await sync(q); const got = await q.evaluate(() => itemById('h').notes + S.completions.length);
      await net(c1, false); await p.evaluate(async () => { updateItem('h', { notes: 'offline edit' }); await writeQueue; }); await sleep(30); await q.evaluate(async () => { updateItem('h', { tier: 5 }); toggleItem('h', null); await writeQueue; }); await sync(q); await net(c1, true); await sync(p); await sync(q);
      const see = t => t.evaluate(() => { const i = itemById('h'); return [i.notes, i.tier, S.completions.length, TOTALS.overall].join('|'); }), a = await see(p), d = await see(q); return [got === 'new app2' && a === 'offline edit|5|3|250' && d === a, JSON.stringify([got, a, d])];
    });
    await check('R7', 'laptop offline on 1.6 edits notes, phone renames; laptop updates to 1.7', async () => {
      const c1 = await device(), p = await open(c1); await p.evaluate(() => seed([mk('h', { text: 'Read' })])); await signIn(p);
      const s = await new Promise(d => { let root = OLD; const srv = http.createServer((rq, rs) => { let f = decodeURIComponent(new URL(rq.url, 'http://x').pathname); if (f === '/config.js') { rs.writeHead(200, { 'Content-Type': 'text/javascript' }); return rs.end(`window.HABITS_CONFIG={supabaseUrl:'${sb.url}',supabasePublishableKey:'${sb.key}'};`); } if (f.endsWith('/')) f += 'index.html'; f = path.join(root, f); if (!fs.existsSync(f)) { rs.writeHead(404); return rs.end(); } rs.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'x', 'Cache-Control': 'no-store' }); rs.end(fs.readFileSync(f)); }).listen(0, '127.0.0.1', () => d({ url: `http://127.0.0.1:${srv.address().port}/`, up: () => { root = ROOT; }, close: () => srv.close() })); });
      const c2 = await device(), q = await open(c2, s.url); await signIn(q); await sync(q);
      await p.evaluate(async () => { updateItem('h', { text: 'Read War and Peace' }); await writeQueue; }); await sync(p); await sleep(30);
      await q.evaluate(async () => { Sync.epoch++; clearTimeout(Sync.timer); Sync.run = async () => {}; updateItem('h', { notes: 'offline note' }); await writeQueue; await idle(100); });
      const pend = await q.evaluate(async () => (await disk('syncmeta')).filter(m => m.d)); await q.close(); s.up();
      const q2 = await open(c2, s.url); await sync(q2); await sync(p); await sync(q2); s.close();
      const see = t => t.evaluate(() => itemById('h').text + '|' + itemById('h').notes), r = [await see(p), await see(q2)], k = await kept(p) + await kept(q2);
      return [/Peace/.test(r[0]) || /Peace/.test(k), JSON.stringify({ pend, r, k, ver: await q2.evaluate(() => APP_VERSION) })];
    });
    await check('R1r', 'R1 with the real steps: 1.6 stepper lowers 3 to 1, both update, skill picked in the sheet; streak too', async () => {
      const comps = []; for (let d = 1; d <= 10; d++) for (let k = 0; k < 3; k++) comps.push([`w${d}_${k}`, 'h', d]);
      const { p, q } = await pair([{ id: 'h', text: 'Water', timesPerDay: 3 }], comps, oldWeb && oldWeb.url);
      await q.evaluate(async () => { updateItem('h', { timesPerDay: 1 }); await writeQueue; }); await sync(q); await sync(p); const b4 = await cnt(p);
      const c3 = await device(), r = await open(c3); await signIn(r);
      await p.evaluate(async () => { go('#/habits'); await idle(150); Sheet.push(itemSheet('h')); await idle(100); const s = document.querySelector('#f-skill'); s.value = 'sk_vitality'; s.dispatchEvent(new Event('change')); await writeQueue; });
      await sync(p); await sync(r); await sync(p); const a = [await cnt(p), await cnt(r)]; return [a[0] === b4, JSON.stringify({ b4, a, sched: await p.evaluate(() => itemById('h').sched) })];
    });
    await check('P2', '1.7 phone renamed and synced; 1.6 laptop offline then edits notes and syncs', async () => {
      const { p, c2, q } = await pair([{ id: 'h', text: 'Read', notes: '' }], [], oldWeb.url); await net(c2, false);
      await p.evaluate(async () => { updateItem('h', { text: 'Read War and Peace' }); await writeQueue; }); await sync(p); await sleep(30);
      await q.evaluate(async () => { updateItem('h', { notes: 'n' }); await writeQueue; }); await net(c2, true); await sync(q); await sync(p);
      const r = [await p.evaluate(() => itemById('h').text + '|' + itemById('h').notes), await q.evaluate(() => itemById('h').text)], k = await kept(p); return [/Peace/.test(r.join() + k), JSON.stringify([r, k])];
    });
    await check('O2', 'the same habit checked there and here counts once on both', async () => {
      const { p, c1, q } = await pair([{ id: 'h' }], [], oldWeb.url); await net(c1, false); await p.evaluate(async () => { toggleItem('h', null); await writeQueue; }); await q.evaluate(async () => { toggleItem('h', null); await writeQueue; }); await sync(q); await net(c1, true); await sync(p); await sync(q); await sync(p);
      const see = t => t.evaluate(() => S.completions.length + '/' + TOTALS.overall), a = await see(p), d = await see(q); return [a === '1/25' && d === a, a + ' ' + d];
    });
  }
  await b.close(); web.close(); if (oldWeb) oldWeb.close(); await sb.stop();
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad} of ${results.length} pass`);
  if (process.env.JSON_OUT) fs.writeFileSync(process.env.JSON_OUT, JSON.stringify(results, null, 1));
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
