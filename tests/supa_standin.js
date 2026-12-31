// Local Supabase stand-in for tests: real Postgres 16 running supabase/setup.sql as a non-superuser
// owner, with Supabase's roles, auth.uid() and default grants; plus a small Auth/REST gateway with
// Supabase's apikey check, CORS and JSON shapes (password grant, refresh-token rotation,
// PostgREST-style GET on records, rpc/push_records). Made-up data only.
// Needs: a local Postgres superuser (PGHOST/PGPORT/PGUSER; default /tmp socket, port 54329, postgres).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client, Pool } = require((process.env.KIT ? process.env.KIT + '/node_modules/' : '') + 'pg');

const KEY = 'sb_publishable_TESTONLY';
const DB = process.env.DB_NAME || 'habits_test';

async function setupDb(admin) {
  const a = new Client(admin); await a.connect();
  await a.query('drop database if exists ' + DB + ' with (force)');
  await a.query('create database ' + DB);
  for (const r of ['anon', 'authenticated', 'supa_owner']) {
    await a.query("do $$ begin if not exists (select 1 from pg_roles where rolname='" + r + "') then create role " + r + ' nologin; end if; end $$');
  }
  await a.end();
  const c = new Client(Object.assign({}, admin, { database: DB })); await c.connect();
  await c.query(`
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, supa_owner;
    grant execute on function auth.uid() to anon, authenticated, supa_owner;
    grant references, select on auth.users to supa_owner;
    grant all on schema public to supa_owner;
    alter default privileges for role supa_owner in schema public grant all on tables to anon, authenticated;
    alter default privileges for role supa_owner in schema public grant all on sequences to anon, authenticated;
    alter default privileges for role supa_owner in schema public grant execute on functions to anon, authenticated;
    grant anon, authenticated to supa_owner;
  `);
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'setup.sql'), 'utf8');
  await c.query('set role supa_owner');
  await c.query(sql);
  await c.query(sql);           // safe to re-run
  await c.query('reset role');
  await c.end();
  return new Pool(Object.assign({}, admin, { database: DB, max: 8 }));
}

async function start(opts) {
  opts = opts || {};
  // PGHOST/PGPORT/PGUSER (defaults: the /tmp socket on port 54329, user postgres).
  const admin = { host: process.env.PGHOST || '/tmp', port: Number(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: 'postgres' };
  const db = await setupDb(admin);
  const users = {};          // email -> { id, password }
  const codes = {};          // email -> code
  const access = {};         // token -> { uid, email, exp }
  const refresh = {};        // token -> { uid, email, used: 0, child }
  const log = [];
  let accessTtl = opts.accessTtl || 3600;

  async function addUser(email, password) {
    const r = await db.query('insert into auth.users (email) values ($1) returning id', [email]);
    users[email] = { id: r.rows[0].id, password: password || null };
    return users[email].id;
  }
  function issue(uid, email) {
    const at = crypto.randomBytes(16).toString('hex'), rt = crypto.randomBytes(16).toString('hex');
    const exp = Math.floor(Date.now() / 1000) + accessTtl;
    access[at] = { uid: uid, email: email, exp: exp };
    refresh[rt] = { uid: uid, email: email, used: 0, child: null };
    return { access_token: at, refresh_token: rt, token_type: 'bearer', expires_in: accessTtl, expires_at: exp, user: { id: uid, email: email } };
  }
  async function asUser(uid, fn, role) {
    const c = await db.connect();
    try {
      await c.query('begin');
      await c.query('set local role ' + (role || 'authenticated'));
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid || '']);
      const r = await fn(c);
      await c.query('commit');
      return r;
    } catch (e) { await c.query('rollback').catch(function () {}); throw e; }
    finally { c.release(); }
  }
  function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  }

  // PostgREST subset for GET records.
  function restGet(q, uid) {
    const cols = (q.get('select') || '*').split(',').map(function (c) { return c.trim(); });
    const ok = ['user_id', 'store', 'id', 'data', 'deleted', 'updated_at', 'device', 'schema_version', 'seq', 'synced_at'];
    if (cols[0] !== '*' && cols.some(function (c) { return ok.indexOf(c) < 0; })) throw new Error('bad select');
    const where = [], args = [];
    q.forEach(function (v, k) {
      if (['select', 'order', 'limit'].indexOf(k) >= 0) return;
      if (ok.indexOf(k) < 0) throw new Error('bad filter ' + k);
      const m = /^(eq|gt|gte|lt|lte)\.(.*)$/.exec(v); if (!m) throw new Error('bad op');
      args.push(m[2]);
      where.push('"' + k + '" ' + { eq: '=', gt: '>', gte: '>=', lt: '<', lte: '<=' }[m[1]] + ' $' + args.length);
    });
    let sql = 'select ' + (cols[0] === '*' ? '*' : cols.map(function (c) { return '"' + c + '"'; }).join(',')) + ' from public.records';
    if (where.length) sql += ' where ' + where.join(' and ');
    const ord = /^([a-z_]+)\.(asc|desc)$/.exec(q.get('order') || '');
    if (ord && ok.indexOf(ord[1]) >= 0) sql += ' order by "' + ord[1] + '" ' + ord[2];
    const lim = Number(q.get('limit')); if (lim > 0) sql += ' limit ' + Math.min(lim, 1000);
    return asUser(uid, function (c) { return c.query(sql, args); }).then(function (r) {
      return r.rows.map(function (row) {
        if (row.seq != null) row.seq = Number(row.seq);
        if (row.updated_at != null) row.updated_at = Number(row.updated_at);
        if (row.synced_at instanceof Date) row.synced_at = row.synced_at.toISOString();
        return row;
      });
    });
  }

  const srv = http.createServer(function (req, res) {
    if (req.method === 'OPTIONS') {
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS' });
      return res.end();
    }
    let body = '';
    req.on('data', function (d) { body += d; });
    req.on('end', async function () {
      const u = new URL(req.url, 'http://x');
      log.push(req.method + ' ' + u.pathname + u.search);
      if (opts.delay) await new Promise(function (r) { setTimeout(r, opts.delay); });
      if (opts.down) return send(res, 503, { message: 'down' });
      if (req.headers.apikey !== KEY) return send(res, 401, { message: 'Invalid API key' });
      let j = {}; try { j = body ? JSON.parse(body) : {}; } catch (e) { return send(res, 400, { message: 'bad json' }); }
      const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
      try {
        if (u.pathname === '/auth/v1/otp') {
          if (!users[j.email]) return send(res, 422, { code: 'otp_disabled', msg: 'Signups not allowed for otp' });
          codes[j.email] = String(100000 + crypto.randomInt(900000));
          return send(res, 200, {});
        }
        if (u.pathname === '/auth/v1/verify') {
          if (!codes[j.email] || codes[j.email] !== j.token) return send(res, 403, { code: 'otp_expired', msg: 'Token has expired or is invalid' });
          delete codes[j.email];
          return send(res, 200, issue(users[j.email].id, j.email));
        }
        if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
          const us = users[j.email];
          if (!us || !us.password || us.password !== j.password) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
          return send(res, 200, issue(us.id, j.email));
        }
        if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'refresh_token') {
          const r = refresh[j.refresh_token];
          if (!r) return send(res, 400, { code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' });
          if (r.used) {
            if (Date.now() - r.used < 10000 && r.child) return send(res, 200, r.child);   // Supabase reuse interval
            return send(res, 400, { code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' });
          }
          r.used = Date.now(); r.child = issue(r.uid, r.email);
          return send(res, 200, r.child);
        }
        if (u.pathname === '/auth/v1/logout') { /* a signed token stays good until it expires, as with Supabase; only refreshing ends */ return send(res, 204); }
        if (u.pathname.startsWith('/rest/v1/')) {
          const a = access[bearer];
          if (!a) return send(res, 401, { code: 'PGRST301', message: 'JWT invalid' });
          if (a.exp * 1000 < Date.now()) return send(res, 401, { code: 'PGRST301', message: 'JWT expired' });
          if (u.pathname === '/rest/v1/rpc/push_records' && req.method === 'POST') {
            if (opts.refuseIds && (j.p_rows || []).some(function (r) { return opts.refuseIds.indexOf(r.id) >= 0; })) return send(res, 400, { code: '23514', message: 'check violation' });
            const r = await asUser(a.uid, function (c) { return c.query('select public.push_records($1::jsonb) as r', [JSON.stringify(j.p_rows)]); });
            const out = r.rows[0].r; (out.refused || []).forEach(function (x) { x.updated_at = Number(x.updated_at); });
            return send(res, 200, out);
          }
          if (u.pathname === '/rest/v1/records' && req.method === 'GET') return send(res, 200, await restGet(u.searchParams, a.uid));
          return send(res, 404, { message: 'not found' });
        }
        return send(res, 404, { message: 'not found' });
      } catch (e) {
        const code = e.code || '';
        return send(res, code === '42501' ? 403 : 400, { code: code, message: String(e.message) });
      }
    });
  });
  await new Promise(function (r) { srv.listen(0, '127.0.0.1', r); });
  const url = 'http://127.0.0.1:' + srv.address().port;
  return {
    url: url, key: KEY, db: db, log: log, addUser: addUser, asUser: asUser,
    code: function (email) { return codes[email]; },
    expireAll: function () { Object.keys(access).forEach(function (t) { access[t].exp = 0; }); },
    setTtl: function (s) { accessTtl = s; },
    revokeRefresh: function () { Object.keys(refresh).forEach(function (t) { delete refresh[t]; }); },
    setDown: function (v) { opts.down = v; },
    setDelay: function (ms) { opts.delay = ms; },
    wipe: async function () { await db.query('delete from public.records'); },
    setRefuse: function (ids) { opts.refuseIds = ids; },
    rows: async function (where) { const r = await db.query('select * from public.records ' + (where || '') + ' order by seq'); return r.rows; },
    stop: async function () { srv.close(); await db.end(); }
  };
}
module.exports = { start: start, KEY: KEY };
