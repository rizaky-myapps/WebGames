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
// Réglages de test : délai court entre deux numéros (0,4 s) pour ne pas ralentir les tests.
const configFile = path.join(dataDir, 'config.json');
fs.writeFileSync(configFile, JSON.stringify({ tables: { spinCooldownSeconds: 0.4 } }));
process.env.CONFIG_FILE = configFile;
const { start, flush, closeStreams } = require('../server');
const config = require('../lib/config');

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
  // Envoi d'un fichier brut (photo de profil, plan du casino).
  call.raw = async (p, method, buf, type) => {
    const r = await fetch(base + p, { method, headers: { Cookie: cookie, 'Content-Type': type }, body: buf });
    let data = null;
    try { data = await r.json(); } catch {}
    return { status: r.status, data };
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


const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));

let admin, alice, bob;
let spot1, spot2;

test('comptes : admin protégé, création, mot de passe provisoire', async () => {
  const anon = client();
  assert.strictEqual((await anon('/api/map')).status, 401);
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
  assert.strictEqual((await alice('/api/map')).status, 403, 'mot de passe provisoire à changer d\'abord');
  assert.strictEqual((await alice('/api/me/password', 'POST', { current: 'provisoire1', password: 'alice-mdp-1' })).status, 200);
  assert.strictEqual((await alice('/api/users')).status, 403);

  bob = await login('bob', 'provisoire1');
  await bob('/api/me/password', 'POST', { current: 'provisoire1', password: 'bob-mdp-12' });
});

test('plan du casino : emplacements et image placés par l\'admin', async () => {
  assert.strictEqual((await alice('/api/map/spots', 'POST', { x: 10, y: 10 })).status, 403);

  let r = await admin('/api/map/spots', 'POST', { x: 20, y: 30 });
  assert.strictEqual(r.status, 201);
  spot1 = r.data.spot;
  assert.strictEqual(spot1.number, 1);
  r = await admin('/api/map/spots', 'POST', { x: 150, y: -4 });
  spot2 = r.data.spot;
  assert.deepStrictEqual([spot2.number, spot2.x, spot2.y], [2, 100, 0], 'numéro suivant, position bornée au plan');
  assert.strictEqual((await admin('/api/map/spots/' + spot2.id, 'PATCH', { number: 1 })).status, 409);
  r = await admin('/api/map/spots/' + spot2.id, 'PATCH', { number: 7, x: 60, y: 40 });
  assert.strictEqual(r.status, 200);
  spot2 = r.data.spot;
  assert.deepStrictEqual(r.data.map.spots.map(s => s.number), [1, 7]);

  // Image du plan : seule une vraie image est acceptée
  assert.strictEqual((await admin.raw('/api/map/image', 'PUT', Buffer.from('<svg onload=alert(1)>'), 'image/png')).status, 400);
  assert.strictEqual((await admin.raw('/api/map/image', 'PUT', PNG, 'text/plain')).status, 415);
  assert.strictEqual((await alice.raw('/api/map/image', 'PUT', PNG, 'image/png')).status, 403);
  r = await admin.raw('/api/map/image', 'PUT', PNG, 'image/png');
  assert.strictEqual(r.status, 200);
  const url = r.data.image.url;
  const img = await alice(url);
  assert.strictEqual(img.status, 200);
  assert.strictEqual(img.headers.get('content-type'), 'image/png');
  assert.strictEqual((await client()(url)).status, 404, 'réservé aux comptes connectés');
});

test('tables : création depuis un emplacement, privée, avec code, publique', async () => {
  assert.strictEqual((await alice('/api/tables', 'POST', { name: 'Sans place' })).status, 400, 'il faut un emplacement');

  // Privée : invisible pour les autres
  let r = await alice('/api/tables', 'POST', { spot: spot1.id, visibility: 'private' });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.data.table.name, 'Table n°1');
  const priv = r.data.table.id;
  assert.strictEqual((await bob('/api/tables/' + priv)).status, 404);
  assert.strictEqual((await bob(`/api/tables/${priv}/spins`, 'POST', { n: 1 })).status, 404);
  assert.ok(!(await bob('/api/map')).data.spots[0].tables.some(t => t.id === priv));

  // Publique : sur le plan pour tous, tout le monde peut noter
  r = await alice('/api/tables', 'POST', { spot: spot1.id, name: 'Ouverte', visibility: 'public' });
  const pub = r.data.table.id;
  assert.ok((await bob('/api/map')).data.spots[0].tables.some(t => t.id === pub));
  assert.strictEqual((await bob(`/api/tables/${pub}/spins`, 'POST', { n: '00' })).status, 201);
  assert.strictEqual((await bob(`/api/tables/${pub}`, 'PATCH', { name: 'Volée' })).status, 403);
  assert.strictEqual((await admin(`/api/tables/${pub}/spins/last`, 'DELETE')).status, 200, 'l\'admin modère les tables publiques');

  // Avec code
  r = await alice('/api/tables', 'POST', { spot: spot2.id, name: 'Entre amis', visibility: 'code' });
  const t = r.data.table;
  assert.match(t.code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.strictEqual((await bob('/api/tables/' + t.id)).status, 404, 'pas d\'accès sans le code');
  assert.ok(!(await bob('/api/map')).data.spots[1].tables.length, 'pas listée');

  const typed = t.code.slice(0, 4).toLowerCase() + '-' + t.code.slice(4);
  r = await bob('/api/join/' + typed);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.table.name, 'Entre amis');
  assert.strictEqual(r.data.already, false);
  assert.strictEqual((await bob('/api/join', 'POST', { code: typed })).data.id, t.id);
  r = await bob('/api/tables/' + t.id);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.table.code, t.code, 'les membres voient le code');
  assert.strictEqual(r.data.me.canManage, false);
  assert.strictEqual((await bob(`/api/tables/${t.id}/spins`, 'POST', { n: 7 })).status, 201);
  assert.ok((await bob('/api/map')).data.spots[1].tables.some(x => x.id === t.id));
  assert.strictEqual((await bob(`/api/tables/${t.id}/code`, 'POST')).status, 403);

  // Nouveau code : l'ancien ne marche plus, les membres restent
  const fresh = (await alice(`/api/tables/${t.id}/code`, 'POST')).data.table.code;
  assert.notStrictEqual(fresh, t.code);
  assert.strictEqual((await admin('/api/join', 'POST', { code: t.code })).status, 404);
  assert.strictEqual((await bob('/api/tables/' + t.id)).status, 200);

  // Privée : les membres perdent l'accès ; de nouveau « avec code » : ils le retrouvent
  await alice(`/api/tables/${t.id}`, 'PATCH', { visibility: 'private' });
  assert.strictEqual((await bob('/api/tables/' + t.id)).status, 404);
  assert.strictEqual((await admin('/api/join', 'POST', { code: fresh })).status, 404, 'code inactif sur une table privée');
  await alice(`/api/tables/${t.id}`, 'PATCH', { visibility: 'code' });
  assert.strictEqual((await bob('/api/tables/' + t.id)).status, 200);

  // Changer d'emplacement, retirer un membre
  r = await alice(`/api/tables/${t.id}`, 'PATCH', { spot: spot1.id });
  assert.strictEqual(r.data.table.spot.number, 1);
  const bobId = (await bob('/api/me')).data.user.id;
  await alice(`/api/tables/${t.id}/members/${bobId}`, 'DELETE');
  assert.strictEqual((await bob('/api/tables/' + t.id)).status, 404);

  // Supprimer un emplacement : ses tables restent, sans emplacement
  const s = (await admin('/api/map/spots', 'POST', { x: 5, y: 5 })).data.spot;
  const loose = (await alice('/api/tables', 'POST', { spot: s.id, name: 'Déplacée' })).data.table.id;
  await admin('/api/map/spots/' + s.id, 'DELETE');
  const map = (await alice('/api/map')).data;
  assert.ok(map.loose.some(x => x.id === loose));
  assert.strictEqual((await alice('/api/tables/' + loose)).data.table.spot, null);
});

test('délai entre deux numéros sur une table (config.json)', async () => {
  const id = (await alice('/api/tables', 'POST', { spot: spot1.id, visibility: 'public' })).data.table.id;
  let r = await alice(`/api/tables/${id}/spins`, 'POST', { n: 5 });
  assert.strictEqual(r.status, 201);
  assert.ok(r.data.cooldown > 0 && r.data.cooldown <= 400);

  // Délai commun à toute la table : Bob est bloqué aussi
  r = await bob(`/api/tables/${id}/spins`, 'POST', { n: 6 });
  assert.strictEqual(r.status, 429);
  assert.ok(r.data.retryIn > 0);

  // Annuler une erreur permet de noter le bon numéro tout de suite
  await alice(`/api/tables/${id}/spins/last`, 'DELETE');
  assert.strictEqual((await alice(`/api/tables/${id}/spins`, 'POST', { n: 8 })).status, 201);
  assert.strictEqual((await bob(`/api/tables/${id}/spins`, 'POST', { n: 9 })).status, 429);
  await sleep(450);
  r = await bob(`/api/tables/${id}/spins`, 'POST', { n: 9 });
  assert.strictEqual(r.status, 201);
  assert.deepStrictEqual(r.data.spins.map(s => s.n), [8, 9]);
});

test('historique précis : prédiction enregistrée avant chaque tour', async () => {
  const id = (await alice('/api/tables', 'POST', { spot: spot1.id, visibility: 'public' })).data.table.id;
  let r = await alice(`/api/tables/${id}/spins`, 'POST', { n: 32 });
  await sleep(420);
  r = await bob(`/api/tables/${id}/spins`, 'POST', { n: '00' });
  assert.strictEqual(r.status, 201);
  const [a, b] = r.data.spins;
  assert.deepStrictEqual([a.i, a.n, b.i, b.n], [1, 32, 2, 37]);
  for (const s of [a, b]) {
    assert.ok(['r', 'n', 'v'].includes(s.pc));
    assert.ok(Math.abs(s.pr.r + s.pr.n + s.pr.v - 1) < 0.001, 'chances de couleur enregistrées');
    assert.ok(Number.isInteger(s.pn) && s.pnp > 0 && s.pnp < 1);
  }
  // Premier tour : aucune donnée, la prédiction était celle d'une roulette équitable.
  assert.ok(Math.abs(a.pr.r - 18 / 38) < 0.001);
  assert.strictEqual(r.data.names[a.by], 'alice');
  assert.strictEqual(b.by, r.data.me.id);
  assert.strictEqual(r.data.accuracy.cases, 2);
  assert.ok(Array.isArray(r.data.analysis.experts) && r.data.analysis.experts.length >= 4);
  assert.ok(['none', 'likely', 'strong'].includes(r.data.analysis.edge.color.level));
});

test('réglages : config.json modifiable par l\'admin', async () => {
  assert.strictEqual((await alice('/api/config')).status, 403);
  assert.strictEqual((await alice('/api/config', 'PUT', { values: { tables: { spinCooldownSeconds: 0 } } })).status, 403);
  let r = await admin('/api/config');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.values.tables.spinCooldownSeconds, 0.4);
  assert.strictEqual(r.data.values.tables.historySize, 1000, 'valeur par défaut pour ce qui manque dans le fichier');
  assert.ok(r.data.schema.some(s => s.key === 'tables' && s.fields.some(f => f.key === 'spinCooldownSeconds')));

  // Valeur hors limites : refusée, rien n'est changé
  r = await admin('/api/config', 'PUT', { values: { tables: { spinCooldownSeconds: 999 } } });
  assert.strictEqual(r.status, 400);
  assert.ok(r.data.fields['tables.spinCooldownSeconds']);
  assert.strictEqual(JSON.parse(fs.readFileSync(configFile, 'utf8')).tables.spinCooldownSeconds, 0.4);

  // Changement en direct : les pages ouvertes sont prévenues
  const stream = await openStream(alice);
  r = await admin('/api/config', 'PUT', { values: { site: { name: 'Mon Casino' }, tables: { spinCooldownSeconds: 0, historySize: 60 } } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await stream.next('config')).data.site.name, 'Mon Casino');
  stream.close();
  const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.strictEqual(saved.site.name, 'Mon Casino');
  assert.strictEqual(saved.tables.historySize, 60);
  assert.ok((await alice('/casino')).text.includes('Mon <b>Casino</b>'));
  assert.strictEqual((await alice('/api/me')).data.site.name, 'Mon Casino');

  // Sans délai et avec un historique de 60 tours
  const id = (await alice('/api/tables', 'POST', { spot: spot2.id, visibility: 'private' })).data.table.id;
  for (let i = 0; i < 65; i++) assert.strictEqual((await alice(`/api/tables/${id}/spins`, 'POST', { n: i % 37 })).status, 201);
  r = await alice('/api/tables/' + id);
  assert.strictEqual(r.data.spins.length, 60);
  assert.strictEqual(r.data.spins[0].i, 6);
  assert.strictEqual(r.data.analysis.total, 65, 'les calculs utilisent tous les tours');
  assert.strictEqual(r.headers.get('content-encoding'), 'gzip', 'grosse réponse compressée');

  // Fichier modifié à la main : relu sans redémarrer
  fs.writeFileSync(configFile, JSON.stringify({ ...saved, tables: { ...saved.tables, spinCooldownSeconds: 0.4 }, site: { name: 'Casino Roulette', casino: 'Los Santos' } }, null, 2));
  config.reload();
  assert.strictEqual((await admin('/api/config')).data.values.tables.spinCooldownSeconds, 0.4);
  assert.ok((await alice('/casino')).text.includes('Casino <b>Roulette</b>'));

  assert.strictEqual((await admin('/reglages')).status, 200);
  assert.strictEqual((await alice('/reglages')).status, 302, 'réservé à l\'admin');
});

test('profil : pseudo et photo', async () => {
  assert.strictEqual((await alice('/api/me', 'PATCH', { username: 'BOB' })).status, 409);
  assert.strictEqual((await alice('/api/me', 'PATCH', { username: 'a b' })).status, 400);
  let r = await alice('/api/me', 'PATCH', { username: 'alicia' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.user.username, 'alicia');
  assert.strictEqual((await client()('/api/login', 'POST', { username: 'alicia', password: 'alice-mdp-1' })).status, 200);

  assert.strictEqual((await alice.raw('/api/me/avatar', 'PUT', Buffer.from('pas une image'), 'image/jpeg')).status, 400);
  assert.strictEqual((await alice.raw('/api/me/avatar', 'PUT', Buffer.alloc(600 * 1024, 1), 'image/png')).status, 413);
  r = await alice.raw('/api/me/avatar', 'PUT', PNG, 'image/png');
  assert.strictEqual(r.status, 200);
  const url = r.data.user.avatar;
  assert.match(url, /^\/media\/avatar\/[a-f0-9]{16}\?v=\d+$/);
  const img = await bob(url);
  assert.strictEqual(img.status, 200);
  assert.strictEqual(img.headers.get('content-type'), 'image/png');
  assert.strictEqual(img.headers.get('x-content-type-options'), 'nosniff');

  r = await alice('/api/me/avatar', 'DELETE');
  assert.strictEqual(r.data.user.avatar, null);
  assert.strictEqual((await bob(url)).status, 404);
  await alice.raw('/api/me/avatar', 'PUT', PNG, 'image/png');
});

test('synchronisation en direct et liste des personnes en ligne', async () => {
  const t = (await alice('/api/tables', 'POST', { spot: spot2.id, name: 'Direct', visibility: 'code' })).data.table;

  // La page du plan est prévenue quand une table change
  const bobHome = await openStream(bob);
  await bob('/api/join', 'POST', { code: t.code });
  await bobHome.next('map');

  const sa = await openStream(alice, '?table=' + t.id);
  const sb = await openStream(bob, '?table=' + t.id);
  await sa.next('update');
  await sb.next('update');

  // Les deux se voient en ligne, sur la même table, avec leur photo
  const pres = await sa.next('presence', list => list.some(p => p.username === 'bob' && p.here));
  const me = pres.data.find(p => p.username === 'alicia');
  assert.ok(me.me);
  assert.match(me.avatar, /^\/media\/avatar\//);

  // Un tour noté par Bob arrive chez Alice
  const posted = await bob(`/api/tables/${t.id}/spins`, 'POST', { n: 17 });
  assert.ok(await sa.next('update', d => d.rev === posted.data.table.rev));

  // Pour un utilisateur sans accès, la table n'est pas nommée dans la liste en ligne
  const adminStream = await openStream(admin);
  const seen = await adminStream.next('presence', list => list.some(p => p.username === 'bob'));
  assert.deepStrictEqual(seen.data.find(p => p.username === 'bob').tables, []);

  // Retiré de la table : son flux reçoit « revoked »
  const bobId = (await bob('/api/me')).data.user.id;
  await alice(`/api/tables/${t.id}/members/${bobId}`, 'DELETE');
  await sb.next('revoked');

  for (const s of [sa, sb, bobHome, adminStream]) s.close();
});

test('pages : vraies adresses et contrôle d\'accès', async () => {
  const anon = client();
  let r = await anon('/casino');
  assert.strictEqual(r.status, 302);
  assert.strictEqual(r.headers.get('location'), '/connexion?suite=%2Fcasino');
  r = await anon('/connexion');
  assert.strictEqual(r.status, 200);
  assert.ok(r.text.includes('login-form'));

  assert.strictEqual((await alice('/')).headers.get('location'), '/casino');
  const t = (await alice('/api/tables', 'POST', { spot: spot1.id, name: 'Pages', visibility: 'code' })).data.table;
  for (const p of ['/casino', '/tables', `/tables/${t.id}`, '/rejoindre', '/rejoindre/ABCD-EFGH', '/compte']) {
    r = await alice(p);
    assert.strictEqual(r.status, 200, p);
    assert.ok(r.headers.get('content-security-policy').includes("default-src 'self'"));
  }
  // Les onglets d'une table sont dans la même page : les anciennes adresses y renvoient.
  r = await alice(`/tables/${t.id}/statistiques`);
  assert.strictEqual(r.status, 301);
  assert.strictEqual(r.headers.get('location'), `/tables/${t.id}`);
  assert.ok((await alice(`/tables/${t.id}`)).text.includes('role="tablist"'));

  assert.strictEqual((await bob(`/tables/${t.id}`)).status, 404, 'table d\'un autre sans le code');
  assert.strictEqual((await alice('/utilisateurs')).status, 302, 'réservé à l\'admin');
  assert.strictEqual((await admin('/utilisateurs')).status, 200);
  assert.strictEqual((await alice('/connexion')).status, 302, 'déjà connecté');
  assert.strictEqual((await alice('/nimporte-quoi')).status, 404);

  assert.strictEqual((await anon('/css/site.css')).status, 200);
  assert.strictEqual((await anon('/js/common.js')).status, 200);
  assert.strictEqual((await anon('/css/../server.js')).status, 404);
  assert.strictEqual((await anon('/js/%2e%2e/%2e%2e/server.js')).status, 404);
  assert.strictEqual((await anon('/css/%2e%2e%2f%2e%2e%2fdata%2fdb.json')).status, 404);
  assert.strictEqual((await alice('/media/../db.json')).status, 404);
});

test('protections et suppression de compte', async () => {
  const pub = (await alice('/api/tables', 'POST', { spot: spot1.id, name: 'Proté', visibility: 'public' })).data.table.id;
  assert.strictEqual((await alice(`/api/tables/${pub}/spins`, 'POST', { n: 1 }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.strictEqual((await alice(`/api/tables/${pub}/spins`, 'POST', { n: 1 }, { Origin: 'https://exemple.com' })).status, 403);

  // Trop de codes faux : blocage
  let last;
  for (let i = 0; i < 9; i++) last = await bob('/api/join', 'POST', { code: 'ZZZZZZZ' + (i % 8 + 2) });
  assert.strictEqual(last.status, 429);

  // Suppression d'Alice : sa session tombe, ses tables passent à l'admin
  const aliceId = (await alice('/api/me')).data.user.id;
  assert.strictEqual((await admin('/api/users/' + aliceId, 'DELETE')).status, 200);
  assert.strictEqual((await alice('/api/map')).status, 401);
  assert.ok((await admin('/api/tables')).data.tables.some(t => t.id === pub && t.mine));

  flush();
  const raw = fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8');
  assert.ok(!raw.includes('motdepasse-admin') && !raw.includes('bob-mdp-12'));
  assert.ok(!fs.readdirSync(path.join(dataDir, 'media')).some(f => f.includes(aliceId)), 'photo supprimée avec le compte');
});

test('trop d\'essais de connexion : blocage', async () => {
  const c = client();
  let last;
  for (let i = 0; i < 9; i++) last = await c('/api/login', 'POST', { username: 'admin', password: 'mauvais' + i });
  assert.strictEqual(last.status, 429);
});
