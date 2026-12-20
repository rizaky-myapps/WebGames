// Page « Jeu » d'une table : saisie des numéros, tapis, historique, prédiction.

import { $, h, api, chip, lab, col, NAME, pc, plural, time, ZZ } from './common.js';
import { startTablePage } from './tablepage.js';

let page = null;

/* tapis : 00 et 0 à gauche (en haut sur téléphone), puis 3 rangées de 12 */
const boardButtons = new Map();
for (const n of [ZZ, 0, ...Array.from({ length: 36 }, (_, i) => i + 1)]) {
  let pos;
  if (n === ZZ) pos = { '--hc': 1, '--hr': 1, '--vc': 4, '--vr': 1 };
  else if (n === 0) pos = { '--hc': 1, '--hr': 4, '--vc': 1, '--vr': 1 };
  else {
    const r = 3 - ((n - 1) % 3);
    pos = { '--hc': Math.ceil(n / 3) + 1, '--hr': 2 * r - 1, '--vc': 2 * ((n - 1) % 3) + 1, '--vr': Math.ceil(n / 3) + 1 };
  }
  const btn = h('button', {
    type: 'button', class: `${col(n)}${n === 0 || n === ZZ ? ' z' : ''}`,
    'aria-label': `Ajouter ${lab(n)} ${NAME[col(n)].toLowerCase()}`,
    style: Object.fromEntries(Object.entries(pos).map(([k, v]) => [k, String(v)])),
    onclick: () => addSpin(lab(n))
  }, h('b', { text: lab(n) }), h('small'));
  boardButtons.set(n, btn);
  $('board').append(btn);
}

async function addSpin(value) {
  if (!page) return;
  $('spin-err').textContent = '';
  try { page.apply(await api(`/api/tables/${page.id}/spins`, 'POST', { n: value })); }
  catch (err) { $('spin-err').textContent = err.message; }
}

$('spin-form').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('spin-input').value.trim();
  if (!/^(00|\d{1,2})$/.test(v) || (v !== '00' && +v > 36)) {
    $('spin-err').textContent = 'Numéro invalide : tape 0, 00 ou un nombre de 1 à 36.';
    return;
  }
  $('spin-input').value = '';
  addSpin(v);
});

$('spin-undo').addEventListener('click', async () => {
  try { page.apply(await api(`/api/tables/${page.id}/spins/last`, 'DELETE')); }
  catch (err) { $('spin-err').textContent = err.message; }
});

function render(view) {
  const { spins, analysis: a, accuracy, me } = view;

  // Dernier numéro
  const last = spins[spins.length - 1];
  const lastChip = last ? chip(last.n, 'xl') : h('span', { class: 'chip xl none', text: '–' });
  lastChip.id = 'last-chip';
  $('last-chip').replaceWith(lastChip);
  $('last-color').textContent = last ? NAME[col(last.n)] : 'Aucun tour noté';
  $('last-meta').textContent = last ? `ajouté par ${last.mine ? 'toi' : last.by}, ${time(last.at)}` : 'Note le premier numéro sorti.';
  $('spin-undo').disabled = !last || (!last.mine && !me.canManage);
  $('count').textContent = a.total > spins.length ? `${spins.length} derniers sur ${a.total} tours` : `${plural(a.total, 'tour')} noté${a.total > 1 ? 's' : ''}`;

  // Tapis
  for (const [n, btn] of boardButtons) {
    btn.querySelector('small').textContent = '×' + a.counts[n];
    btn.classList.toggle('last', a.last === n);
    btn.title = `${lab(n)} : sorti ${a.counts[n]} fois · prochain tour ${pc(a.numberProb[n], 2)}`;
  }

  // Historique
  $('hist').replaceChildren(...spins.slice(-60).reverse().map(s =>
    h('li', { title: `${lab(s.n)}, ajouté par ${s.mine ? 'toi' : s.by}, ${time(s.at)}` }, chip(s.n))));

  // Couleur probable
  const pick = a.colorPick;
  $('pick-color').textContent = NAME[pick];
  $('pick-color').style.color = pick === 'r' ? 'var(--red)' : pick === 'v' ? 'var(--grn)' : 'var(--ink)';
  $('pick-color-p').textContent = pc(a.colorProb[pick]);
  $('color-bars').replaceChildren(...['r', 'n', 'v'].map(c =>
    h('div', { class: 'bar' },
      h('span', { text: NAME[c] }),
      h('span', { class: 'track' }, h('span', { class: 'fill ' + c, style: { width: (a.colorProb[c] * 100).toFixed(2) + '%' } })),
      h('b', { text: pc(a.colorProb[c]) }))));

  const b = a.basis;
  let basis;
  if (b.kind === 'none') basis = 'Aucun tour noté : la prédiction donne les chances réelles de la roulette.';
  else if (b.kind === 'green') basis = 'Le dernier numéro est vert : pas de série rouge ou noire en cours. La prédiction utilise la part de rouge et de noir sur toute la table.';
  else {
    const len = b.length >= 6 ? '6 fois ou plus' : `${b.length} fois`;
    basis = `Série en cours : ${b.length} fois ${NAME[b.color].toLowerCase()}. Sur cette table, ${b.cases} cas après une série de ${len} la même couleur`
      + (b.cases < 30 ? ' : pas encore assez pour s\'éloigner beaucoup des chances réelles.' : '.');
  }
  $('basis').textContent = basis;

  // Numéro probable
  const top = a.top;
  const best = chip(top[0].n, 'xl');
  best.id = 'pick-num';
  $('pick-num').replaceWith(best);
  $('pick-num-p').textContent = pc(top[0].p, 2);
  $('top').replaceChildren(...top.slice(1).map(t => h('li', {}, chip(t.n), h('b', { text: pc(t.p, 2) }))));

  $('accuracy').textContent = accuracy.cases
    ? `Prédictions justes sur cette table : couleur ${pc(accuracy.color / accuracy.cases)} (${accuracy.color} sur ${accuracy.cases}), numéro ${pc(accuracy.number / accuracy.cases)} (${accuracy.number} sur ${accuracy.cases}). Au hasard : environ 47 % et 2,6 %.`
    : 'Le taux de réussite des prédictions apparaîtra dès les premiers tours.';
}

page = await startTablePage('jeu', render);
$('spin-input').focus();
