// Page « Mon compte » : photo de profil, pseudo, mot de passe.

import { $, api, toast, startPage, updateHeader, avatar, pickFile, prepareImage, putImage, time } from './common.js';

let user = null;

function render() {
  const av = avatar(user, 104);
  av.id = 'acc-avatar';
  $('acc-avatar').replaceWith(av);
  $('acc-name').textContent = user.username;
  $('acc-role').textContent = user.role === 'admin' ? 'Administrateur (compte protégé)' : 'Joueur';
  $('acc-since').textContent = time(user.createdAt);
  $('pass-user').value = user.username;
  $('avatar-remove').hidden = !user.avatar;
  if (document.activeElement !== $('name-input')) $('name-input').value = user.username;
  // Tant que le mot de passe est provisoire, seul le changement de mot de passe est possible.
  $('must-change').hidden = !user.mustChange;
  $('profile-card').hidden = user.mustChange;
  $('name-form').hidden = user.mustChange;
}

function saved(u, message) {
  user = u;
  render();
  updateHeader(user);
  toast(message);
}

$('avatar-change').addEventListener('click', () => pickFile(async file => {
  try {
    const blob = await prepareImage(file, { max: 256, square: true });
    saved((await putImage('/api/me/avatar', blob)).user, 'Photo de profil enregistrée.');
  } catch (err) { toast(err.message); }
}));

$('avatar-remove').addEventListener('click', async () => {
  try { saved((await api('/api/me/avatar', 'DELETE')).user, 'Photo retirée.'); }
  catch (err) { toast(err.message); }
});

$('name-form').addEventListener('submit', async e => {
  e.preventDefault();
  $('name-err').textContent = '';
  try { saved((await api('/api/me', 'PATCH', { username: $('name-input').value })).user, 'Pseudo enregistré. Utilise-le pour te connecter.'); }
  catch (err) { $('name-err').textContent = err.message; }
});

$('pass-form').addEventListener('submit', async e => {
  e.preventDefault();
  $('pass-err').textContent = '';
  if ($('pass-new').value !== $('pass-confirm').value) {
    $('pass-err').textContent = 'Les deux nouveaux mots de passe ne sont pas identiques.';
    return;
  }
  try {
    await api('/api/me/password', 'POST', { current: $('pass-current').value, password: $('pass-new').value });
    for (const id of ['pass-current', 'pass-new', 'pass-confirm']) $(id).value = '';
    if (user.mustChange) { location.href = '/casino'; return; }
    toast('Mot de passe enregistré. Tes autres sessions ont été déconnectées.');
  } catch (err) { $('pass-err').textContent = err.message; }
});

user = (await startPage({ active: 'account' })).user;
render();
