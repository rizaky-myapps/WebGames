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
export const $ = id => document.getElementById(id);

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
  invite: { label: 'Sur invitation', desc: 'Seules les personnes que tu invites la voient et notent les tours avec toi, en direct.' },
  public: { label: 'Publique', desc: 'Visible par tout le monde dans la liste des tables publiques. Tout le monde peut y noter des tours.' }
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
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

export const chip = (n, extra = '') => h('span', { class: `chip ${col(n)} ${extra}`.trim(), text: lab(n) });
export const visBadge = v => h('span', { class: 'vis ' + v, text: VIS[v]?.label || v });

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

export async function api(path, method = 'GET', body) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (method !== 'GET') {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body || {});
  }
  const r = await fetch(path, opt);
  let data = {};
  try { data = await r.json(); } catch {}
  if (r.status === 401 && path !== '/api/login') { goLogin(); throw new Error(data.error || 'Session expirée.'); }
  if (!r.ok) throw Object.assign(new Error(data.error || 'Erreur ' + r.status), { status: r.status });
  return data;
}

// Bouton qui demande un deuxième clic pour confirmer.
export function confirmButton(btn, confirmLabel, action) {
  const label = btn.textContent;
  let armed = null;
  btn.addEventListener('click', async () => {
    if (!armed) {
      btn.textContent = confirmLabel;
      armed = setTimeout(() => { armed = null; btn.textContent = label; }, 4000);
      return;
    }
    clearTimeout(armed); armed = null; btn.textContent = label;
    try { await action(); } catch (err) { toast(err.message); }
  });
}

/* ------------------------------------------------------------ en-tête */

function renderHeader(me, invitations, active) {
  const links = [
    ['tables', '/tables', 'Tables'],
    me.role === 'admin' ? ['users', '/utilisateurs', 'Utilisateurs'] : null,
    ['account', '/compte', 'Mon compte']
  ].filter(Boolean);
  const logout = h('button', { type: 'button', text: 'Déconnexion' });
  logout.addEventListener('click', async () => {
    try { await api('/api/logout', 'POST'); } catch {}
    location.href = '/connexion';
  });
  $('site-header').replaceChildren(h('div', { class: 'wrap toprow' },
    h('a', { class: 'brand', href: '/tables' }, h('img', { src: '/img/logo.svg', alt: '', width: 32, height: 32 }), 'Casino'),
    h('nav', { class: 'nav', 'aria-label': 'Menu principal' },
      ...links.map(([key, href, text]) => h('a', { href, 'aria-current': key === active ? 'page' : null },
        text, key === 'tables' ? h('span', { class: 'badge', id: 'inv-badge', title: 'Invitations en attente', hidden: !invitations }, String(invitations || 0)) : null)),
      h('span', { class: 'who' }, me.username, me.role === 'admin' ? h('span', { class: 'role', text: 'admin' }) : ''),
      logout)));
}

function setInvitationBadge(count) {
  const b = $('inv-badge');
  if (!b) return;
  b.textContent = String(count);
  b.hidden = !count;
  document.dispatchEvent(new CustomEvent('invitations', { detail: count }));
}

/* ------------------------------------------------------------ en ligne */

function hue(name) {
  let x = 0;
  for (const ch of name) x = (x * 31 + ch.codePointAt(0)) % 360;
  return x;
}

function renderOnline(list) {
  const box = $('online');
  if (!box) return;
  const items = list.map(p => {
    let where;
    if (p.here) where = 'sur cette table';
    else if (p.tables.length) where = h('span', {}, 'sur ', ...p.tables.flatMap((t, i) => [i ? ', ' : '', h('a', { href: '/tables/' + t.id, text: t.name })]));
    else where = 'en ligne';
    return h('li', { class: 'person' + (p.here && !p.me ? ' here' : '') },
      h('span', { class: 'avatar', style: { '--hue': String(hue(p.username)) }, 'aria-hidden': 'true', text: p.username.slice(0, 2).toUpperCase() }),
      h('div', {},
        h('strong', {}, p.username + (p.me ? ' (toi)' : ''), p.admin ? h('span', { class: 'role', text: 'admin' }) : ''),
        h('small', {}, where)));
  });
  box.replaceChildren(
    h('h2', {}, 'En ligne', h('span', { class: 'count', text: `(${list.length})` })),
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
    on('invitations', d => setInvitationBadge(d.count));
    on('update', d => handlers.update?.(d));
    on('revoked', () => handlers.gone?.('revoked'));
    on('deleted', () => handlers.gone?.('deleted'));
    on('logout', () => { location.href = '/connexion'; });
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

// Affiche l'en-tête et la liste des personnes en ligne, ouvre le flux temps réel.
export async function startPage({ active, tableId = null, update, gone, status } = {}) {
  const d = await api('/api/me');
  renderHeader(d.user, d.invitations, active);
  if (d.user.mustChange) {
    const box = $('online');
    if (box) box.replaceChildren(h('h2', {}, 'En ligne'), h('p', { class: 'none', text: 'Choisis ton mot de passe pour voir qui est en ligne.' }));
  } else {
    openStream(tableId, { update, gone, status });
  }
  return d;
}
