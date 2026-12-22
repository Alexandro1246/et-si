// Mesures financières pures.
/** VAN d'une liste de flux [{t: jours, v}] au taux r (ACT/365). */
const van = (f, r) => f.reduce((s, x) => s + x.v / Math.pow(1 + r, x.t / 365), 0);
/**
 * TRI annualisé sur flux datés (versement négatif, récupération positive).
 * Renvoie {ok, r} ou {ok:false, motif}. Une solution multiple n'est jamais choisie arbitrairement.
 */
export function tri(flux) {
  const f = flux.filter(x => Math.abs(x.v) > 1e-12);
  if (f.length < 2) return { ok: false, motif: 'moins de deux flux' };
  const t0 = Math.min(...f.map(x => x.t)); const g = f.map(x => ({ t: x.t - t0, v: x.v }));
  if (!(g.some(x => x.v > 0) && g.some(x => x.v < 0))) return { ok: false, motif: 'flux de même signe' };
  if (g.every(x => x.t === 0)) return { ok: false, motif: 'durée nulle' };
  // Balayage dense en log(1+r), de -99,99 % à +1 000 000 %
  const roots = []; const lo = Math.log(1e-4), hi = Math.log(1e4), N = 1200;
  let px = lo, pv = van(g, Math.exp(lo) - 1);
  for (let i = 1; i <= N; i++) {
    const x = lo + (hi - lo) * i / N, v = van(g, Math.exp(x) - 1);
    if (pv === 0) roots.push(px);
    else if (Number.isFinite(pv) && Number.isFinite(v) && pv * v < 0) {
      let a = px, b = x, fa = pv;
      for (let k = 0; k < 80; k++) { const m = (a + b) / 2, fm = van(g, Math.exp(m) - 1); if (fa * fm <= 0) b = m; else { a = m; fa = fm; } }
      roots.push((a + b) / 2);
    }
    px = x; pv = v;
  }
  if (roots.length === 0) return { ok: false, motif: 'aucune solution dans [-99,99 % ; +1 000 000 %]' };
  if (roots.length > 1) return { ok: false, motif: 'solutions multiples (' + roots.length + ')' };
  return { ok: true, r: Math.exp(roots[0]) - 1 };
}
/** Indice de performance (base 1) corrigé des flux externes. v: valeurs de clôture ; f: flux externes nets inclus ce jour-là, en début de journée. */
export function indicePerf(v, f, v0) {
  const n = v.length, out = new Float64Array(n); let ix = 1, prev = v0;
  for (let i = 0; i < n; i++) {
    const base = prev + f[i];
    if (base > 1e-9) ix *= v[i] / base;
    out[i] = ix; prev = v[i];
  }
  return out;
}
/** Baisse maximale d'une série positive : {dd (négatif ou nul), haut, bas} en indices. */
export function baisseMax(a, depart = null) {
  let p = depart ?? a[0], ip = depart === null ? 0 : -1, dd = 0, haut = ip, bas = ip;
  for (let i = 0; i < a.length; i++) {
    if (a[i] > p) { p = a[i]; ip = i; }
    else if (p > 0 && a[i] / p - 1 < dd) { dd = a[i] / p - 1; haut = ip; bas = i; }
  }
  return { dd, haut, bas };
}
export function multiplesFonds({ appele, distribue, valeur }) {
  if (!(appele > 0)) return { dpi: null, tvpi: null };
  return { dpi: distribue / appele, tvpi: valeur === null || valeur === undefined ? null : (distribue + valeur) / appele };
}
export function quantile(sorted, q) {
  if (!sorted.length) return null;
  const x = (sorted.length - 1) * q, i = Math.floor(x);
  return sorted[i] + (x - i) * ((sorted[i + 1] ?? sorted[i]) - sorted[i]);
}
/** Recherche d'un zéro par dichotomie sur [a,b] ; null si pas de changement de signe. */
export function zero(fn, a, b, it = 60) {
  let fa = fn(a), fb = fn(b); if (fa === 0) return a; if (fb === 0) return b;
  if (!Number.isFinite(fa) || !Number.isFinite(fb) || fa * fb > 0) return null;
  for (let i = 0; i < it; i++) { const m = (a + b) / 2, fm = fn(m); if (fa * fm <= 0) b = m; else { a = m; fa = fm; } }
  return (a + b) / 2;
}
