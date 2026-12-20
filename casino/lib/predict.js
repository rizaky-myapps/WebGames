'use strict';

// Roulette américaine : 0, 00 et 1 à 36. En interne, 00 est stocké comme 37.
const NB = 38;
const ZERO_ZERO = 37;
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

// Chances réelles d'une roulette équitable.
const FAIR = { r: 18 / 38, n: 18 / 38, v: 2 / 38 };
const SIZE = { r: 18, n: 18, v: 2 };

// Réglages du modèle.
const LMAX = 6;        // les séries de 6 ou plus sont regroupées
const A_STREAK = 30;   // poids du 50/50 face aux cas notés après une série
const A_COLOR = 200;   // poids du 50/50 face à la part globale rouge / noir
const A_GREEN = 380;   // poids de 5,3 % face à la fréquence du vert
const B_NUMBER = 10;   // poids de la roulette équitable pour chaque numéro
const MIN_TEST = 190;  // tours nécessaires pour le test d'équité des numéros
const MIN_CASES = 30;  // cas nécessaires pour juger une longueur de série
const Z_LIMIT = 2.58;  // seuil à 99 %

const label = n => (n === ZERO_ZERO ? '00' : String(n));
const color = n => (n === 0 || n === ZERO_ZERO ? 'v' : RED.has(n) ? 'r' : 'n');
const other = c => (c === 'r' ? 'n' : 'r');

// "00" -> 37, "0".."36" -> nombre, sinon null
function parseNumber(v) {
  if (v === '00' || v === ZERO_ZERO) return ZERO_ZERO;
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 36) return v;
  if (typeof v === 'string' && /^\d{1,2}$/.test(v.trim()) && +v <= 36) return +v;
  return null;
}

// Probabilité que la loi du khi² dépasse x (fonction gamma incomplète).
function gln(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, t = x + 5.5, s = 1.000000000190015;
  t -= (x + 0.5) * Math.log(t);
  for (const v of c) s += v / ++y;
  return -t + Math.log(2.5066282746310005 * s / x);
}
function gammq(a, x) {
  if (x <= 0) return 1;
  if (x < a + 1) {
    let ap = a, sum = 1 / a, del = sum;
    for (let i = 0; i < 500; i++) {
      ap++; del *= x / ap; sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - gln(a));
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a); b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return Math.exp(-x + a * Math.log(x) - gln(a)) * h;
}

const emptyCounts = () => ({ same: 0, other: 0, green: 0 });
const total = s => s.same + s.other + s.green;

/*
 * Analyse un historique (tableau de numéros 0..37, du plus ancien au plus récent).
 *
 * Couleur : pour chaque tour passé, on regarde la série qui le précédait (couleur et
 * longueur) et ce qui est sorti ensuite. La prédiction du prochain tour utilise ce qui
 * s'est vraiment passé sur cette table après des séries de même longueur. Au départ,
 * sans données, elle vaut les chances réelles (47,4 / 47,4 / 5,3 %). Si le jeu favorise
 * vraiment le changement de couleur après une série, les comptes le montrent et la
 * prédiction le suit.
 *
 * Numéro : chance de sa couleur x part de ce numéro dans sa couleur (fréquences
 * observées, tirées vers l'équité tant qu'il y a peu de tours).
 */
function analyze(spins) {
  const N = spins.length;
  const cnt = Array(NB).fill(0);
  const last = Array(NB).fill(-1);
  spins.forEach((n, i) => { cnt[n]++; last[n] = i; });

  const pooled = Array.from({ length: LMAX + 1 }, emptyCounts);
  const afterGreen = { r: 0, n: 0, v: 0 };

  let runColor = null, run = 0, best = 0, bestColor = null;
  for (let i = 0; i < N; i++) {
    const c = color(spins[i]);
    if (i > 0) {
      if (runColor === 'v') afterGreen[c]++;
      else {
        const L = Math.min(run, LMAX);
        const o = c === 'v' ? 'green' : c === runColor ? 'same' : 'other';
        pooled[L][o]++;
      }
    }
    run = c === runColor ? run + 1 : 1;
    runColor = c;
    if (run > best) { best = run; bestColor = c; }
  }

  // Prédiction de couleur
  const seen = { r: 0, n: 0, v: 0 };
  for (const n of spins) seen[color(n)]++;

  // 1) Le vert (0 et 00) : fréquence sur toute la table, tirée fortement vers 5,3 %.
  const pGreen = (seen.v + A_GREEN * FAIR.v) / (N + A_GREEN);

  // 2) Rouge contre noir sur toute la table (corrige une table qui pencherait d'un côté).
  const pRedGlobal = (seen.r + A_COLOR * 0.5) / (seen.r + seen.n + A_COLOR);

  // 3) Après la série en cours : combien de fois la couleur a changé (hors vert) après
  //    des séries de la même longueur, rouge et noir regroupés pour avoir deux fois plus
  //    de cas. Sans données, 50 / 50 entre rouge et noir.
  let pRed, basis;
  if (N === 0) {
    pRed = 0.5;
    basis = { kind: 'none', cases: 0 };
  } else if (runColor === 'v') {
    pRed = pRedGlobal;
    basis = { kind: 'green', cases: afterGreen.r + afterGreen.n + afterGreen.v };
  } else {
    const L = Math.min(run, LMAX);
    const p = pooled[L];
    const change = (p.other + A_STREAK * 0.5) / (p.same + p.other + A_STREAK);
    // On combine "changement après la série" et "penchant global de la table" (en cotes).
    const globalOther = runColor === 'r' ? 1 - pRedGlobal : pRedGlobal;
    const odds = (change / (1 - change)) * (globalOther / (1 - globalOther));
    const pOther = odds / (1 + odds);
    pRed = runColor === 'r' ? 1 - pOther : pOther;
    basis = { kind: 'streak', color: runColor, length: run, bucket: L, cases: total(p) };
  }
  const colorProb = { r: (1 - pGreen) * pRed, n: (1 - pGreen) * (1 - pRed), v: pGreen };

  // Prédiction de numéro
  const numberProb = cnt.map((k, n) => {
    const c = color(n);
    return colorProb[c] * (k + B_NUMBER) / (seen[c] + B_NUMBER * SIZE[c]);
  });
  const ranking = [...Array(NB).keys()].sort((a, b) => numberProb[b] - numberProb[a] || cnt[b] - cnt[a] || a - b);

  // Ce que la table montre pour chaque longueur de série
  const streaks = [];
  for (let L = 1; L <= LMAX; L++) {
    const s = pooled[L], n = total(s);
    const rate = n ? s.other / n : null;
    const z = n ? (rate - FAIR.n) / Math.sqrt(FAIR.n * (1 - FAIR.n) / n) : 0;
    streaks.push({
      length: L, orMore: L === LMAX, cases: n, same: s.same, other: s.other, green: s.green,
      otherRate: rate, sameRate: n ? s.same / n : null, greenRate: n ? s.green / n : null,
      z, significant: n >= MIN_CASES && Math.abs(z) >= Z_LIMIT
    });
  }

  // Test d'équité des numéros (khi², 37 degrés de liberté)
  let fairness = { ready: false, needed: MIN_TEST, missing: Math.max(0, MIN_TEST - N) };
  if (N >= MIN_TEST) {
    const e = N / NB;
    let x2 = 0;
    for (const k of cnt) x2 += (k - e) ** 2 / e;
    fairness = { ready: true, chi2: x2, p: gammq((NB - 1) / 2, x2 / 2) };
  }

  const gap = n => (last[n] < 0 ? null : N - 1 - last[n]);

  return {
    total: N,
    last: N ? spins[N - 1] : null,
    current: N ? { color: runColor, length: run } : null,
    longest: N ? { color: bestColor, length: best } : null,
    counts: cnt,
    gaps: cnt.map((_, n) => gap(n)),
    colorProb,
    colorPick: ['r', 'n', 'v'].sort((a, b) => colorProb[b] - colorProb[a])[0],
    basis,
    numberProb,
    top: ranking.slice(0, 5).map(n => ({ n, p: numberProb[n] })),
    streaks,
    fairness
  };
}

// Prédiction enregistrée juste avant d'ajouter un tour, pour mesurer ensuite sa justesse.
function snapshot(spins) {
  const a = analyze(spins);
  return { pc: a.colorPick, pn: a.top[0].n };
}

module.exports = { NB, ZERO_ZERO, FAIR, LMAX, MIN_TEST, label, color, parseNumber, analyze, snapshot, gammq };
