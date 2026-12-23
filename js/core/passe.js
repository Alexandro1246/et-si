// Ce qui s'est déjà passé : le même plan commencé à chaque fin de mois du passé et gardé la même durée. Cours observés, aucun tirage, aucune hypothèse de rendement.
import { fromDay, toDay } from './util.js'; import { dernierAvant, finMois } from './risk.js'; import { enAttente } from './direct.js';
export const DEBUT_PASSE = '2016-01-31', MINIMUM = 12;
/** Série historique qui représente une ligne, ou null si aucune n'est embarquée. */
export const repere = l => enAttente(l) ? null : l.cat === 'crypto' ? ({ BTC: 'BTC', ETH: 'ETH' }[l.actif] || null) : l.cat === 'etf' || l.cat === 'action' ? 'SP' : null;
/**
 * series : { BTC, ETH, SP } en euros, [[jour, cours]]. Les lignes sans historique et l'argent non réparti gardent leur montant.
 * Renvoie { n, pertes, pire, milieu, mieux, creux, couvert, fixes, premier, dernier, verse, mois } ; n = 0 si rien n'est couvert.
 */
export function passe(p, series, mois) {
  const L = p.lignes.filter(l => l.montant > 0), T = {}, fixes = []; let place = 0;
  for (const l of L) { place += l.montant; const k = repere(l); if (k && series[k]?.length) T[k] = (T[k] || 0) + l.montant; else fixes.push(l.nom); }
  const K = Object.keys(T), couvert = K.reduce((s, k) => s + T[k], 0), verse = p.capital + (p.mensuel || 0) * mois, vide = { n: 0, couvert, fixes, verse, mois }; if (!K.length || !(mois >= 1)) return vide;
  const lire = (k, j) => { const x = dernierAvant(series[k], j); return x && j - x[0] <= 5 ? x[1] : null; }, fin = Math.min(...K.map(k => series[k].at(-1)[0])), M = [];
  for (let j = finMois(toDay(DEBUT_PASSE), 0); j <= fin; j = finMois(j + 1, 0)) M.push([j, K.map(k => lire(k, j))]);
  const part = K.map(k => p.repartition === 'tresorerie' ? 0 : T[k] / place), parMois = p.mensuel || 0, fixe0 = p.capital - couvert, fixeM = parMois * (1 - part.reduce((a, b) => a + b, 0)), R = []; let creux = null;
  for (let i = 0; i + mois < M.length; i++) {
    const f = M.slice(i, i + mois + 1); if (f.some(([, v]) => v.some(x => !(x > 0)))) continue; const q = K.map((k, n) => T[k] / f[0][1][n]); let v = p.capital;
    for (let m = 1; m <= mois; m++) { v = fixe0 + fixeM * m; for (let n = 0; n < K.length; n++) { q[n] += parMois * part[n] / f[m][1][n]; v += q[n] * f[m][1][n]; } const mis = p.capital + parMois * m; if (!creux || v / mis < creux.valeur / creux.verse) creux = { valeur: v, verse: mis, date: fromDay(f[m][0]), debut: fromDay(f[0][0]) }; }
    R.push({ valeur: v, debut: fromDay(f[0][0]), fin: fromDay(f[mois][0]) });
  }
  if (!R.length) return vide; const S = R.slice().sort((x, y) => x.valeur - y.valeur);
  return { ...vide, n: R.length, pertes: R.filter(x => x.valeur < verse - 0.005).length, pire: S[0], milieu: S[S.length - 1 >> 1], mieux: S.at(-1), creux, premier: R[0], dernier: R.at(-1) };
}
