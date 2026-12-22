// Scénarios de l'utilisateur : un taux par année et par actif. Fonctions pures, le plan reçu n'est jamais modifié.
import { toDay } from './util.js';
/** Actifs réglables : nom, bornes et pas du curseur. minage : évolution de la difficulté du réseau. */
export const ACTIFS_SCEN = { BTC: ['Bitcoin', -0.9, 2, 0.05], ETH: ['Ethereum', -0.9, 2, 0.05], SOL: ['Solana', -0.9, 2, 0.05], etf: ['ETF', -0.6, 0.6, 0.01], action: ['Actions', -0.8, 1, 0.01], pe: ['Capital-investissement', -0.6, 0.6, 0.01], minage: ['Difficulté du minage', -0.5, 1.5, 0.05] };
export const BAS = -0.95, HAUT = 100;
/** Une année vide (null) garde le taux du plan. */
export const taux = v => typeof v === 'number' && Number.isFinite(v) ? Math.min(HAUT, Math.max(BAS, v)) : null;
export function nettoyer(annees) { const o = {}; for (const k of Object.keys(ACTIFS_SCEN)) if (Array.isArray(annees?.[k])) { const a = annees[k].slice(0, 60).map(taux); if (a.some(v => v !== null)) o[k] = a; } return o; }
export const scenario = (p, s) => { if (!s) return p; const parcours = nettoyer(s.annees); return Object.keys(parcours).length ? { ...p, parcours } : p; };
/** Taux du plan pour un actif, ou null si le plan ne l'utilise pas. */
export function tauxPlan(p, k) {
  const L = p.lignes.filter(l => l.montant > 0);
  if (k === 'minage') return L.find(l => l.cat === 'minage' && l.mode !== 'taux')?.mineur.diffAn ?? null;
  if (p.marche[k]) return L.some(l => l.cat === 'crypto' && l.actif === k && l.mode === 'marche' || k === 'BTC' && l.cat === 'minage' && l.mode !== 'taux') ? p.marche[k].r : null;
  const l = L.find(x => x.cat === k && (x.mode === 'taux' || k === 'pe' && x.vlAuto != null)); return l ? (l.mode === 'taux' ? l.taux : l.vlAuto) : null;
}
/** Variations annuelles réellement observées, en euros pour les cours. hist : data/historique.json. Une donnée absente donne null. */
export function anneesReelles(hist, debut, nb) {
  const lire = (id, date, marge) => { const s = hist?.[id]; if (!s) return null; const cible = toDay(date) - toDay(s.debut); let a = 0, b = s.jours.length - 1, i = -1; while (a <= b) { const m = a + b >> 1; if (s.jours[m] <= cible) { i = m; a = m + 1; } else b = m - 1; } return i >= 0 && cible - s.jours[i] <= marge ? { s, i, v: s.valeurs[i] } : null; };
  const eur = id => d => { const x = lire(id, d, 7), f = lire('usd_par_eur', d, 7); return x && f ? x.v / f.v : null; };
  const reseau = d => { const x = lire('reseau_eh', d, 7); if (!x || x.i < 29) return null; let t = 0; for (let k = x.i - 29; k <= x.i; k++) t += x.s.valeurs[k]; return t / 30; }; // moyenne de 30 jours : la mesure quotidienne est bruitée
  const sp = d => lire('sp500_tr_eur', d, 7)?.v ?? null, src = { BTC: eur('btc_usd'), ETH: eur('eth_usd'), etf: sp, action: sp, minage: reseau }, o = {};
  for (const [k, f] of Object.entries(src)) o[k] = Array.from({ length: nb }, (_, i) => { const a = f(debut + i - 1 + '-12-31'), b = f(debut + i + '-12-31'); return a > 0 && b > 0 ? +(b / a - 1).toFixed(4) : null; });
  return o;
}
/** Variation totale répartie également sur ans années : le même taux chaque année, puis plus rien. */
export const etaler = (total, ans) => Array(ans).fill(taux((1 + total) ** (1 / ans) - 1));
/** Années produites par les réponses du parcours guidé : { BTC: { total: 0.5, ans: 2 } }. La clé tout vaut pour chaque placement, y compris ceux d'un autre plan. */
export const anneesGuide = g => g?.tout ? Object.fromEntries(Object.keys(ACTIFS_SCEN).filter(k => k !== 'minage').map(k => [k, etaler(g.tout.total, g.tout.ans)])) : Object.fromEntries(Object.entries(g || {}).map(([k, x]) => [k, etaler(x.total, x.ans)]));
/** Années réelles rejouées à partir d'aujourd'hui : passe = { debut: 2022, nb: 2 }. */
export const anneesPasse = (hist, passe) => nettoyer(anneesReelles(hist, passe.debut, passe.nb));
/** Vrai si le scénario rejoue des années réelles et n'a pas été retouché depuis. */
export const estPasse = (s, hist) => !!s?.passe && Object.keys(nettoyer(s.annees)).length > 0 && JSON.stringify(anneesPasse(hist, s.passe)) === JSON.stringify(nettoyer(s.annees));
/** Pire et meilleure année civile observées pour un placement : { pire: [année, variation], mieux: [...] }, ou null sans historique. */
export function reperes(hist, k, debut = 2016, nb = 10) { const L = (anneesReelles(hist, debut, nb)[k] || []).map((v, i) => [debut + i, v]).filter(x => x[1] !== null).sort((a, b) => a[1] - b[1]); return L.length ? { pire: L[0], mieux: L.at(-1), debut: Math.min(...L.map(x => x[0])), fin: Math.max(...L.map(x => x[0])) } : null; }
/** Vrai si le scénario vient du parcours guidé et n'a pas été retouché année par année depuis. */
export const estGuide = s => !!s?.guide && Object.keys(s.guide).length > 0 && JSON.stringify(nettoyer(anneesGuide(s.guide))) === JSON.stringify(nettoyer(s.annees));
