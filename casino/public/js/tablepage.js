// Partie commune aux trois pages d'une table : Jeu, Statistiques, Paramètres.

import { $, h, api, toast, startPage, visBadge, plural } from './common.js';

const TABS = [
  ['jeu', '', 'Jeu'],
  ['stats', '/statistiques', 'Statistiques'],
  ['settings', '/parametres', 'Paramètres']
];

function renderHead(view, active, connected) {
  const t = view.table;
  document.title = `${t.name} · Casino`;
  const accepted = view.members.filter(m => m.status === 'accepted').length;
  let share;
  if (t.visibility === 'private') share = 'Visible par toi seul';
  else if (t.visibility === 'invite') share = accepted ? `Partagée avec ${plural(accepted, 'invité')}` : 'Aucun invité pour l\'instant';
  else share = 'Visible par tout le monde';
  $('table-head').replaceChildren(
    h('p', { class: 'mute', style: { margin: '0 0 4px' } }, h('a', { href: '/tables', text: '← Toutes les tables' })),
    h('h1', { text: t.name }),
    h('div', { class: 'meta' },
      visBadge(t.visibility),
      h('span', { text: view.me.isOwner ? 'Ta table' : `Table de ${t.owner}` }),
      h('span', { text: share }),
      h('span', { id: 'live', class: 'live ' + (connected ? 'on' : 'off'), text: connected ? 'Synchronisée en direct' : 'Connexion…' })),
    h('nav', { class: 'tabs', 'aria-label': 'Pages de la table' },
      ...TABS.map(([key, suffix, label]) => h('a', { href: `/tables/${t.id}${suffix}`, 'aria-current': key === active ? 'page' : null, text: label }))));
}

export async function startTablePage(active, render) {
  const id = location.pathname.split('/')[2];
  let view = null;
  let connected = false;
  let busy = false;

  const apply = v => {
    view = v;
    renderHead(view, active, connected);
    render(view);
  };

  const refresh = async () => {
    if (busy || !view) return;
    busy = true;
    try {
      const d = await api(`/api/tables/${id}?rev=${view.table.rev}`);
      if (!d.unchanged) apply(d);
    } catch (err) {
      if (err.status === 404) gone('revoked');
    } finally { busy = false; }
  };

  function gone(kind) {
    toast(kind === 'deleted' ? 'Cette table a été supprimée.' : 'Tu n\'as plus accès à cette table.');
    setTimeout(() => { location.href = '/tables'; }, 1600);
  }

  const ctx = await startPage({
    active: 'tables',
    tableId: id,
    update: d => { if (view && d.rev !== view.table.rev) refresh(); },
    gone,
    status: on => {
      connected = on;
      const el = $('live');
      if (el) { el.className = 'live ' + (on ? 'on' : 'off'); el.textContent = on ? 'Synchronisée en direct' : 'Reconnexion…'; }
    }
  });

  apply(await api('/api/tables/' + id));
  return { me: ctx.user, apply, get view() { return view; }, id };
}
