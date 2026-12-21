// Page d'une table : deux onglets dans la même page (« Jeu et statistiques », « Paramètres »),
// pour passer de l'un à l'autre instantanément.

import {
  $, h, api, toast, startPage, icon, avatar, chip, visBadge, spotBadge, confirmButton, copyText, siteInfo,
  lab, col, NAME, NB, ZZ, VIS, pc, nf, plural, time, clock, day, formatCode
} from './common.js';

const id = location.pathname.split('/')[2];
let view = null;
let me = null;
let connected = false;

/* ================================================================ onglets */

const TABS = ['jeu', 'params'];

function selectTab(key, focus = false) {
  if (!TABS.includes(key)) key = 'jeu';
  for (const k of TABS) {
    const on = k === key;
    const tab = $('tab-' + k);
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $('panel-' + k).hidden = !on;
  }
  try { sessionStorage.setItem('tab:' + id, key); } catch {}
  if (focus) $('tab-' + key).focus();
}

for (const k of TABS) $('tab-' + k).addEventListener('click', () => selectTab(k));
document.querySelector('[role=tablist]').addEventListener('keydown', e => {
  const i = TABS.findIndex(k => $('tab-' + k).getAttribute('aria-selected') === 'true');
  let j = null;
  if (e.key === 'ArrowRight') j = (i + 1) % TABS.length;
  else if (e.key === 'ArrowLeft') j = (i + TABS.length - 1) % TABS.length;
  else if (e.key === 'Home') j = 0;
  else if (e.key === 'End') j = TABS.length - 1;
  if (j === null) return;
  e.preventDefault();
  selectTab(TABS[j], true);
});
let saved = null;
try { saved = sessionStorage.getItem('tab:' + id); } catch {}
selectTab(saved || 'jeu');

/* ================================================================ en-tête */

function renderHead() {
  const t = view.table;
  document.title = `${t.name} · ${siteInfo().name}`;
  let share;
  if (t.visibility === 'private') share = 'Visible par toi seul';
  else if (t.visibility === 'code') share = t.members ? `${plural(t.members, 'membre')} avec le code` : 'Personne n\'a encore rejoint';
  else share = 'Visible par tout le monde';
  $('table-head').replaceChildren(
    h('a', { class: 'back', href: '/tables' }, icon('back'), 'Tables'),
    h('div', { class: 'row' }, spotBadge(t.spot), h('h1', { text: t.name })),
    h('div', { class: 'meta' },
      visBadge(t.visibility),
      h('span', { class: 'by' }, avatar(t.owner, 22), view.me.isOwner ? 'Ta table' : `Table de ${t.owner.username}`),
      h('span', { text: share }),
      h('span', { id: 'live', class: 'live ' + (connected ? 'on' : 'off'), text: connected ? 'En direct' : 'Connexion…' })));
}

/* ================================================================ tapis */

// Tapis : 00 et 0 à gauche (en haut sur téléphone), puis 3 rangées de 12.
// Un numéro s'ajoute seulement au clic de la souris (ou au toucher) : le clavier, et
// notamment la barre d'espace, n'ajoute jamais rien.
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
    type: 'button', tabindex: '-1', class: `${col(n)}${n === 0 || n === ZZ ? ' z' : ''}`,
    'aria-label': `${lab(n)} ${NAME[col(n)].toLowerCase()}`,
    style: Object.fromEntries(Object.entries(pos).map(([k, v]) => [k, String(v)])),
    onmousedown: e => e.preventDefault(),
    onclick: e => { if (e.detail > 0 && e.button === 0) addSpin(n); }
  }, h('b', { text: lab(n) }), h('small'));
  btn.addEventListener('keydown', e => e.preventDefault());
  boardButtons.set(n, btn);
  $('board').append(btn);
}

let coolTimer = null;
let coolUntil = 0;

function startCooldown(ms, total) {
  clearTimeout(coolTimer);
  const box = $('cooldown');
  if (!(ms > 0)) {
    coolUntil = 0;
    $('board-wrap').classList.remove('cooling');
    box.replaceChildren(h('span', { class: 'cool-ready', text: 'Prêt' }));
    return;
  }
  coolUntil = performance.now() + ms;
  $('board-wrap').classList.add('cooling');
  const label = h('span');
  box.replaceChildren(label, h('span', { class: 'track' }, h('i', { style: { '--dur': Math.round(ms) + 'ms', '--from': String(Math.min(1, ms / (total || ms))) } })));
  const tick = () => {
    const left = coolUntil - performance.now();
    if (left <= 0) return startCooldown(0);
    label.textContent = `Prochain numéro dans ${Math.ceil(left / 1000)} s`;
    coolTimer = setTimeout(tick, 200);
  };
  tick();
}

let sending = false;
async function addSpin(n) {
  if (!view || sending || coolUntil > performance.now()) return;
  sending = true;
  $('spin-err').textContent = '';
  try { apply(await api(`/api/tables/${id}/spins`, 'POST', { n: lab(n) })); }
  catch (err) {
    if (err.status === 429 && err.data?.retryIn) startCooldown(err.data.retryIn, view.cooldownMs);
    else $('spin-err').textContent = err.message;
  } finally { sending = false; }
}

$('spin-undo').addEventListener('click', async () => {
  $('spin-err').textContent = '';
  try { apply(await api(`/api/tables/${id}/spins/last`, 'DELETE')); }
  catch (err) { $('spin-err').textContent = err.message; }
});

const byName = s => (!s.by ? '—' : s.by === view.me.id ? 'toi' : view.names[s.by] || 'compte supprimé');
const dot = c => h('span', { class: 'dot ' + c, 'aria-hidden': 'true' });
const mark = (ok, label) => h('span', { class: 'mark ' + (ok ? 'ok' : 'bad'), title: label, 'aria-label': label, text: ok ? '✓' : '✗' });

function renderBoard() {
  const { spins, analysis: a } = view;
  const last = spins[spins.length - 1];
  const lastChip = last ? chip(last.n, 'xl') : h('span', { class: 'chip xl none', text: '–' });
  lastChip.id = 'last-chip';
  $('last-chip').replaceWith(lastChip);
  $('last-color').textContent = last ? `${lab(last.n)} · ${NAME[col(last.n)]}` : 'Aucun tour noté';
  $('last-meta').textContent = last ? `tour n°${last.i}, ajouté par ${byName(last)} à ${clock(last.at)}` : 'Clique sur le premier numéro sorti.';
  $('spin-undo').disabled = !last || (last.by !== view.me.id && !view.me.canManage);
  startCooldown(view.cooldown, view.cooldownMs);

  for (const [n, btn] of boardButtons) {
    btn.querySelector('small').textContent = '×' + a.counts[n];
    btn.classList.toggle('last', a.last === n);
    btn.title = `${lab(n)} : sorti ${a.counts[n]} fois · prochain tour ${pc(a.numberProb[n], 2)}`;
  }
  $('recent').replaceChildren(...spins.slice(-20).reverse().map((s, i) =>
    h('span', { class: i ? '' : 'now', title: `Tour n°${s.i} · ${lab(s.n)} · ${clock(s.at)}` }, chip(s.n))));
}

/* ================================================================ historique */

let histFilter = 'all';
let histKey = '';

for (const b of $('hist-filter').querySelectorAll('button')) {
  b.addEventListener('click', () => {
    histFilter = b.dataset.f;
    for (const x of $('hist-filter').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    renderHistory(true);
  });
}

function colorCell(s) {
  if (!s.pc) return h('td', { class: 'mute', text: '—' });
  const ok = s.pc === col(s.n);
  const p = s.pr ? s.pr[s.pc] : null;
  return h('td', { class: 'pred' },
    dot(s.pc), h('span', { text: NAME[s.pc] }), p != null ? h('small', { text: pc(p) }) : null,
    mark(ok, ok ? 'Couleur juste' : 'Couleur ratée'));
}

function numberCell(s) {
  if (s.pn == null) return h('td', { class: 'mute', text: '—' });
  const ok = s.pn === s.n;
  return h('td', { class: 'pred' },
    chip(s.pn, 'sm'), s.pnp != null ? h('small', { text: pc(s.pnp, 1) }) : null,
    mark(ok, ok ? 'Numéro juste' : 'Numéro raté'));
}

function renderHistory(force = false) {
  const { spins, analysis: a } = view;
  const lastSpin = spins[spins.length - 1];
  const key = `${spins.length}:${lastSpin?.i}:${lastSpin?.at}:${histFilter}`;
  if (!force && key === histKey) return;
  histKey = key;

  $('count').textContent = !a.total ? 'Aucun tour noté.'
    : a.total > spins.length ? `Les ${spins.length} derniers tours sur ${a.total} (réglage de l'administrateur).`
      : `${plural(a.total, 'tour')} noté${a.total > 1 ? 's' : ''}.`;

  const keep = s => histFilter === 'all' || !s.pc || (histFilter === 'hit') === (s.pc === col(s.n));
  const rows = document.createDocumentFragment();
  let shown = 0;
  for (let k = spins.length - 1; k >= 0; k--) {
    const s = spins[k];
    if (!keep(s) || (histFilter !== 'all' && !s.pc)) continue;
    shown++;
    const c = col(s.n);
    rows.append(h('tr', { class: k === spins.length - 1 ? 'newest' : null },
      h('td', { class: 'num', text: String(s.i) }),
      h('td', { title: `${day(s.at)} ${clock(s.at)}`, text: clock(s.at) }),
      h('td', {}, chip(s.n, 'sm')),
      h('td', {}, dot(c), NAME[c]),
      colorCell(s),
      numberCell(s),
      h('td', { class: 'who', text: byName(s) })));
  }
  if (!shown) {
    rows.append(h('tr', {}, h('td', { colspan: '7', class: 'empty', text: a.total ? 'Aucun tour pour ce filtre.' : 'Les tours apparaîtront ici, avec la prédiction faite juste avant chacun.' })));
  }
  $('hist-body').replaceChildren(rows);
  $('csv').disabled = !spins.length;
}

$('csv').addEventListener('click', () => {
  const num = x => (x == null ? '' : String(x).replace('.', ','));
  const lines = [['tour', 'date', 'heure', 'numero', 'couleur', 'couleur_predite', 'proba_rouge', 'proba_noir', 'proba_vert', 'couleur_juste', 'numero_predit', 'proba_numero', 'numero_juste', 'note_par'].join(';')];
  for (const s of view.spins) {
    lines.push([
      s.i, day(s.at), clock(s.at), lab(s.n), NAME[col(s.n)],
      s.pc ? NAME[s.pc] : '', num(s.pr?.r), num(s.pr?.n), num(s.pr?.v), s.pc ? (s.pc === col(s.n) ? 'oui' : 'non') : '',
      s.pn == null ? '' : lab(s.pn), num(s.pnp), s.pn == null ? '' : (s.pn === s.n ? 'oui' : 'non'), byName(s)
    ].map(v => /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(';'));
  }
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${view.table.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'table'} - historique.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

/* ================================================================ prédiction */

const odds = score => Math.round(Math.exp(score));

function renderPrediction() {
  const a = view.analysis;
  const pick = a.colorPick;
  $('pick-color').textContent = NAME[pick];
  $('pick-color').className = 'pick-name ' + pick;
  $('pick-color-p').textContent = pc(a.colorProb[pick]);
  $('color-bars').replaceChildren(...['r', 'n', 'v'].map(c =>
    h('div', { class: 'bar' },
      h('span', { text: NAME[c] }),
      h('span', { class: 'track' }, h('span', { class: 'fill ' + c, style: { width: (a.colorProb[c] * 100).toFixed(2) + '%' } })),
      h('b', { text: pc(a.colorProb[c]) }))));

  const run = a.current && a.current.color !== 'v' ? ` Série en cours : ${a.current.length} × ${NAME[a.current.color].toLowerCase()}.` : '';
  let basis;
  if (a.basis.kind === 'none') basis = 'Aucun tour noté : la prédiction donne les chances réelles de la roulette.';
  else if (a.edge.color.level === 'none') {
    basis = 'Aucune stratégie ne prévoit mieux que le hasard sur cette table pour l\'instant : la prédiction reste proche des chances réelles, les petits écarts ne sont pas un avantage.' + run;
  } else {
    basis = `La prédiction suit surtout « ${a.basis.label} » (${pc(a.basis.weight, 0)} du poids), qui prévoit mieux que le hasard sur les derniers tours de cette table.` + run;
  }
  $('basis').textContent = basis;

  const top = a.top;
  const best = chip(top[0].n, 'xl');
  best.id = 'pick-num';
  $('pick-num').replaceWith(best);
  $('pick-num-p').textContent = pc(top[0].p, 2);
  $('top').replaceChildren(...top.slice(1).map(t => h('li', {}, chip(t.n), h('b', { text: pc(t.p, 2) }))));
}

/* ================================================================ statistiques */

const FAIR_CHANGE = 18 / 38;

function renderStats() {
  const { analysis: a, accuracy: acc } = view;

  const kpis = [
    ['Couleur juste', acc.cases ? pc(acc.color / acc.cases) : '—', acc.cases ? `${acc.color}/${acc.cases} · hasard 47,4\u202f%` : 'Dès le premier tour'],
    ['Numéro juste', acc.cases ? pc(acc.number / acc.cases) : '—', acc.cases ? `${acc.number}/${acc.cases} · hasard 2,6\u202f%` : ''],
    ['Couleurs ratées d\'affilée', acc.cases ? String(acc.missRun) : '—', acc.cases ? `record : ${acc.worstMissRun}` : ''],
    ['Tours notés', String(a.total), a.longest ? `série record : ${a.longest.length}\u00a0×\u00a0${NAME[a.longest.color].toLowerCase()}` : '']
  ];
  $('kpis').replaceChildren(...kpis.map(([label, value, sub]) =>
    h('div', { class: 'kpi' }, h('span', { class: 'k', text: label }), h('span', { class: 'big', text: value }), sub ? h('small', { text: sub }) : null)));

  const note = $('miss-note');
  if (acc.worstMissRun >= 3) {
    const rare = acc.worstChance < 0.05;
    note.className = 'verdict ' + (rare ? 'warn' : 'info');
    note.textContent = `Record : ${acc.worstMissRun} couleurs ratées d'affilée sur ${acc.cases} prédictions. Avec une roulette équitable, la chance de voir une série aussi longue en ${acc.cases} tours est de ${pc(acc.worstChance, 0)} : `
      + (rare ? 'c\'est rare, la table a peut-être un biais (ou beaucoup de malchance).' : 'c\'est normal.')
      + ` En moyenne, 7 erreurs d'affilée arrivent une fois tous les ${acc.everyMisses} tours.`;
  } else {
    note.className = 'verdict info';
    note.textContent = `Même la meilleure couleur rate plus d'une fois sur deux (52,6 %) : des séries d'erreurs sont normales. En moyenne, 7 erreurs d'affilée arrivent une fois tous les ${acc.everyMisses} tours.`;
  }

  // Stratégies
  const e = a.edge.color, el = $('edge');
  if (!a.total) {
    el.className = 'verdict info';
    el.textContent = 'Les stratégies seront testées dès les premiers tours notés.';
  } else if (e.level === 'none') {
    el.className = 'verdict ok';
    el.textContent = 'Aucun avantage détecté : sur les derniers tours, aucune stratégie ne prévoit la couleur mieux que le hasard. C\'est ce qu\'on attend d\'une roulette équitable.';
  } else {
    const lead = a.experts.find(x => x.key === a.basis.lead);
    el.className = 'verdict warn';
    el.textContent = `${e.level === 'strong' ? 'Avantage net' : 'Avantage probable'} : « ${lead.label} » prévoit mieux que le hasard sur les derniers tours (environ ${odds(e.score)} contre 1). ${e.level === 'strong' ? '' : 'À confirmer avec plus de tours.'}`;
  }
  const expertList = (list, chance) => {
    const sorted = list.slice().sort((x, y) => y.weight - x.weight);
    return sorted.map((x, i) => h('li', { class: 'expert' + (i === 0 && a.total ? ' lead' : ''), title: x.desc },
      h('div', { class: 'ex-top' }, h('strong', { text: x.label }), h('b', { text: pc(x.weight, 0) })),
      h('span', { class: 'wbar' }, h('i', { style: { width: (x.weight * 100).toFixed(1) + '%' } })),
      h('small', { text: x.cases ? `Juste ${pc(x.rate, 1)} (${x.hits}/${x.cases}) · hasard ${chance}` : x.desc }),
      x.cases ? h('small', { class: 'desc', text: x.desc }) : null));
  };
  $('experts').replaceChildren(...expertList(a.experts, '47,4\u202f%'));
  $('num-experts').replaceChildren(...expertList(a.numberExperts, '2,6\u202f%'));

  // Séries
  $('streaks').replaceChildren(...a.streaks.map(s => {
    let tag;
    if (s.cases < 30) tag = h('span', { class: 'tag', text: 'Peu de cas' });
    else if (!s.significant) tag = h('span', { class: 'tag flat', text: 'Hasard' });
    else if (s.z > 0) tag = h('span', { class: 'tag up', text: 'Change +' });
    else tag = h('span', { class: 'tag down', text: 'Change −' });
    return h('tr', {},
      h('td', { 'data-l': 'Série', title: `Après ${plural(s.length, 'tour')}${s.orMore ? ' ou plus' : ''} de la même couleur`, text: `${s.length}${s.orMore ? '+' : ''}` }),
      h('td', { 'data-l': 'Cas', text: String(s.cases) }),
      h('td', { 'data-l': 'La couleur change' },
        h('span', { class: 'mb' },
          h('i', { style: { width: ((s.otherRate ?? 0) * 100).toFixed(1) + '%' } }),
          h('u', { style: { left: (FAIR_CHANGE * 100).toFixed(1) + '%' } })),
        s.otherRate == null ? '—' : pc(s.otherRate, 0)),
      h('td', { 'data-l': 'Verdict' }, tag));
  }));
  const enough = a.streaks.filter(s => s.cases >= 30);
  const up = a.streaks.filter(s => s.length >= 2 && s.significant && s.z > 0);
  const v = $('streak-verdict');
  if (up.length) {
    v.className = 'verdict warn';
    v.textContent = `Ici, la couleur change plus souvent que le hasard après une série de ${up.map(s => s.length + (s.orMore ? ' ou plus' : '')).join(', ')}. La stratégie « Changement après une série » en profite.`;
  } else if (enough.length >= 2) {
    v.className = 'verdict ok';
    v.textContent = 'Rien ne montre que les séries changent les chances : après une série, la couleur change à peu près 47 % du temps, comme sur une roulette équitable.';
  } else {
    v.className = 'verdict info';
    v.textContent = 'Il faut encore des tours pour juger l\'effet des séries (au moins 30 cas par longueur).';
  }

  // Numéros
  const f = a.fairness, fe = $('fairness');
  if (!f.ready) {
    fe.className = 'verdict info';
    fe.textContent = `Pas encore assez de tours pour juger les numéros : il en faut ${f.needed}, encore ${f.missing}.`;
  } else if (f.p >= 0.01) {
    fe.className = 'verdict ok';
    fe.textContent = `Les numéros sortent comme sur une roulette équitable (test du khi², p = ${nf(f.p, 2)}).`;
  } else {
    fe.className = 'verdict warn';
    fe.textContent = `Écart inhabituel : certains numéros sortent plus que le hasard ne l'explique d'habitude (p ${f.p < 0.001 ? '< 0,001' : '= ' + nf(f.p, 3)}).`;
  }
  const idx = [...Array(NB).keys()];
  const hot = idx.filter(n => a.counts[n]).sort((x, y) => a.counts[y] - a.counts[x]).slice(0, 8);
  $('hot').replaceChildren(...(hot.length
    ? hot.map(n => h('li', {}, chip(n, 'sm'), h('span', { text: '×' + a.counts[n] })))
    : [h('li', { class: 'mute', text: 'Rien noté pour l\'instant.' })]));
  const gap = n => (a.gaps[n] == null ? Infinity : a.gaps[n]);
  const cold = a.total ? idx.slice().sort((x, y) => gap(y) - gap(x)).slice(0, 8) : [];
  $('cold').replaceChildren(...(cold.length
    ? cold.map(n => {
      const g = gap(n);
      return h('li', { title: g === Infinity ? 'Jamais sorti' : `Absent depuis ${plural(g, 'tour')}` }, chip(n, 'sm'), h('span', { text: g === Infinity ? 'jamais' : String(g) }));
    })
    : [h('li', { class: 'mute', text: 'Rien noté pour l\'instant.' })]));
}

/* ================================================================ paramètres */

let spotList = null;
async function loadSpots() {
  try { spotList = (await api('/api/map')).spots.map(s => ({ id: s.id, number: s.number })); }
  catch { spotList = []; }
}

async function patch(body) { apply(await api('/api/tables/' + id, 'PATCH', body)); }

$('name-form').addEventListener('submit', async e => {
  e.preventDefault();
  const body = { name: $('name-input').value };
  if ($('spot-select').value && $('spot-select').value !== view.table.spot?.id) body.spot = $('spot-select').value;
  try { await patch(body); toast('Table enregistrée.'); }
  catch (err) { toast(err.message); }
});

$('vis-choices').append(...Object.entries(VIS).map(([key, v]) =>
  h('label', { class: 'choice' },
    h('input', { type: 'radio', name: 'visibility', value: key }),
    h('strong', { text: v.label }),
    h('span', { text: v.desc }))));
$('vis-choices').addEventListener('change', async e => {
  if (e.target.name !== 'visibility') return;
  try {
    await patch({ visibility: e.target.value });
    toast(`La table est maintenant « ${VIS[e.target.value].label} ».`);
  } catch (err) { toast(err.message); renderParams(); }
});

$('copy-code').addEventListener('click', async () => {
  toast(await copyText(formatCode(view.table.code)) ? 'Code copié.' : 'Copie impossible : recopie le code à la main.');
});
$('copy-link').addEventListener('click', async () => {
  const link = `${location.origin}/rejoindre/${formatCode(view.table.code)}`;
  toast(await copyText(link) ? 'Lien copié.' : link);
});
confirmButton($('new-code'), 'Confirmer : nouveau code', async () => {
  apply(await api(`/api/tables/${id}/code`, 'POST'));
  toast('Nouveau code créé. L\'ancien ne marche plus ; les membres gardent leur accès.');
});
confirmButton($('clear-btn'), 'Confirmer : effacer tous les tours', async () => {
  apply(await api(`/api/tables/${id}/spins`, 'DELETE'));
  toast('Tous les tours ont été effacés.');
});
confirmButton($('delete-btn'), 'Confirmer la suppression', async () => {
  await api('/api/tables/' + id, 'DELETE');
  location.href = '/tables';
});
confirmButton($('leave-btn'), 'Confirmer : quitter la table', async () => {
  await api(`/api/tables/${id}/members/${me.id}`, 'DELETE');
  location.href = '/tables';
});

function renderParams() {
  const { table: t, me: rights, members } = view;
  const manage = rights.canManage;

  // Code de partage
  $('share-card').hidden = !(t.visibility === 'code' && t.code);
  $('share-code').textContent = formatCode(t.code);
  $('new-code').hidden = !rights.isOwner;
  $('share-text').textContent = rights.isOwner
    ? 'Donne ce code aux personnes qui doivent rejoindre la table. Elles le tapent dans « Rejoindre », en haut de la page, ou ouvrent le lien.'
    : 'Tu peux donner ce code à d\'autres personnes pour qu\'elles rejoignent la table.';

  // Nom et emplacement
  $('name-form').hidden = !manage;
  if (manage) {
    if (document.activeElement !== $('name-input')) $('name-input').value = t.name;
    if (spotList) {
      const sel = $('spot-select');
      const opts = spotList.map(s => h('option', { value: s.id, text: `Emplacement n°${s.number}` }));
      if (!t.spot) opts.unshift(h('option', { value: '', text: 'Sans emplacement' }));
      sel.replaceChildren(...opts);
      sel.value = t.spot?.id || '';
    }
  }

  // Partage
  $('vis-card').hidden = !manage;
  for (const input of document.querySelectorAll('input[name=visibility]')) {
    input.checked = input.value === t.visibility;
    input.disabled = !rights.isOwner;
  }
  $('vis-note').textContent = rights.isOwner
    ? 'Repasser la table en « Privée » la cache aux membres sans les retirer : ils la retrouvent si elle repasse « Avec code ».'
    : 'Seul le propriétaire peut changer le partage. En tant qu\'administrateur, tu peux modérer cette table publique.';

  // Membres
  $('members-card').hidden = t.visibility !== 'code' && !members.length;
  const rows = [h('li', {}, h('span', { class: 'name' }, avatar(t.owner, 30), t.owner.username), h('span', { class: 'tag', text: 'Propriétaire' }))];
  for (const m of members) {
    const li = h('li', {},
      h('span', { class: 'name' }, avatar(m, 30), m.username + (m.id === me.id ? ' (toi)' : '')),
      h('span', { class: 'mute small', text: `a rejoint le ${time(m.joinedAt)}` }));
    if (manage) {
      const btn = h('button', { type: 'button', class: 'danger', text: 'Retirer' });
      confirmButton(btn, 'Confirmer', async () => {
        apply(await api(`/api/tables/${id}/members/${m.id}`, 'DELETE'));
        toast(`${m.username} n'a plus accès à la table.`);
      });
      li.append(btn);
    }
    rows.push(li);
  }
  if (!members.length) rows.push(h('li', { class: 'mute', text: 'Personne n\'a encore rejoint la table avec le code.' }));
  $('members').replaceChildren(...rows);

  // Lecture seule
  $('readonly').hidden = manage;
  $('ro-owner').textContent = t.owner.username;
  $('leave-box').hidden = !rights.isMember;
  $('delete-box').hidden = !manage;
}

/* ================================================================ chargement et direct */

function apply(v) {
  view = v;
  renderHead();
  renderBoard();
  renderHistory();
  renderPrediction();
  renderStats();
  renderParams();
}

let busy = false;
async function refresh(force = false) {
  if (busy || !view) return;
  busy = true;
  try {
    const d = await api(`/api/tables/${id}` + (force ? '' : `?rev=${view.table.rev}`));
    if (!d.unchanged) apply(d);
  } catch (err) {
    if (err.status === 404) gone('revoked');
  } finally { busy = false; }
}

function gone(kind) {
  toast(kind === 'deleted' ? 'Cette table a été supprimée.' : 'Tu n\'as plus accès à cette table.');
  setTimeout(() => { location.href = '/tables'; }, 1600);
}

const ctx = await startPage({
  active: 'tables',
  tableId: id,
  update: d => { if (view && d.rev !== view.table.rev) refresh(); },
  // L'admin a changé les réglages (délai, taille de l'historique, prédiction) : on recharge.
  config: () => refresh(true),
  gone,
  status: on => {
    connected = on;
    const el = $('live');
    if (el) { el.className = 'live ' + (on ? 'on' : 'off'); el.textContent = on ? 'En direct' : 'Reconnexion…'; }
  }
});
me = ctx.user;
const first = await api('/api/tables/' + id);
if (first.me.canManage) await loadSpots();
apply(first);
