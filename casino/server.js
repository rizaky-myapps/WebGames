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
 * node server.js --reset-admin   donne un nouveau mot de passe au compte admin
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./lib/predict');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const COOKIE = 'casino_sid';
const SECURE = process.env.COOKIE_SECURE === '1';
const SESSION_MS = 7 * 24 * 3600 * 1000;
const SPINS_SENT = 300;
const MAX_SPINS = 50000;
const MAX_BODY = 16 * 1024;
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,32}$/;

/* ---------------------------------------------------------------- stockage */

let db = null;
let saveTimer = null;

function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } else {
    db = { users: [], tables: [] };
  }
  db.users ||= [];
  db.tables ||= [];
}

function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(tmp, DB_FILE);
}

function save() {
  if (!saveTimer) saveTimer = setTimeout(flush, 150);
}

const newId = () => crypto.randomBytes(8).toString('hex');
const now = () => new Date().toISOString();

/* -------------------------------------------------------- mots de passe */

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function checkPassword(user, password) {
  const a = Buffer.from(user.hash, 'hex');
  const b = crypto.scryptSync(String(password), user.salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Pour qu'un nom inconnu prenne autant de temps qu'un mauvais mot de passe.
const DUMMY = hashPassword(crypto.randomBytes(16).toString('hex'));

const passwordError = p =>
  typeof p !== 'string' || p.length < 8 ? 'Le mot de passe doit faire au moins 8 caractères.'
    : p.length > 200 ? 'Mot de passe trop long.' : null;

const randomPassword = () => crypto.randomBytes(12).toString('base64url');

const findAdmin = () => db.users.find(u => u.protected);

function ensureAdmin() {
  if (findAdmin()) return;
  const username = process.env.ADMIN_USER || 'admin';
  if (!USERNAME_RE.test(username)) throw new Error('ADMIN_USER invalide (3 à 32 caractères : lettres, chiffres, _ . -)');
  let password = process.env.ADMIN_PASSWORD;
  const generated = !password;
  if (generated) password = randomPassword();
  const err = passwordError(password);
  if (err) throw new Error('ADMIN_PASSWORD : ' + err);
  db.users = db.users.filter(u => u.username.toLowerCase() !== username.toLowerCase());
  db.users.unshift({
    id: newId(), username, role: 'admin', protected: true,
    ...hashPassword(password), createdAt: now(), mustChange: generated
  });
  flush();
  console.log('\n  Compte admin créé : ' + username);
  if (generated) {
    console.log('  Mot de passe provisoire : ' + password);
    console.log('  Il te sera demandé de le changer à la première connexion.\n');
  }
}

/* --------------------------------------------------------------- sessions */

const sessions = new Map(); // jeton -> { uid, exp }
const failures = new Map(); // ip -> { count, until }

function createSession(res, uid) {
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, { uid, exp: Date.now() + SESSION_MS });
  setCookie(res, token, SESSION_MS / 1000);
}

function setCookie(res, value, maxAge) {
  res.setHeader('Set-Cookie',
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${SECURE ? '; Secure' : ''}`);
}

function readCookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return null;
}

function currentUser(req) {
  const token = readCookie(req);
  if (!token) return null;
  const s = sessions.get(token);
  if (!s || s.exp < Date.now()) { sessions.delete(token); return null; }
  const user = db.users.find(u => u.id === s.uid);
  if (!user) { sessions.delete(token); return null; }
  s.exp = Date.now() + SESSION_MS;
  return { user, token };
}

function dropSessionsOf(uid, except) {
  for (const [t, s] of sessions) if (s.uid === uid && t !== except) sessions.delete(t);
}

setInterval(() => {
  const t = Date.now();
  for (const [k, s] of sessions) if (s.exp < t) sessions.delete(k);
  for (const [k, f] of failures) if (f.until < t) failures.delete(k);
}, 600000).unref();

const clientIp = req => req.socket.remoteAddress || '?';

function tooManyFailures(ip) {
  const f = failures.get(ip);
  return f && f.count >= 8 && f.until > Date.now();
}

function noteFailure(ip) {
  const f = failures.get(ip);
  if (!f || f.until < Date.now()) failures.set(ip, { count: 1, until: Date.now() + 15 * 60000 });
  else f.count++;
}

/* ---------------------------------------------------------------- réponses */

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};

function send(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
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

/* ------------------------------------------------------------- utilitaires */

const publicUser = u => ({
  id: u.id, username: u.username, role: u.role, protected: !!u.protected,
  createdAt: u.createdAt, mustChange: !!u.mustChange
});

const usernameOf = id => db.users.find(u => u.id === id)?.username || 'compte supprimé';

function cleanName(v, fallback) {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  return s || fallback;
}

function getTable(id) {
  return db.tables.find(t => t.id === id) || fail(404, 'Table introuvable.');
}

const tableSummary = t => ({
  id: t.id, name: t.name, count: t.spins.length,
  lastAt: t.spins.length ? t.spins[t.spins.length - 1].at : null
});

function tableView(t) {
  const nums = t.spins.map(s => s.n);
  const scored = t.spins.filter(s => s.pc);
  const accuracy = {
    cases: scored.length,
    color: scored.filter(s => s.pc === P.color(s.n)).length,
    number: scored.filter(s => s.pn === s.n).length
  };
  return {
    table: { id: t.id, name: t.name, createdAt: t.createdAt, rev: t.rev || 0 },
    spins: t.spins.slice(-SPINS_SENT).map(s => ({
      n: s.n, at: s.at, by: usernameOf(s.by), pc: s.pc || null, pn: s.pn ?? null
    })),
    analysis: P.analyze(nums),
    accuracy
  };
}

/* ------------------------------------------------------------------ routes */

async function api(req, res, url) {
  const method = req.method;
  const p = url.pathname;

  // Protection contre les requêtes d'autres sites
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
    const ip = clientIp(req);
    if (tooManyFailures(ip)) fail(429, 'Trop d\'essais. Réessaie dans 15 minutes.');
    const { username, password } = await readJson(req);
    const user = typeof username === 'string'
      ? db.users.find(u => u.username.toLowerCase() === username.trim().toLowerCase()) : null;
    const ok = user ? checkPassword(user, password ?? '') : (checkPassword(DUMMY, 'x'), false);
    if (!ok) { noteFailure(ip); fail(401, 'Nom d\'utilisateur ou mot de passe incorrect.'); }
    failures.delete(ip);
    createSession(res, user.id);
    return send(res, 200, { user: publicUser(user) });
  }

  const auth = currentUser(req);
  if (!auth) fail(401, 'Connecte-toi pour continuer.');
  const me = auth.user;
  const isAdmin = me.role === 'admin';

  if (p === '/api/logout' && method === 'POST') {
    sessions.delete(auth.token);
    setCookie(res, '', 0);
    return send(res, 200, { ok: true });
  }

  if (p === '/api/me' && method === 'GET') return send(res, 200, { user: publicUser(me) });

  if (p === '/api/me/password' && method === 'POST') {
    const { current, password } = await readJson(req);
    if (!checkPassword(me, current ?? '')) fail(400, 'Mot de passe actuel incorrect.');
    const err = passwordError(password);
    if (err) fail(400, err);
    if (password === current) fail(400, 'Choisis un mot de passe différent de l\'actuel.');
    Object.assign(me, hashPassword(password), { mustChange: false });
    dropSessionsOf(me.id, auth.token);
    save();
    return send(res, 200, { user: publicUser(me) });
  }

  if (me.mustChange) fail(403, 'Change ton mot de passe provisoire pour continuer.');

  /* ---- comptes (admin) ---- */

  if (p === '/api/users') {
    if (!isAdmin) fail(403, 'Réservé à l\'administrateur.');
    if (method === 'GET') return send(res, 200, { users: db.users.map(publicUser) });
    if (method === 'POST') {
      const { username, password } = await readJson(req);
      if (typeof username !== 'string' || !USERNAME_RE.test(username.trim())) {
        fail(400, 'Nom d\'utilisateur invalide : 3 à 32 caractères (lettres, chiffres, _ . -).');
      }
      const name = username.trim();
      if (db.users.some(u => u.username.toLowerCase() === name.toLowerCase())) fail(409, 'Ce nom d\'utilisateur existe déjà.');
      const err = passwordError(password);
      if (err) fail(400, err);
      const user = { id: newId(), username: name, role: 'user', protected: false, ...hashPassword(password), createdAt: now(), mustChange: true };
      db.users.push(user);
      save();
      return send(res, 201, { user: publicUser(user) });
    }
  }

  let m = p.match(/^\/api\/users\/([a-f0-9]{16})(\/password)?$/);
  if (m) {
    if (!isAdmin) fail(403, 'Réservé à l\'administrateur.');
    const user = db.users.find(u => u.id === m[1]) || fail(404, 'Compte introuvable.');
    if (m[2] && method === 'POST') {
      if (user.protected) fail(403, 'Le mot de passe admin se change depuis « Mon compte ».');
      const { password } = await readJson(req);
      const err = passwordError(password);
      if (err) fail(400, err);
      Object.assign(user, hashPassword(password), { mustChange: true });
      dropSessionsOf(user.id);
      save();
      return send(res, 200, { user: publicUser(user) });
    }
    if (!m[2] && method === 'DELETE') {
      if (user.protected) fail(403, 'Le compte admin ne peut pas être supprimé.');
      db.users = db.users.filter(u => u.id !== user.id);
      dropSessionsOf(user.id);
      save();
      return send(res, 200, { ok: true });
    }
  }

  /* ---- tables ---- */

  if (p === '/api/tables') {
    if (method === 'GET') return send(res, 200, { tables: db.tables.map(tableSummary) });
    if (method === 'POST') {
      const body = await readJson(req);
      if (db.tables.length >= 200) fail(400, 'Trop de tables.');
      const t = { id: newId(), name: cleanName(body.name, 'Table ' + (db.tables.length + 1)), createdAt: now(), createdBy: me.id, rev: 0, spins: [] };
      db.tables.push(t);
      save();
      return send(res, 201, tableView(t));
    }
  }

  m = p.match(/^\/api\/tables\/([a-f0-9]{16})(\/spins(\/last)?)?$/);
  if (m) {
    const t = getTable(m[1]);

    if (!m[2]) {
      if (method === 'GET') {
        if (url.searchParams.get('rev') === String(t.rev || 0)) return send(res, 200, { unchanged: true });
        return send(res, 200, tableView(t));
      }
      if (method === 'PATCH') {
        const body = await readJson(req);
        t.name = cleanName(body.name, t.name);
        t.rev = (t.rev || 0) + 1;
        save();
        return send(res, 200, tableView(t));
      }
      if (method === 'DELETE') {
        if (!isAdmin) fail(403, 'Seul l\'administrateur peut supprimer une table.');
        db.tables = db.tables.filter(x => x.id !== t.id);
        save();
        return send(res, 200, { ok: true });
      }
    }

    if (m[2] && !m[3]) {
      if (method === 'POST') {
        const body = await readJson(req);
        const n = P.parseNumber(body.n);
        if (n === null) fail(400, 'Numéro invalide : 0, 00 ou un nombre de 1 à 36.');
        if (t.spins.length >= MAX_SPINS) fail(400, 'Cette table est pleine : crée une nouvelle table.');
        const pred = P.snapshot(t.spins.map(s => s.n));
        t.spins.push({ n, at: now(), by: me.id, pc: pred.pc, pn: pred.pn });
        t.rev = (t.rev || 0) + 1;
        save();
        return send(res, 201, tableView(t));
      }
      if (method === 'DELETE') {
        if (!isAdmin) fail(403, 'Seul l\'administrateur peut vider une table.');
        t.spins = [];
        t.rev = (t.rev || 0) + 1;
        save();
        return send(res, 200, tableView(t));
      }
    }

    if (m[3] && method === 'DELETE') {
      const lastSpin = t.spins[t.spins.length - 1];
      if (!lastSpin) fail(400, 'Aucun tour à annuler.');
      if (!isAdmin && lastSpin.by !== me.id) fail(403, 'Tu ne peux annuler que ton propre dernier tour.');
      t.spins.pop();
      t.rev = (t.rev || 0) + 1;
      save();
      return send(res, 200, tableView(t));
    }
  }

  fail(404, 'Route inconnue.');
}

/* --------------------------------------------------------- fichiers statiques */

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Méthode non autorisée.' });
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: 'Adresse invalide.' }); }
  if (rel === '/') rel = '/index.html';
  const file = path.resolve(PUBLIC_DIR, '.' + rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !TYPES[path.extname(file)]) {
    return send(res, 404, { error: 'Introuvable.' });
  }
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, { error: 'Introuvable.' });
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

/* ------------------------------------------------------------------ serveur */

function handler(req, res) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, { error: 'Adresse invalide.' }); }
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);
  api(req, res, url).catch(err => {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error(err);
    send(res, 500, { error: 'Erreur interne du serveur.' });
  });
}

function resetAdmin() {
  loadDb();
  const admin = findAdmin();
  if (!admin) { ensureAdmin(); return; }
  const password = randomPassword();
  Object.assign(admin, hashPassword(password), { mustChange: true });
  flush();
  console.log(`Nouveau mot de passe provisoire pour « ${admin.username} » : ${password}`);
}

function start(port = PORT, host = HOST) {
  loadDb();
  ensureAdmin();
  const server = http.createServer(handler);
  server.listen(port, host, () => {
    const a = server.address();
    console.log(`Casino prêt sur http://${host === '0.0.0.0' ? 'localhost' : host}:${a.port}`);
  });
  return server;
}

if (require.main === module) {
  if (process.argv.includes('--reset-admin')) {
    resetAdmin();
  } else {
    const server = start();
    const stop = () => { if (saveTimer) flush(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  }
}

module.exports = { start, flush };
