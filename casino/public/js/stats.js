// Page « Statistiques » d'une table : séries, équité, numéros chauds et froids.

import { $, h, chip, NAME, NB, pc, nf, plural } from './common.js';
import { startTablePage } from './tablepage.js';

const FAIR_CHANGE = 18 / 38;
const HEADS = ['Série', 'Cas notés', 'La couleur change', 'Même couleur', 'Vert', 'Verdict'];

function render(view) {
  const { analysis: a, accuracy } = view;

  // Chiffres clés
  const kpis = [
    ['Tours notés', String(a.total), a.total ? '' : 'Note des tours dans l\'onglet Jeu.'],
    ['Couleur prédite juste', accuracy.cases ? pc(accuracy.color / accuracy.cases) : '—', accuracy.cases ? `${accuracy.color} sur ${accuracy.cases} · hasard ≈ 47 %` : 'Pas encore de prédiction'],
    ['Numéro prédit juste', accuracy.cases ? pc(accuracy.number / accuracy.cases) : '—', accuracy.cases ? `${accuracy.number} sur ${accuracy.cases} · hasard ≈ 2,6 %` : ''],
    ['Plus longue série', a.longest ? `${a.longest.length} × ${NAME[a.longest.color].toLowerCase()}` : '—', a.current ? `En cours : ${a.current.length} × ${NAME[a.current.color].toLowerCase()}` : '']
  ];
  $('kpis').replaceChildren(...kpis.map(([label, value, sub]) =>
    h('div', { class: 'kpi' }, h('span', { class: 'mute', text: label }), h('span', { class: 'big', text: value }), sub ? h('small', { class: 'mute', text: sub }) : null)));

  // Séries
  $('streaks').replaceChildren(...a.streaks.map(s => {
    let tag;
    if (s.cases < 30) tag = h('span', { class: 'tag', text: 'Pas assez de cas' });
    else if (!s.significant) tag = h('span', { class: 'tag flat', text: 'Comme le hasard' });
    else if (s.z > 0) tag = h('span', { class: 'tag up', text: 'Change plus souvent' });
    else tag = h('span', { class: 'tag down', text: 'Change moins souvent' });
    const cells = [
      `Après ${plural(s.length, 'tour')}${s.orMore ? ' ou plus' : ''} de la même couleur`,
      String(s.cases),
      h('span', {},
        h('span', { class: 'mb' },
          h('i', { style: { width: ((s.otherRate ?? 0) * 100).toFixed(1) + '%' } }),
          h('u', { style: { left: (FAIR_CHANGE * 100).toFixed(1) + '%' } })),
        s.otherRate == null ? '—' : pc(s.otherRate)),
      s.sameRate == null ? '—' : pc(s.sameRate),
      s.greenRate == null ? '—' : pc(s.greenRate),
      tag
    ];
    return h('tr', {}, ...cells.map((c, i) => h('td', { 'data-l': HEADS[i] }, c)));
  }));

  const enough = a.streaks.filter(s => s.cases >= 30);
  const up = a.streaks.filter(s => s.length >= 2 && s.significant && s.z > 0);
  const v = $('streak-verdict');
  if (up.length) {
    v.className = 'verdict warn';
    v.textContent = `Sur cette table, la couleur change plus souvent que le hasard après une série de ${up.map(s => s.length + (s.orMore ? ' ou plus' : '')).join(', ')}. La prédiction en tient compte.`;
  } else if (enough.length >= 2) {
    v.className = 'verdict ok';
    v.textContent = 'Pour l\'instant, rien ne montre que les séries changent les chances sur cette table : après une série, la couleur change à peu près 47 % du temps, comme sur une roulette équitable.';
  } else {
    v.className = 'verdict info';
    v.textContent = 'Il faut encore des tours pour savoir si les séries influencent la couleur suivante (au moins 30 cas par longueur de série).';
  }

  // Équité des numéros
  const f = a.fairness, el = $('fairness');
  if (!f.ready) {
    el.className = 'verdict info';
    el.textContent = `Pas encore assez de tours pour juger les numéros : il en faut ${f.needed}, encore ${f.missing}.`;
  } else if (f.p >= 0.01) {
    el.className = 'verdict ok';
    el.textContent = `Les numéros sortent comme sur une roulette équitable (test du khi², p = ${nf(f.p, 2)}). Aucun numéro n'a vraiment plus de chances qu'un autre.`;
  } else {
    el.className = 'verdict warn';
    el.textContent = `Écart inhabituel : certains numéros sortent plus que le hasard ne l'explique d'habitude (p ${f.p < 0.001 ? '< 0,001' : '= ' + nf(f.p, 3)}). Continue à noter pour confirmer.`;
  }

  // Chauds et froids
  const idx = [...Array(NB).keys()];
  const hot = idx.filter(n => a.counts[n]).sort((x, y) => a.counts[y] - a.counts[x]).slice(0, 6);
  $('hot').replaceChildren(...(hot.length
    ? hot.map(n => h('li', {}, chip(n), h('span', { text: `${a.counts[n]} fois` })))
    : [h('li', { class: 'mute', text: 'Rien noté pour l\'instant.' })]));
  const gap = n => (a.gaps[n] == null ? Infinity : a.gaps[n]);
  const cold = a.total ? idx.slice().sort((x, y) => gap(y) - gap(x)).slice(0, 6) : [];
  $('cold').replaceChildren(...(cold.length
    ? cold.map(n => {
      const g = gap(n);
      return h('li', {}, chip(n), h('span', { text: g === Infinity ? 'jamais sorti' : g === 0 ? 'sorti au dernier tour' : 'absent depuis ' + plural(g, 'tour') }));
    })
    : [h('li', { class: 'mute', text: 'Rien noté pour l\'instant.' })]));
}

await startTablePage('stats', render);
