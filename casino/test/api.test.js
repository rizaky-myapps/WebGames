'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casino-test-'));
process.env.DATA_DIR = dataDir;
process.env.ADMIN_USER = 'admin';
process.env.ADMIN_PASSWORD = 'motdepasse-admin';
const { start, flush } = require('../server');

let server, base;

test.before(async () => {
  server = start(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  return async (p, method = 'GET', body, headers = {}) => {
    const opt = { method, headers: { ...headers } };
    if (cookie) opt.headers.Cookie = cookie;
    if (method !== 'GET' && body !== false) {
      opt.headers['Content-Type'] ??= 'application/json';
      opt.body = JSON.stringify(body || {});
    }
    const r = await fetch(base + p, opt);
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    let data = null;
    try { data = await r.json(); } catch {}
    return { status: r.status, data, headers: r.headers };
  };
}

test('parcours complet : comptes, tables, tours', async () => {
  const admin = client();
  const anon = client();

  assert.strictEqual((await anon('/api/tables')).status, 401);
  assert.strictEqual((await anon('/api/login', 'POST', { username: 'admin', password: 'faux' })).status, 401);

  let r = await admin('/api/login', 'POST', { username: 'admin', password: 'motdepasse-admin' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.user.role, 'admin');
  const adminId = r.data.user.id;

  // Le compte admin ne peut pas être supprimé
  r = await admin('/api/users/' + adminId, 'DELETE');
  assert.strictEqual(r.status, 403);

  // Création d'un utilisateur
  r = await admin('/api/users', 'POST', { username: 'joueur1', password: 'provisoire1' });
  assert.strictEqual(r.status, 201);
  const userId = r.data.user.id;
  assert.strictEqual((await admin('/api/users', 'POST', { username: 'JOUEUR1', password: 'provisoire1' })).status, 409);
  assert.strictEqual((await admin('/api/users', 'POST', { username: 'x', password: 'provisoire1' })).status, 400);
  assert.strictEqual((await admin('/api/users', 'POST', { username: 'court', password: '123' })).status, 400);

  // L'utilisateur doit changer son mot de passe provisoire
  const user = client();
  r = await user('/api/login', 'POST', { username: 'joueur1', password: 'provisoire1' });
  assert.strictEqual(r.data.user.mustChange, true);
  assert.strictEqual((await user('/api/tables')).status, 403);
  r = await user('/api/me/password', 'POST', { current: 'provisoire1', password: 'mon-vrai-mdp' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.user.mustChange, false);

  // Un utilisateur ne peut pas gérer les comptes
  assert.strictEqual((await user('/api/users')).status, 403);
  assert.strictEqual((await user('/api/users/' + adminId, 'DELETE')).status, 403);

  // Tables et tours
  r = await user('/api/tables', 'POST', { name: 'Table du casino' });
  assert.strictEqual(r.status, 201);
  const tid = r.data.table.id;
  for (const n of ['1', '3', '5', '00', 0, '36']) {
    r = await user(`/api/tables/${tid}/spins`, 'POST', { n });
    assert.strictEqual(r.status, 201, 'tour ' + n);
  }
  assert.strictEqual((await user(`/api/tables/${tid}/spins`, 'POST', { n: '37' })).status, 400);
  assert.strictEqual(r.data.analysis.total, 6);
  assert.strictEqual(r.data.analysis.last, 36);
  assert.strictEqual(r.data.accuracy.cases, 6);
  assert.strictEqual(r.data.spins[3].n, 37);

  const rev = r.data.table.rev;
  assert.deepStrictEqual((await user(`/api/tables/${tid}?rev=${rev}`)).data, { unchanged: true });

  r = await user(`/api/tables/${tid}/spins/last`, 'DELETE');
  assert.strictEqual(r.data.analysis.total, 5);
  assert.strictEqual((await user(`/api/tables/${tid}/spins`, 'DELETE')).status, 403);
  assert.strictEqual((await user(`/api/tables/${tid}`, 'DELETE')).status, 403);

  r = await admin(`/api/tables/${tid}`, 'PATCH', { name: '  Roulette   VIP ' });
  assert.strictEqual(r.data.table.name, 'Roulette VIP');

  // Protections
  assert.strictEqual((await user(`/api/tables/${tid}/spins`, 'POST', { n: 1 }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.strictEqual((await user(`/api/tables/${tid}/spins`, 'POST', { n: 1 }, { Origin: 'https://exemple.com' })).status, 403);

  // Suppression de l'utilisateur : sa session tombe
  assert.strictEqual((await admin('/api/users/' + userId, 'DELETE')).status, 200);
  assert.strictEqual((await user('/api/tables')).status, 401);

  // Les données sont bien écrites sur le disque, sans mot de passe en clair
  flush();
  const raw = fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8');
  assert.ok(!raw.includes('motdepasse-admin'));
  assert.ok(raw.includes('Roulette VIP'));
});

test('fichiers statiques', async () => {
  const r = await fetch(base + '/');
  assert.strictEqual(r.status, 200);
  assert.ok(r.headers.get('content-security-policy').includes("default-src 'self'"));
  assert.ok((await r.text()).includes('Roulette américaine'));
  assert.strictEqual((await fetch(base + '/app.js')).status, 200);
  assert.strictEqual((await fetch(base + '/../server.js')).status, 404);
  assert.strictEqual((await fetch(base + '/%2e%2e/server.js')).status, 404);
  assert.strictEqual((await fetch(base + '/%2e%2e%2fdata%2fdb.json')).status, 404);
});

test('trop d\'essais de connexion : blocage', async () => {
  const c = client();
  let last;
  for (let i = 0; i < 9; i++) last = await c('/api/login', 'POST', { username: 'admin', password: 'mauvais' + i });
  assert.strictEqual(last.status, 429);
});
