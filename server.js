'use strict';

/*
 * Casino — suivi de roulette américaine
 * Serveur Node.js sans dépendance : node server.js
 *
 * Variables d'environnement :
 *   PORT              port d'écoute (3000 par défaut)
 *   HOST              adresse d'écoute (0.0.0.0 par défaut)
 *   DATA_DIR          dossier des données (./data par défaut)
 *   ADMIN_USER        nom du compte admin créé au premier démarrage (admin par défaut)
 *   ADMIN_PASSWORD    son mot de passe (sinon un mot de passe est généré et affiché)
 *   COOKIE_SECURE     mettre 1 si le site est servi en HTTPS
 *   CONFIG_FILE       fichier des réglages (./config.json par défaut)
 *
 * Les autres réglages (délai entre deux numéros, taille de l'historique, limites…) sont dans
 * config.json, modifiable depuis la page « Réglages » du compte admin.
 *
 * node server.js --reset-admin   donne un nouveau mot de passe provisoire au compte admin
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const C = require('./lib/config');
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
const CONFIG_FILE = path.resolve(process.env.CONFIG_FILE || path.join(__dirname, 'config.json'));
const MAX_SPOTS = 200;
const MAX_BODY = 16 * 1024;

// Réglages modifiables (config.json) : toujours relus, pour suivre les changements sans redémarrer.
const cfg = () => C.get();
const cooldownMs = () => Math.round(cfg().tables.spinCooldownSeconds * 1000);
const maxAvatar = () => cfg().uploads.avatarMaxKB * 1024;
const maxPlan = () => Math.round(cfg().uploads.planMaxMB * 1024 * 1024);

const db = () => store.db();
const newId = () => crypto.randomBytes(8).toString('hex');
const now = () => new Date().toISOString();

/* ------------------------------------------------------------------ comptes */

const findUser = id => db().users.find(u => u.id === id) || null;
const findAdmin = () => db().users.find(u => u.protected) || null;
const findByName = name => typeof name === 'string'
  ? db().users.find(u => u.username.toLowerCase() === name.trim().toLowerCase()) || null : null;
const avatarUrl = u => (u && u.avatar ? `/media/avatar/${u.id}?v=${u.avatar.v}` : null);

// Ce que les autres voient d'un compte.
function userCard(id) {
  const u = findUser(id);
  return u ? { id: u.id, username: u.username, avatar: avatarUrl(u), admin: u.role === 'admin' }
    : { id: null, username: 'compte supprimé', avatar: null, admin: false };
}

const publicUser = u => ({
  id: u.id, username: u.username, role: u.role, protected: !!u.protected,
  createdAt: u.createdAt, mustChange: !!u.mustChange, avatar: avatarUrl(u)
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
    admin = { id: newId(), username, role: 'admin', protected: true, ...A.hashPassword(password), createdAt: now(), mustChange: generated, avatar: null };
    db().users.unshift(admin);
    console.log('\n  Compte admin créé : ' + username);
    if (generated) {
      console.log('  Mot de passe provisoire : ' + password);
      console.log('  Il te sera demandé de le changer à la première connexion.\n');
    }
  }
  // Anciennes données : tables sans propriétaire valable confiées à l'admin, codes de partage manquants.
  for (const t of db().tables) {
    if (!findUser(t.owner)) t.owner = admin.id;
    if (!t.code) t.code = newCode();
  }
  store.flush();
}

/* ---------------------------------------------------------------- réponses */

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};

// Les grosses réponses (historique d'une table) sont compressées quand le navigateur l'accepte.
function send(res, status, body) {
  const text = body === undefined ? '' : JSON.stringify(body);
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding', ...SECURITY_HEADERS };
  if (text.length > 2048 && /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] || ''))) {
    const buf = zlib.gzipSync(text, { level: 6 });
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': buf.length });
    return res.end(buf);
  }
  res.writeHead(status, headers);
  res.end(text);
}

function redirect(res, location, status = 302) {
  res.writeHead(status, { Location: location, 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end();
}

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

// Lit le corps de la requête. Au-delà de max, la suite est lue sans être gardée pour pouvoir
// répondre « trop grand » proprement ; au-delà de 4 fois max, la connexion est coupée.
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let over = false;
    req.on('data', c => {
      size += c.length;
      if (over) { if (size > max * 4) req.destroy(); return; }
      if (size > max) { over = true; chunks.length = 0; return; }
      chunks.push(c);
    });
    req.on('end', () => (over ? reject(new HttpError(413, 'Fichier ou requête trop grand.')) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, MAX_BODY);
  if (!buf.length) return {};
  try {
    const v = JSON.parse(buf.toString('utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { fail(400, 'JSON invalide.'); }
}

/* images envoyées : on vérifie le vrai format du fichier, pas seulement ce qu'annonce le navigateur */

const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

function sniffImage(b) {
  if (b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

async function readImage(req, max) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!IMAGE_EXT[type]) fail(415, 'Envoie une image PNG, JPEG ou WebP.');
  const buf = await readBody(req, max);
  if (sniffImage(buf) !== type) fail(400, 'Ce fichier n\'est pas une image valable.');
  return { type, buf };
}

const mediaName = (base, type) => `${base}.${IMAGE_EXT[type]}`;

function currentUser(req) {
  const s = A.sessionOf(req);
  if (!s) return null;
  const user = findUser(s.uid);
  return user ? { user, token: s.token } : null;
}

/* ---------------------------------------------------------- plan et tables */

const spots = () => db().map.spots;
const spotOf = id => (id ? spots().find(s => s.id === id) || null : null);
const ctx = { spotOf, userCard };

const getTable = id => db().tables.find(t => t.id === id) || null;

function cleanName(v, fallback) {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  return s || fallback;
}

// Codes de partage : 8 caractères faciles à dicter (sans I, O, 0, 1).
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (;;) {
    const bytes = crypto.randomBytes(8);
    const code = [...bytes].map(b => CODE_CHARS[b % 32]).join('');
    if (!db().tables.some(t => t.code === code)) return code;
  }
}
const normalizeCode = v => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function changed(t) {
  t.rev = (t.rev || 0) + 1;
  store.save();
  live.tableChanged(t);
}

const tableView = (t, user) => X.view(t, user, ctx, {
  cooldownMs: cooldownMs(),
  historySize: cfg().tables.historySize,
  prediction: cfg().prediction
});

function mapView(me) {
  const bySpot = new Map(spots().map(s => [s.id, []]));
  const loose = [];
  for (const t of X.visibleTables(db().tables, me)) {
    const s = X.summary(t, ctx, me);
    (s.spot ? bySpot.get(s.spot.id) : loose).push(s);
  }
  const img = db().map.image;
  return {
    image: img ? { url: `/media/plan?v=${img.v}` } : null,
    spots: spots().slice().sort((a, b) => a.number - b.number)
      .map(s => ({ id: s.id, number: s.number, x: s.x, y: s.y, tables: bySpot.get(s.id) })),
    loose,
    canEdit: me.role === 'admin'
  };
}

const coord = v => {
  const n = Number(v);
  if (!Number.isFinite(n)) fail(400, 'Position invalide.');
  return Math.round(Math.min(100, Math.max(0, n)) * 100) / 100;
};

function spotNumber(v, except) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 999) fail(400, 'Le numéro doit être un nombre entier de 1 à 999.');
  if (spots().some(s => s.number === n && s !== except)) fail(409, `Le numéro ${n} est déjà utilisé.`);
  return n;
}

const freeNumber = () => { let n = 1; while (spots().some(s => s.number === n)) n++; return n; };

/* ------------------------------------------------------------- rejoindre */

function joinTarget(code, me) {
  const key = 'join:' + me.id;
  if (A.blocked(key, cfg().security.joinAttempts)) fail(429, `Trop de codes faux. Réessaie dans ${cfg().security.blockMinutes} minutes.`);
  const c = normalizeCode(code);
  const t = c.length === 8 ? db().tables.find(x => x.code === c && x.visibility === 'code') : null;
  if (!t) { A.noteFailure(key); fail(404, 'Code inconnu, ou cette table n\'est plus partagée par code.'); }
  return t;
}

/* -------------------------------------------------------------------- API */

async function api(req, res, url) {
  const method = req.method;
  const p = url.pathname;

  // Protection contre les requêtes envoyées depuis d'autres sites : un autre site ne peut
  // envoyer ni du JSON ni une image sans l'accord du serveur (pré-vérification CORS).
  if (method !== 'GET') {
    const origin = req.headers.origin;
    if (origin) {
      let host = null;
      try { host = new URL(origin).host; } catch {}
      if (host !== req.headers.host) fail(403, 'Origine refusée.');
    }
    const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (ct !== 'application/json' && !IMAGE_EXT[ct]) fail(415, 'Content-Type application/json attendu.');
  }

  if (p === '/api/login' && method === 'POST') {
    const ip = req.socket.remoteAddress || '?';
    if (A.blocked(ip)) fail(429, `Trop d'essais. Réessaie dans ${cfg().security.blockMinutes} minutes.`);
    const { username, password } = await readJson(req);
    const user = findByName(username);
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

  if (p === '/api/me' && method === 'GET') return send(res, 200, { user: publicUser(me), site: cfg().site });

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

  /* ---- mon compte : pseudo et photo ---- */

  if (p === '/api/me' && method === 'PATCH') {
    const { username } = await readJson(req);
    if (typeof username !== 'string' || !A.USERNAME_RE.test(username.trim())) {
      fail(400, 'Pseudo invalide : 3 à 32 caractères (lettres, chiffres, _ . -).');
    }
    const name = username.trim();
    const other = findByName(name);
    if (other && other.id !== me.id) fail(409, 'Ce pseudo est déjà pris.');
    me.username = name;
    store.save();
    live.refreshPresence();
    live.mapChanged();
    return send(res, 200, { user: publicUser(me) });
  }

  if (p === '/api/me/avatar') {
    if (method === 'PUT') {
      const { type, buf } = await readImage(req, maxAvatar());
      if (me.avatar) store.removeMedia(mediaName('avatar-' + me.id, me.avatar.type));
      store.writeMedia(mediaName('avatar-' + me.id, type), buf);
      me.avatar = { type, v: Date.now() };
    } else if (method === 'DELETE') {
      if (me.avatar) store.removeMedia(mediaName('avatar-' + me.id, me.avatar.type));
      me.avatar = null;
    } else fail(405, 'Méthode non autorisée.');
    store.save();
    live.refreshPresence();
    return send(res, 200, { user: publicUser(me) });
  }

  // Flux temps réel de l'onglet : présence en ligne, table affichée, plan du casino.
  if (p === '/api/stream' && method === 'GET') {
    const id = url.searchParams.get('table');
    const t = id ? getTable(id) : null;
    return live.connect(req, res, me.id, t && X.canView(t, me) ? t : null, SECURITY_HEADERS);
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
      if (findByName(name)) fail(409, 'Ce nom d\'utilisateur existe déjà.');
      const err = A.passwordError(password);
      if (err) fail(400, err);
      const user = { id: newId(), username: name, role: 'user', protected: false, ...A.hashPassword(password), createdAt: now(), mustChange: true, avatar: null };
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
      if (user.avatar) store.removeMedia(mediaName('avatar-' + user.id, user.avatar.type));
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

  /* ---- réglages du site (admin) ---- */

  if (p === '/api/config') {
    if (!isAdmin) fail(403, 'Réservé à l\'administrateur.');
    if (method === 'GET') return send(res, 200, { values: cfg(), defaults: C.defaults(), schema: C.schema(), file: path.basename(CONFIG_FILE) });
    if (method === 'PUT') {
      const body = await readJson(req);
      const r = C.update(body.values);
      if (r.errors) fail(400, Object.values(r.errors)[0], { fields: r.errors });
      return send(res, 200, { values: cfg() });
    }
    fail(405, 'Méthode non autorisée.');
  }

  /* ---- plan du casino ---- */

  if (p === '/api/map' && method === 'GET') return send(res, 200, mapView(me));

  if (p.startsWith('/api/map/') && !isAdmin) fail(403, 'Seul l\'administrateur peut modifier le plan.');

  if (p === '/api/map/image') {
    const old = db().map.image;
    if (method === 'PUT') {
      const { type, buf } = await readImage(req, maxPlan());
      if (old) store.removeMedia(mediaName('plan', old.type));
      store.writeMedia(mediaName('plan', type), buf);
      db().map.image = { type, v: Date.now() };
    } else if (method === 'DELETE') {
      if (old) store.removeMedia(mediaName('plan', old.type));
      db().map.image = null;
    } else fail(405, 'Méthode non autorisée.');
    store.save();
    live.mapChanged();
    return send(res, 200, mapView(me));
  }

  if (p === '/api/map/spots' && method === 'POST') {
    if (spots().length >= MAX_SPOTS) fail(400, 'Trop d\'emplacements sur le plan.');
    const body = await readJson(req);
    const spot = {
      id: newId(),
      number: body.number === undefined ? freeNumber() : spotNumber(body.number),
      x: coord(body.x), y: coord(body.y)
    };
    spots().push(spot);
    store.save();
    live.mapChanged();
    return send(res, 201, { spot, map: mapView(me) });
  }

  m = p.match(/^\/api\/map\/spots\/([a-f0-9]{16})$/);
  if (m) {
    const spot = spotOf(m[1]) || fail(404, 'Emplacement introuvable.');
    if (method === 'PATCH') {
      const body = await readJson(req);
      const next = {
        number: body.number === undefined ? spot.number : spotNumber(body.number, spot),
        x: body.x === undefined ? spot.x : coord(body.x),
        y: body.y === undefined ? spot.y : coord(body.y)
      };
      const renumbered = next.number !== spot.number;
      Object.assign(spot, next);
      store.save();
      if (renumbered) for (const t of db().tables) if (t.spot === spot.id) changed(t);
      live.mapChanged();
      return send(res, 200, { spot, map: mapView(me) });
    }
    if (method === 'DELETE') {
      db().map.spots = spots().filter(s => s !== spot);
      for (const t of db().tables) if (t.spot === spot.id) { t.spot = null; changed(t); }
      store.save();
      live.mapChanged();
      return send(res, 200, { map: mapView(me) });
    }
  }

  /* ---- tables ---- */

  if (p === '/api/tables') {
    if (method === 'GET') {
      return send(res, 200, { tables: X.visibleTables(db().tables, me).map(t => X.summary(t, ctx, me)) });
    }
    if (method === 'POST') {
      const body = await readJson(req);
      const spot = spotOf(typeof body.spot === 'string' ? body.spot : null);
      if (!spot) fail(400, 'Choisis l\'emplacement de la table sur le plan du casino.');
      if (db().tables.filter(t => t.owner === me.id).length >= cfg().tables.maxTablesPerUser) fail(400, 'Tu as atteint le nombre maximum de tables.');
      const visibility = X.VISIBILITIES.includes(body.visibility) ? body.visibility : 'private';
      const t = {
        id: newId(), name: cleanName(body.name, `Table n°${spot.number}`), owner: me.id, spot: spot.id,
        visibility, code: newCode(), createdAt: now(), rev: 0, members: [], spins: [], lastAddAt: 0
      };
      db().tables.push(t);
      store.save();
      live.mapChanged();
      return send(res, 201, tableView(t, me));
    }
  }

  m = p.match(/^\/api\/join(?:\/([A-Za-z0-9-]{1,20}))?$/);
  if (m) {
    if (method === 'GET' && m[1]) {
      const t = joinTarget(m[1], me);
      const s = X.summary(t, ctx, me);
      return send(res, 200, { table: s, already: X.canView(t, me) });
    }
    if (method === 'POST' && !m[1]) {
      const { code } = await readJson(req);
      const t = joinTarget(code, me);
      if (!X.canView(t, me)) {
        if (t.members.length >= cfg().tables.maxMembers) fail(400, 'Cette table a atteint le nombre maximum de membres.');
        t.members.push({ uid: me.id, joinedAt: now() });
        changed(t);
      }
      return send(res, 200, { id: t.id, name: t.name });
    }
  }

  m = p.match(/^\/api\/tables\/([a-f0-9]{16})(?:\/(spins|spins\/last|code|members\/([a-f0-9]{16})))?$/);
  if (m) {
    const t = getTable(m[1]);
    if (!t || !X.canView(t, me)) fail(404, 'Table introuvable.');
    const manage = X.canManage(t, me);
    const sub = m[2] || '';
    const needManage = () => { if (!manage) fail(403, 'Seul le propriétaire de la table peut faire ça.'); };
    const needOwner = () => { if (t.owner !== me.id) fail(403, 'Seul le propriétaire de la table peut faire ça.'); };

    if (sub === '') {
      if (method === 'GET') {
        if (url.searchParams.get('rev') === String(t.rev)) return send(res, 200, { unchanged: true });
        return send(res, 200, tableView(t, me));
      }
      if (method === 'PATCH') {
        needManage();
        const body = await readJson(req);
        if (body.name !== undefined) t.name = cleanName(body.name, t.name);
        if (body.spot !== undefined) {
          const spot = spotOf(typeof body.spot === 'string' ? body.spot : null);
          if (!spot) fail(400, 'Emplacement introuvable.');
          t.spot = spot.id;
        }
        if (body.visibility !== undefined) {
          if (!X.VISIBILITIES.includes(body.visibility)) fail(400, 'Type de partage inconnu.');
          needOwner();
          t.visibility = body.visibility;
        }
        changed(t);
        return send(res, 200, tableView(t, me));
      }
      if (method === 'DELETE') {
        needManage();
        db().tables = db().tables.filter(x => x !== t);
        X.forget(t.id);
        store.save();
        live.tableDeleted(t.id);
        return send(res, 200, { ok: true });
      }
    }

    if (sub === 'spins') {
      if (method === 'POST') {
        const body = await readJson(req);
        const n = P.parseNumber(body.n);
        if (n === null) fail(400, 'Numéro invalide : 0, 00 ou un nombre de 1 à 36.');
        // Délai commun à toute la table (5 secondes par défaut), quelle que soit la personne.
        const wait = (t.lastAddAt || 0) + cooldownMs() - Date.now();
        if (wait > 0) fail(429, `Un numéro vient d'être noté. Attends ${Math.ceil(wait / 1000)} s.`, { retryIn: wait });
        if (t.spins.length >= cfg().tables.maxSpins) fail(400, 'Cette table est pleine : crée une nouvelle table.');
        // La prédiction affichée juste avant ce tour est enregistrée avec lui (historique, justesse).
        const pred = P.snapshotOf(X.analysisOf(t, cfg().prediction));
        t.spins.push({ n, at: now(), by: me.id, ...pred });
        t.lastAddAt = Date.now();
        changed(t);
        return send(res, 201, tableView(t, me));
      }
      if (method === 'DELETE') {
        needManage();
        t.spins = [];
        t.lastAddAt = 0;
        changed(t);
        return send(res, 200, tableView(t, me));
      }
    }

    if (sub === 'spins/last' && method === 'DELETE') {
      const last = t.spins[t.spins.length - 1];
      if (!last) fail(400, 'Aucun tour à annuler.');
      if (!manage && last.by !== me.id) fail(403, 'Tu ne peux annuler que ton propre dernier tour.');
      t.spins.pop();
      // Après une erreur de clic, on peut noter le bon numéro tout de suite.
      t.lastAddAt = 0;
      changed(t);
      return send(res, 200, tableView(t, me));
    }

    if (sub === 'code' && method === 'POST') {
      needOwner();
      t.code = newCode();
      changed(t);
      return send(res, 200, tableView(t, me));
    }

    if (sub.startsWith('members/') && method === 'DELETE') {
      const uid = m[3];
      if (uid !== me.id) needManage();
      if (!X.isMember(t, uid)) fail(404, 'Ce compte n\'est pas membre de la table.');
      t.members = t.members.filter(x => x.uid !== uid);
      changed(t);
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

const escapeHtml = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Nom du site : le dernier mot est écrit en doré.
function brandHtml(name) {
  const words = name.split(' ');
  const lastWord = words.pop();
  return (words.length ? escapeHtml(words.join(' ')) + ' ' : '') + `<b>${escapeHtml(lastWord)}</b>`;
}

const sendPage = (req, res, name, status = 200) => {
  fs.readFile(path.join(VIEWS_DIR, name + '.html'), 'utf8', (err, data) => {
    if (err) { res.writeHead(500); return res.end('Erreur'); }
    const site = cfg().site;
    const html = data
      .replace(/\{\{BRAND\}\}/g, brandHtml(site.name))
      .replace(/\{\{SITE\}\}/g, escapeHtml(site.name))
      .replace(/\{\{CASINO\}\}/g, escapeHtml(site.casino));
    res.writeHead(status, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
    res.end(req.method === 'HEAD' ? undefined : html);
  });
};

// Images envoyées par les comptes : réservées aux personnes connectées.
function sendMedia(req, res, url, me, p) {
  let name = null, info = null;
  if (p === '/media/plan') { info = db().map.image; name = info && mediaName('plan', info.type); }
  const am = p.match(/^\/media\/avatar\/([a-f0-9]{16})$/);
  if (am) { const u = findUser(am[1]); info = u?.avatar; name = info && mediaName('avatar-' + u.id, info.type); }
  if (!me || !info) return sendPage(req, res, '404', 404);
  fs.readFile(store.mediaPath(name), (err, data) => {
    if (err) return sendPage(req, res, '404', 404);
    const fresh = url.searchParams.get('v') === String(info.v);
    res.writeHead(200, {
      'Content-Type': info.type,
      'Content-Disposition': 'inline',
      'Cache-Control': fresh ? 'private, max-age=31536000, immutable' : 'no-cache',
      ...SECURITY_HEADERS
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

// Adresse de retour après connexion : seulement un chemin de ce site.
function safeNext(v) {
  return typeof v === 'string' && /^\/(?!\/)[A-Za-z0-9/_-]*$/.test(v) && v !== '/connexion' ? v : '/casino';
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

  if (p.startsWith('/media/')) return sendMedia(req, res, url, me, p);

  if (p === '/connexion') {
    if (me) return redirect(res, me.mustChange ? '/compte' : safeNext(url.searchParams.get('suite')));
    return sendPage(req, res, 'login');
  }

  const routes = [
    [/^\/$/, null],
    [/^\/casino$/, 'casino'],
    [/^\/tables$/, 'tables'],
    [/^\/tables\/([a-f0-9]{16})$/, 'table'],
    [/^\/tables\/([a-f0-9]{16})\/(statistiques|parametres)$/, 'old-tab'],
    [/^\/rejoindre(\/[A-Za-z0-9-]{1,20})?$/, 'join'],
    [/^\/utilisateurs$/, 'users'],
    [/^\/reglages$/, 'settings'],
    [/^\/compte$/, 'account']
  ];
  const route = routes.find(([re]) => re.test(p));
  if (!route) return sendPage(req, res, '404', 404);

  if (!me) return redirect(res, '/connexion' + (p === '/' ? '' : '?suite=' + encodeURIComponent(p)));
  if (me.mustChange && p !== '/compte') return redirect(res, '/compte');
  if (p === '/') return redirect(res, '/casino');
  if ((route[1] === 'users' || route[1] === 'settings') && me.role !== 'admin') return redirect(res, '/casino');

  const tm = p.match(/^\/tables\/([a-f0-9]{16})/);
  if (tm) {
    const t = getTable(tm[1]);
    if (!t || !X.canView(t, me)) return sendPage(req, res, '404', 404);
    // Les onglets d'une table sont dans la même page.
    if (route[1] === 'old-tab') return redirect(res, '/tables/' + t.id, 301);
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
    if (err instanceof HttpError) return send(res, err.status, { error: err.message, ...err.extra });
    console.error(err);
    send(res, 500, { error: 'Erreur interne du serveur.' });
  });
}

function resetAdmin() {
  C.load(CONFIG_FILE);
  C.stop();
  store.load(DATA_DIR);
  const admin = findAdmin();
  if (!admin) { ensureAdmin(); return; }
  const password = A.randomPassword();
  Object.assign(admin, A.hashPassword(password), { mustChange: true });
  store.flush();
  console.log(`Nouveau mot de passe provisoire pour « ${admin.username} » : ${password}`);
}

let configWatched = false;

function start(port = PORT, host = HOST) {
  C.load(CONFIG_FILE);
  if (!configWatched) {
    configWatched = true;
    C.onChange(values => live.configChanged({ site: values.site, cooldownMs: cooldownMs() }));
  }
  store.load(DATA_DIR);
  ensureAdmin();
  live.init({ userOf: findUser, tableOf: getTable, canView: X.canView, avatarOf: avatarUrl });
  const server = http.createServer(handler);
  server.listen(port, host, () => {
    const a = server.address();
    console.log(`Casino prêt sur http://${host === '0.0.0.0' ? 'localhost' : host}:${a.port}`);
  });
  server.on('close', () => { live.closeAll(); C.stop(); });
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
