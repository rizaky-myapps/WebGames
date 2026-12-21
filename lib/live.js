'use strict';

// Temps réel : chaque onglet ouvert ouvre un seul flux (Server-Sent Events) qui sert à
//  - savoir qui est en ligne (liste visible par tout le monde),
//  - prévenir quand la table affichée change,
//  - prévenir quand le plan du casino ou la liste des tables change.

const conns = new Set(); // { res, uid, tableId, ping }
let hooks = null;        // { userOf(uid), tableOf(id), canView(t, user), avatarOf(user) }
let presenceTimer = null;
let mapTimer = null;

function init(h) { hooks = h; }

function write(c, event, data) {
  try { c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch {}
}

function connect(req, res, uid, table, headers) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    ...headers
  });
  res.write('retry: 3000\n\n');
  const c = { res, uid, tableId: table ? table.id : null, ping: null };
  c.ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
  conns.add(c);
  if (table) write(c, 'update', { rev: table.rev });
  write(c, 'presence', presenceFor(c));
  req.on('close', () => { drop(c); schedulePresence(); });
  schedulePresence();
}

function drop(c) {
  clearInterval(c.ping);
  conns.delete(c);
}

function end(c, event, data = {}) {
  write(c, event, data);
  try { c.res.end(); } catch {}
  drop(c);
}

/* présence */

// Liste des personnes en ligne, telle que la voit la personne de cette connexion :
// la table où se trouve quelqu'un n'est indiquée que si le lecteur y a accès.
function presenceFor(viewerConn) {
  const viewer = hooks.userOf(viewerConn.uid);
  const people = new Map();
  for (const c of conns) {
    const u = hooks.userOf(c.uid);
    if (!u) continue;
    let p = people.get(u.id);
    if (!p) {
      p = { id: u.id, username: u.username, avatar: hooks.avatarOf(u), admin: u.role === 'admin', me: u.id === viewerConn.uid, tables: new Map(), here: false };
      people.set(u.id, p);
    }
    if (c.tableId) {
      const t = hooks.tableOf(c.tableId);
      if (t && viewer && hooks.canView(t, viewer)) p.tables.set(t.id, t.name);
      if (c.tableId === viewerConn.tableId) p.here = true;
    }
  }
  return [...people.values()]
    .map(p => ({ ...p, tables: [...p.tables].map(([id, name]) => ({ id, name })) }))
    .sort((a, b) => (b.me - a.me) || (b.here - a.here) || a.username.localeCompare(b.username, 'fr'));
}

function schedulePresence() {
  if (presenceTimer) return;
  presenceTimer = setTimeout(() => {
    presenceTimer = null;
    for (const c of [...conns]) write(c, 'presence', presenceFor(c));
  }, 250);
  presenceTimer.unref?.();
}

/* plan du casino et listes de tables */

// Un seul signal, regroupé : les pages Plan et Tables rechargent alors leur liste.
function mapChanged() {
  if (mapTimer) return;
  mapTimer = setTimeout(() => {
    mapTimer = null;
    for (const c of [...conns]) if (!c.tableId) write(c, 'map', {});
  }, 400);
  mapTimer.unref?.();
}

/* tables */

// La table a changé : on prévient ceux qui la regardent ; ceux qui n'y ont plus accès
// reçoivent "revoked" et la page les renvoie vers la liste des tables.
function tableChanged(t) {
  for (const c of [...conns]) {
    if (c.tableId !== t.id) continue;
    const u = hooks.userOf(c.uid);
    if (!u || !hooks.canView(t, u)) { write(c, 'revoked', {}); c.tableId = null; }
    else write(c, 'update', { rev: t.rev });
  }
  schedulePresence();
  mapChanged();
}

function tableDeleted(id) {
  for (const c of [...conns]) if (c.tableId === id) { write(c, 'deleted', {}); c.tableId = null; }
  schedulePresence();
  mapChanged();
}

/* réglages du site : nom du site, délai entre deux numéros */

function configChanged(data) {
  for (const c of [...conns]) write(c, 'config', data);
}

/* comptes */

function userRemoved(uid) {
  for (const c of [...conns]) if (c.uid === uid) end(c, 'logout');
  schedulePresence();
}

function closeAll() {
  clearTimeout(presenceTimer);
  clearTimeout(mapTimer);
  presenceTimer = mapTimer = null;
  for (const c of [...conns]) end(c, 'closing');
}

const onlineCount = () => new Set([...conns].map(c => c.uid)).size;

module.exports = {
  init, connect, tableChanged, tableDeleted, mapChanged, configChanged, userRemoved, closeAll, onlineCount,
  refreshPresence: schedulePresence
};
