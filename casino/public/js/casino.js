// Page « Plan du casino » : les emplacements des tables de roulette, placés par l'admin.
// Une table se crée toujours depuis un emplacement.

import {
  $, h, api, toast, startPage, icon, avatar, chip, visBadge, spotBadge, dialog, confirmButton,
  pickFile, prepareImage, putImage, VIS, plural, ago
} from './common.js';

let data = null;       // réponse de /api/map
let selected = null;   // id de l'emplacement choisi
let editing = false;

const spotById = id => data?.spots.find(s => s.id === id) || null;

/* ------------------------------------------------------------ plan */

function renderMap() {
  const map = $('map');
  const img = data.image;
  map.classList.toggle('empty', !img);
  map.classList.toggle('editing', editing);
  const kids = [];
  if (img) kids.push(h('img', { class: 'plan', src: img.url, alt: 'Plan de l\'intérieur du casino', draggable: 'false' }));
  else {
    kids.push(h('div', { class: 'map-empty-msg' }, h('div', {},
      h('strong', { text: 'Pas encore de plan' }),
      h('span', { text: data.canEdit ? 'Clique sur « Modifier le plan » pour ajouter l\'image du casino et placer les tables.' : 'L\'administrateur n\'a pas encore ajouté l\'image du casino.' }))));
  }
  for (const s of data.spots) {
    const btn = h('button', {
      type: 'button',
      class: 'spot' + (s.id === selected ? ' sel' : '') + (s.tables.length ? ' has' : ''),
      'data-count': String(s.tables.length),
      'data-id': s.id,
      'aria-label': `Emplacement n°${s.number}, ${plural(s.tables.length, 'table')}`,
      'aria-pressed': String(s.id === selected),
      style: { '--x': String(s.x), '--y': String(s.y) },
      text: String(s.number)
    });
    wireSpot(btn, s);
    kids.push(btn);
  }
  map.replaceChildren(...kids);

  $('spot-strip').replaceChildren(...data.spots.map(s => h('button', {
    type: 'button', class: s.id === selected ? 'sel' : '', 'aria-pressed': String(s.id === selected),
    title: plural(s.tables.length, 'table'), onclick: () => select(s.id), text: 'n°' + s.number
  })));
}

function select(id) {
  selected = selected === id && !editing ? null : id;
  renderMap();
  renderPanel();
}

// Clic sur un emplacement : le choisir. En mode modification : le faire glisser.
function wireSpot(btn, s) {
  let start = null;
  btn.addEventListener('pointerdown', e => {
    if (!editing || e.button !== 0) return;
    e.preventDefault();
    btn.setPointerCapture(e.pointerId);
    start = { x: e.clientX, y: e.clientY, moved: false };
  });
  btn.addEventListener('pointermove', e => {
    if (!start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) start.moved = true;
    if (!start.moved) return;
    btn.classList.add('dragging');
    const p = mapPoint(e);
    btn.style.setProperty('--x', String(p.x));
    btn.style.setProperty('--y', String(p.y));
  });
  btn.addEventListener('pointerup', async e => {
    if (!start) return;
    const moved = start.moved;
    start = null;
    btn.classList.remove('dragging');
    if (!moved) return select(s.id);
    const p = mapPoint(e);
    try { setData((await api('/api/map/spots/' + s.id, 'PATCH', p)).map); selected = s.id; renderMap(); renderPanel(); }
    catch (err) { toast(err.message); renderMap(); }
  });
  btn.addEventListener('click', e => {
    e.stopPropagation();
    if (!editing) select(s.id);
  });
}

function mapPoint(e) {
  const r = $('map').getBoundingClientRect();
  const clamp = v => Math.min(100, Math.max(0, v));
  return { x: Math.round(clamp((e.clientX - r.left) / r.width * 100) * 100) / 100, y: Math.round(clamp((e.clientY - r.top) / r.height * 100) * 100) / 100 };
}

// Mode modification : un clic sur une zone vide du plan ajoute un emplacement.
$('map').addEventListener('click', async e => {
  if (!editing || e.target.closest('.spot')) return;
  try {
    const d = await api('/api/map/spots', 'POST', mapPoint(e));
    setData(d.map);
    selected = d.spot.id;
    renderMap();
    renderPanel();
    toast(`Emplacement n°${d.spot.number} ajouté.`);
  } catch (err) { toast(err.message); }
});

/* ------------------------------------------------------------ panneau de droite */

function tableItem(t) {
  return h('li', {}, h('a', { class: 'mini', href: '/tables/' + t.id },
    t.last != null ? chip(t.last, 'sm') : h('span', { class: 'chip sm none', text: '–' }),
    h('div', {},
      h('strong', { text: t.name }),
      h('small', { text: `${t.mine ? 'à toi' : 'par ' + t.owner.username} · ${plural(t.count, 'tour')}${t.lastAt ? ' · ' + ago(t.lastAt) : ''}` })),
    visBadge(t.visibility)));
}

function renderPanel() {
  const panel = $('spot-panel');
  const s = spotById(selected);

  if (!s) {
    const tables = data.spots.reduce((k, x) => k + x.tables.length, 0) + data.loose.length;
    const kids = [
      h('h2', {}, icon('pin'), 'Choisis un emplacement'),
      h('p', { class: 'mute', text: data.spots.length
        ? 'Clique sur un numéro du plan pour voir ses tables ou créer la tienne.'
        : (data.canEdit ? 'Aucun emplacement : passe en mode modification et clique sur le plan pour placer les tables du casino.' : 'L\'administrateur n\'a pas encore placé les tables du casino.') }),
      h('p', { class: 'small mute', text: `${plural(data.spots.length, 'emplacement')} · ${plural(tables, 'table')} visible${tables > 1 ? 's' : ''} pour toi` })
    ];
    if (data.loose.length) {
      kids.push(h('div', { class: 'divider' }), h('h3', { text: 'Sans emplacement' }),
        h('p', { class: 'small mute', text: 'Ces tables ne sont rattachées à aucun numéro. Leur propriétaire peut leur en choisir un dans Paramètres.' }),
        h('ul', { class: 'mini-list' }, ...data.loose.map(tableItem)));
    }
    panel.replaceChildren(...kids);
    return;
  }

  const head = h('div', { class: 'spot-head' }, spotBadge(s), h('div', {},
    h('h2', { text: `Emplacement n°${s.number}` }),
    h('p', { text: s.tables.length ? `${plural(s.tables.length, 'table')} visible${s.tables.length > 1 ? 's' : ''} pour toi` : 'Aucune table visible pour l\'instant' })));

  if (editing) {
    const input = h('input', { type: 'number', min: 1, max: 999, value: String(s.number), id: 'spot-number' });
    const save = h('button', { type: 'submit', class: 'gold', text: 'Enregistrer' });
    const form = h('form', {}, h('label', { for: 'spot-number', text: 'Numéro de l\'emplacement' }), h('div', { class: 'row' }, input, save));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      try { setData((await api('/api/map/spots/' + s.id, 'PATCH', { number: Number(input.value) })).map); renderMap(); renderPanel(); toast('Numéro enregistré.'); }
      catch (err) { toast(err.message); }
    });
    const del = h('button', { type: 'button', class: 'danger' }, icon('trash'), 'Supprimer l\'emplacement');
    confirmButton(del, 'Confirmer la suppression', async () => {
      setData((await api('/api/map/spots/' + s.id, 'DELETE')).map);
      selected = null;
      renderMap();
      renderPanel();
      toast('Emplacement supprimé.');
    });
    panel.replaceChildren(head, form,
      h('p', { class: 'hint', text: 'Fais glisser le numéro sur le plan pour le déplacer.' }),
      h('div', { class: 'divider' }),
      h('p', { class: 'small mute', text: s.tables.length ? 'Les tables de cet emplacement passeront « sans emplacement ».' : 'Aucune table n\'est rattachée à cet emplacement.' }),
      del);
    return;
  }

  const create = h('button', { type: 'button', class: 'gold create-btn', onclick: () => openCreate(s) }, icon('plus'), 'Créer une table ici');
  panel.replaceChildren(head, create,
    s.tables.length
      ? h('ul', { class: 'mini-list' }, ...s.tables.map(tableItem))
      : h('p', { class: 'hint', text: 'Personne n\'a encore de table visible ici. Crée la tienne pour noter les numéros de cette roulette.' }));
}

/* ------------------------------------------------------------ création d'une table */

let createDlg = null;
let createSpot = null;

function openCreate(s) {
  createSpot = s;
  if (!createDlg) {
    const err = h('p', { class: 'err', role: 'alert' });
    const form = h('form', { autocomplete: 'off' },
      h('h2', { id: 'create-title' }),
      h('p', { class: 'mute', id: 'create-sub' }),
      h('label', { for: 'create-name', text: 'Nom de la table' }),
      h('input', { id: 'create-name', maxlength: 40 }),
      h('label', { text: 'Partage' }),
      h('fieldset', { class: 'choices' }, h('legend', { class: 'sr-only', text: 'Partage de la table' }),
        ...Object.entries(VIS).map(([key, v], i) => h('label', { class: 'choice' },
          h('input', { type: 'radio', name: 'create-visibility', value: key, checked: i === 0 }),
          h('strong', { text: v.label }),
          h('span', { text: v.desc })))),
      err,
      h('div', { class: 'dlg-actions' },
        h('button', { type: 'button', class: 'quiet', onclick: () => createDlg.close(), text: 'Annuler' }),
        h('button', { type: 'submit', class: 'gold' }, icon('plus'), 'Créer la table')));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      err.textContent = '';
      const visibility = form.querySelector('input[name=create-visibility]:checked')?.value || 'private';
      try {
        const d = await api('/api/tables', 'POST', { spot: createSpot.id, name: $('create-name').value, visibility });
        // Une table « Avec code » s'ouvre sur ses paramètres, où le code est affiché.
        if (visibility === 'code') try { sessionStorage.setItem('tab:' + d.table.id, 'params'); } catch {}
        location.href = '/tables/' + d.table.id;
      } catch (ex) { err.textContent = ex.message; }
    });
    createDlg = dialog(form);
  }
  $('create-title').replaceChildren(spotBadge(s), 'Nouvelle table');
  $('create-sub').textContent = `Elle sera rattachée à l'emplacement n°${s.number} du casino.`;
  $('create-name').value = '';
  $('create-name').placeholder = `Table n°${s.number}`;
  createDlg.querySelector('.err').textContent = '';
  createDlg.showModal();
  $('create-name').focus();
}

/* ------------------------------------------------------------ modification du plan (admin) */

function setEditing(on) {
  editing = on;
  $('edit-bar').hidden = !on;
  $('edit-toggle').hidden = on;
  renderMap();
  renderPanel();
}

$('edit-toggle').addEventListener('click', () => setEditing(true));
$('edit-done').addEventListener('click', () => setEditing(false));
$('plan-upload').addEventListener('click', () => pickFile(async file => {
  try {
    toast('Envoi du plan…');
    const blob = await prepareImage(file, { max: 2600, quality: 0.88 });
    setData(await putImage('/api/map/image', blob));
    renderMap();
    toast('Plan enregistré. Les emplacements gardent leur position sur l\'image.');
  } catch (err) { toast(err.message); }
}));
confirmButton($('plan-remove'), 'Confirmer : retirer l\'image', async () => {
  setData(await api('/api/map/image', 'DELETE'));
  renderMap();
  toast('Image du plan retirée.');
});

/* ------------------------------------------------------------ chargement */

function setData(d) {
  data = d;
  if (selected && !spotById(selected)) selected = null;
  $('admin-actions').hidden = !d.canEdit;
  $('plan-remove').hidden = !d.image;
}

async function load() {
  try {
    setData(await api('/api/map'));
    renderMap();
    renderPanel();
  } catch (err) { toast(err.message); }
}

// Mise à jour en direct, sauf pendant que l'admin déplace ou renumérote un emplacement.
const busyEditing = () => editing && (document.querySelector('.spot.dragging') || document.activeElement?.id === 'spot-number');
await startPage({ active: 'casino', map: () => { if (!document.hidden && !busyEditing()) load(); } });
await load();
