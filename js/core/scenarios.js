// Scénarios : écarts annuels ajoutés aux hypothèses du plan. Fonctions pures, le plan reçu n'est jamais modifié.
import { clone } from './util.js';
export const SCENARIOS = { prudent: 'Prudent', central: 'Central', favorable: 'Favorable' };
/** Valeurs d'exemple, à remplacer : ce ne sont ni des prévisions ni des statistiques. minage : écart sur la hausse annuelle de la difficulté. */
export const ECARTS = { prudent: { crypto: -0.15, etf: -0.05, pe: -0.05, action: -0.07, minage: 0.1 }, favorable: { crypto: 0.15, etf: 0.04, pe: 0.04, action: 0.06, minage: -0.1 } };
const plus = (v, e) => Math.max(-0.95, +(v + e).toFixed(10));
export function scenario(p, nom, ecarts = ECARTS) {
  const e = ecarts[nom]; if (!e) return p; const q = clone(p);
  for (const a of ['BTC', 'ETH', 'SOL']) if (q.marche[a]) q.marche[a].r = plus(q.marche[a].r, e.crypto);
  for (const l of q.lignes) {
    if (l.mode === 'taux') l.taux = plus(l.taux || 0, l.cat === 'minage' ? -e.minage : e[l.cat]);
    else if (l.cat === 'pe' && l.vlAuto != null) l.vlAuto = plus(l.vlAuto, e.pe);
    else if (l.cat === 'minage' && l.mineur) l.mineur.diffAn = plus(l.mineur.diffAn, e.minage);
  }
  return q;
}
