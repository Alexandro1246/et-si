// Valeur d'un plan aux cours réels. Fonctions pures : aucun taux supposé, le plan reçu n'est jamais modifié.
import { clone, toDay, fromDay } from './util.js';
import { nettoyer } from './scenarios.js';
const COMMUNS = ['BTC', 'ETH', 'SOL'], liquide = l => ['crypto', 'etf', 'action'].includes(l.cat);
const avant = (s, j) => { let a = 0, b = s.length - 1, k = -1; while (a <= b) { const m = a + b >> 1; if (s[m][0] <= j) { k = m; a = m + 1; } else b = m - 1; } return k < 0 ? null : s[k]; };
/** Série de cours réels suivie par une ligne : { cle, devise }, ou null si elle n'en a pas. */
export function suivi(l) {
  if (l.cat === 'crypto') return COMMUNS.includes(l.actif) ? { cle: l.actif, devise: 'EUR' } : null;
  if (l.cat === 'etf' || l.cat === 'action') { const t = l.suivi ?? (l.cat === 'etf' ? 'VT' : ''); return t ? { cle: t, devise: 'USD' } : null; } return null;
}
export const aSuivre = P => { const c = new Set(), t = new Set(); for (const p of P) if (!p.lignes.some(l => l.cat === 'etf')) t.add('VT'); for (const p of P) for (const l of p.lignes) if (l.montant > 0 || l.cat === 'etf') { // l'ETF sert aussi de référence dans les comparaisons
  if (l.cat === 'minage') c.add('BTC'); const s = !['serie', 'trajectoire'].includes(l.mode) && suivi(l); if (s) (s.devise === 'EUR' ? c : t).add(s.cle); } return { cryptos: [...c], titres: [...t] }; };
/** Fonds et mineurs saisis avec une « performance supposée » : revient au modèle sans taux quand il existe, sinon valeur inchangée. */
const sansTaux = l => { if (l.cat === 'pe') { if (l.mode === 'taux' && l.appels?.length) l.mode = 'economique'; l.taux = 0; l.vlAuto = null; } else if (l.cat === 'minage') { if (l.mode === 'taux' && l.mineur) l.mode = 'economique'; l.taux = 0; if (l.mineur) { l.mineur.diffAn = 0; l.mineur.elecAn = 0; l.mineur.jetonAn = 0; } } return l; };
const commun = p => { const q = clone(p); delete q.parcours; for (const a of COMMUNS) if (q.marche[a]) { q.marche[a].r = 0; delete q.marche[a].serie; } q.marche.fxAn = 0; delete q.marche.fxSerie; q.lignes.forEach(sansTaux); return q; };
/**
 * Plan suivi du jour debut à aujourd'hui. series : { BTC: [[jour, cours]], VT: …, 'USD/EUR': …, RESEAU: … }, dernier point = maintenant.
 * Renvoie { p, manque, notes, plusTot } ; manque : raisons qui empêchent le calcul ; plusTot : premier départ possible.
 */
export function enDirect(p0, { debut, auj, series }) {
  const p = commun(p0), d = toDay(debut), a = toDay(auj), manque = [], notes = []; let plusTot = 0; Object.assign(p, { debut, fin: auj, pasMois: a - d > 800 ? 12 : 1 });
  const lire = (cle, nom) => { const s = series[cle] || []; if (!s.length || a - s.at(-1)[0] > 7) { manque.push(nom + ' : cours récents pas encore reçus.'); return null; } plusTot = Math.max(plusTot, s[0][0]); if (s[0][0] > d) { manque.push(nom + ' : cours connus depuis le ' + fromDay(s[0][0]).split('-').reverse().join('/') + ' seulement. Choisissez un départ plus récent.'); return null; } return s.filter(([j]) => j >= d - 40 && j <= a); };
  let btc = false, usd = false;
  for (const l of p.lignes) {
    if (!(l.montant > 0)) continue; if (l.cat === 'minage') { btc = usd = true; continue; } if (!liquide(l)) continue;
    if (l.mode === 'trajectoire') { if (l.devise === 'USD') usd = true; notes.push(l.nom + ' : suit la trajectoire que vous avez saisie.'); continue; }
    if (l.mode === 'serie') { l.serie = lire(l.serieId, l.nom); if (l.devise === 'USD') usd = true; continue; }
    const s = suivi(l); if (!s) { l.montant = 0; notes.push(l.nom + ' : aucun cours suivi, son argent reste non investi.' + (l.cat === 'crypto' ? '' : ' Choisissez-le dans « Titres suivis en direct ».')); continue; }
    if (s.devise === 'EUR') { l.mode = 'marche'; if (s.cle === 'BTC') btc = true; else if (p.marche[s.cle]) p.marche[s.cle].serie = lire(s.cle, l.nom); } else { Object.assign(l, { mode: 'serie', serieId: s.cle, serie: lire(s.cle, l.nom + ' (' + s.cle + ')'), devise: 'USD', fraction: true, rendement: 0, brut: false }); usd = true; }
  }
  if (btc) p.marche.BTC.serie = lire('BTC', 'Bitcoin'); if (usd) p.marche.fxSerie = lire('USD/EUR', 'Euro/dollar');
  if (p.lignes.some(l => l.cat === 'minage' && l.montant > 0)) { const s = (series.RESEAU || []).filter(([j]) => j >= d - 40 && j <= a); if (s.length && s[0][0] <= d) { p.reseau = lisser(s); if (a - s.at(-1)[0] > 3) notes.push('Minage : puissance du réseau connue jusqu’au ' + fromDay(s.at(-1)[0]).split('-').reverse().join('/') + ', gardée ensuite.'); } else notes.push('Minage : puissance réelle du réseau indisponible, valeur saisie utilisée.'); }
  return { p, manque: [...new Set(manque)], notes, plusTot: plusTot ? fromDay(plusTot) : null };
}
/** Moyenne de 7 jours : la puissance quotidienne du réseau est une estimation très bruitée. */
const lisser = s => s.map(([j], i) => { const f = s.slice(Math.max(0, i - 6), i + 1); return [j, f.reduce((t, x) => t + x[1], 0) / f.length]; });
/** Plan projeté à partir d'aujourd'hui, cours inchangés tant qu'aucun scénario ne les fait bouger. */
export function neutre(p0, { auj, series = {} }) {
  const p = commun(p0), a = toDay(auj), der = k => avant(series[k] || [], a)?.[1], fx = der('USD/EUR'); Object.assign(p, { debut: auj, fin: p.fin && p.fin > auj ? p.fin : null });
  for (const k of COMMUNS) if (p.marche[k] && der(k) > 0) p.marche[k].px = der(k); if (fx > 0) p.marche.usdEur = fx;
  const eh = lisser(series.RESEAU || []).at(-1)?.[1];
  for (const l of p.lignes) {
    if (l.cat === 'pe') l.vlAuto = 0; if (l.cat === 'minage' && l.mineur && eh > 0) l.mineur.reseauEH = eh; if (!liquide(l) || l.mode === 'trajectoire' || l.mode === 'marche') continue;
    const s = l.mode === 'serie' ? { cle: l.serieId, devise: l.devise } : suivi(l), v = s && der(s.cle); Object.assign(l, { mode: 'taux', taux: 0, brut: false, fraction: s?.devise === 'USD' && s.cle === suivi(l)?.cle ? true : l.fraction }); delete l.serie; if (v > 0) { l.px0 = v; l.devise = s.devise; }
  }
  return p;
}
/** Le même plan avec les années d'un scénario ; une année vide garde les cours inchangés. */
export const projeter = (p, s, donnees) => { const q = neutre(p, donnees), parcours = nettoyer(s?.annees); return Object.keys(parcours).length ? { ...q, parcours } : q; };
