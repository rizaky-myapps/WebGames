// Page « Paramètres » d'une table : nom, partage, invitations, membres, suppression.

import { $, h, api, toast, VIS, confirmButton, ago } from './common.js';
import { startTablePage } from './tablepage.js';

let page = null;
let usernames = null;

async function patch(body) {
  page.apply(await api('/api/tables/' + page.id, 'PATCH', body));
}

/* nom */
$('name-form').addEventListener('submit', async e => {
  e.preventDefault();
  try { await patch({ name: $('name-input').value }); toast('Nom enregistré.'); }
  catch (err) { toast(err.message); }
});

/* partage */
$('vis-choices').replaceChildren(...Object.entries(VIS).map(([key, v]) =>
  h('label', { class: 'choice' },
    h('input', { type: 'radio', name: 'visibility', value: key, id: 'vis-' + key }),
    h('strong', { text: v.label }),
    h('span', { text: v.desc }))));
$('vis-choices').addEventListener('change', async e => {
  if (e.target.name !== 'visibility') return;
  try {
    await patch({ visibility: e.target.value });
    toast(`La table est maintenant « ${VIS[e.target.value].label} ».`);
  } catch (err) { toast(err.message); render(page.view); }
});

/* invitations */
$('invite-form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('invite-user').value.trim();
  if (!name) return;
  try {
    page.apply(await api(`/api/tables/${page.id}/invites`, 'POST', { username: name }));
    $('invite-user').value = '';
    toast(`Invitation envoyée à ${name}.`);
  } catch (err) { toast(err.message); }
});

/* zone sensible */
confirmButton($('clear-btn'), 'Confirmer : effacer tous les tours', async () => {
  page.apply(await api(`/api/tables/${page.id}/spins`, 'DELETE'));
  toast('Tous les tours ont été effacés.');
});
confirmButton($('delete-btn'), 'Confirmer la suppression', async () => {
  await api('/api/tables/' + page.id, 'DELETE');
  location.href = '/tables';
});
confirmButton($('leave-btn'), 'Confirmer : quitter la table', async () => {
  await api(`/api/tables/${page.id}/members/${page.me.id}`, 'DELETE');
  location.href = '/tables';
});

async function loadUsernames() {
  if (usernames) return;
  try {
    usernames = (await api('/api/usernames')).usernames;
    $('usernames').replaceChildren(...usernames.map(u => h('option', { value: u })));
  } catch {}
}

function render(view) {
  const { table: t, me, members } = view;
  const manage = me.canManage;

  $('manage').hidden = !manage;
  $('readonly').hidden = manage;

  if (document.activeElement !== $('name-input')) $('name-input').value = t.name;
  for (const input of document.querySelectorAll('input[name=visibility]')) {
    input.checked = input.value === t.visibility;
    input.disabled = !me.isOwner;
  }
  $('vis-note').textContent = me.isOwner
    ? 'Si tu repasses une table en « Privée », les invités gardent leur place : ils la retrouveront si tu la remets « Sur invitation ».'
    : 'Seul le propriétaire peut changer le partage. En tant qu\'administrateur, tu peux modérer cette table publique.';

  // Membres
  const showMembers = t.visibility === 'invite';
  $('members-section').hidden = !showMembers;
  $('invite-form').hidden = !manage;
  if (showMembers && manage) loadUsernames();
  const rows = [h('li', {}, h('span', { class: 'name', text: t.owner }), h('span', { class: 'tag', text: 'Propriétaire' }))];
  for (const m of members) {
    const li = h('li', {},
      h('span', { class: 'name', text: m.username }),
      h('span', { class: 'tag', text: m.status === 'accepted' ? 'Membre' : `Invité ${ago(m.invitedAt)}, en attente` }));
    if (manage) {
      const btn = h('button', { type: 'button', class: 'danger', text: m.status === 'accepted' ? 'Retirer' : 'Annuler l\'invitation' });
      confirmButton(btn, 'Confirmer', async () => {
        page.apply(await api(`/api/tables/${page.id}/members/${m.id}`, 'DELETE'));
        toast(`${m.username} n'a plus accès à la table.`);
      });
      li.append(btn);
    }
    rows.push(li);
  }
  $('members').replaceChildren(...rows);

  // Lecture seule (membre ou visiteur)
  $('ro-vis').textContent = VIS[t.visibility].label;
  $('ro-owner').textContent = t.owner;
  $('leave-box').hidden = !(t.visibility === 'invite' && me.status === 'accepted');
  $('delete-box').hidden = !manage;
}

page = await startTablePage('settings', render);
