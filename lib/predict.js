'use strict';

// Roulette américaine : 0, 00 et 1 à 36. En interne, 00 est stocké comme 37.
const NB = 38;
const ZERO_ZERO = 37;
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

// Chances réelles d'une roulette équitable.
const FAIR = { r: 18 / 38, n: 18 / 38, v: 2 / 38 };
const SIZE = { r: 18, n: 18, v: 2 };
const COLORS = ['r', 'n', 'v'];
const FAIR3 = [FAIR.r, FAIR.n, FAIR.v];
const SIZE3 = [18, 18, 2];

// Ordre des cases sur une roue américaine (sens des aiguilles d'une montre).
const WHEEL = [0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, 37,
  27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2];
const POS = Array(NB);
WHEEL.forEach((n, i) => { POS[n] = i; });

// Réglages des statistiques.
const LMAX = 6;        // les séries de 6 ou plus sont regroupées
const MIN_TEST = 190;  // tours nécessaires pour le test d'équité des numéros
const MIN_CASES = 30;  // cas nécessaires pour juger une longueur de série
const Z_LIMIT = 2.58;  // seuil à 99 %

// Poids du « hasard pur » dans chaque stratégie : plus il est grand, plus il faut de tours
// pour qu'une stratégie s'éloigne des chances réelles.
const A_GLOBAL = 60;
const A_RECENT = 30;
const A_STREAK = 30;
const A_GREEN = 380;
const A_MARKOV = 20;
const B_FREQ = 10;
const B_RECENT = 5;
const B_WHEEL = 10;

// Réglages par défaut (modifiables dans config.json, section « prediction »).
const DEFAULTS = { memory: 300, recentWindow: 50 };

const label = n => (n === ZERO_ZERO ? '00' : String(n));
const color = n => (n === 0 || n === ZERO_ZERO ? 'v' : RED.has(n) ? 'r' : 'n');
const CIDX = Array.from({ length: NB }, (_, n) => COLORS.indexOf(color(n)));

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

// Chance de voir au moins une série de `len` échecs d'affilée en `trials` essais,
// quand chaque essai échoue avec la probabilité q.
function runChance(trials, len, q) {
  if (len <= 0) return 1;
  if (trials < len) return 0;
  // dp[k] = probabilité d'être à k échecs d'affilée sans avoir encore atteint len.
  let dp = new Float64Array(len);
  dp[0] = 1;
  let reached = 0;
  for (let i = 0; i < trials; i++) {
    const next = new Float64Array(len);
    let stay = 0;
    for (let k = 0; k < len; k++) {
      if (!dp[k]) continue;
      stay += dp[k] * (1 - q);
      if (k + 1 === len) reached += dp[k] * q;
      else next[k + 1] += dp[k] * q;
    }
    next[0] = stay;
    dp = next;
  }
  return Math.min(1, reached);
}

/* --------------------------------------------------------------- stratégies */

// Chaque stratégie (« expert ») donne, avant chaque tour, ses chances pour la couleur.
// Elle ne regarde que les tours déjà sortis.
const COLOR_EXPERTS = [
  { key: 'fair', prior: 0.5, label: 'Hasard pur', desc: 'Les chances réelles de la roue (47,4 % rouge, 47,4 % noir, 5,3 % vert), sans tenir compte du passé.' },
  { key: 'global', prior: 0.1, label: 'Couleur dominante', desc: 'La table sort-elle plus souvent une couleur depuis le début ?' },
  { key: 'recent', prior: 0.1, label: 'Tendance récente', desc: 'La même question, sur les derniers tours seulement.' },
  { key: 'streak', prior: 0.1, label: 'Changement après une série', desc: 'Après une série de la même longueur que la série en cours, la couleur a-t-elle souvent changé ?' },
  { key: 'markov1', prior: 0.1, label: 'Suite d\'une couleur', desc: 'Ce qui sort après un rouge, après un noir, après un vert.' },
  { key: 'markov2', prior: 0.1, label: 'Suite de deux couleurs', desc: 'Ce qui sort après chaque paire de couleurs (rouge puis rouge, rouge puis noir…).' }
];

// Pour le numéro : chance de la couleur × chance du numéro dans sa couleur.
const NUMBER_EXPERTS = [
  { key: 'uniform', prior: 0.55, label: 'Hasard pur', desc: 'Tous les numéros d\'une couleur ont la même chance.' },
  { key: 'freq', prior: 0.15, label: 'Numéros les plus sortis', desc: 'Les numéros sortis le plus souvent depuis le début.' },
  { key: 'recentNum', prior: 0.15, label: 'Numéros sortis récemment', desc: 'Les numéros sortis le plus souvent dans les derniers tours.' },
  { key: 'wheel', prior: 0.15, label: 'Secteur de la roue', desc: 'L\'écart sur la roue entre deux numéros qui se suivent (roue ou lancer qui favorise une zone).' }
];

const argmax3 = a => (a[0] >= a[1] ? (a[0] >= a[2] ? 0 : 2) : (a[1] >= a[2] ? 1 : 2));

function weightsOf(experts, scores, out) {
  let max = -Infinity;
  for (let i = 0; i < experts.length; i++) { out[i] = experts[i].logPrior + scores[i]; if (out[i] > max) max = out[i]; }
  let s = 0;
  for (let i = 0; i < experts.length; i++) { out[i] = Math.exp(out[i] - max); s += out[i]; }
  for (let i = 0; i < experts.length; i++) out[i] /= s;
  return out;
}
for (const e of COLOR_EXPERTS) e.logPrior = Math.log(e.prior);
for (const e of NUMBER_EXPERTS) e.logPrior = Math.log(e.prior);

const NC = COLOR_EXPERTS.length;
const NN = NUMBER_EXPERTS.length;

/*
 * Modèle rejoué tour par tour. Chaque stratégie prévoit le tour suivant sans le connaître,
 * puis on regarde ce qui est sorti. Le poids d'une stratégie dépend de la qualité de ses
 * prévisions passées, les derniers tours comptant le plus (réglage « memory »). La
 * prédiction finale est la moyenne des stratégies, pondérée par ces poids.
 * Sur une roulette équitable, aucune stratégie ne fait mieux que le hasard : le poids reste
 * alors sur « Hasard pur » et la prédiction reste proche des chances réelles.
 *
 * Le modèle avance d'un tour à la fois (feed) : le serveur le garde en mémoire et n'a
 * qu'un pas à calculer quand un numéro est ajouté.
 */
class Model {
  constructor(options) {
    const opts = { ...DEFAULTS, ...(options || {}) };
    this.opts = opts;
    this.decay = Math.pow(2, -1 / opts.memory);
    this.N = 0;
    this.history = [];
    this.seen = [0, 0, 0];
    this.cnt = new Float64Array(NB);
    this.lastAt = new Int32Array(NB).fill(-1);
    this.queue = [];
    this.rseen = [0, 0, 0];
    this.rcnt = new Float64Array(NB);
    this.runC = -1; this.run = 0; this.best = 0; this.bestC = -1;
    this.pooled = Array.from({ length: LMAX + 1 }, () => ({ same: 0, other: 0, green: 0 }));
    this.prev1 = -1; this.prev2 = -1;
    this.m1 = Array.from({ length: 3 }, () => [0, 0, 0]);
    this.m2 = Array.from({ length: 9 }, () => [0, 0, 0]);
    this.lastN = -1;
    this.wheel = new Float64Array(NB);

    this.cScore = new Float64Array(NC);
    this.cHits = new Float64Array(NC);
    this.nScore = new Float64Array(NN);
    this.nHits = new Float64Array(NN);
    this.mixScore = 0; this.fairScore = 0; this.nMixScore = 0; this.nUniScore = 0;
    this.replayColor = 0; this.replayNumber = 0;

    // tampons réutilisés
    this.cp = Array.from({ length: NC }, () => new Float64Array(3));
    this.cw = new Float64Array(NC);
    this.pc = new Float64Array(3);
    this.np = Array.from({ length: NN }, () => new Float64Array(NB));
    this.nw = new Float64Array(NN);
    this.wsum = new Float64Array(3);
  }

  // Chances de couleur de chaque stratégie, puis leur moyenne pondérée (dans this.pc).
  predictColor() {
    const { cp, seen, N } = this;
    const dir = (out, counts, total, a) => {
      for (let k = 0; k < 3; k++) out[k] = (counts[k] + a * FAIR3[k]) / (total + a);
    };
    dir(cp[0], [0, 0, 0], 0, 1);
    dir(cp[1], seen, N, A_GLOBAL);
    dir(cp[2], this.rseen, this.queue.length, A_RECENT);

    // Changement après une série : vert d'après sa fréquence, rouge contre noir d'après ce
    // qui a suivi les séries de la même longueur (rouge et noir regroupés).
    const g = (seen[2] + A_GREEN * FAIR.v) / (N + A_GREEN);
    let pRed = 0.5;
    if (this.runC === 0 || this.runC === 1) {
      const p = this.pooled[Math.min(this.run, LMAX)];
      const change = (p.other + A_STREAK * 0.5) / (p.same + p.other + A_STREAK);
      pRed = this.runC === 0 ? 1 - change : change;
    }
    cp[3][0] = (1 - g) * pRed; cp[3][1] = (1 - g) * (1 - pRed); cp[3][2] = g;

    if (this.prev1 < 0) dir(cp[4], [0, 0, 0], 0, 1);
    else { const c = this.m1[this.prev1]; dir(cp[4], c, c[0] + c[1] + c[2], A_MARKOV); }
    if (this.prev2 < 0) dir(cp[5], [0, 0, 0], 0, 1);
    else { const c = this.m2[this.prev2 * 3 + this.prev1]; dir(cp[5], c, c[0] + c[1] + c[2], A_MARKOV); }

    weightsOf(COLOR_EXPERTS, this.cScore, this.cw);
    const pc = this.pc;
    pc[0] = pc[1] = pc[2] = 0;
    for (let e = 0; e < NC; e++) for (let k = 0; k < 3; k++) pc[k] += this.cw[e] * cp[e][k];
    return pc;
  }

  // Chances de chaque numéro dans sa couleur, pour chaque stratégie (dans this.np).
  predictNumber() {
    const [uni, freq, rec, whl] = this.np;
    const wsum = this.wsum;
    wsum[0] = wsum[1] = wsum[2] = 0;
    const base = this.lastN < 0 ? -1 : POS[this.lastN];
    for (let n = 0; n < NB; n++) {
      const v = (base < 0 ? 0 : this.wheel[(POS[n] - base + NB) % NB]) + B_WHEEL;
      whl[n] = v;
      wsum[CIDX[n]] += v;
    }
    for (let n = 0; n < NB; n++) {
      const c = CIDX[n];
      uni[n] = 1 / SIZE3[c];
      freq[n] = (this.cnt[n] + B_FREQ) / (this.seen[c] + B_FREQ * SIZE3[c]);
      rec[n] = (this.rcnt[n] + B_RECENT) / (this.rseen[c] + B_RECENT * SIZE3[c]);
      whl[n] /= wsum[c];
    }
    weightsOf(NUMBER_EXPERTS, this.nScore, this.nw);
    return this.np;
  }

  // Ajoute un tour : on note d'abord ce que chaque stratégie avait prévu.
  feed(n) {
    const c = CIDX[n];
    const d = this.decay;
    const cp = this.cp;
    const pc = this.predictColor();
    for (let e = 0; e < NC; e++) {
      if (argmax3(cp[e]) === c) this.cHits[e]++;
      this.cScore[e] = d * this.cScore[e] + Math.log(cp[e][c]);
    }
    if (argmax3(pc) === c) this.replayColor++;
    this.mixScore = d * this.mixScore + Math.log(pc[c]);
    this.fairScore = d * this.fairScore + Math.log(FAIR3[c]);

    const np = this.predictNumber();
    const nw = this.nw;
    // Numéro que chaque stratégie aurait choisi (chance de la couleur × part dans la couleur).
    const bestP = new Float64Array(NN + 1).fill(-1);
    const best = new Int32Array(NN + 1);
    let within = 0;
    for (let m = 0; m < NB; m++) {
      const w = pc[CIDX[m]];
      let q = 0;
      for (let e = 0; e < NN; e++) {
        const v = np[e][m];
        q += nw[e] * v;
        if (w * v > bestP[e]) { bestP[e] = w * v; best[e] = m; }
      }
      if (w * q > bestP[NN]) { bestP[NN] = w * q; best[NN] = m; }
      if (m === n) within = q;
    }
    for (let e = 0; e < NN; e++) {
      if (best[e] === n) this.nHits[e]++;
      this.nScore[e] = d * this.nScore[e] + Math.log(np[e][n]);
    }
    if (best[NN] === n) this.replayNumber++;
    this.nMixScore = d * this.nMixScore + Math.log(within);
    this.nUniScore = d * this.nUniScore + Math.log(1 / SIZE3[c]);

    this.learn(n, c);
  }

  learn(n, c) {
    // séries
    if (this.N > 0 && this.runC !== 2) {
      const p = this.pooled[Math.min(this.run, LMAX)];
      if (c === 2) p.green++; else if (c === this.runC) p.same++; else p.other++;
    }
    this.run = c === this.runC ? this.run + 1 : 1;
    this.runC = c;
    if (this.run > this.best) { this.best = this.run; this.bestC = c; }
    // suites de couleurs
    if (this.prev1 >= 0) this.m1[this.prev1][c]++;
    if (this.prev2 >= 0) this.m2[this.prev2 * 3 + this.prev1][c]++;
    this.prev2 = this.prev1;
    this.prev1 = c;
    // roue
    if (this.lastN >= 0) this.wheel[(POS[n] - POS[this.lastN] + NB) % NB]++;
    this.lastN = n;
    // fréquences
    this.lastAt[n] = this.N;
    this.N++;
    this.history.push(n);
    this.seen[c]++;
    this.cnt[n]++;
    this.queue.push(n);
    this.rseen[c]++;
    this.rcnt[n]++;
    if (this.queue.length > this.opts.recentWindow) {
      const old = this.queue.shift();
      this.rseen[CIDX[old]]--;
      this.rcnt[old]--;
    }
  }

  result() {
    const N = this.N;
    const pc = Array.from(this.predictColor());
    const cPreds = this.cp.map(a => Array.from(a));
    const cW = Array.from(this.cw);
    const colorProb = { r: pc[0], n: pc[1], v: pc[2] };

    const nPreds = this.predictNumber();
    const nW = Array.from(this.nw);
    const numberProb = Array.from({ length: NB }, (_, m) => {
      let q = 0;
      for (let e = 0; e < NN; e++) q += nW[e] * nPreds[e][m];
      return pc[CIDX[m]] * q;
    });
    const cnt = Array.from(this.cnt);
    const ranking = [...Array(NB).keys()].sort((a, b) => numberProb[b] - numberProb[a] || cnt[b] - cnt[a] || a - b);

    // Ce que la table montre pour chaque longueur de série
    const streaks = [];
    for (let L = 1; L <= LMAX; L++) {
      const s = this.pooled[L], k = s.same + s.other + s.green;
      const rate = k ? s.other / k : null;
      const z = k ? (rate - FAIR.n) / Math.sqrt(FAIR.n * (1 - FAIR.n) / k) : 0;
      streaks.push({
        length: L, orMore: L === LMAX, cases: k, same: s.same, other: s.other, green: s.green,
        otherRate: rate, sameRate: k ? s.same / k : null, greenRate: k ? s.green / k : null,
        z, significant: k >= MIN_CASES && Math.abs(z) >= Z_LIMIT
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

    const describe = (list, weights, hits, chance) => list.map((e, i) => ({
      key: e.key, label: e.label, desc: e.desc, weight: weights[i], hits: hits[i], cases: N,
      rate: N ? hits[i] / N : null, chance
    }));
    const experts = describe(COLOR_EXPERTS, cW, this.cHits, FAIR.r)
      .map((e, i) => ({ ...e, prob: { r: cPreds[i][0], n: cPreds[i][1], v: cPreds[i][2] } }));
    const numberExperts = describe(NUMBER_EXPERTS, nW, this.nHits, 1 / NB);
    const lead = experts.slice().sort((a, b) => b.weight - a.weight)[0];

    // Avantage sur le hasard : écart de score (log-vraisemblance des derniers tours) entre la
    // prédiction et le hasard pur. 3 correspond à environ 20 contre 1, 4,6 à 100 contre 1.
    const verdict = x => (x >= Math.log(100) ? 'strong' : x >= Math.log(20) ? 'likely' : 'none');
    const edge = {
      color: { score: this.mixScore - this.fairScore, level: verdict(this.mixScore - this.fairScore) },
      number: { score: this.nMixScore - this.nUniScore, level: verdict(this.nMixScore - this.nUniScore) },
      replay: { cases: N, color: this.replayColor, number: this.replayNumber }
    };

    return {
      total: N,
      last: N ? this.history[N - 1] : null,
      current: N ? { color: COLORS[this.runC], length: this.run } : null,
      longest: N ? { color: COLORS[this.bestC], length: this.best } : null,
      counts: cnt,
      gaps: cnt.map((_, m) => (this.lastAt[m] < 0 ? null : N - 1 - this.lastAt[m])),
      colorProb,
      colorPick: ['r', 'n', 'v'].sort((a, b) => colorProb[b] - colorProb[a])[0],
      basis: N ? { kind: 'ensemble', lead: lead.key, label: lead.label, weight: lead.weight } : { kind: 'none' },
      numberProb,
      top: ranking.slice(0, 5).map(m => ({ n: m, p: numberProb[m] })),
      streaks,
      fairness,
      experts,
      numberExperts,
      edge,
      settings: { memory: this.opts.memory, recentWindow: this.opts.recentWindow }
    };
  }
}

function analyze(spins, options) {
  const model = new Model(options);
  for (const n of spins) model.feed(n);
  return model.result();
}

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

// Prédiction enregistrée juste avant d'ajouter un tour, pour l'historique et la justesse.
function snapshotOf(a) {
  return {
    pc: a.colorPick,
    pn: a.top[0].n,
    pr: { r: round(a.colorProb.r, 4), n: round(a.colorProb.n, 4), v: round(a.colorProb.v, 4) },
    pnp: round(a.top[0].p, 5)
  };
}
const snapshot = (spins, options) => snapshotOf(analyze(spins, options));

module.exports = {
  NB, ZERO_ZERO, FAIR, LMAX, MIN_TEST, WHEEL, DEFAULTS, COLOR_EXPERTS, NUMBER_EXPERTS,
  Model, label, color, parseNumber, analyze, snapshot, snapshotOf, gammq, runChance
};
