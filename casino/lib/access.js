'use strict';

// Qui peut voir, jouer et gérer une table, et ce que l'API renvoie.

const P = require('./predict');

const VISIBILITIES = ['private', 'invite', 'public'];
const SPINS_SENT = 300;

const statusOf = (t, uid) => t.members.find(m => m.uid === uid)?.status || null;

// Voir la table et y ajouter des tours.
function canView(t, user) {
  if (!user) return false;
  if (t.owner === user.id) return true;
  if (t.visibility === 'public') return true;
  if (t.visibility === 'invite') return statusOf(t, user.id) === 'accepted';
  return false;
}

// Renommer, changer le partage, inviter, retirer, vider, supprimer.
// L'admin peut modérer les tables publiques des autres.
const canManage = (t, user) => !!user && (t.owner === user.id || (user.role === 'admin' && t.visibility === 'public'));

function summary(t, usernameOf, viewer) {
  const last = t.spins[t.spins.length - 1];
  return {
    id: t.id,
    name: t.name,
    visibility: t.visibility,
    owner: usernameOf(t.owner),
    mine: viewer ? t.owner === viewer.id : false,
    count: t.spins.length,
    members: t.members.filter(m => m.status === 'accepted').length,
    lastAt: last ? last.at : null,
    last: last ? last.n : null,
    createdAt: t.createdAt
  };
}

// Tables visibles par un utilisateur, rangées par catégorie.
function listFor(tables, user, usernameOf) {
  const byRecent = (a, b) => (b.lastAt || b.createdAt).localeCompare(a.lastAt || a.createdAt);
  const mine = [], shared = [], invitations = [], pub = [];
  for (const t of tables) {
    const s = summary(t, usernameOf, user);
    const st = statusOf(t, user.id);
    if (t.owner === user.id) mine.push(s);
    else if (t.visibility === 'invite' && st === 'accepted') shared.push(s);
    else if (t.visibility === 'public') pub.push(s);
    if (t.owner !== user.id && t.visibility === 'invite' && st === 'pending') {
      const m = t.members.find(x => x.uid === user.id);
      invitations.push({ ...s, invitedBy: usernameOf(m.invitedBy), invitedAt: m.invitedAt });
    }
  }
  return { mine: mine.sort(byRecent), shared: shared.sort(byRecent), invitations, public: pub.sort(byRecent) };
}

function view(t, user, usernameOf) {
  const nums = t.spins.map(s => s.n);
  const scored = t.spins.filter(s => s.pc);
  const manage = canManage(t, user);
  return {
    table: {
      id: t.id, name: t.name, visibility: t.visibility, createdAt: t.createdAt, rev: t.rev,
      owner: usernameOf(t.owner)
    },
    me: { isOwner: t.owner === user.id, canManage: manage, status: statusOf(t, user.id) },
    members: t.members
      .filter(m => manage || m.status === 'accepted')
      .map(m => ({ id: m.uid, username: usernameOf(m.uid), status: m.status, invitedAt: m.invitedAt })),
    spins: t.spins.slice(-SPINS_SENT).map(s => ({
      n: s.n, at: s.at, by: usernameOf(s.by), mine: s.by === user.id, pc: s.pc || null, pn: s.pn ?? null
    })),
    analysis: P.analyze(nums),
    accuracy: {
      cases: scored.length,
      color: scored.filter(s => s.pc === P.color(s.n)).length,
      number: scored.filter(s => s.pn === s.n).length
    }
  };
}

module.exports = { VISIBILITIES, statusOf, canView, canManage, summary, listFor, view };
