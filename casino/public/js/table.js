// Page d'une table : trois onglets dans la même page (Jeu, Statistiques, Paramètres),
// pour passer de l'un à l'autre instantanément.

import {
  $, h, api, toast, startPage, icon, avatar, chip, visBadge, spotBadge, confirmButton, copyText,
  lab, col, NAME, NB, ZZ, VIS, pc, nf, plural, time, formatCode
} from './common.js';

const id = location.pathname.split('/')[2];
let view = null;
let me = null;
let connected = false;

/* ================================================================ onglets */

const TABS = ['jeu', 'stats', 'params'];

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
  document.title = `${t.name} · Casino`;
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

/* ================================================================ jeu */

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

function renderGame() {
  const { spins, analysis: a, accuracy } = view;

  const last = spins[spins.length - 1];
  const lastChip = last ? chip(last.n, 'xl') : h('span', { class: 'chip xl none', text: '–' });
  lastChip.id = 'last-chip';
  $('last-chip').replaceWith(lastChip);
  $('last-color').textContent = last ? `${lab(last.n)} · ${NAME[col(last.n)]}` : 'Aucun tour noté';
  $('last-meta').textContent = last ? `ajouté par ${last.mine ? 'toi' : last.by}, ${time(last.at)}` : 'Clique sur le premier numéro sorti.';
  $('spin-undo').disabled = !last || (!last.mine && !view.me.canManage);
  $('count').textContent = a.total > spins.length ? `${spins.length} derniers sur ${a.total} tours` : `${plural(a.total, 'tour')} noté${a.total > 1 ? 's' : ''}`;
  startCooldown(view.cooldown, view.cooldownMs);

  for (const [n, btn] of boardButtons) {
    btn.querySelector('small').textContent = '×' + a.counts[n];
    btn.classList.toggle('last', a.last === n);
    btn.title = `${lab(n)} : sorti ${a.counts[n]} fois · prochain tour ${pc(a.numberProb[n], 2)}`;
  }

  $('hist').replaceChildren(...spins.slice(-60).reverse().map(s =>
    h('li', { title: `${lab(s.n)}, ajouté par ${s.mine ? 'toi' : s.by}, ${time(s.at)}` }, chip(s.n))));

  const pick = a.colorPick;
  $('pick-color').textContent = NAME[pick];
  $('pick-color').className = 'pick-name ' + pick;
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

/* ================================================================ statistiques */

const FAIR_CHANGE = 18 / 38;
const HEADS = ['Série', 'Cas notés', 'La couleur change', 'Même couleur', 'Vert', 'Verdict'];

function renderStats() {
  const { analysis: a, accuracy } = view;

  const kpis = [
    ['Tours notés', String(a.total), a.total ? '' : 'Note des tours dans l\'onglet Jeu.'],
    ['Couleur prédite juste', accuracy.cases ? pc(accuracy.color / accuracy.cases) : '—', accuracy.cases ? `${accuracy.color} sur ${accuracy.cases} · hasard ≈ 47 %` : 'Pas encore de prédiction'],
    ['Numéro prédit juste', accuracy.cases ? pc(accuracy.number / accuracy.cases) : '—', accuracy.cases ? `${accuracy.number} sur ${accuracy.cases} · hasard ≈ 2,6 %` : ''],
    ['Plus longue série', a.longest ? `${a.longest.length} × ${NAME[a.longest.color].toLowerCase()}` : '—', a.current ? `En cours : ${a.current.length} × ${NAME[a.current.color].toLowerCase()}` : '']
  ];
  $('kpis').replaceChildren(...kpis.map(([label, value, sub]) =>
    h('div', { class: 'kpi' }, h('span', { class: 'k', text: label }), h('span', { class: 'big', text: value }), sub ? h('small', { text: sub }) : null)));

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
  renderGame();
  renderStats();
  renderParams();
}

let busy = false;
async function refresh() {
  if (busy || !view) return;
  busy = true;
  try {
    const d = await api(`/api/tables/${id}?rev=${view.table.rev}`);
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
