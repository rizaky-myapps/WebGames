'use strict';

// Qui peut voir, jouer et gérer une table, et ce que l'API renvoie.

const P = require('./predict');

const VISIBILITIES = ['private', 'code', 'public'];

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

/*
 * Modèle de prédiction gardé en mémoire pour chaque table : quand un numéro est ajouté, un
 * seul pas est calculé. Après une annulation, un effacement ou un changement de réglages,
 * il est reconstruit depuis le début.
 */
const models = new Map();

function modelOf(t, opts) {
  const key = `${opts.memory}:${opts.recentWindow}`;
  const n = t.spins.length;
  let m = models.get(t.id);
  const valid = m && m.key === key && m.count <= n && (m.count === 0 || t.spins[m.count - 1] === m.lastSpin);
  if (!valid) {
    m = { key, model: new P.Model(opts), count: 0, lastSpin: null, analysis: null, accuracy: null };
    models.set(t.id, m);
  }
  if (m.count < n) {
    for (let i = m.count; i < n; i++) m.model.feed(t.spins[i].n);
    m.count = n;
    m.lastSpin = t.spins[n - 1];
    m.analysis = null;
    m.accuracy = null;
  }
  return m;
}

const analysisOf = (t, opts) => {
  const m = modelOf(t, opts);
  return (m.analysis ||= m.model.result());
};

const forget = id => models.delete(id);

// Justesse des prédictions vraiment affichées avant chaque tour (enregistrées avec le tour).
function accuracyOf(t, opts) {
  const m = modelOf(t, opts);
  if (m.accuracy) return m.accuracy;
  let cases = 0, color = 0, number = 0, run = 0, worst = 0, hitRun = 0, bestHit = 0;
  for (const s of t.spins) {
    if (!s.pc) continue;
    cases++;
    if (s.pn === s.n) number++;
    if (s.pc === P.color(s.n)) { color++; run = 0; hitRun++; if (hitRun > bestHit) bestHit = hitRun; }
    else { hitRun = 0; run++; if (run > worst) worst = run; }
  }
  // Sur une roue équitable, la meilleure couleur à jouer rate 20 fois sur 38.
  const miss = 20 / 38;
  m.accuracy = {
    cases, color, number,
    missRun: run, worstMissRun: worst, bestHitRun: bestHit,
    worstChance: worst ? P.runChance(cases, worst, miss) : null,
    everyMisses: Math.round(1 / ((1 - miss) * miss ** 7)) // une série de 7 erreurs arrive environ tous les … tours
  };
  return m.accuracy;
}

const round = (x, d) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

/*
 * Ce que reçoit la page d'une table. settings : { cooldownMs, historySize, prediction }.
 * L'historique envoie, pour chaque tour, la prédiction faite juste avant qu'il sorte.
 */
function view(t, user, ctx, settings) {
  const manage = canManage(t, user);
  const owner = t.owner === user.id;
  const first = Math.max(0, t.spins.length - settings.historySize);
  const names = {};
  const spins = [];
  for (let i = first; i < t.spins.length; i++) {
    const s = t.spins[i];
    if (s.by && !(s.by in names)) names[s.by] = ctx.userCard(s.by).username;
    spins.push({
      i: i + 1, n: s.n, at: s.at, by: s.by || null,
      pc: s.pc || null, pn: s.pn ?? null,
      pr: s.pr || null, pnp: s.pnp ?? null
    });
  }
  const analysis = analysisOf(t, settings.prediction);
  return {
    table: {
      ...summary(t, ctx, user),
      rev: t.rev,
      // Le code n'est montré qu'au propriétaire et aux membres d'une table « Avec code ».
      code: t.visibility === 'code' && (owner || isMember(t, user.id)) ? t.code : null
    },
    me: { id: user.id, isOwner: owner, canManage: manage, isMember: isMember(t, user.id) },
    members: t.members.map(m => ({ ...ctx.userCard(m.uid), joinedAt: m.joinedAt })),
    spins,
    names,
    historySize: settings.historySize,
    cooldown: Math.max(0, (t.lastAddAt || 0) + settings.cooldownMs - Date.now()),
    cooldownMs: settings.cooldownMs,
    analysis: {
      ...analysis,
      numberProb: analysis.numberProb.map(x => round(x, 6))
    },
    accuracy: accuracyOf(t, settings.prediction)
  };
}

module.exports = { VISIBILITIES, isMember, canView, canManage, summary, visibleTables, view, analysisOf, forget };
