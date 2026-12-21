'use strict';

// Mots de passe, sessions et limite d'essais de connexion.

const crypto = require('crypto');
const C = require('./config');

const COOKIE = 'casino_sid';
// Durée de connexion et limite d'essais : config.json, section « security ».
const sessionMs = () => C.get().security.sessionDays * 24 * 3600 * 1000;
const blockMs = () => C.get().security.blockMinutes * 60000;
const SECURE = process.env.COOKIE_SECURE === '1';
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,32}$/;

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

// Un nom inconnu prend autant de temps qu'un mauvais mot de passe.
const DUMMY = hashPassword(crypto.randomBytes(16).toString('hex'));

const passwordError = p =>
  typeof p !== 'string' || p.length < 8 ? 'Le mot de passe doit faire au moins 8 caractères.'
    : p.length > 200 ? 'Mot de passe trop long.' : null;

const randomPassword = () => crypto.randomBytes(12).toString('base64url');

/* sessions */

const sessions = new Map(); // jeton -> { uid, exp }

function setCookie(res, value, maxAge) {
  res.setHeader('Set-Cookie',
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${SECURE ? '; Secure' : ''}`);
}

function createSession(res, uid) {
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, { uid, exp: Date.now() + sessionMs() });
  setCookie(res, token, Math.round(sessionMs() / 1000));
  return token;
}

function readToken(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return null;
}

// Renvoie { uid, token } ou null.
function sessionOf(req) {
  const token = readToken(req);
  if (!token) return null;
  const s = sessions.get(token);
  if (!s || s.exp < Date.now()) { sessions.delete(token); return null; }
  s.exp = Date.now() + sessionMs();
  return { uid: s.uid, token };
}

function endSession(res, token) {
  sessions.delete(token);
  setCookie(res, '', 0);
}

function dropSessionsOf(uid, except) {
  for (const [t, s] of sessions) if (s.uid === uid && t !== except) sessions.delete(t);
}

/* limite d'essais : par défaut 8 échecs en 15 minutes (par adresse ou par compte) */

const failures = new Map();

function blocked(key, limit = C.get().security.loginAttempts) {
  const f = failures.get(key);
  return !!f && f.count >= limit && f.until > Date.now();
}

function noteFailure(key) {
  const f = failures.get(key);
  if (!f || f.until < Date.now()) failures.set(key, { count: 1, until: Date.now() + blockMs() });
  else f.count++;
}

const clearFailures = ip => failures.delete(ip);

setInterval(() => {
  const t = Date.now();
  for (const [k, s] of sessions) if (s.exp < t) sessions.delete(k);
  for (const [k, f] of failures) if (f.until < t) failures.delete(k);
}, 600000).unref();

module.exports = {
  USERNAME_RE, hashPassword, checkPassword, DUMMY, passwordError, randomPassword,
  createSession, sessionOf, endSession, dropSessionsOf, blocked, noteFailure, clearFailures
};
