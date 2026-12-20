'use strict';

// Enregistrement des données dans un fichier JSON (écriture atomique).

const fs = require('fs');
const path = require('path');

let state = null;
let file = null;
let timer = null;

function load(dir) {
  fs.mkdirSync(dir, { recursive: true });
  file = path.join(dir, 'db.json');
  state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  state.users ||= [];
  state.tables ||= [];
  for (const t of state.tables) {
    // Les tables de la première version étaient partagées entre tous les comptes.
    t.owner ||= t.createdBy || null;
    t.visibility ||= 'public';
    t.members ||= [];
    t.spins ||= [];
    t.rev ||= 0;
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

const pending = () => timer !== null;
const db = () => state;

module.exports = { load, save, flush, pending, db };
