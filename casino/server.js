'use strict';

/*
 * Casino — suivi de roulette américaine
 * Serveur Node.js sans dépendance : node server.js
 *
 * Variables d'environnement :
 *   PORT            port d'écoute (3000 par défaut)
 *   HOST            adresse d'écoute (0.0.0.0 par défaut)
 *   DATA_DIR        dossier des données (./data par défaut)
 *   ADMIN_USER      nom du compte admin créé au premier démarrage (admin par défaut)
 *   ADMIN_PASSWORD  son mot de passe (sinon un mot de passe est généré et affiché)
 *   COOKIE_SECURE   mettre 1 si le site est servi en HTTPS
 *
 * node server.js --reset-admin   donne un nouveau mot de passe provisoire au compte admin
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./lib/predict');
const store = require('./lib/store');
const A = require('./lib/auth');
const X = require('./lib/access');
const live = require('./lib/live');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PUBLIC_DIR = path.join(__dirname, 'public');
const VIEWS_DIR = path.join(__dirname, 'views');
const MAX_SPINS = 50000;
const MAX_TABLES_PER_USER = 50;
const MAX_BODY = 16 * 1024;

const db = () => store.db();
const newId = () => crypto.randomBytes(8).toString('hex');
const now = () => new Date().toISOString();

/* ------------------------------------------------------------------ comptes */

const findUser = id => db().users.find(u => u.id === id) || null;
const findAdmin = () => db().users.find(u => u.protected) || null;
const usernameOf = id => findUser(id)?.username || 'compte supprimé';
const publicUser = u => ({
  id: u.id, username: u.username, role: u.role, protected: !!u.protected,
  createdAt: u.createdAt, mustChange: !!u.mustChange
});

function ensureAdmin() {
  let admin = findAdmin();
  if (!admin) {
    const username = process.env.ADMIN_USER || 'admin';
    if (!A.USERNAME_RE.test(username)) throw new Error('ADMIN_USER invalide (3 à 32 caractères : lettres, chiffres, _ . -)');
    let password = process.env.ADMIN_PASSWORD;
    const generated = !password;
    if (generated) password = A.randomPassword();
    const err = A.passwordError(password);
    if (err) throw new Error('ADMIN_PASSWORD : ' + err);
    db().users = db().users.filter(u => u.username.toLowerCase() !== username.toLowerCase());
    admin = { id: newId(), username, role: 'admin', protected: true, ...A.hashPassword(password), createdAt: now(), mustChange: generated };
    db().users.unshift(admin);
    console.log('\n  Compte admin créé : ' + username);
    if (generated) {
      console.log('  Mot de passe provisoire : ' + password);
      console.log('  Il te sera demandé de le changer à la première connexion.\n');
    }
  }
  // Tables sans propriétaire valable (anciennes données) : confiées à l'admin.
  for (const t of db().tables) if (!findUser(t.owner)) t.owner = admin.id;
  store.flush();
}

/* ---------------------------------------------------------------- réponses */

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end();
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Requête trop grande.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch { reject(new HttpError(400, 'JSON invalide.')); }
    });
    req.on('error', reject);
  });
}

function currentUser(req) {
  const s = A.sessionOf(req);
  if (!s) return null;
  const user = findUser(s.uid);
  return user ? { user, token: s.token } : null;
}

/* ------------------------------------------------------------------ tables */

function cleanName(v, fallback) {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  return s || fallback;
}

const getTable = id => db().tables.find(t => t.id === id) || null;

function changed(t) {
  t.rev = (t.rev || 0) + 1;
  store.save();
  live.tableChanged(t);
}

const invitationsOf = uid =>
  db().tables.filter(t => t.visibility === 'invite' && t.owner !== uid && X.statusOf(t, uid) === 'pending').length;

// Met à jour le compteur d'invitations dans l'en-tête des personnes concernées.
function notifyInvitations(uids) {
  for (const uid of new Set(uids)) live.notifyUser(uid, 'invitations', { count: invitationsOf(uid) });
}
const pendingOf = t => t.members.filter(x => x.status === 'pending').map(x => x.uid);

const tableView = (t, user) => X.view(t, user, usernameOf);

/* -------------------------------------------------------------------- API */

async function api(req, res, url) {
  const method = req.method;
  const p = url.pathname;

  // Protection contre les requêtes envoyées depuis d'autres sites
  if (method !== 'GET') {
    const origin = req.headers.origin;
    if (origin) {
      let host = null;
      try { host = new URL(origin).host; } catch {}
      if (host !== req.headers.host) fail(403, 'Origine refusée.');
    }
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      fail(415, 'Content-Type application/json attendu.');
    }
  }

  if (p === '/api/login' && method === 'POST') {
    const ip = req.socket.remoteAddress || '?';
    if (A.blocked(ip)) fail(429, 'Trop d\'essais. Réessaie dans 15 minutes.');
    const { username, password } = await readJson(req);
    const user = typeof username === 'string'
      ? db().users.find(u => u.username.toLowerCase() === username.trim().toLowerCase()) : null;
    const ok = user ? A.checkPassword(user, password ?? '') : (A.checkPassword(A.DUMMY, 'x'), false);
    if (!ok) { A.noteFailure(ip); fail(401, 'Nom d\'utilisateur ou mot de passe incorrect.'); }
    A.clearFailures(ip);
    A.createSession(res, user.id);
    return send(res, 200, { user: publicUser(user) });
  }

  const auth = currentUser(req);
  if (!auth) fail(401, 'Connecte-toi pour continuer.');
  const me = auth.user;
  const isAdmin = me.role === 'admin';

  if (p === '/api/logout' && method === 'POST') {
    A.endSession(res, auth.token);
    return send(res, 200, { ok: true });
  }

  if (p === '/api/me' && method === 'GET') {
    return send(res, 200, { user: publicUser(me), invitations: invitationsOf(me.id) });
  }

  if (p === '/api/me/password' && method === 'POST') {
    const { current, password } = await readJson(req);
    if (!A.checkPassword(me, current ?? '')) fail(400, 'Mot de passe actuel incorrect.');
    const err = A.passwordError(password);
    if (err) fail(400, err);
    if (password === current) fail(400, 'Choisis un mot de passe différent de l\'actuel.');
    Object.assign(me, A.hashPassword(password), { mustChange: false });
    A.dropSessionsOf(me.id, auth.token);
    store.save();
    return send(res, 200, { user: publicUser(me) });
  }

  if (me.mustChange) fail(403, 'Change ton mot de passe provisoire pour continuer.');

  // Flux temps réel de l'onglet : présence en ligne, mises à jour de la table affichée, invitations.
  if (p === '/api/stream' && method === 'GET') {
    const id = url.searchParams.get('table');
    const t = id ? getTable(id) : null;
    return live.connect(req, res, me.id, t && X.canView(t, me) ? t : null, SECURITY_HEADERS);
  }

  if (p === '/api/usernames' && method === 'GET') {
    return send(res, 200, { usernames: db().users.filter(u => u.id !== me.id).map(u => u.username).sort() });
  }

  /* ---- comptes (admin) ---- */

  if (p === '/api/users') {
    if (!isAdmin) fail(403, 'Réservé à l\'administrateur.');
    if (method === 'GET') {
      return send(res, 200, {
        users: db().users.map(u => ({ ...publicUser(u), tables: db().tables.filter(t => t.owner === u.id).length }))
      });
    }
    if (method === 'POST') {
      const { username, password } = await readJson(req);
      if (typeof username !== 'string' || !A.USERNAME_RE.test(username.trim())) {
        fail(400, 'Nom d\'utilisateur invalide : 3 à 32 caractères (lettres, chiffres, _ . -).');
      }
      const name = username.trim();
      if (db().users.some(u => u.username.toLowerCase() === name.toLowerCase())) fail(409, 'Ce nom d\'utilisateur existe déjà.');
      const err = A.passwordError(password);
      if (err) fail(400, err);
      const user = { id: newId(), username: name, role: 'user', protected: false, ...A.hashPassword(password), createdAt: now(), mustChange: true };
      db().users.push(user);
      store.save();
      return send(res, 201, { user: publicUser(user) });
    }
  }

  let m = p.match(/^\/api\/users\/([a-f0-9]{16})(\/password)?$/);
  if (m) {
    if (!isAdmin) fail(403, 'Réservé à l\'administrateur.');
    const user = findUser(m[1]) || fail(404, 'Compte introuvable.');
    if (m[2] && method === 'POST') {
      if (user.protected) fail(403, 'Le mot de passe admin se change depuis « Mon compte ».');
      const { password } = await readJson(req);
      const err = A.passwordError(password);
      if (err) fail(400, err);
      Object.assign(user, A.hashPassword(password), { mustChange: true });
      A.dropSessionsOf(user.id);
      store.save();
      return send(res, 200, { user: publicUser(user) });
    }
    if (!m[2] && method === 'DELETE') {
      if (user.protected) fail(403, 'Le compte admin ne peut pas être supprimé.');
      db().users = db().users.filter(u => u.id !== user.id);
      A.dropSessionsOf(user.id);
      live.userRemoved(user.id);
      for (const t of db().tables) {
        const before = t.members.length;
        t.members = t.members.filter(x => x.uid !== user.id);
        if (t.owner === user.id) { t.owner = me.id; changed(t); }
        else if (t.members.length !== before) changed(t);
      }
      store.save();
      return send(res, 200, { ok: true });
    }
  }

  /* ---- tables ---- */

  if (p === '/api/tables') {
    if (method === 'GET') return send(res, 200, X.listFor(db().tables, me, usernameOf));
    if (method === 'POST') {
      const body = await readJson(req);
      if (db().tables.filter(t => t.owner === me.id).length >= MAX_TABLES_PER_USER) fail(400, 'Tu as atteint le nombre maximum de tables.');
      const visibility = X.VISIBILITIES.includes(body.visibility) ? body.visibility : 'private';
      const count = db().tables.filter(t => t.owner === me.id).length;
      const t = { id: newId(), name: cleanName(body.name, 'Table ' + (count + 1)), owner: me.id, visibility, createdAt: now(), rev: 0, members: [], spins: [] };
      db().tables.push(t);
      store.save();
      return send(res, 201, tableView(t, me));
    }
  }

  m = p.match(/^\/api\/invitations\/([a-f0-9]{16})\/(accept|decline)$/);
  if (m && method === 'POST') {
    const t = getTable(m[1]);
    const inv = t?.members.find(x => x.uid === me.id && x.status === 'pending');
    if (!t || !inv || t.visibility !== 'invite') fail(404, 'Invitation introuvable.');
    if (m[2] === 'accept') { inv.status = 'accepted'; inv.joinedAt = now(); }
    else t.members = t.members.filter(x => x !== inv);
    changed(t);
    notifyInvitations([me.id]);
    return send(res, 200, { ok: true, table: X.summary(t, usernameOf, me) });
  }

  m = p.match(/^\/api\/tables\/([a-f0-9]{16})(?:\/(spins|spins\/last|invites|members\/([a-f0-9]{16})))?$/);
  if (m) {
    const t = getTable(m[1]);
    if (!t || !X.canView(t, me)) fail(404, 'Table introuvable.');
    const manage = X.canManage(t, me);
    const sub = m[2] || '';
    const needManage = () => { if (!manage) fail(403, 'Seul le propriétaire de la table peut faire ça.'); };

    if (sub === '') {
      if (method === 'GET') {
        if (url.searchParams.get('rev') === String(t.rev)) return send(res, 200, { unchanged: true });
        return send(res, 200, tableView(t, me));
      }
      if (method === 'PATCH') {
        needManage();
        const body = await readJson(req);
        if (body.name !== undefined) t.name = cleanName(body.name, t.name);
        if (body.visibility !== undefined) {
          if (!X.VISIBILITIES.includes(body.visibility)) fail(400, 'Type de partage inconnu.');
          if (t.owner !== me.id) fail(403, 'Seul le propriétaire peut changer le partage.');
          t.visibility = body.visibility;
        }
        changed(t);
        notifyInvitations(pendingOf(t));
        return send(res, 200, tableView(t, me));
      }
      if (method === 'DELETE') {
        needManage();
        db().tables = db().tables.filter(x => x !== t);
        store.save();
        live.tableDeleted(t.id);
        notifyInvitations(pendingOf(t));
        return send(res, 200, { ok: true });
      }
    }

    if (sub === 'spins') {
      if (method === 'POST') {
        const body = await readJson(req);
        const n = P.parseNumber(body.n);
        if (n === null) fail(400, 'Numéro invalide : 0, 00 ou un nombre de 1 à 36.');
        if (t.spins.length >= MAX_SPINS) fail(400, 'Cette table est pleine : crée une nouvelle table.');
        const pred = P.snapshot(t.spins.map(s => s.n));
        t.spins.push({ n, at: now(), by: me.id, pc: pred.pc, pn: pred.pn });
        changed(t);
        return send(res, 201, tableView(t, me));
      }
      if (method === 'DELETE') {
        needManage();
        t.spins = [];
        changed(t);
        return send(res, 200, tableView(t, me));
      }
    }

    if (sub === 'spins/last' && method === 'DELETE') {
      const last = t.spins[t.spins.length - 1];
      if (!last) fail(400, 'Aucun tour à annuler.');
      if (!manage && last.by !== me.id) fail(403, 'Tu ne peux annuler que ton propre dernier tour.');
      t.spins.pop();
      changed(t);
      return send(res, 200, tableView(t, me));
    }

    if (sub === 'invites' && method === 'POST') {
      needManage();
      if (t.visibility !== 'invite') fail(400, 'Passe la table en « Sur invitation » pour inviter des joueurs.');
      const { username } = await readJson(req);
      const user = typeof username === 'string'
        ? db().users.find(u => u.username.toLowerCase() === username.trim().toLowerCase()) : null;
      if (!user) fail(404, 'Aucun compte ne porte ce nom.');
      if (user.id === t.owner) fail(400, 'C\'est le propriétaire de la table.');
      if (t.members.some(x => x.uid === user.id)) fail(409, 'Cette personne est déjà invitée ou membre.');
      if (t.members.length >= 100) fail(400, 'Trop de membres sur cette table.');
      t.members.push({ uid: user.id, status: 'pending', invitedBy: me.id, invitedAt: now() });
      changed(t);
      notifyInvitations([user.id]);
      return send(res, 201, tableView(t, me));
    }

    if (sub.startsWith('members/') && method === 'DELETE') {
      const uid = m[3];
      if (uid !== me.id) needManage();
      if (!t.members.some(x => x.uid === uid)) fail(404, 'Ce compte n\'est pas membre de la table.');
      t.members = t.members.filter(x => x.uid !== uid);
      changed(t);
      notifyInvitations([uid]);
      return send(res, 200, uid === me.id ? { ok: true, left: true } : tableView(t, me));
    }
  }

  fail(404, 'Route inconnue.');
}

/* ------------------------------------------------------------------ pages */

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendFile(req, res, file, status = 200) {
  fs.readFile(file, (err, data) => {
    if (err) return sendPage(req, res, '404', 404);
    res.writeHead(status, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

const sendPage = (req, res, name, status = 200) => {
  fs.readFile(path.join(VIEWS_DIR, name + '.html'), (err, data) => {
    if (err) { res.writeHead(500); return res.end('Erreur'); }
    res.writeHead(status, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
};

// Adresse de retour après connexion : seulement un chemin de ce site.
function safeNext(v) {
  return typeof v === 'string' && /^\/(?!\/)[A-Za-z0-9/_-]*$/.test(v) && v !== '/connexion' ? v : '/tables';
}

function servePages(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Méthode non autorisée.' });
  const p = url.pathname.replace(/\/+$/, '') || '/';

  // Fichiers du site (styles, scripts, images)
  if (/^\/(css|js|img)\//.test(p) || p === '/favicon.svg') {
    let rel;
    try { rel = decodeURIComponent(p); } catch { return sendPage(req, res, '404', 404); }
    const file = path.resolve(PUBLIC_DIR, '.' + rel);
    if (!file.startsWith(PUBLIC_DIR + path.sep) || !TYPES[path.extname(file)]) return sendPage(req, res, '404', 404);
    return sendFile(req, res, file);
  }

  const auth = currentUser(req);
  const me = auth?.user;

  if (p === '/connexion') {
    if (me) return redirect(res, me.mustChange ? '/compte' : safeNext(url.searchParams.get('suite')));
    return sendPage(req, res, 'login');
  }

  const routes = [
    [/^\/$/, null],
    [/^\/tables$/, 'tables'],
    [/^\/tables\/([a-f0-9]{16})$/, 'table'],
    [/^\/tables\/([a-f0-9]{16})\/statistiques$/, 'stats'],
    [/^\/tables\/([a-f0-9]{16})\/parametres$/, 'settings'],
    [/^\/utilisateurs$/, 'users'],
    [/^\/compte$/, 'account']
  ];
  const route = routes.find(([re]) => re.test(p));
  if (!route) return sendPage(req, res, '404', 404);

  if (!me) return redirect(res, '/connexion' + (p === '/' ? '' : '?suite=' + encodeURIComponent(p)));
  if (me.mustChange && p !== '/compte') return redirect(res, '/compte');
  if (p === '/') return redirect(res, '/tables');
  if (route[1] === 'users' && me.role !== 'admin') return redirect(res, '/tables');

  const tm = p.match(/^\/tables\/([a-f0-9]{16})/);
  if (tm) {
    const t = getTable(tm[1]);
    if (t && !X.canView(t, me) && t.visibility === 'invite' && X.statusOf(t, me.id) === 'pending') {
      return redirect(res, '/tables#invitations');
    }
    if (!t || !X.canView(t, me)) return sendPage(req, res, '404', 404);
  }
  return sendPage(req, res, route[1]);
}

/* ------------------------------------------------------------------ serveur */

function handler(req, res) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, { error: 'Adresse invalide.' }); }
  if (!url.pathname.startsWith('/api/')) return servePages(req, res, url);
  api(req, res, url).catch(err => {
    if (res.headersSent) return;
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error(err);
    send(res, 500, { error: 'Erreur interne du serveur.' });
  });
}

function resetAdmin() {
  store.load(DATA_DIR);
  const admin = findAdmin();
  if (!admin) { ensureAdmin(); return; }
  const password = A.randomPassword();
  Object.assign(admin, A.hashPassword(password), { mustChange: true });
  store.flush();
  console.log(`Nouveau mot de passe provisoire pour « ${admin.username} » : ${password}`);
}

function start(port = PORT, host = HOST) {
  store.load(DATA_DIR);
  ensureAdmin();
  live.init({ userOf: findUser, tableOf: getTable, canView: X.canView });
  const server = http.createServer(handler);
  server.listen(port, host, () => {
    const a = server.address();
    console.log(`Casino prêt sur http://${host === '0.0.0.0' ? 'localhost' : host}:${a.port}`);
  });
  server.on('close', () => live.closeAll());
  return server;
}

if (require.main === module) {
  if (process.argv.includes('--reset-admin')) {
    resetAdmin();
  } else {
    const server = start();
    const stop = () => {
      if (store.pending()) store.flush();
      live.closeAll();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 2000).unref();
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  }
}

module.exports = { start, flush: store.flush, closeStreams: live.closeAll };
