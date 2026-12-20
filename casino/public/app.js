'use strict';
{
  /* ------------------------------------------------------------ outils */

  const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const NB = 38, ZZ = 37, FAIR_CHANGE = 18 / 38;
  const $ = id => document.getElementById(id);
  const lab = n => (n === ZZ ? '00' : String(n));
  const col = n => (n === 0 || n === ZZ ? 'v' : RED.has(n) ? 'r' : 'n');
  const NAME = { r: 'Rouge', n: 'Noir', v: 'Vert' };
  const nf = (x, d) => x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pc = (x, d = 1) => nf(x * 100, d) + '\u202f%';
  const plural = (k, w) => `${k} ${w}${k > 1 ? 's' : ''}`;
  const time = iso => new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  // Crée un élément sans jamais interpréter de HTML (les noms viennent des utilisateurs).
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') for (const [sk, sv] of Object.entries(v)) el.style.setProperty(sk, sv);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  }
  const chip = (n, extra = '') => h('span', { class: `chip ${col(n)} ${extra}`.trim(), text: lab(n) });

  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  async function api(path, method = 'GET', body) {
    const opt = { method, headers: {}, credentials: 'same-origin' };
    if (method !== 'GET') {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body || {});
    }
    const r = await fetch(path, opt);
    let data = {};
    try { data = await r.json(); } catch {}
    if (r.status === 401 && path !== '/api/login') { showLogin(); }
    if (!r.ok) throw Object.assign(new Error(data.error || 'Erreur ' + r.status), { status: r.status });
    return data;
  }

  /* ------------------------------------------------------------ état */

  let me = null;
  let tables = [];
  let current = null;  // réponse complète de /api/tables/:id
  let pollTimer = null;
  let pollCount = 0;

  /* ------------------------------------------------------------ connexion */

  function showLogin() {
    me = null;
    clearInterval(pollTimer);
    $('app').hidden = true;
    $('login-view').hidden = false;
    $('login-user').focus();
  }

  $('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    $('login-err').textContent = '';
    try {
      const d = await api('/api/login', 'POST', { username: $('login-user').value, password: $('login-pass').value });
      $('login-pass').value = '';
      enterApp(d.user);
    } catch (err) { $('login-err').textContent = err.message; }
  });

  $('logout').addEventListener('click', async () => {
    try { await api('/api/logout', 'POST'); } catch {}
    showLogin();
  });

  function enterApp(user) {
    me = user;
    $('login-view').hidden = true;
    $('app').hidden = false;
    $('who').textContent = `${user.username}${user.role === 'admin' ? ' (admin)' : ''}`;
    $('pass-user').value = user.username;
    $('nav-users').hidden = user.role !== 'admin';
    document.querySelectorAll('.admin-only').forEach(el => { el.hidden = user.role !== 'admin'; });
    if (user.mustChange) return show('account');
    show('table');
  }

  /* ------------------------------------------------------------ navigation */

  function show(view) {
    if (me?.mustChange && view !== 'account') view = 'account';
    for (const v of ['table', 'users', 'account']) $('view-' + v).hidden = v !== view;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.view === view));
    $('must-change').hidden = !me?.mustChange;
    clearInterval(pollTimer);
    if (view === 'table') loadTables();
    if (view === 'users') loadUsers();
  }
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => show(b.dataset.view)));

  /* ------------------------------------------------------------ tables */

  async function loadTables(selectId) {
    try {
      tables = (await api('/api/tables')).tables;
      if (!tables.length) {
        const d = await api('/api/tables', 'POST', { name: 'Table 1' });
        tables = [{ id: d.table.id, name: d.table.name, count: 0 }];
      }
      let id = selectId || current?.table.id;
      try { id ||= localStorage.getItem('casino-table'); } catch {}
      if (!tables.some(t => t.id === id)) id = tables[0].id;
      renderTableSelect(id);
      await openTable(id);
    } catch (err) { toast(err.message); }
  }

  function renderTableSelect(id) {
    $('table-select').replaceChildren(...tables.map(t =>
      h('option', { value: t.id, selected: t.id === id, text: `${t.name} (${t.count})` })));
  }

  async function openTable(id) {
    clearInterval(pollTimer);
    try { localStorage.setItem('casino-table', id); } catch {}
    current = await api('/api/tables/' + id);
    renderTable();
    pollTimer = setInterval(poll, 3000);
  }

  async function poll() {
    if (!current || document.hidden || $('view-table').hidden) return;
    try {
      const d = await api(`/api/tables/${current.table.id}?rev=${current.table.rev}`);
      if (!d.unchanged) { current = d; renderTable(); }
      if (++pollCount % 5 === 0) {
        tables = (await api('/api/tables')).tables;
        if (tables.some(t => t.id === current.table.id)) renderTableSelect(current.table.id);
        else loadTables();
      }
    } catch (err) {
      if (err.status === 404) { toast('Cette table a été supprimée.'); current = null; loadTables(); }
    }
  }

  function applyView(d) {
    current = d;
    const t = tables.find(x => x.id === d.table.id);
    if (t) { t.count = d.analysis.total; t.name = d.table.name; }
    renderTableSelect(d.table.id);
    renderTable();
  }

  $('table-select').addEventListener('change', e => openTable(e.target.value).catch(err => toast(err.message)));

  $('table-new').addEventListener('click', async () => {
    try {
      const d = await api('/api/tables', 'POST', {});
      tables.push({ id: d.table.id, name: d.table.name, count: 0 });
      renderTableSelect(d.table.id);
      await openTable(d.table.id);
      $('table-name').focus();
      $('table-name').select();
    } catch (err) { toast(err.message); }
  });

  let renameTimer;
  $('table-name').addEventListener('input', () => {
    clearTimeout(renameTimer);
    renameTimer = setTimeout(async () => {
      if (!current) return;
      try { applyView(await api('/api/tables/' + current.table.id, 'PATCH', { name: $('table-name').value })); } catch (err) { toast(err.message); }
    }, 500);
  });

  // Les actions qui effacent demandent un deuxième clic pour confirmer.
  function confirmButton(btn, label, confirmLabel, action) {
    let armed = null;
    btn.addEventListener('click', async () => {
      if (!armed) {
        btn.textContent = confirmLabel;
        armed = setTimeout(() => { armed = null; btn.textContent = label; }, 4000);
        return;
      }
      clearTimeout(armed); armed = null; btn.textContent = label;
      try { await action(); } catch (err) { toast(err.message); }
    });
  }

  confirmButton($('table-clear'), 'Vider la table', 'Confirmer : tout effacer', async () => {
    applyView(await api(`/api/tables/${current.table.id}/spins`, 'DELETE'));
    toast('Table vidée.');
  });
  confirmButton($('table-delete'), 'Supprimer la table', 'Confirmer la suppression', async () => {
    await api('/api/tables/' + current.table.id, 'DELETE');
    current = null;
    toast('Table supprimée.');
    await loadTables();
  });

  /* ------------------------------------------------------------ saisie */

  async function addSpin(value) {
    if (!current) return;
    $('spin-err').textContent = '';
    try {
      applyView(await api(`/api/tables/${current.table.id}/spins`, 'POST', { n: value }));
    } catch (err) { $('spin-err').textContent = err.message; }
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
    if (!current) return;
    try { applyView(await api(`/api/tables/${current.table.id}/spins/last`, 'DELETE')); } catch (err) { toast(err.message); }
  });

  // Tapis : 00 et 0 à gauche (en haut sur téléphone), puis 3 rangées de 12.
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

  /* ------------------------------------------------------------ affichage */

  function renderTable() {
    if (!current) return;
    const { table, spins, analysis: a, accuracy } = current;
    if (document.activeElement !== $('table-name')) $('table-name').value = table.name;

    // Dernier numéro
    const lastSpin = spins[spins.length - 1];
    const lastChip = lastSpin ? chip(lastSpin.n, 'xl') : h('span', { class: 'chip xl empty', text: '–' });
    lastChip.id = 'last-chip';
    $('last-chip').replaceWith(lastChip);
    $('last-color').textContent = lastSpin ? NAME[col(lastSpin.n)] : 'Aucun tour noté';
    $('last-meta').textContent = lastSpin ? ` · ajouté par ${lastSpin.by}, ${time(lastSpin.at)}` : '';
    $('spin-undo').disabled = !lastSpin;
    $('count').textContent = a.total > spins.length ? `${spins.length} derniers sur ${a.total} tours` : plural(a.total, 'tour') + ` noté${a.total > 1 ? 's' : ''}`;

    // Tapis
    for (const [n, btn] of boardButtons) {
      btn.querySelector('small').textContent = '×' + a.counts[n];
      btn.classList.toggle('last', a.last === n);
      btn.title = `${lab(n)} : sorti ${a.counts[n]} fois · prochain tour ${pc(a.numberProb[n], 2)}`;
    }

    // Historique
    $('hist').replaceChildren(...spins.slice(-60).reverse().map(s =>
      h('li', { title: `${lab(s.n)}, ajouté par ${s.by}, ${time(s.at)}` }, chip(s.n))));

    // Prédiction de couleur
    const pick = a.colorPick;
    $('pick-color').textContent = NAME[pick];
    $('pick-color').style.color = pick === 'r' ? 'var(--red)' : pick === 'v' ? 'var(--grn)' : 'var(--ink)';
    $('pick-color-p').textContent = pc(a.colorProb[pick]);
    $('color-bars').replaceChildren(...['r', 'n', 'v'].map(c =>
      h('div', { class: 'bar' },
        h('span', { text: NAME[c] }),
        h('span', { class: 'track' }, h('span', { class: 'fill ' + c, style: { width: (a.colorProb[c] * 100).toFixed(2) + '%', display: 'block' } })),
        h('b', { text: pc(a.colorProb[c]) }))));

    const b = a.basis;
    let basis;
    if (b.kind === 'none') basis = 'Aucun tour noté : la prédiction donne les chances réelles de la roulette.';
    else if (b.kind === 'green') basis = 'Le dernier numéro est vert : il n\'y a pas de série rouge ou noire en cours. La prédiction utilise la part de rouge et de noir sur toute la table.';
    else {
      const len = b.bucket === 6 && b.length >= 6 ? '6 fois ou plus' : `${b.length} fois`;
      basis = `Série en cours : ${b.length} fois ${NAME[b.color].toLowerCase()}. Sur cette table, ${b.cases} cas après une série de ${len} la même couleur`
        + (b.cases < 30 ? ' : pas encore assez pour s\'éloigner beaucoup des chances réelles.' : '.');
    }
    $('basis').textContent = basis;

    // Prédiction de numéro
    const top = a.top;
    $('pick-num').replaceWith(Object.assign(chip(top[0].n, 'xl'), { id: 'pick-num' }));
    $('pick-num-p').textContent = pc(top[0].p, 2);
    $('top').replaceChildren(...top.slice(1).map(t => h('li', {}, chip(t.n), h('b', { text: pc(t.p, 2) }))));

    // Taux de réussite des prédictions
    if (accuracy.cases) {
      $('accuracy').textContent = `Prédictions justes sur cette table : couleur ${pc(accuracy.color / accuracy.cases)} (${accuracy.color} sur ${accuracy.cases}), `
        + `numéro ${accuracy.number} sur ${accuracy.cases}. Au hasard, on aurait environ 47 % pour la couleur et 2,6 % pour le numéro.`;
    } else {
      $('accuracy').textContent = 'Le taux de réussite des prédictions apparaîtra dès les premiers tours ajoutés.';
    }

    renderStreaks(a);
    renderFairness(a);
    renderHotCold(a);
  }

  function renderStreaks(a) {
    const heads = ['Série', 'Cas notés', 'La couleur change', 'Même couleur', 'Vert', 'Verdict'];
    $('streaks').replaceChildren(...a.streaks.map(s => {
      const rate = s.otherRate;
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
            h('i', { style: { width: ((rate ?? 0) * 100).toFixed(1) + '%' } }),
            h('u', { style: { left: (FAIR_CHANGE * 100).toFixed(1) + '%' } })),
          rate == null ? '—' : pc(rate)),
        s.sameRate == null ? '—' : pc(s.sameRate),
        s.greenRate == null ? '—' : pc(s.greenRate),
        tag
      ];
      return h('tr', {}, ...cells.map((c, i) => h('td', { 'data-l': heads[i] }, c)));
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
  }

  function renderFairness(a) {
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
  }

  function renderHotCold(a) {
    const idx = [...Array(NB).keys()];
    const hot = idx.filter(n => a.counts[n]).sort((x, y) => a.counts[y] - a.counts[x]).slice(0, 6);
    $('hot').replaceChildren(...(hot.length
      ? hot.map(n => h('li', {}, chip(n), h('span', { text: `${a.counts[n]} fois` })))
      : [h('li', { class: 'mute', text: 'Rien noté pour l\'instant.' })]));
    const gap = n => (a.gaps[n] == null ? Infinity : a.gaps[n]);
    const cold = a.total ? idx.sort((x, y) => gap(y) - gap(x)).slice(0, 6) : [];
    $('cold').replaceChildren(...(cold.length
      ? cold.map(n => {
        const g = gap(n);
        return h('li', {}, chip(n), h('span', { text: g === Infinity ? 'jamais sorti' : g === 0 ? 'sorti au dernier tour' : 'absent depuis ' + plural(g, 'tour') }));
      })
      : [h('li', { class: 'mute', text: 'Rien noté pour l\'instant.' })]));
  }

  /* ------------------------------------------------------------ utilisateurs */

  async function loadUsers() {
    try {
      const { users } = await api('/api/users');
      $('user-list').replaceChildren(...users.map(userRow));
    } catch (err) { toast(err.message); }
  }

  function userRow(u) {
    const li = h('li', {},
      h('span', { class: 'name', text: u.username }),
      h('span', { class: 'tag', text: u.role === 'admin' ? 'Administrateur' : 'Utilisateur' }),
      u.mustChange ? h('span', { class: 'tag', text: 'Mot de passe provisoire' }) : null);
    if (u.protected) {
      li.append(h('span', { class: 'mute small', text: 'Compte protégé : ne peut pas être supprimé' }));
      return li;
    }
    const input = h('input', { type: 'text', placeholder: 'Nouveau mot de passe', 'aria-label': `Nouveau mot de passe pour ${u.username}`, autocomplete: 'new-password' });
    const reset = h('button', { type: 'button', text: 'Réinitialiser' });
    reset.addEventListener('click', async () => {
      try {
        await api(`/api/users/${u.id}/password`, 'POST', { password: input.value });
        input.value = '';
        toast(`Mot de passe de ${u.username} réinitialisé.`);
        loadUsers();
      } catch (err) { toast(err.message); }
    });
    const del = h('button', { type: 'button', class: 'danger', text: 'Supprimer' });
    confirmButton(del, 'Supprimer', 'Confirmer', async () => {
      await api('/api/users/' + u.id, 'DELETE');
      toast(`Compte ${u.username} supprimé.`);
      loadUsers();
    });
    li.append(input, reset, del);
    return li;
  }

  $('user-form').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const { user } = await api('/api/users', 'POST', { username: $('new-user').value, password: $('new-pass').value });
      $('new-user').value = '';
      $('new-pass').value = '';
      toast(`Compte ${user.username} créé.`);
      loadUsers();
    } catch (err) { toast(err.message); }
  });

  /* ------------------------------------------------------------ mon compte */

  $('pass-form').addEventListener('submit', async e => {
    e.preventDefault();
    $('pass-err').textContent = '';
    if ($('pass-new').value !== $('pass-confirm').value) {
      $('pass-err').textContent = 'Les deux nouveaux mots de passe ne sont pas identiques.';
      return;
    }
    try {
      const { user } = await api('/api/me/password', 'POST', { current: $('pass-current').value, password: $('pass-new').value });
      for (const id of ['pass-current', 'pass-new', 'pass-confirm']) $(id).value = '';
      toast('Mot de passe enregistré.');
      const wasForced = me.mustChange;
      me = user;
      if (wasForced) enterApp(user); else $('must-change').hidden = true;
    } catch (err) { $('pass-err').textContent = err.message; }
  });

  /* ------------------------------------------------------------ démarrage */

  api('/api/me').then(d => enterApp(d.user)).catch(() => showLogin());
}
