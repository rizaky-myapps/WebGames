'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../lib/predict');

// Générateur pseudo-aléatoire reproductible
function rng(seed) {
  let a = seed;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const sum = arr => arr.reduce((s, x) => s + x, 0);

test('lecture des numéros', () => {
  assert.strictEqual(P.parseNumber('00'), 37);
  assert.strictEqual(P.parseNumber('0'), 0);
  assert.strictEqual(P.parseNumber('36'), 36);
  assert.strictEqual(P.parseNumber(17), 17);
  assert.strictEqual(P.parseNumber('37'), null);
  assert.strictEqual(P.parseNumber('-1'), null);
  assert.strictEqual(P.parseNumber('abc'), null);
  assert.strictEqual(P.parseNumber(3.5), null);
});

test('couleurs de la roulette', () => {
  assert.strictEqual(P.color(0), 'v');
  assert.strictEqual(P.color(37), 'v');
  assert.strictEqual(P.color(1), 'r');
  assert.strictEqual(P.color(2), 'n');
  assert.strictEqual(P.color(36), 'r');
  const reds = [...Array(37).keys()].filter(n => P.color(n) === 'r').length;
  assert.strictEqual(reds, 18);
});

test('sans historique : chances réelles', () => {
  const a = P.analyze([]);
  assert.ok(Math.abs(a.colorProb.r - 18 / 38) < 1e-12);
  assert.ok(Math.abs(a.colorProb.v - 2 / 38) < 1e-12);
  assert.ok(Math.abs(sum(a.numberProb) - 1) < 1e-9);
  assert.strictEqual(a.fairness.ready, false);
});

test('les probabilités font toujours 100 %', () => {
  const r = rng(7);
  const spins = Array.from({ length: 500 }, () => Math.floor(r() * 38));
  for (let k = 1; k <= 500; k += 37) {
    const a = P.analyze(spins.slice(0, k));
    assert.ok(Math.abs(a.colorProb.r + a.colorProb.n + a.colorProb.v - 1) < 1e-9);
    assert.ok(Math.abs(sum(a.numberProb) - 1) < 1e-9);
  }
});

test('roulette équitable : la prédiction reste proche des chances réelles', () => {
  const r = rng(20261220);
  const spins = Array.from({ length: 20000 }, () => Math.floor(r() * 38));
  const a = P.analyze(spins);
  for (const c of ['r', 'n', 'v']) assert.ok(Math.abs(a.colorProb[c] - P.FAIR[c]) < 0.05, c + ' ' + a.colorProb[c]);
  assert.ok(a.fairness.ready);
  assert.ok(a.fairness.p > 0.001);
  for (const s of a.streaks) assert.ok(Math.abs(s.otherRate - 18 / 38) < 0.06, 'série ' + s.length);
});

test('jeu qui change de couleur après une série : la prédiction le détecte', () => {
  // Simulation d'un jeu "anti-série" : après 2 tours de la même couleur ou plus,
  // l'autre couleur sort 70 % du temps.
  const r = rng(42);
  const reds = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
  const blacks = [...Array(36).keys()].map(i => i + 1).filter(n => !reds.includes(n));
  const pickFrom = list => list[Math.floor(r() * list.length)];
  const spins = [];
  let runColor = null, run = 0;
  for (let i = 0; i < 6000; i++) {
    let n;
    if (run >= 2 && runColor !== 'v') {
      const x = r();
      if (x < 0.05) n = r() < 0.5 ? 0 : 37;
      else if (x < 0.75) n = pickFrom(runColor === 'r' ? blacks : reds);
      else n = pickFrom(runColor === 'r' ? reds : blacks);
    } else n = Math.floor(r() * 38);
    const c = P.color(n);
    run = c === runColor ? run + 1 : 1;
    runColor = c;
    spins.push(n);
  }
  const a = P.analyze(spins);
  const s3 = a.streaks.find(s => s.length === 3);
  assert.ok(s3.significant && s3.z > 0, 'série de 3 détectée');
  assert.ok(s3.otherRate > 0.6);

  // On fabrique une fin d'historique avec 3 rouges d'affilée.
  const withStreak = spins.concat([2, 1, 3, 5]);
  const b = P.analyze(withStreak);
  assert.strictEqual(b.current.color, 'r');
  assert.strictEqual(b.current.length, 3);
  assert.strictEqual(b.colorPick, 'n');
  assert.ok(b.colorProb.n > 0.6, 'noir prédit à ' + b.colorProb.n);
  assert.strictEqual(P.color(b.top[0].n), 'n');
});

test('peu de données : la prédiction ne s\'emballe pas', () => {
  // 3 rouges puis un noir, une seule fois : pas de quoi changer les chances.
  const a = P.analyze([1, 3, 5, 2, 1, 3, 5]);
  assert.ok(Math.abs(a.colorProb.n - 18 / 38) < 0.06);
});

/* ---------------------------------------------------- stratégies apprises */

const REDS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
const BLACKS = [...Array(36).keys()].map(i => i + 1).filter(n => !REDS.includes(n));

// Jeu qui fait changer la couleur après une série de 2 ou plus (probabilité p hors vert).
function antiStreak(r, length, p) {
  const spins = [];
  let runColor = null, run = 0;
  for (let i = 0; i < length; i++) {
    let n;
    if (run >= 2 && runColor !== 'v') {
      const x = r();
      if (x < 0.05) n = r() < 0.5 ? 0 : 37;
      else if (x < 0.05 + p * 0.95) n = (runColor === 'r' ? BLACKS : REDS)[Math.floor(r() * 18)];
      else n = (runColor === 'r' ? REDS : BLACKS)[Math.floor(r() * 18)];
    } else n = Math.floor(r() * 38);
    const c = P.color(n);
    run = c === runColor ? run + 1 : 1;
    runColor = c;
    spins.push(n);
  }
  return spins;
}

test('le modèle pas à pas donne la même chose que l\'analyse complète', () => {
  const r = rng(11);
  const spins = Array.from({ length: 800 }, () => Math.floor(r() * 38));
  const m = new P.Model();
  for (const n of spins.slice(0, 500)) m.feed(n);
  m.result();
  for (const n of spins.slice(500)) m.feed(n);
  const a = m.result(), b = P.analyze(spins);
  for (const c of ['r', 'n', 'v']) assert.ok(Math.abs(a.colorProb[c] - b.colorProb[c]) < 1e-12);
  assert.deepStrictEqual(a.top, b.top);
  assert.deepStrictEqual(a.edge, b.edge);
});

test('roulette équitable : aucune stratégie ne prend le dessus, pas de faux avantage', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = rng(seed);
    const m = new P.Model();
    for (let i = 1; i <= 3000; i++) {
      m.feed(Math.floor(r() * 38));
      if (i % 250 === 0) {
        const a = m.result();
        assert.strictEqual(a.edge.color.level, 'none', `faux avantage couleur, graine ${seed}, tour ${i}`);
        assert.strictEqual(a.edge.number.level, 'none', `faux avantage numéro, graine ${seed}, tour ${i}`);
      }
    }
    const a = m.result();
    const fair = a.experts.find(e => e.key === 'fair');
    assert.ok(a.experts.every(e => e.weight <= fair.weight + 1e-9), 'le hasard pur garde le plus de poids');
    for (const c of ['r', 'n', 'v']) assert.ok(Math.abs(a.colorProb[c] - P.FAIR[c]) < 0.03);
  }
});

test('jeu anti-série : la stratégie des séries prend le poids et la prédiction fait mieux que le hasard', () => {
  const a = P.analyze(antiStreak(rng(5), 3000, 0.7));
  assert.ok(['streak', 'markov2'].includes(a.basis.lead), 'stratégie en tête : ' + a.basis.lead);
  assert.strictEqual(a.edge.color.level, 'strong');
  assert.ok(a.edge.replay.color / a.total > 0.52, 'couleur juste ' + a.edge.replay.color / a.total);
  const streak = a.experts.find(e => e.key === 'streak');
  assert.ok(streak.rate > 0.52);
});

test('numéro favorisé par la roue : détecté', () => {
  const r = rng(7);
  const spins = Array.from({ length: 4000 }, () => { const x = r() * 40; return x < 38 ? Math.floor(x) : 17; });
  const a = P.analyze(spins);
  assert.strictEqual(a.top[0].n, 17);
  assert.strictEqual(a.edge.number.level, 'strong');
  assert.ok(a.numberExperts.find(e => e.key === 'freq').weight > 0.5);
});

test('séries d\'erreurs : chance de les voir par hasard', () => {
  assert.strictEqual(P.runChance(7, 7, 0.5), 1 / 128);
  assert.ok(Math.abs(P.runChance(8, 7, 0.5) - 3 / 256) < 1e-15);
  assert.strictEqual(P.runChance(6, 7, 0.5), 0);
  // 7 couleurs ratées d'affilée en 200 tours sur une roue équitable : plus d'une chance sur deux.
  const p = P.runChance(200, 7, 20 / 38);
  assert.ok(p > 0.6 && p < 0.7, String(p));
});
