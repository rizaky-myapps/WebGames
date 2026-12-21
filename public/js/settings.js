// Réglages du site (admin) : formulaire construit à partir de la liste des réglages du serveur,
// enregistré dans config.json.

import { $, h, api, toast, startPage, nf } from './common.js';

let data = null;   // { values, defaults, schema, file }
const inputs = new Map(); // "section.cle" -> { input, field, box }

const show = v => (typeof v === 'number' ? nf(v, Number.isInteger(v) ? 0 : 1) : v);

function build() {
  inputs.clear();
  $('cfg-file').textContent = data.file;
  $('cfg-sections').replaceChildren(...data.schema.map(section =>
    h('fieldset', { class: 'card cfg-card' },
      h('legend', { class: 'sr-only', text: section.title }),
      h('h2', { 'aria-hidden': 'true', text: section.title }),
      ...section.fields.map(f => {
        const key = `${section.key}.${f.key}`;
        const fid = 'cfg-' + key.replace('.', '-');
        const input = f.type === 'text'
          ? h('input', { id: fid, type: 'text', maxlength: String(f.max) })
          : h('input', {
            id: fid, type: 'number', inputmode: f.type === 'int' ? 'numeric' : 'decimal',
            min: String(f.min), max: String(f.max), step: String(f.step || 1)
          });
        const box = h('div', { class: 'cfg-field' },
          h('label', { for: fid, text: f.label }),
          h('div', { class: 'cfg-input' }, input, f.unit ? h('span', { class: 'cfg-unit', text: f.unit }) : null),
          h('p', { class: 'hint' },
            f.help ? f.help + ' ' : '',
            h('span', { class: 'cfg-def', text: `Par défaut : ${show(data.defaults[section.key][f.key])}${f.unit ? ' ' + f.unit : ''}${f.type !== 'text' ? ` (de ${show(f.min)} à ${show(f.max)})` : ''}.` })));
        input.addEventListener('input', () => markChanged());
        inputs.set(key, { input, field: f, box, section: section.key });
        return box;
      }))));
  fill(data.values);
}

function fill(values) {
  for (const [, x] of inputs) x.input.value = String(values[x.section][x.field.key]);
  markChanged();
}

function current() {
  const out = {};
  for (const [, x] of inputs) {
    out[x.section] ||= {};
    const raw = x.input.value.trim();
    out[x.section][x.field.key] = x.field.type === 'text' ? raw : (raw === '' ? '' : Number(raw.replace(',', '.')));
  }
  return out;
}

function markChanged() {
  let changed = 0;
  const now = current();
  for (const [, x] of inputs) {
    const diff = String(now[x.section][x.field.key]) !== String(data.values[x.section][x.field.key]);
    x.box.classList.toggle('changed', diff);
    x.box.classList.remove('bad');
    if (diff) changed++;
  }
  $('cfg-save').disabled = !changed;
  $('cfg-reset').disabled = !changed;
  $('cfg-save').textContent = changed ? `Enregistrer (${changed})` : 'Enregistré';
}

$('cfg-form').addEventListener('submit', async e => {
  e.preventDefault();
  $('cfg-err').textContent = '';
  try {
    const r = await api('/api/config', 'PUT', { values: current() });
    data.values = r.values;
    fill(r.values);
    toast('Réglages enregistrés dans ' + data.file + '.');
  } catch (err) {
    $('cfg-err').textContent = err.message;
    for (const key of Object.keys(err.data?.fields || {})) {
      const x = inputs.get(key);
      if (x) { x.box.classList.add('bad'); }
    }
    const first = Object.keys(err.data?.fields || {}).map(k => inputs.get(k)).find(Boolean);
    first?.input.focus();
  }
});

$('cfg-reset').addEventListener('click', () => { $('cfg-err').textContent = ''; fill(data.values); });
$('cfg-defaults').addEventListener('click', () => {
  $('cfg-err').textContent = '';
  // Les champs différents des valeurs enregistrées sont marqués.
  fill(data.defaults);
  toast('Valeurs par défaut remises dans le formulaire : enregistre pour les appliquer.');
});

await startPage({
  active: 'settings',
  // Un autre admin (ou une modification du fichier) a changé les réglages : on recharge si rien n'est en cours.
  config: async () => {
    if ([...inputs.values()].some(x => x.box.classList.contains('changed'))) return;
    data = await api('/api/config');
    fill(data.values);
  }
});
data = await api('/api/config');
build();
