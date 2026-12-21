// Page « Rejoindre une table » : /rejoindre ou /rejoindre/ABCD-EFGH (lien partagé).

import { $, h, api, startPage, avatar, chip, visBadge, spotBadge, plural, formatCode } from './common.js';

const input = $('join-input');
const clean = v => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
input.addEventListener('input', () => {
  const raw = clean(input.value);
  input.value = raw.length > 4 ? formatCode(raw) : raw;
});

async function preview(code) {
  $('join-err').textContent = '';
  $('preview').hidden = true;
  try {
    const { table: t, already } = await api('/api/join/' + encodeURIComponent(code));
    const go = h('button', { type: 'button', class: 'gold', text: already ? 'Ouvrir la table' : 'Rejoindre la table' });
    go.addEventListener('click', async () => {
      try {
        const d = await api('/api/join', 'POST', { code });
        location.href = '/tables/' + d.id;
      } catch (err) { $('join-err').textContent = err.message; }
    });
    $('preview').replaceChildren(
      h('div', { class: 'divider' }),
      h('div', { class: 'spot-head' }, spotBadge(t.spot), h('div', {},
        h('h2', { text: t.name }),
        h('p', { text: t.spot ? `Emplacement n°${t.spot.number} du casino` : 'Sans emplacement' }))),
      h('div', { class: 'meta' },
        visBadge(t.visibility),
        h('span', { class: 'by' }, avatar(t.owner, 22), 'Table de ' + t.owner.username),
        h('span', { text: plural(t.members, 'membre') }),
        h('span', { class: 'by' }, t.last != null ? chip(t.last, 'sm') : null, plural(t.count, 'tour'))),
      h('p', { class: 'mt mute', text: already ? 'Tu as déjà accès à cette table.' : 'En rejoignant, tu vois la table en direct et tu peux noter des tours avec les autres membres.' }),
      go);
    $('preview').hidden = false;
  } catch (err) { $('join-err').textContent = err.message; }
}

$('join-form').addEventListener('submit', e => {
  e.preventDefault();
  const code = clean(input.value);
  if (code.length !== 8) { $('join-err').textContent = 'Un code de partage fait 8 caractères, par exemple ABCD-EFGH.'; return; }
  history.replaceState(null, '', '/rejoindre/' + formatCode(code));
  preview(code);
});

await startPage({ active: null });
const fromUrl = clean(decodeURIComponent(location.pathname.split('/')[2] || ''));
if (fromUrl.length === 8) { input.value = formatCode(fromUrl); preview(fromUrl); }
else input.focus();
