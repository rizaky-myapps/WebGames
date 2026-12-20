// Page « Tables » : invitations, création, mes tables, tables partagées, tables publiques.

import { $, h, api, toast, startPage, VIS, visBadge, chip, plural, ago } from './common.js';

function card(t, showOwner) {
  return h('a', { class: 'tcard', href: '/tables/' + t.id },
    h('strong', { text: t.name }),
    h('div', { class: 'row' },
      visBadge(t.visibility),
      showOwner ? h('span', { text: 'par ' + t.owner }) : null,
      t.visibility === 'invite' && !showOwner ? h('span', { text: t.members ? plural(t.members, 'invité') : 'aucun invité' }) : null),
    h('div', { class: 'row' },
      t.last != null ? chip(t.last, 'sm') : null,
      h('span', { text: `${plural(t.count, 'tour')} · ${t.lastAt ? 'dernier ' + ago(t.lastAt) : 'aucun tour'}` })));
}

function fill(id, list, showOwner, emptyText) {
  $(id).replaceChildren(list.length
    ? h('div', { class: 'grid' }, ...list.map(t => card(t, showOwner)))
    : h('p', { class: 'empty', text: emptyText }));
}

function invitation(t) {
  const accept = h('button', { type: 'button', class: 'primary', text: 'Accepter' });
  const decline = h('button', { type: 'button', text: 'Refuser' });
  accept.addEventListener('click', async () => {
    try { await api(`/api/invitations/${t.id}/accept`, 'POST'); location.href = '/tables/' + t.id; }
    catch (err) { toast(err.message); load(); }
  });
  decline.addEventListener('click', async () => {
    try { await api(`/api/invitations/${t.id}/decline`, 'POST'); toast('Invitation refusée.'); load(); }
    catch (err) { toast(err.message); load(); }
  });
  return h('div', { class: 'inv-card' },
    h('div', {}, h('strong', { text: t.name }), h('br'), h('span', { class: 'mute', text: `${t.invitedBy} t'invite ${ago(t.invitedAt)} · ${plural(t.count, 'tour')} noté${t.count > 1 ? 's' : ''}` })),
    accept, decline);
}

async function load() {
  try {
    const d = await api('/api/tables');
    $('invitations').hidden = !d.invitations.length;
    $('invitation-list').replaceChildren(...d.invitations.map(invitation));
    fill('mine', d.mine, false, 'Tu n\'as pas encore de table. Crée-en une ci-dessus.');
    fill('shared', d.shared, true, 'Personne ne t\'a encore invité à une table.');
    fill('public', d.public, true, 'Aucune table publique pour l\'instant.');
  } catch (err) { toast(err.message); }
}

/* création */
$('create-vis').replaceChildren(...Object.entries(VIS).map(([key, v], i) =>
  h('label', { class: 'choice' },
    h('input', { type: 'radio', name: 'create-visibility', value: key, checked: i === 0 }),
    h('strong', { text: v.label }),
    h('span', { text: v.desc }))));

$('create-form').addEventListener('submit', async e => {
  e.preventDefault();
  const visibility = document.querySelector('input[name=create-visibility]:checked')?.value || 'private';
  try {
    const d = await api('/api/tables', 'POST', { name: $('create-name').value, visibility });
    location.href = visibility === 'invite' ? `/tables/${d.table.id}/parametres` : '/tables/' + d.table.id;
  } catch (err) { toast(err.message); }
});

await startPage({ active: 'tables' });
await load();
document.addEventListener('invitations', load);
setInterval(() => { if (!document.hidden) load(); }, 15000);
if (location.hash === '#invitations') $('invitations').scrollIntoView();
