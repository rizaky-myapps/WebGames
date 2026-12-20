// Page « Mon compte » : informations et changement de mot de passe.

import { $, api, toast, startPage, time } from './common.js';

const { user } = await startPage({ active: 'account' });
$('acc-name').textContent = user.username;
$('acc-role').textContent = user.role === 'admin' ? 'Administrateur (compte protégé)' : 'Utilisateur';
$('acc-since').textContent = time(user.createdAt);
$('pass-user').value = user.username;
$('must-change').hidden = !user.mustChange;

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
    if (user.mustChange) { location.href = '/tables'; return; }
    toast('Mot de passe enregistré. Tes autres sessions ont été déconnectées.');
  } catch (err) { $('pass-err').textContent = err.message; }
});
