// Page « Utilisateurs » (administrateur) : créer, réinitialiser, supprimer des comptes.

import { $, h, api, toast, startPage, confirmButton, avatar, plural, time } from './common.js';

function row(u) {
  const li = h('li', {},
    h('span', { class: 'name' }, avatar(u, 34), h('span', {}, u.username, u.role === 'admin' ? h('span', { class: 'role', text: 'admin' }) : null)),
    u.mustChange ? h('span', { class: 'tag up', text: 'Mot de passe provisoire' }) : null,
    h('span', { class: 'mute small', text: `${plural(u.tables, 'table')} · depuis le ${time(u.createdAt)}` }));
  if (u.protected) {
    li.append(h('span', { class: 'mute small', text: 'Compte protégé' }));
    return li;
  }
  const input = h('input', { type: 'text', placeholder: 'Nouveau mot de passe', 'aria-label': `Nouveau mot de passe pour ${u.username}`, autocomplete: 'new-password' });
  const reset = h('button', { type: 'button', text: 'Réinitialiser' });
  reset.addEventListener('click', async () => {
    try {
      await api(`/api/users/${u.id}/password`, 'POST', { password: input.value });
      toast(`Mot de passe de ${u.username} réinitialisé. Il devra le changer à sa connexion.`);
      load();
    } catch (err) { toast(err.message); }
  });
  const del = h('button', { type: 'button', class: 'danger', text: 'Supprimer' });
  confirmButton(del, 'Confirmer', async () => {
    await api('/api/users/' + u.id, 'DELETE');
    toast(`Compte ${u.username} supprimé. Ses tables te sont confiées.`);
    load();
  });
  li.append(input, reset, del);
  return li;
}

async function load() {
  try {
    const { users } = await api('/api/users');
    $('user-count').textContent = `(${users.length})`;
    $('user-list').replaceChildren(...users.map(row));
  } catch (err) { toast(err.message); }
}

$('user-form').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    const { user } = await api('/api/users', 'POST', { username: $('new-user').value, password: $('new-pass').value });
    $('new-user').value = '';
    $('new-pass').value = '';
    toast(`Compte ${user.username} créé.`);
    load();
  } catch (err) { toast(err.message); }
});

await startPage({ active: 'users' });
await load();
