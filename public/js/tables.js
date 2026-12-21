// Page « Tables » : toutes les tables visibles, rangées par numéro d'emplacement du casino.

import { $, h, api, toast, startPage, openJoin, avatar, chip, visBadge, spotBadge, plural, ago } from './common.js';

let data = null;
let filter = 'all';

const FILTERS = {
  all: () => true,
  mine: t => t.mine,
  shared: t => !t.mine && t.visibility === 'code',
  public: t => t.visibility === 'public'
};

function card(t) {
  return h('a', { class: 'tcard', href: '/tables/' + t.id },
    h('strong', { text: t.name }),
    h('div', { class: 'row' },
      visBadge(t.visibility),
      t.mine ? h('span', { class: 'mine', text: 'Ta table' }) : h('span', { class: 'by' }, avatar(t.owner, 20), t.owner.username),
      t.visibility === 'code' ? h('span', { text: plural(t.members, 'membre') }) : null),
    h('div', { class: 'row' },
      t.last != null ? chip(t.last, 'sm') : h('span', { class: 'chip sm none', text: '–' }),
      h('span', { text: `${plural(t.count, 'tour')} · ${t.lastAt ? 'dernier ' + ago(t.lastAt) : 'aucun tour'}` })));
}

function render() {
  const keep = FILTERS[filter];
  const groups = [];
  let total = 0;
  for (const s of data.spots) {
    const list = s.tables.filter(keep);
    if (!list.length) continue;
    total += list.length;
    groups.push(h('section', { class: 'group' },
      h('div', { class: 'group-head' }, spotBadge(s), h('div', {}, h('h2', { text: `Emplacement n°${s.number}` }), h('small', { text: plural(list.length, 'table') }))),
      h('div', { class: 'grid' }, ...list.map(card))));
  }
  const loose = data.loose.filter(keep);
  if (loose.length) {
    total += loose.length;
    groups.push(h('section', { class: 'group' },
      h('div', { class: 'group-head' }, spotBadge(null), h('div', {}, h('h2', { text: 'Sans emplacement' }), h('small', { text: 'Le propriétaire peut lui choisir un numéro dans Paramètres' }))),
      h('div', { class: 'grid' }, ...loose.map(card))));
  }
  $('total').textContent = plural(total, 'table');
  $('groups').replaceChildren(...(groups.length ? groups : [h('p', { class: 'empty group', text: {
    all: 'Aucune table pour l\'instant. Ouvre le plan du casino, choisis un emplacement et crée ta table.',
    mine: 'Tu n\'as pas encore de table. Crée-la depuis le plan du casino.',
    shared: 'Tu n\'as rejoint aucune table avec un code.',
    public: 'Aucune table publique pour l\'instant.'
  }[filter] })]));
}

for (const b of $('filters').querySelectorAll('button')) {
  b.addEventListener('click', () => {
    filter = b.dataset.f;
    for (const x of $('filters').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    render();
  });
}
$('join-btn').addEventListener('click', () => openJoin());

async function load() {
  try { data = await api('/api/map'); render(); }
  catch (err) { toast(err.message); }
}

await startPage({ active: 'tables', map: () => { if (!document.hidden) load(); } });
await load();
