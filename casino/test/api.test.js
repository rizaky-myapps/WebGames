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
const { start, flush, closeStreams } = require('../server');

let server, base;

test.before(async () => {
  server = start(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  closeStreams();
  server.closeAllConnections();
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function client() {
  let cookie = '';
  const call = async (p, method = 'GET', body, headers = {}) => {
    const opt = { method, headers: { ...headers }, redirect: 'manual' };
    if (cookie) opt.headers.Cookie = cookie;
    if (method !== 'GET' && body !== false) {
      opt.headers['Content-Type'] ??= 'application/json';
      opt.body = JSON.stringify(body || {});
    }
    const r = await fetch(base + p, opt);
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: r.status, data, text, headers: r.headers };
  };
  call.cookie = () => cookie;
  return call;
}

// Lit un flux temps réel jusqu'à recevoir l'événement voulu.
async function openStream(c, query = '') {
  const ctrl = new AbortController();
  const r = await fetch(base + '/api/stream' + query, { headers: { Cookie: c.cookie() }, signal: ctrl.signal });
  assert.strictEqual(r.status, 200);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const events = [];
  const next = async (name, until = () => true) => {
    for (;;) {
      const i = events.findIndex(e => e.event === name && until(e.data));
      if (i >= 0) return events.splice(0, i + 1).pop();
      const { value, done } = await reader.read();
      if (done) throw new Error('flux terminé avant « ' + name + ' »');
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, k);
        buf = buf.slice(k + 2);
        const ev = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (ev) events.push({ event: ev, data: data ? JSON.parse(data) : null });
      }
    }
  };
  return { next, close: () => ctrl.abort() };
}

async function login(username, password) {
  const c = client();
  const r = await c('/api/login', 'POST', { username, password });
  assert.strictEqual(r.status, 200, 'connexion de ' + username);
  return c;
}

let admin, alice, bob;

test('comptes : admin protégé, création, mot de passe provisoire', async () => {
  const anon = client();
  assert.strictEqual((await anon('/api/tables')).status, 401);
  assert.strictEqual((await anon('/api/login', 'POST', { username: 'admin', password: 'faux' })).status, 401);

  admin = await login('admin', 'motdepasse-admin');
  const me = (await admin('/api/me')).data.user;
  assert.strictEqual(me.role, 'admin');
  assert.strictEqual((await admin('/api/users/' + me.id, 'DELETE')).status, 403);

  for (const name of ['alice', 'bob']) {
    assert.strictEqual((await admin('/api/users', 'POST', { username: name, password: 'provisoire1' })).status, 201);
  }
  assert.strictEqual((await admin('/api/users', 'POST', { username: 'ALICE', password: 'provisoire1' })).status, 409);

  alice = await login('alice', 'provisoire1');
  assert.strictEqual((await alice('/api/tables')).status, 403);
  assert.strictEqual((await alice('/api/me/password', 'POST', { current: 'provisoire1', password: 'alice-mdp-1' })).status, 200);
  assert.strictEqual((await alice('/api/users')).status, 403);

  bob = await login('bob', 'provisoire1');
  await bob('/api/me/password', 'POST', { current: 'provisoire1', password: 'bob-mdp-12' });
});

test('tables privées, sur invitation et publiques', async () => {
  // Privée : invisible pour les autres
  let r = await alice('/api/tables', 'POST', { name: 'Perso', visibility: 'private' });
  assert.strictEqual(r.status, 201);
  const priv = r.data.table.id;
  assert.strictEqual((await bob('/api/tables/' + priv)).status, 404);
  assert.strictEqual((await bob(`/api/tables/${priv}/spins`, 'POST', { n: 1 })).status, 404);
  assert.ok(!(await bob('/api/tables')).data.public.some(t => t.id === priv));

  // Publique : listée pour tous, tout le monde peut noter
  r = await alice('/api/tables', 'POST', { name: 'Ouverte', visibility: 'public' });
  const pub = r.data.table.id;
  assert.ok((await bob('/api/tables')).data.public.some(t => t.id === pub));
  assert.strictEqual((await bob(`/api/tables/${pub}/spins`, 'POST', { n: '00' })).status, 201);
  assert.strictEqual((await bob(`/api/tables/${pub}`, 'PATCH', { name: 'Volée' })).status, 403);
  assert.strictEqual((await admin(`/api/tables/${pub}/spins/last`, 'DELETE')).status, 200, 'l\'admin modère les tables publiques');

  // Sur invitation
  r = await alice('/api/tables', 'POST', { name: 'Entre amis', visibility: 'invite' });
  const inv = r.data.table.id;
  assert.strictEqual((await bob('/api/tables/' + inv)).status, 404);
  assert.strictEqual((await alice(`/api/tables/${inv}/invites`, 'POST', { username: 'inconnu' })).status, 404);
  assert.strictEqual((await alice(`/api/tables/${inv}/invites`, 'POST', { username: 'Bob' })).status, 201);
  assert.strictEqual((await alice(`/api/tables/${inv}/invites`, 'POST', { username: 'bob' })).status, 409);
  assert.strictEqual((await bob('/api/me')).data.invitations, 1);
  assert.strictEqual((await bob('/api/tables')).data.invitations[0].id, inv);
  assert.strictEqual((await bob('/api/tables/' + inv)).status, 404, 'pas d\'accès avant d\'accepter');

  assert.strictEqual((await bob(`/api/invitations/${inv}/accept`, 'POST')).status, 200);
  assert.strictEqual((await bob('/api/me')).data.invitations, 0);
  assert.ok((await bob('/api/tables')).data.shared.some(t => t.id === inv));
  r = await bob(`/api/tables/${inv}/spins`, 'POST', { n: 7 });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.data.me.canManage, false);
  assert.strictEqual((await bob(`/api/tables/${inv}/invites`, 'POST', { username: 'admin' })).status, 403);

  // Passer en privée coupe l'accès des invités ; revenir sur invitation le rend
  await alice(`/api/tables/${inv}`, 'PATCH', { visibility: 'private' });
  assert.strictEqual((await bob('/api/tables/' + inv)).status, 404);
  await alice(`/api/tables/${inv}`, 'PATCH', { visibility: 'invite' });
  assert.strictEqual((await bob('/api/tables/' + inv)).status, 200);

  // Retirer un membre, quitter une table
  await alice(`/api/tables/${inv}/members/${(await bob('/api/me')).data.user.id}`, 'DELETE');
  assert.strictEqual((await bob('/api/tables/' + inv)).status, 404);
  await alice(`/api/tables/${inv}/invites`, 'POST', { username: 'bob' });
  await bob(`/api/invitations/${inv}/decline`, 'POST');
  assert.strictEqual((await bob('/api/tables')).data.invitations.length, 0);
});

test('synchronisation en direct et liste des personnes en ligne', async () => {
  const r = await alice('/api/tables', 'POST', { name: 'Direct', visibility: 'invite' });
  const id = r.data.table.id;
  await alice(`/api/tables/${id}/invites`, 'POST', { username: 'bob' });

  // L'invitation arrive en direct
  const bobHome = await openStream(bob);
  await bob(`/api/invitations/${id}/accept`, 'POST');
  await bobHome.next('invitations', d => d.count === 0);

  const sa = await openStream(alice, '?table=' + id);
  const sb = await openStream(bob, '?table=' + id);
  await sa.next('update');
  await sb.next('update');

  // Les deux se voient en ligne, sur la même table
  const pres = await sa.next('presence', list => list.some(p => p.username === 'bob' && p.here));
  assert.ok(pres.data.find(p => p.username === 'alice').me);

  // Un tour noté par Bob arrive chez Alice
  const posted = await bob(`/api/tables/${id}/spins`, 'POST', { n: 17 });
  const ev = await sa.next('update', d => d.rev === posted.data.table.rev);
  assert.ok(ev);

  // Pour un utilisateur sans accès, la table n'est pas nommée dans la liste en ligne
  const adminStream = await openStream(admin);
  const seen = await adminStream.next('presence', list => list.some(p => p.username === 'bob'));
  assert.deepStrictEqual(seen.data.find(p => p.username === 'bob').tables, []);

  // Retiré de la table : son flux reçoit « revoked »
  const bobId = (await bob('/api/me')).data.user.id;
  await alice(`/api/tables/${id}/members/${bobId}`, 'DELETE');
  await sb.next('revoked');

  for (const s of [sa, sb, bobHome, adminStream]) s.close();
});

test('pages : vraies adresses et contrôle d\'accès', async () => {
  const anon = client();
  let r = await anon('/tables');
  assert.strictEqual(r.status, 302);
  assert.strictEqual(r.headers.get('location'), '/connexion?suite=%2Ftables');
  r = await anon('/connexion');
  assert.strictEqual(r.status, 200);
  assert.ok(r.text.includes('login-form'));

  const t = (await alice('/api/tables', 'POST', { name: 'Pages', visibility: 'private' })).data.table.id;
  for (const p of ['/tables', `/tables/${t}`, `/tables/${t}/statistiques`, `/tables/${t}/parametres`, '/compte']) {
    r = await alice(p);
    assert.strictEqual(r.status, 200, p);
    assert.ok(r.headers.get('content-security-policy').includes("default-src 'self'"));
  }
  assert.strictEqual((await bob(`/tables/${t}`)).status, 404, 'table privée d\'un autre');
  assert.strictEqual((await alice('/utilisateurs')).status, 302, 'réservé à l\'admin');
  assert.strictEqual((await admin('/utilisateurs')).status, 200);
  assert.strictEqual((await alice('/connexion')).status, 302, 'déjà connecté');
  assert.strictEqual((await alice('/nimporte-quoi')).status, 404);

  assert.strictEqual((await anon('/css/site.css')).status, 200);
  assert.strictEqual((await anon('/js/common.js')).status, 200);
  assert.strictEqual((await anon('/css/../server.js')).status, 404);
  assert.strictEqual((await anon('/js/%2e%2e/%2e%2e/server.js')).status, 404);
  assert.strictEqual((await anon('/css/%2e%2e%2f%2e%2e%2fdata%2fdb.json')).status, 404);
});

test('protections et suppression de compte', async () => {
  const pub = (await alice('/api/tables', 'POST', { name: 'Proté', visibility: 'public' })).data.table.id;
  assert.strictEqual((await alice(`/api/tables/${pub}/spins`, 'POST', { n: 1 }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.strictEqual((await alice(`/api/tables/${pub}/spins`, 'POST', { n: 1 }, { Origin: 'https://exemple.com' })).status, 403);

  // Suppression d'Alice : sa session tombe, ses tables passent à l'admin
  const aliceId = (await alice('/api/me')).data.user.id;
  assert.strictEqual((await admin('/api/users/' + aliceId, 'DELETE')).status, 200);
  assert.strictEqual((await alice('/api/tables')).status, 401);
  assert.ok((await admin('/api/tables')).data.mine.some(t => t.id === pub));

  flush();
  const raw = fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8');
  assert.ok(!raw.includes('motdepasse-admin') && !raw.includes('bob-mdp-12'));
});

test('trop d\'essais de connexion : blocage', async () => {
  const c = client();
  let last;
  for (let i = 0; i < 9; i++) last = await c('/api/login', 'POST', { username: 'admin', password: 'mauvais' + i });
  assert.strictEqual(last.status, 429);
});
