'use strict';

// Réglages du site : config.json à la racine (ou le fichier donné par CONFIG_FILE).
// Le fichier se modifie depuis la page « Réglages » (admin) ou à la main : le serveur le
// relit tout seul quand il change.

const fs = require('fs');

/*
 * Chaque réglage : clé "section.nom", type, bornes et texte affiché dans le menu admin.
 * Les valeurs absentes ou hors bornes reprennent la valeur par défaut.
 */
const SCHEMA = [
  {
    key: 'site', title: 'Site', fields: [
      { key: 'name', type: 'text', max: 40, def: 'Casino Roulette', label: 'Nom du site', help: 'Affiché en haut de chaque page. Le dernier mot est écrit en doré.' },
      { key: 'casino', type: 'text', max: 40, def: 'Los Santos', label: 'Nom du casino', help: 'Affiché au-dessus du plan.' }
    ]
  },
  {
    key: 'tables', title: 'Tables', fields: [
      { key: 'spinCooldownSeconds', type: 'number', min: 0, max: 60, step: 0.1, def: 5, unit: 's', label: 'Délai entre deux numéros', help: 'Délai commun à toute la table après chaque numéro noté, pour éviter les doubles clics et le spam. 0 = aucun délai.' },
      { key: 'historySize', type: 'int', min: 50, max: 5000, def: 1000, unit: 'tours', label: 'Taille de l\'historique affiché', help: 'Nombre de derniers tours montrés dans l\'historique d\'une table. Les calculs utilisent toujours tous les tours.' },
      { key: 'maxSpins', type: 'int', min: 1000, max: 200000, def: 50000, unit: 'tours', label: 'Tours maximum par table', help: 'Au-delà, il faut créer une nouvelle table.' },
      { key: 'maxTablesPerUser', type: 'int', min: 1, max: 1000, def: 50, unit: 'tables', label: 'Tables maximum par compte' },
      { key: 'maxMembers', type: 'int', min: 1, max: 1000, def: 100, unit: 'membres', label: 'Membres maximum par table' }
    ]
  },
  {
    key: 'prediction', title: 'Prédiction', fields: [
      { key: 'memory', type: 'int', min: 20, max: 5000, def: 300, unit: 'tours', label: 'Mémoire des stratégies', help: 'Combien de tours récents comptent le plus pour juger chaque stratégie. Plus court : réagit vite à un changement de table. Plus long : moins de fausses alertes.' },
      { key: 'recentWindow', type: 'int', min: 10, max: 1000, def: 50, unit: 'tours', label: 'Fenêtre « tendance récente »', help: 'Nombre de derniers tours regardés par la stratégie « tendance récente ».' }
    ]
  },
  {
    key: 'security', title: 'Sécurité', fields: [
      { key: 'sessionDays', type: 'int', min: 1, max: 90, def: 7, unit: 'jours', label: 'Durée de connexion', help: 'Sans visite pendant ce temps, il faut se reconnecter.' },
      { key: 'loginAttempts', type: 'int', min: 3, max: 50, def: 8, unit: 'essais', label: 'Essais de connexion', help: 'Mauvais mots de passe permis avant le blocage temporaire.' },
      { key: 'joinAttempts', type: 'int', min: 3, max: 50, def: 8, unit: 'essais', label: 'Essais de code de partage', help: 'Codes faux permis avant le blocage temporaire.' },
      { key: 'blockMinutes', type: 'int', min: 1, max: 1440, def: 15, unit: 'min', label: 'Durée du blocage' }
    ]
  },
  {
    key: 'uploads', title: 'Images', fields: [
      { key: 'planMaxMB', type: 'number', min: 1, max: 20, step: 0.5, def: 8, unit: 'Mo', label: 'Taille maximum du plan' },
      { key: 'avatarMaxKB', type: 'int', min: 64, max: 4096, def: 512, unit: 'Ko', label: 'Taille maximum d\'une photo de profil' }
    ]
  }
];

const FIELDS = new Map();
for (const s of SCHEMA) for (const f of s.fields) FIELDS.set(`${s.key}.${f.key}`, { ...f, section: s.key });

let file = null;
let values = null;
let version = 0;
let lastWrite = '';
const listeners = [];

// Valeur propre ou message d'erreur.
function clean(f, v) {
  if (f.type === 'text') {
    if (typeof v !== 'string') return { error: 'texte attendu' };
    const s = v.replace(/\s+/g, ' ').trim();
    if (!s) return { error: 'ne peut pas être vide' };
    if (s.length > f.max) return { error: `${f.max} caractères maximum` };
    return { value: s };
  }
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v.replace(',', '.')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return { error: 'nombre attendu' };
  if (f.type === 'int' && !Number.isInteger(n)) return { error: 'nombre entier attendu' };
  if (n < f.min || n > f.max) return { error: `entre ${f.min} et ${f.max}` };
  return { value: Math.round(n * 1000) / 1000 };
}

function defaults() {
  const out = {};
  for (const s of SCHEMA) {
    out[s.key] = {};
    for (const f of s.fields) out[s.key][f.key] = f.def;
  }
  return out;
}

// Lit un objet venu du fichier : ce qui est faux ou absent reprend la valeur par défaut.
function fromRaw(raw) {
  const out = defaults();
  const bad = [];
  for (const [path, f] of FIELDS) {
    const v = raw?.[f.section]?.[f.key];
    if (v === undefined) continue;
    const r = clean(f, v);
    if (r.error) bad.push(`${path} (${r.error})`);
    else out[f.section][f.key] = r.value;
  }
  return { out, bad };
}

const serialize = v => JSON.stringify(v, null, 2) + '\n';

function write(v) {
  const text = serialize(v);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
  lastWrite = text;
}

function readFile() {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return null;
  }
  return text;
}

function apply(next) {
  values = next;
  version++;
  for (const fn of listeners) fn(values);
}

function load(path) {
  file = path;
  const text = readFile();
  if (text === null) {
    apply(defaults());
    write(values);
    return values;
  }
  let raw;
  try { raw = JSON.parse(text); } catch (e) {
    throw new Error(`${file} n'est pas un JSON valable : ${e.message}`);
  }
  const { out, bad } = fromRaw(raw);
  if (bad.length) console.warn(`  config.json : valeurs ignorées (valeur par défaut utilisée) : ${bad.join(', ')}`);
  lastWrite = text;
  apply(out);
  // Une modification à la main est prise en compte sans redémarrer.
  fs.unwatchFile(file);
  fs.watchFile(file, { interval: 2000 }, () => reload()).unref?.();
  return values;
}

function reload() {
  const text = readFile();
  if (text === null || text === lastWrite) return;
  try {
    const { out, bad } = fromRaw(JSON.parse(text));
    if (bad.length) console.warn(`  config.json : valeurs ignorées : ${bad.join(', ')}`);
    lastWrite = text;
    apply(out);
    console.log('  config.json relu.');
  } catch (e) {
    console.warn(`  config.json illisible, anciens réglages gardés : ${e.message}`);
  }
}

// Changement depuis le menu admin. Renvoie { values } ou { errors: { "section.cle": message } }.
function update(patch) {
  const next = JSON.parse(JSON.stringify(values));
  const errors = {};
  if (!patch || typeof patch !== 'object') return { errors: { _: 'Réglages invalides.' } };
  for (const [section, obj] of Object.entries(patch)) {
    if (!obj || typeof obj !== 'object') continue;
    for (const [key, v] of Object.entries(obj)) {
      const path = `${section}.${key}`;
      const f = FIELDS.get(path);
      if (!f) { errors[path] = 'réglage inconnu'; continue; }
      const r = clean(f, v);
      if (r.error) errors[path] = `${f.label} : ${r.error}.`;
      else next[section][key] = r.value;
    }
  }
  if (Object.keys(errors).length) return { errors };
  write(next);
  apply(next);
  return { values };
}

const get = () => values;
const ver = () => version;
const onChange = fn => listeners.push(fn);
const stop = () => { if (file) fs.unwatchFile(file); };

// Schéma pour le menu admin (sans les fonctions internes).
const schema = () => SCHEMA.map(s => ({
  key: s.key, title: s.title,
  fields: s.fields.map(f => ({ ...f }))
}));

module.exports = { load, get, update, schema, defaults, onChange, version: ver, stop, reload };
