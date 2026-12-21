'use strict';

// Enregistrement des données : db.json (écriture atomique) et dossier media/ pour les images.

const fs = require('fs');
const path = require('path');

let state = null;
let dir = null;
let file = null;
let timer = null;

function load(dataDir) {
  dir = dataDir;
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  file = path.join(dir, 'db.json');
  state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  state.users ||= [];
  state.tables ||= [];
  state.map ||= {};
  state.map.image ||= null;
  state.map.spots ||= [];
  for (const u of state.users) u.avatar ||= null;
  for (const t of state.tables) {
    // Les tables de la première version étaient partagées entre tous les comptes.
    t.owner ||= t.createdBy || null;
    t.visibility ||= 'public';
    // « Sur invitation » est remplacé par « Avec code » : les invités qui avaient accepté restent membres.
    if (t.visibility === 'invite') t.visibility = 'code';
    t.members = (t.members || [])
      .filter(m => !m.status || m.status === 'accepted')
      .map(m => ({ uid: m.uid, joinedAt: m.joinedAt || m.invitedAt || t.createdAt }));
    t.spins ||= [];
    t.rev ||= 0;
    t.spot ||= null;
    t.code ||= null;
    t.lastAddAt ||= 0;
  }
  return state;
}

function flush() {
  if (!state) return;
  clearTimeout(timer);
  timer = null;
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function save() {
  if (!timer) timer = setTimeout(flush, 150);
}

/* images (plan du casino, photos de profil) */

const mediaPath = name => path.join(dir, 'media', name);

function writeMedia(name, buf) {
  const tmp = mediaPath(name + '.tmp');
  fs.writeFileSync(tmp, buf, { mode: 0o600 });
  fs.renameSync(tmp, mediaPath(name));
}

function removeMedia(name) {
  try { fs.unlinkSync(mediaPath(name)); } catch {}
}

const pending = () => timer !== null;
const db = () => state;

module.exports = { load, save, flush, pending, db, mediaPath, writeMedia, removeMedia };
