'use strict';

// Qui peut voir, jouer et gérer une table, et ce que l'API renvoie.

const P = require('./predict');

const VISIBILITIES = ['private', 'code', 'public'];
const SPINS_SENT = 300;

const isMember = (t, uid) => t.members.some(m => m.uid === uid);

// Voir la table et y ajouter des tours.
function canView(t, user) {
  if (!user) return false;
  if (t.owner === user.id) return true;
  if (t.visibility === 'public') return true;
  if (t.visibility === 'code') return isMember(t, user.id);
  return false;
}

// Renommer, changer d'emplacement, retirer des membres, vider, supprimer.
// L'admin peut modérer les tables publiques des autres.
const canManage = (t, user) => !!user && (t.owner === user.id || (user.role === 'admin' && t.visibility === 'public'));

// Résumé d'une table pour les listes et le plan.
function summary(t, ctx, viewer) {
  const last = t.spins[t.spins.length - 1];
  const spot = ctx.spotOf(t.spot);
  return {
    id: t.id,
    name: t.name,
    visibility: t.visibility,
    spot: spot ? { id: spot.id, number: spot.number } : null,
    owner: ctx.userCard(t.owner),
    mine: viewer ? t.owner === viewer.id : false,
    member: viewer ? isMember(t, viewer.id) : false,
    count: t.spins.length,
    members: t.members.length,
    lastAt: last ? last.at : null,
    last: last ? last.n : null,
    createdAt: t.createdAt
  };
}

// Tables visibles par quelqu'un, les plus récentes d'abord.
function visibleTables(tables, user) {
  const key = t => t.spins[t.spins.length - 1]?.at || t.createdAt;
  return tables.filter(t => canView(t, user)).sort((a, b) => key(b).localeCompare(key(a)));
}

function view(t, user, ctx, cooldownMs) {
  const nums = t.spins.map(s => s.n);
  const scored = t.spins.filter(s => s.pc);
  const manage = canManage(t, user);
  const owner = t.owner === user.id;
  return {
    table: {
      ...summary(t, ctx, user),
      rev: t.rev,
      // Le code n'est montré qu'au propriétaire et aux membres d'une table « Avec code ».
      code: t.visibility === 'code' && (owner || isMember(t, user.id)) ? t.code : null
    },
    me: { isOwner: owner, canManage: manage, isMember: isMember(t, user.id) },
    members: t.members.map(m => ({ ...ctx.userCard(m.uid), joinedAt: m.joinedAt })),
    spins: t.spins.slice(-SPINS_SENT).map(s => ({
      n: s.n, at: s.at, by: ctx.userCard(s.by).username, mine: s.by === user.id, pc: s.pc || null, pn: s.pn ?? null
    })),
    cooldown: Math.max(0, (t.lastAddAt || 0) + cooldownMs - Date.now()),
    cooldownMs,
    analysis: P.analyze(nums),
    accuracy: {
      cases: scored.length,
      color: scored.filter(s => s.pc === P.color(s.n)).length,
      number: scored.filter(s => s.pn === s.n).length
    }
  };
}

module.exports = { VISIBILITIES, isMember, canView, canManage, summary, visibleTables, view };
