// Calcolo puro: nessun accesso alla pagina, così si può testare con Node.
export const G = 9.81;
const SPEEDS = [1, 2, 4, 8, 16, 32];
// Distanza naso-piedi come frazione della statura, e statura media: servono solo
// a capire se il video è rallentato, mai a calcolare l'altezza del salto.
const NOSE_TO_FOOT = 0.91, BODY_M = 1.7;

/** Altezza in cm dal tempo di volo reale in secondi. */
export const heightCm = t => 100 * G * t * t / 8;
export const takeoffSpeed = t => G * t / 2;
/** Errore in cm se il tempo di volo è sbagliato di un fotogramma. */
export const marginCm = (t, dt) => 100 * G * t * dt / 4;

const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

/** Dai 33 punti del corpo alle misure che servono, in pixel (y verso il basso). */
export function features(t, lm, w, h) {
  if (!lm) return null;
  const y = i => lm[i].y * h, low = Math.max(y(29), y(30), y(31), y(32));
  const L = low - y(0);
  if (L < h * 0.12) return null; // corpo non in piedi o troppo lontano
  return { t, low, hip: (y(23) + y(24)) / 2, L, x: (lm[31].x + lm[32].x) / 2 * w };
}

/** Cerca i salti: punti in cui entrambi i piedi e il bacino salgono e poi tornano giù. */
export function findJumps(samples) {
  const s = samples.filter(Boolean);
  if (s.length < 5) return [];
  const found = [];
  for (let i = 1; i < s.length - 1; i++) {
    if (s[i].low > s[i - 1].low || s[i].low > s[i + 1].low) continue;
    const L = s[i].L, side = d => {
      let k = i;
      for (let j = i + d; j >= 0 && j < s.length; j += d) {
        if (s[j].low > s[k].low) k = j;
        else if (s[j].low < s[k].low - 0.015 * L) break;
      }
      return k;
    };
    const l = side(-1), r = side(1);
    const prom = Math.min(s[l].low, s[r].low) - s[i].low;
    const hipRise = (s[l].hip + s[r].hip) / 2 - s[i].hip;
    if (prom < 0.04 * L || hipRise < 0.03 * L) continue;
    let a = i, b = i;
    const air = j => s[j].low < s[i].low + 0.75 * prom;
    while (a > 0 && air(a - 1)) a--;
    while (b < s.length - 1 && air(b + 1)) b++;
    found.push({ prom: prom / L, peak: s[i].t, from: s[a].t, to: s[b].t, x: s[i].x, L });
  }
  found.sort((p, q) => q.prom - p.prom);
  const keep = [];
  for (const j of found)
    if (j.prom > 0.35 * found[0].prom && !keep.some(k => j.peak >= k.from && j.peak <= k.to)) keep.push(j);
  return keep.sort((p, q) => p.peak - q.peak);
}

/** Tratto di video da riguardare in dettaglio: il volo più un po' di terreno prima e dopo. */
export function windowOf(j, step) {
  const pad = Math.max(2 * step, 0.4 * (j.to - j.from));
  return [j.from - pad, j.to + pad];
}

/** Minimi quadrati di y = a + b·t + c·t² */
export function fitParabola(pts) {
  const t0 = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (const [t, y] of pts) {
    const v = [1, t - t0, (t - t0) ** 2];
    for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) m[i][j] += v[i] * v[j]; m[i][3] += v[i] * y; }
  }
  for (let i = 0; i < 3; i++) {
    let p = i; for (let k = i + 1; k < 3; k++) if (Math.abs(m[k][i]) > Math.abs(m[p][i])) p = k;
    [m[i], m[p]] = [m[p], m[i]];
    if (Math.abs(m[i][i]) < 1e-12) return null;
    for (let k = 0; k < 3; k++) if (k !== i) { const f = m[k][i] / m[i][i]; for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j]; }
  }
  const [a, b, c] = m.map((r, i) => r[3] / r[i]);
  const root = d => { const D = b * b - 4 * c * (a - d); return D < 0 || c >= 0 ? null : [(-b + Math.sqrt(D)) / (2 * c) + t0, (-b - Math.sqrt(D)) / (2 * c) + t0]; };
  return { at: t => a + b * (t - t0) + c * (t - t0) ** 2, top: a - b * b / (4 * c), root };
}

/**
 * Dai campioni fitti attorno a un salto ricava stacco e atterraggio (tempo del video)
 * e il fattore di rallentamento. In volo il corpo segue una parabola: la si estrapola
 * fino al livello del terreno, così il rumore dei punti vicino a terra pesa poco.
 */
export function refine(samples, L) {
  const s = samples.filter(Boolean);
  if (s.length < 6) return null;
  let p = 0; s.forEach((q, i) => { if (q.low < s[p].low) p = i; });
  const ground = part => {
    if (part.length < 2) return null;
    const mx = Math.max(...part.map(q => q.low)), tol = 0.15 * (mx - s[p].low);
    const near = part.filter(q => q.low >= mx - tol);
    return { t: median(near.map(q => q.t)), y: median(near.map(q => q.low)) };
  };
  const A = ground(s.slice(0, p)), B = ground(s.slice(p + 1));
  if (!A || !B) return null;
  const base = t => A.y + (B.y - A.y) * (t - A.t) / (B.t - A.t);
  const lift = s.map(q => base(q.t) - q.low), top = lift[p];
  if (top < 0.03 * L) return null;
  let a = p, b = p;
  while (a > 0 && lift[a - 1] > 0.25 * top) a--;
  while (b < s.length - 1 && lift[b + 1] > 0.25 * top) b++;
  if (b - a < 3) return null;
  const idx = s.slice(a, b + 1).map((q, i) => [q, lift[a + i]]);
  const roots = fitParabola(idx.map(([q, y]) => [q.t, y]))?.root(0);
  const hip = fitParabola(idx.map(([q]) => [q.t, -q.hip]));
  if (!roots || !hip) return null;
  const [t0, t1] = roots;
  const rise = (hip.top - (hip.at(t0) + hip.at(t1)) / 2) / L * NOSE_TO_FOOT * BODY_M;
  return { t0, t1, hipTop: -hip.top, flightPx: hip.top - (hip.at(t0) + hip.at(t1)) / 2, ground: base((t0 + t1) / 2), ...guessSpeed(t1 - t0, rise) };
}

/**
 * Rapporto tra la salita del bacino da quando si sta in piedi con i talloni a terra e la
 * salita del solo volo. È maggiore di 1 perché allo stacco si è già sulle punte.
 * La scala in cm la dà il volo stesso, quindi la statura non serve. null se non è credibile.
 */
export function standingRatio(samples, r, L) {
  const T = r.t1 - r.t0;
  const near = samples.filter(q => q && Math.abs(q.low - r.ground) < 0.04 * L && q.t > r.t0 - 8 * T && q.t < r.t1 + 8 * T);
  if (near.length < 5) return null;
  const tall = median(near.map(q => q.L)), still = near.filter(q => Math.abs(q.L - tall) < 0.025 * tall);
  if (still.length < 4) return null;
  const extra = median(still.map(q => q.hip)) - r.hipTop - r.flightPx;
  // Alzarsi sulle punte vale circa il 2-13% della distanza naso-piedi
  return extra > 0.02 * L && extra < 0.13 * L ? 1 + extra / r.flightPx : null;
}

/** Quante volte è rallentato il video: confronta durata del volo e salita del bacino. */
export function guessSpeed(videoSeconds, riseM) {
  if (!(riseM > 0.02)) return { speed: 1, sure: false };
  const raw = videoSeconds / Math.sqrt(8 * riseM / G);
  const off = k => Math.abs(Math.log2(raw / k));
  const speed = SPEEDS.reduce((x, k) => off(k) < off(x) ? k : x);
  return { speed, sure: off(speed) < 0.35 };
}
