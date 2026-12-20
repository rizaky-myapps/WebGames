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
