// Outils partagés par toutes les pages du site.

export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const NB = 38;
export const ZZ = 37; // le 00 est stocké comme 37
export const lab = n => (n === ZZ ? '00' : String(n));
export const col = n => (n === 0 || n === ZZ ? 'v' : RED.has(n) ? 'r' : 'n');
export const NAME = { r: 'Rouge', n: 'Noir', v: 'Vert' };
export const nf = (x, d) => x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const pc = (x, d = 1) => nf(x * 100, d) + '\u202f%';
export const plural = (k, w) => `${k} ${w}${k > 1 ? 's' : ''}`;
export const time = iso => new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
export const clock = iso => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const day = iso => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
export const $ = id => document.getElementById(id);
export const formatCode = c => (c ? c.slice(0, 4) + '-' + c.slice(4) : '');

export function ago(iso) {
  if (!iso) return 'jamais';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'à l\'instant';
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return 'le ' + new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
}

export const VIS = {
  private: { label: 'Privée', desc: 'Toi seul la vois. Rien n\'est partagé.' },
  code: { label: 'Avec code', desc: 'Les personnes à qui tu donnes le code de partage la rejoignent et notent les tours avec toi, en direct.' },
  public: { label: 'Publique', desc: 'Tout le monde la voit sur le plan et dans la liste des tables, et peut y noter des tours.' }
};

// Crée un élément sans jamais interpréter de HTML (les noms viennent des utilisateurs).
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style') for (const [sk, sv] of Object.entries(v)) el.style.setProperty(sk, sv);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false && kid !== '') el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

/* ------------------------------------------------------------ icônes */

const ICONS = {
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  users: 'M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M22 20v-1a4 4 0 0 0-3-3.87M16 4.13a3.5 3.5 0 0 1 0 6.75',
  user: 'M20 21v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  join: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
  plus: 'M12 5v14M5 12h14',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  link: 'M10 14a4.5 4.5 0 0 0 6.36 0l3-3a4.5 4.5 0 0 0-6.36-6.36l-1.2 1.2M14 10a4.5 4.5 0 0 0-6.36 0l-3 3a4.5 4.5 0 0 0 6.36 6.36l1.2-1.2',
  refresh: 'M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6',
  trash: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01',
  check: 'M5 12l5 5L20 7',
  back: 'M19 12H5M12 19l-7-7 7-7',
  pin: 'M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  close: 'M6 6l12 12M18 6L6 18'
};

export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICONS[name] || '');
  svg.append(p);
  return svg;
}

/* ------------------------------------------------------------ petits éléments */

function hue(name) {
  let x = 0;
  for (const ch of name) x = (x * 31 + ch.codePointAt(0)) % 360;
  return x;
}

// Photo de profil, ou initiales sur une couleur tirée du pseudo.
export function avatar(u, size = 36) {
  const style = { '--s': size + 'px' };
  if (u?.avatar) return h('img', { class: 'av', src: u.avatar, alt: '', width: size, height: size, loading: 'lazy', style });
  const name = u?.username || '?';
  return h('span', { class: 'av', 'aria-hidden': 'true', style: { ...style, '--hue': String(hue(name)) }, text: name.slice(0, 2).toUpperCase() });
}

export const chip = (n, extra = '') => h('span', { class: `chip ${col(n)} ${extra}`.trim(), text: lab(n) });
export const visBadge = v => h('span', { class: 'vis ' + v, text: VIS[v]?.label || v });
export const spotBadge = (spot, small = false) =>
  h('span', { class: 'spot-badge' + (small ? ' sm' : ''), title: spot ? `Emplacement n°${spot.number}` : 'Sans emplacement', text: spot ? 'n°' + spot.number : '—' });

let toastTimer;
export function toast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

export function goLogin() {
  location.href = '/connexion?suite=' + encodeURIComponent(location.pathname);
}

async function handle(r, path) {
  let data = {};
  try { data = await r.json(); } catch {}
  if (r.status === 401 && path !== '/api/login') { goLogin(); throw new Error(data.error || 'Session expirée.'); }
  if (!r.ok) throw Object.assign(new Error(data.error || 'Erreur ' + r.status), { status: r.status, data });
  return data;
}

export async function api(path, method = 'GET', body) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (method !== 'GET') {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body || {});
  }
  return handle(await fetch(path, opt), path);
}

// Réduit une image dans le navigateur avant l'envoi (photo carrée ou plan du casino).
export async function prepareImage(file, { max, square = false, quality = 0.86 }) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Choisis une image (PNG, JPEG ou WebP).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ko(new Error('Cette image ne peut pas être lue.'));
      i.src = url;
    });
    let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
    if (square) { const s = Math.min(sw, sh); sx = (sw - s) / 2; sy = (sh - s) / 2; sw = sh = s; }
    const scale = Math.min(1, max / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * scale));
    c.height = Math.max(1, Math.round(sh * scale));
    c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    let blob = await new Promise(r => c.toBlob(r, 'image/webp', quality));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
    if (!blob) throw new Error('Impossible de préparer cette image.');
    return blob;
  } finally { URL.revokeObjectURL(url); }
}

export async function putImage(path, blob) {
  const r = await fetch(path, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob, credentials: 'same-origin' });
  return handle(r, path);
}

// Ouvre le sélecteur de fichier puis appelle onFile avec l'image choisie.
export function pickFile(onFile) {
  const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
  input.addEventListener('change', () => { const f = input.files[0]; input.remove(); if (f) onFile(f); });
  document.body.append(input);
  input.click();
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const ta = h('textarea', { class: 'sr-only' });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  ta.remove();
  return ok;
}

// Bouton qui demande un deuxième clic pour confirmer.
export function confirmButton(btn, confirmLabel, action) {
  const label = [...btn.childNodes];
  let armed = null;
  const reset = () => { armed = null; btn.replaceChildren(...label); };
  btn.addEventListener('click', async () => {
    if (!armed) {
      btn.textContent = confirmLabel;
      armed = setTimeout(reset, 4000);
      return;
    }
    clearTimeout(armed);
    reset();
    try { await action(); } catch (err) { toast(err.message); }
  });
}

/* ------------------------------------------------------------ dialogues */

export function dialog(...content) {
  const d = h('dialog', { class: 'dlg' }, ...content);
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  document.body.append(d);
  return d;
}

// Fenêtre « Rejoindre une table » : on tape le code de partage reçu.
let joinDialog = null;
export function openJoin(prefill = '') {
  if (!joinDialog) {
    const input = h('input', { id: 'join-code', class: 'code-input', placeholder: 'ABCD-EFGH', maxlength: 9, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-describedby': 'join-err' });
    input.addEventListener('input', () => {
      const raw = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      input.value = raw.length > 4 ? raw.slice(0, 4) + '-' + raw.slice(4) : raw;
    });
    const err = h('p', { class: 'err', id: 'join-err', role: 'alert' });
    const form = h('form', {},
      h('h2', {}, icon('join'), 'Rejoindre une table'),
      h('p', { class: 'mute', text: 'Demande le code de partage à la personne qui a créé la table, puis tape-le ici.' }),
      h('label', { for: 'join-code', text: 'Code de partage' }),
      input, err,
      h('div', { class: 'dlg-actions' },
        h('button', { type: 'button', class: 'quiet', onclick: () => joinDialog.close(), text: 'Annuler' }),
        h('button', { type: 'submit', class: 'gold' }, icon('check'), 'Rejoindre')));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      err.textContent = '';
      try {
        const d = await api('/api/join', 'POST', { code: input.value });
        location.href = '/tables/' + d.id;
      } catch (ex) { err.textContent = ex.message; }
    });
    joinDialog = dialog(form);
  }
  const input = joinDialog.querySelector('input');
  input.value = prefill;
  joinDialog.querySelector('.err').textContent = '';
  joinDialog.showModal();
  input.focus();
}

/* ------------------------------------------------------------ en-tête */

let site = { name: 'Casino Roulette', casino: 'Los Santos' };

// Nom du site (réglable par l'admin) : le dernier mot en doré.
function brand() {
  const words = site.name.split(' ');
  const last = words.pop();
  return h('span', {}, words.length ? words.join(' ') + ' ' : '', h('b', { text: last }));
}

function renderHeader(me, active) {
  const admin = me.role === 'admin';
  const links = [
    ['casino', '/casino', 'map', 'Plan du casino'],
    ['tables', '/tables', 'list', 'Tables'],
    admin ? ['users', '/utilisateurs', 'users', 'Utilisateurs'] : null,
    admin ? ['settings', '/reglages', 'gear', 'Réglages'] : null,
    ['account', '/compte', 'user', 'Mon compte']
  ].filter(Boolean);
  const logout = h('button', { type: 'button', class: 'quiet icon-btn', title: 'Déconnexion', 'aria-label': 'Déconnexion' }, icon('logout'));
  logout.addEventListener('click', async () => {
    try { await api('/api/logout', 'POST'); } catch {}
    location.href = '/connexion';
  });
  const join = h('button', { type: 'button', class: 'ghost', onclick: () => openJoin(), title: 'Rejoindre une table avec un code' },
    icon('join'), h('span', { class: 'join-label', text: 'Rejoindre' }));
  $('site-header').replaceChildren(h('div', { class: 'hdr-in' },
    h('a', { class: 'brand', href: '/casino' }, h('img', { src: '/img/logo.svg', alt: '', width: 34, height: 34 }), brand()),
    h('nav', { class: 'nav', 'aria-label': 'Menu principal' },
      ...links.map(([key, href, ic, text]) => h('a', { href, 'aria-current': key === active ? 'page' : null }, icon(ic), text))),
    h('div', { class: 'hdr-right' },
      me.mustChange ? null : join,
      h('a', { class: 'me', href: '/compte', title: 'Mon compte' }, avatar(me, 30), h('span', { text: me.username })),
      logout)));
}

/* ------------------------------------------------------------ en ligne */

function renderOnline(list) {
  const box = $('online');
  if (!box) return;
  const items = list.map(p => {
    let where;
    if (p.here) where = 'sur cette table';
    else if (p.tables.length) where = h('span', {}, 'sur ', ...p.tables.flatMap((t, i) => [i ? ', ' : '', h('a', { href: '/tables/' + t.id, text: t.name })]));
    else where = 'en ligne';
    return h('li', { class: 'person' + (p.here && !p.me ? ' here' : '') },
      h('span', { class: 'av-wrap' }, avatar(p, 34)),
      h('div', {},
        h('strong', {}, p.username + (p.me ? ' (toi)' : ''), p.admin ? h('span', { class: 'role', text: 'admin' }) : null),
        h('small', {}, where)));
  });
  box.replaceChildren(
    h('h2', {}, 'En ligne', h('span', { class: 'count', text: String(list.length) })),
    items.length ? h('ul', { class: 'people-online' }, ...items) : h('p', { class: 'none', text: 'Personne pour l\'instant.' }));
}

/* ------------------------------------------------------------ flux temps réel */

function openStream(tableId, handlers) {
  const url = '/api/stream' + (tableId ? '?table=' + encodeURIComponent(tableId) : '');
  let es = null;
  let timer = null;
  const open = () => {
    es = new EventSource(url);
    const on = (ev, fn) => es.addEventListener(ev, e => { try { fn(JSON.parse(e.data || '{}')); } catch {} });
    on('presence', renderOnline);
    on('update', d => handlers.update?.(d));
    on('map', d => handlers.map?.(d));
    on('revoked', () => handlers.gone?.('revoked'));
    on('deleted', () => handlers.gone?.('deleted'));
    on('logout', () => { location.href = '/connexion'; });
    on('config', d => {
      if (d.site) { site = d.site; if (currentUser) renderHeader(currentUser, activeTab); }
      handlers.config?.(d);
    });
    es.onopen = () => handlers.status?.(true);
    es.onerror = () => {
      handlers.status?.(false);
      // Le navigateur se reconnecte seul ; si le serveur a refusé, on vérifie la session.
      if (es.readyState === EventSource.CLOSED) {
        clearTimeout(timer);
        timer = setTimeout(() => api('/api/me').then(open).catch(() => {}), 4000);
      }
    };
  };
  open();
  addEventListener('pagehide', () => es?.close());
}

/* ------------------------------------------------------------ démarrage d'une page */

let activeTab = null;
let currentUser = null;

// Après un changement de pseudo ou de photo : l'en-tête suit sans recharger la page.
export const updateHeader = user => { currentUser = user; renderHeader(user, activeTab); };
export const siteInfo = () => site;

// Affiche l'en-tête et la liste des personnes en ligne, ouvre le flux temps réel.
export async function startPage({ active, tableId = null, update, gone, status, map, config } = {}) {
  const d = await api('/api/me');
  activeTab = active;
  currentUser = d.user;
  if (d.site) site = d.site;
  renderHeader(d.user, active);
  if (d.user.mustChange) {
    const box = $('online');
    if (box) box.replaceChildren(h('h2', {}, 'En ligne'), h('p', { class: 'none', text: 'Choisis ton mot de passe pour voir qui est en ligne.' }));
  } else {
    openStream(tableId, { update, gone, status, map, config });
  }
  return d;
}
