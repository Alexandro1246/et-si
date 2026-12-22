// Simulateur patrimonial : cinq catégories, une seule trésorerie, pas quotidien.
import { toDay, addMonths, growth, growthEntre, tauxAnnuels, isWeekend, fromDay } from './util.js';
import { tri, baisseMax, multiplesFonds } from './finance.js';
import { creerMineur, MINEUR_DEFAUT } from './mining.js';

export const CATEGORIES = { crypto: 'Cryptomonnaies', etf: 'ETF', pe: 'Capital-investissement', minage: 'Minage GoMining', action: 'Actions en direct' };
export const ORDRE = ['crypto', 'etf', 'pe', 'minage', 'action'];

/** Hypothèses de marché communes à tous les portefeuilles comparés. Valeurs fictives. */
export const MARCHE_DEFAUT = { BTC: { px: 72000, r: 0.08 }, ETH: { px: 2200, r: 0.06 }, SOL: { px: 90, r: 0.05 }, usdEur: 1.1, fxAn: 0 };
export const PF_DEFAUT = {
  nom: 'Nouvelle allocation', capital: 5000, debut: '2027-01-01', annees: 5, fin: null, inflation: null,
  mensuel: 0, repartition: 'cible', apportsCible: null, retraits: [], vendrePourRetrait: true,
  rebal: { mode: 'aucun', mois: 12 }, marche: structuredClone(MARCHE_DEFAUT), lignes: [], chocs: []
};
const COM = { fraisFixe: 0, fraisPct: 0, spread: 0, fraction: true, devise: 'EUR', mode: 'taux', taux: 0, px0: 100, rendement: 0, distMois: 12, delaiPaiement: 0, reinvestir: false, dividendes: [], divisions: [], points: [], interp: 'lineaire', perteTotaleMois: null, sortieFixe: 0, sortiePct: 0 };
export const LIGNE = {
  crypto: (actif = 'BTC') => ({ ...structuredClone(COM), cat: 'crypto', nom: { BTC: 'Bitcoin (BTC)', ETH: 'Ethereum (ETH)', SOL: 'Solana (SOL)' }[actif] || actif, actif, mode: 'marche', fraisPct: 0.0026, sortiePct: 0.0026, montant: 0 }),
  etf: () => ({ ...structuredClone(COM), cat: 'etf', nom: 'ETF Monde capitalisant', isin: '', taux: 0.05, px0: 100, fraisPct: 0.0035, sortiePct: 0.0035, fraction: false, brut: false, ter: 0, montant: 0 }),
  action: () => ({ ...structuredClone(COM), cat: 'action', nom: 'Action à sélectionner', symbole: '', taux: 0.06, px0: 50, fraisPct: 0.0035, sortiePct: 0.0035, fraction: false, montant: 0 }),
  pe: () => ({ cat: 'pe', nom: 'Fonds non coté', mode: 'economique', taux: 0.08, montant: 0, ticket: 0, reserve: true, fraisPct: 0, appels: [{ mois: 0, part: 0.6 }, { mois: 12, part: 0.4 }], distributions: [], vl: [], vlAuto: 0.08, sortieMois: 60, reportMois: 0, decote: 0 }),
  minage: () => ({ cat: 'minage', nom: 'Mineur hébergé (fictif)', mode: 'economique', taux: 0, montant: 0, mineur: { ...MINEUR_DEFAUT } })
};

/** Montant affecté au départ, engagement non réservé exclu. */
export function affecte(l) {
  if (l.cat === 'pe' && l.mode !== 'taux' && !l.reserve) return appelsEur(l).filter(a => a.mois === 0).reduce((s, a) => s + a.montant, 0) * (1 + (l.fraisPct || 0));
  return +l.montant || 0;
}
const appelsEur = l => l.appels.map(a => ({ mois: a.mois, montant: a.montant ?? l.montant * a.part, imprevu: a.imprevu })).sort((a, b) => a.mois - b.mois);
export function bilanAffectation(p) {
  const tot = p.lignes.reduce((s, l) => s + affecte(l), 0) + (p.attente || 0), reste = p.capital - tot;
  const frais = p.lignes.reduce((s, l) => s + fraisEntree(l, affecte(l)), 0);
  return { total: tot, reste: Math.max(0, Math.round(reste * 100) / 100), depassement: reste < -0.004 ? -reste : 0, frais, poids: Object.fromEntries(ORDRE.map(c => [c, p.capital > 0 ? p.lignes.filter(l => l.cat === c).reduce((s, l) => s + affecte(l), 0) / p.capital : 0])) };
}
const fraisEntree = (l, m) => m <= 0 || l.cat === 'pe' || l.cat === 'minage' ? (l.cat === 'pe' && l.mode !== 'taux' ? m * (l.fraisPct || 0) : 0) : Math.min(m, (l.fraisFixe || 0) + (m - (l.fraisFixe || 0)) * (1 - 1 / (1 + (l.fraisPct || 0))));

/** Contrôles bloquants, dans les mots de l'utilisateur. */
export function controler(p) {
  const e = [];
  if (!(p.capital > 0)) e.push('Le capital initial doit être positif.');
  if (Number.isNaN(toDay(p.debut))) e.push('La date de départ est absente ou invalide.');
  if (p.fin && !(toDay(p.fin) > toDay(p.debut))) e.push('La date de fin doit suivre la date de départ.');
  if (!p.fin && !(p.annees > 0)) e.push('L’horizon doit être positif.');
  const b = bilanAffectation(p); if (b.depassement) e.push('Dépassement de ' + new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(b.depassement) + ' € : réduisez une ligne ou augmentez le capital.');
  const pos = v => typeof v === 'number' && v > 0;
  for (const l of p.lignes) {
    if (!(l.montant >= 0)) e.push(l.nom + ' : montant négatif ou absent.');
    if (!(l.montant > 0)) continue;
    if (l.mode === 'taux' && !(typeof l.taux === 'number' && l.taux >= -1)) e.push(l.nom + ' : taux annuel absent ou inférieur à −100 %.');
    if (l.mode === 'serie' && !(l.serie?.length)) e.push(l.nom + ' : aucune observation dans la série choisie.');
    if (l.mode === 'trajectoire' && !(l.points?.length)) e.push(l.nom + ' : trajectoire manuelle vide.');
    if (l.mode === 'marche' && !pos(p.marche[l.actif]?.px)) e.push(l.nom + ' : cours commun ' + l.actif + ' absent.');
    if (['crypto', 'etf', 'action'].includes(l.cat) && l.mode === 'taux' && !pos(l.px0)) e.push(l.nom + ' : cours initial absent.');
    if (l.devise === 'USD' && !pos(p.marche.usdEur)) e.push(l.nom + ' : change USD/EUR absent.');
    if (l.cat === 'pe' && l.mode !== 'taux') {
      const s = appelsEur(l).filter(a => !a.imprevu).reduce((x, a) => x + a.montant, 0); if (s > l.montant + 0.005) e.push(l.nom + ' : les appels dépassent l’engagement.');
      if (l.ticket > 0 && l.montant < l.ticket) e.push(l.nom + ' : engagement inférieur au ticket minimum de ' + l.ticket + ' €.');
    }
    if (l.cat === 'minage' && l.mode !== 'taux') { if (!pos(l.mineur.prixTH)) e.push(l.nom + ' : prix €/TH/s absent.'); if (!pos(p.marche.BTC?.px)) e.push(l.nom + ' : cours BTC commun absent.'); if (!pos(p.marche.usdEur)) e.push(l.nom + ' : change USD/EUR absent.'); }
  }
  return e;
}

const palier = (o, n, j0, vide = 0) => { const a = new Float64Array(n + 1), obs = new Uint8Array(n + 1); let k = 0, v = vide; for (let i = 0; i <= n; i++) { while (k < o.length && o[k][0] <= j0 + i) { v = o[k][1]; if (o[k][0] === j0 + i) obs[i] = 1; k++; } a[i] = v; } return { px: a, obs }; };

/** Construit cours et jours négociables d'une ligne liquide. */
function compiler(l, p, n, j0, mk, opt) {
  let px, ouvert = null, dev = l.devise || 'EUR';
  if (l.mode === 'marche') { px = mk[l.actif]; dev = 'EUR'; }
  else if (l.mode === 'serie') { const r = palier(l.serie, n, j0); px = r.px; ouvert = r.obs; }
  else if (l.mode === 'trajectoire') {
    const pt = l.points.map(q => [toDay(q.date), q.valeur]).sort((a, b) => a[0] - b[0]);
    if (l.interp === 'palier') px = palier(pt, n, j0).px;
    else { px = new Float64Array(n + 1); let k = 0; for (let i = 0; i <= n; i++) { const j = j0 + i; while (k < pt.length - 1 && pt[k + 1][0] <= j) k++; const [a, b] = [pt[k], pt[k + 1]]; px[i] = j < a[0] ? 0 : !b ? a[1] : a[1] + (b[1] - a[1]) * (j - a[0]) / (b[0] - a[0]); } }
  } else { px = new Float64Array(n + 1); for (let i = 0; i <= n; i++) px[i] = l.px0 * growth(l.taux, i) * (l.brut ? growth(-(l.ter || 0), i) : 1); }
  px = Float64Array.from(opt.cours?.[l.id] || px);
  const div = (l.divisions || []).map(d => ({ i: toDay(d.date) - j0, ratio: d.ratio })).filter(d => d.i > 0 && d.i <= n);
  if (l.mode === 'taux') for (const d of div) for (let i = d.i; i <= n; i++) px[i] /= d.ratio;
  if (l.perteTotaleMois != null) for (let i = addMonths(j0, l.perteTotaleMois) - j0; i <= n; i++) if (i >= 0) px[i] = 0;
  if (l.mode !== 'marche') for (const c of p.chocs || []) if (c.cible === l.id || c.cible === l.cat) for (let i = c.i ?? addMonths(j0, c.mois) - j0; i <= n; i++) px[i] *= c.facteur;
  if ((l.cat === 'etf' || l.cat === 'action') && !ouvert) { ouvert = new Uint8Array(n + 1); for (let i = 0; i <= n; i++) ouvert[i] = isWeekend(j0 + i) ? 0 : 1; }
  const evDiv = [];
  for (const d of l.dividendes || []) evDiv.push({ i: toDay(d.date) - j0, paie: toDay(d.paiement || d.date) - j0, parTitre: d.montant });
  if (l.rendement > 0) for (let m = l.distMois; ; m += l.distMois) { const i = addMonths(j0, m) - j0; if (i > n) break; evDiv.push({ i, paie: i + (l.delaiPaiement || 0), taux: l.rendement * l.distMois / 12 }); }
  return { l, px, ouvert, usd: dev === 'USD', div, evDiv, q: 0, attente: 0, achats: 0, ventes: 0, revenus: 0, frais: 0, effetFx: 0, effetPrix: 0, aPayer: [], premierAchat: null };
}

/** Lignes en mode « performance supposée » pour fonds et minage : valeur globale, position bloquée. */
const estLiquide = l => l.cat === 'crypto' || l.cat === 'etf' || l.cat === 'action';

/** Remplace les taux du plan par ceux du scénario, année par année. Un historique ou une trajectoire saisie reste tel quel. */
function avecParcours(p) {
  const P = p.parcours; if (!P) return p; const E = k => p.decalage?.[k] || 0, plus = (v, e) => e ? Math.max(-0.95, v + e) : v, t = (k, r) => P[k] ? tauxAnnuels(P[k].map(v => v === null ? null : plus(v, E(k))), plus(r || 0, E(k))) : r, marche = { ...p.marche };
  for (const a of ['BTC', 'ETH', 'SOL']) if (marche[a]) marche[a] = { ...marche[a], r: t(a, marche[a].r || 0) };
  return { ...p, marche, lignes: p.lignes.map(l => l.cat === 'minage' ? (l.mode === 'taux' || !l.mineur ? l : { ...l, mineur: { ...l.mineur, diffAn: t('minage', l.mineur.diffAn) } })
    : l.mode === 'taux' ? { ...l, taux: t(l.cat === 'crypto' ? (P[l.actif] ? l.actif : 'BTC') : l.cat, l.taux) } : l.cat === 'pe' && l.vlAuto != null ? { ...l, vlAuto: t('pe', l.vlAuto) } : l) };
}

/**
 * Simule un portefeuille. opt.leger : agrégats seuls (Monte-Carlo) ; opt.cours[idLigne], opt.marche : trajectoires imposées.
 */
export function simuler(p, opt = {}) {
  const erreurs = controler(p); if (erreurs.length) return { ok: false, erreurs }; p = avecParcours(p);
  const j0 = toDay(p.debut), n = (p.fin ? toDay(p.fin) : addMonths(j0, Math.round(p.annees * 12))) - j0;
  const M = p.marche, fx = opt.marche?.fx || Float64Array.from({ length: n + 1 }, (_, i) => M.usdEur * growth(M.fxAn || 0, i)), mk = {};
  if (M.fxSerie?.length && !opt.marche?.fx) fx.set(palier(M.fxSerie, n, j0, M.usdEur).px);
  for (const c of p.chocs || []) if (c.cible === 'change') for (let i = addMonths(j0, c.mois) - j0; i <= n; i++) fx[i] *= c.facteur;
  for (const a of Object.keys(M)) if (M[a] && typeof M[a] === 'object' && 'px' in M[a]) {
    mk[a] = opt.marche?.[a] ? Float64Array.from(opt.marche[a]) : M[a].serie?.length ? palier(M[a].serie, n, j0).px : Float64Array.from({ length: n + 1 }, (_, i) => M[a].px * growth(M[a].r || 0, i));
    for (const c of p.chocs || []) if (c.cible === 'crypto' || c.cible === a) for (let i = addMonths(j0, c.mois) - j0; i <= n; i++) mk[a][i] *= c.facteur;
  }
  const puiss = p.reseau?.length ? palier(p.reseau, n, j0).px : null, reseau = opt.reseau || (puiss && (i => ({ eh: puiss[i] }))); // puissance réelle du réseau, jour par jour
  let cash = p.capital, verse = p.capital, retires = 0, reserve = 0, deficit = 0, premierDeficit = null;
  const alertes = [], journal = [], leger = !!opt.leger;
  const log = (i, l, type, montant, note) => { if (!leger) journal.push({ date: fromDay(j0 + i), ligne: l.nom ?? l, id: l.id ?? null, type, montant, note }); }; // id : le nom d'une ligne peut changer ou se répéter
  const besoin = (i, m, quoi) => { // paiement borné à la trésorerie : aucun emprunt implicite
    const dispo = Math.max(0, cash), paye = Math.min(m, dispo); cash -= paye;
    if (m - paye > 0.005) { deficit += m - paye; if (!premierDeficit) premierDeficit = { date: fromDay(j0 + i), montant: m - paye, objet: quoi }; log(i, quoi, 'déficit', -(m - paye), 'trésorerie insuffisante'); }
    return paye;
  };
  const S = [];
  for (const l0 of p.lignes) {
    if (!(l0.montant > 0)) continue; const l = l0;
    if (estLiquide(l)) { const c = compiler(l, p, n, j0, mk, opt); c.attente = l.montant; c.cible = l.montant / p.capital; S.push(c); }
    else if (l.mode === 'taux') { S.push({ l, bloque: true, taux: true, base: 0, attente: l.montant, cible: l.montant / p.capital, achats: 0, ventes: 0, revenus: 0, frais: 0, lots: [] }); }
    else if (l.cat === 'pe') {
      const cs = { l, bloque: true, pe: true, appele: 0, distribue: 0, frais: 0, revenus: 0, achats: 0, ventes: 0, cible: affecte(l) / p.capital, vl: null, apres: 0, sorti: false, flux: [], engagement: l.montant, appeleEng: 0 };
      const at = m => addMonths(j0, m) - j0, eng = l.montant; cs.ev = [];
      for (const a of appelsEur(l)) cs.ev.push({ i: at(a.mois), o: 1, t: 'appel', m: a.montant, imprevu: a.imprevu });
      for (const d of l.distributions || []) cs.ev.push({ i: at(d.mois), o: 2, t: 'dist', m: d.montant ?? eng * d.part });
      for (const v of l.vl || []) cs.ev.push({ i: at(v.mois), o: 3, t: 'vl', m: v.valeur });
      const sortie = at((l.sortieMois ?? 1e4) + (l.reportMois || 0)); cs.sortie = sortie;
      if (!(l.vl || []).length && l.vlAuto != null) for (let m = 12; at(m) <= Math.min(n, sortie); m += 12) cs.ev.push({ i: at(m), o: 3, t: 'vlauto' });
      cs.ev = cs.ev.filter(e => e.i >= 0 && e.i <= n && e.i <= sortie).sort((a, b) => a.i - b.i || a.o - b.o); cs.k = 0; cs.lots = [];
      if (l.reserve) reserve += affecte(l); S.push(cs);
    } else { const m = { ...l.mineur }; const mi = creerMineur(m, j0); S.push({ l, bloque: true, mine: mi, attente: l.montant, cible: l.montant / p.capital, achats: 0, ventes: 0, revenus: 0, frais: 0 }); }
  }
  const acheter = (s, i, montant) => { // montant frais compris
    const l = s.l; if (montant <= 0) return 0;
    if (s.taux) { s.lots.push([i, montant]); s.achats += montant; cash -= montant; log(i, l, 'achat', -montant); return montant; }
    if (s.mine) { s.mine.acheter(i, montant); s.achats += montant; cash -= montant; log(i, l, 'achat de puissance', -montant, (montant / l.mineur.prixTH).toFixed(2) + ' TH/s'); return montant; }
    const f = s.usd ? fx[i] : 1, pe = s.px[i] * (1 + (l.spread || 0) / 2) / f; if (!(pe > 0)) return 0;
    let q = (montant - (l.fraisFixe || 0)) / (1 + (l.fraisPct || 0)) / pe; if (!l.fraction) q = Math.floor(q + 1e-9); if (!(q > 0)) return 0;
    const brut = q * pe, fr = (l.fraisFixe || 0) + brut * (l.fraisPct || 0), t = brut + fr;
    s.q += q; s.achats += t; s.frais += fr + q * (pe - s.px[i] / f); cash -= t; s.premierAchat ??= i; log(i, l, 'achat', -t, q.toFixed(8).replace(/\.?0+$/, '') + ' unités'); return t;
  };
  const netVente = (s, i, q = s.q) => { const l = s.l, f = s.usd ? fx[i] : 1; const b = q * s.px[i] * (1 - (l.spread || 0) / 2) / f; return b <= 0 ? 0 : Math.max(0, b * (1 - (l.sortiePct || 0)) - (l.sortieFixe || 0)); };
  const val = (s, i) => {
    if (s.taux) { let v = 0; for (const [d, m] of s.lots) v += m * growthEntre(s.l.taux, d, i); return v; }
    if (s.pe) return s.sorti ? 0 : (s.vl === null ? 0 : s.vl) + s.apres;
    if (s.mine) return s.mine.btc() * mk.BTC[i] + s.mine.valeurRevente() + s.mine.valeurJetonsUsd(i) / fx[i];
    return s.q * s.px[i] / (s.usd ? fx[i] : 1);
  };
  const vendre = (s, i, eur, motif) => { // vise un net en euros
    const plein = netVente(s, i); if (!(plein > 0) || (s.ouvert && !s.ouvert[i])) return 0;
    const l = s.l, f = s.usd ? fx[i] : 1; let q = eur >= plein ? s.q : (eur + (l.sortieFixe || 0)) / (s.px[i] * (1 - (l.spread || 0) / 2) / f * (1 - (l.sortiePct || 0)));
    if (!l.fraction && eur < plein) q = Math.ceil(q - 1e-9); q = Math.min(q, s.q); const net = netVente(s, i, q); s.frais += q * s.px[i] / f - net; s.q -= q; s.ventes += net; cash += net; log(i, l, 'vente', net, motif); return net;
  };
  const N = n + 1, tot = new Float64Array(N), flux = new Float64Array(N), R = leger ? null : { cash: new Float64Array(N), reserve: new Float64Array(N), verse: new Float64Array(N), mobil: new Float64Array(N), sortie: new Float64Array(N), bloque: new Float64Array(N), engage: new Float64Array(N), revenus: new Float64Array(N), frais: new Float64Array(N), lignes: S.map(() => new Float64Array(N)) };
  const moisI = new Map(); if (p.mensuel > 0) for (let m = 1; ; m++) { const i = addMonths(j0, m) - j0; if (i > n) break; moisI.set(i, m); }
  const retr = new Map(); for (const r of p.retraits || []) { const i = r.date ? toDay(r.date) - j0 : addMonths(j0, r.mois) - j0; if (i >= 0 && i <= n) retr.set(i, (retr.get(i) || 0) + r.montant); }
  const rebI = new Set(); if (p.rebal?.mode === 'periodique') for (let m = p.rebal.mois; ; m += p.rebal.mois) { const i = addMonths(j0, m) - j0; if (i > n) break; rebI.add(i); }
  let rebEnAttente = false, dd = 0, sommet = 1, indice = 1, prev = p.capital, ruineux = false;
  for (let i = 0; i < N; i++) {
    // 1. Événements connus : divisions, revenus détachés/versés, apports, retraits
    let fluxJ = 0;
    for (const s of S) if (s.px) {
      for (const d of s.div) if (d.i === i && s.q > 0) { s.q *= d.ratio; log(i, s.l, 'division', 0, '×' + d.ratio); }
      if (i > 0 && s.q > 0) { const f0 = s.usd ? fx[i - 1] : 1, f1 = s.usd ? fx[i] : 1, r = s.div.find(d => d.i === i)?.ratio || 1; if (s.usd) s.effetFx += s.q * s.px[i - 1] / r * (1 / f1 - 1 / f0); s.effetPrix += s.q * (s.px[i] - s.px[i - 1] / r) / f1; } // avant tout ordre du jour : un titre acheté aujourd'hui n'a pas profité de la hausse d'hier à aujourd'hui
      for (const d of s.evDiv) if (d.i === i && s.q > 0) s.aPayer.push({ i: Math.max(d.paie, i), m: s.q * (d.parTitre ?? s.px[i] * d.taux) });
    }
    if (moisI.has(i)) {
      cash += p.mensuel; verse += p.mensuel; fluxJ += p.mensuel; log(i, 'Trésorerie', 'apport', p.mensuel);
      if (p.repartition === 'cible') {
        const c = S.filter(s => !s.pe), poids = s => p.apportsCible ? p.apportsCible[s.l.id] || 0 : s.cible;
        if (p.rebal?.mode === 'apports') {
          let T = cash - reserve; for (const s of S) T += val(s, i); const manque = c.map(s => Math.max(0, s.cible * T - val(s, i) - s.attente)), sm = manque.reduce((a, b) => a + b, 0);
          if (sm > 0) c.forEach((s, k) => s.attente += p.mensuel * manque[k] / Math.max(sm, p.mensuel));
        } else c.forEach(s => s.attente += p.mensuel * poids(s));
      }
    }
    if (retr.has(i)) {
      const m = retr.get(i); let dispo = Math.max(0, cash - reserve);
      if (dispo < m && p.vendrePourRetrait) { const liq = S.filter(s => s.px && s.q > 0), T = liq.reduce((a, s) => a + netVente(s, i), 0), x = m - dispo; if (T > 0) for (const s of liq) vendre(s, i, Math.min(1, x / T) * netVente(s, i), 'retrait programmé'); dispo = Math.max(0, cash - reserve); }
      const sorti = Math.min(m, dispo); cash -= sorti; retires += sorti; fluxJ -= sorti; log(i, 'Trésorerie', 'retrait', -sorti);
      if (m - sorti > 0.005) { deficit += m - sorti; premierDeficit ??= { date: fromDay(j0 + i), montant: m - sorti, objet: 'retrait programmé' }; }
    }
    // Fonds non cotés : appels, distributions, valeurs liquidatives datées, sortie
    for (const s of S) if (s.pe && !s.sorti) {
      while (s.k < s.ev.length && s.ev[s.k].i === i) {
        const e = s.ev[s.k++];
        if (e.t === 'appel') {
          const fr = e.m * (s.l.fraisPct || 0), du = e.m + fr; if (s.l.reserve && !e.imprevu) reserve = Math.max(0, reserve - e.m); const paye = besoin(i, du, 'appel de fonds ' + s.l.nom), part = du > 0 ? paye / du : 0;
          s.appele += e.m * part; if (!e.imprevu) s.appeleEng += e.m * part; s.frais += fr * part; s.achats += paye; s.apres += e.m * part; s.lots.push([i, e.m * part]); s.flux.push({ t: i, v: -paye }); log(i, s.l, e.imprevu ? 'appel imprévu' : 'appel', -paye);
        } else if (e.t === 'dist') { cash += e.m; s.distribue += e.m; s.ventes += e.m; s.apres -= e.m; s.lots.push([i, -e.m]); s.flux.push({ t: i, v: e.m }); log(i, s.l, 'distribution', e.m); }
        else { const v = e.t === 'vl' ? e.m : Math.max(0, s.lots.reduce((a, [d, m]) => a + m * growthEntre(s.l.vlAuto, d, i), 0)); s.vl = v; s.apres = 0; s.vlDate = i; log(i, s.l, e.t === 'vl' ? 'valeur liquidative' : 'valeur liquidative hypothétique', 0, v.toFixed(2) + ' €'); }
      }
      if (i === s.sortie) { const v = Math.max(0, (s.vl === null ? 0 : s.vl) + s.apres), net = v * (1 - (s.l.decote || 0)); cash += net; s.distribue += net; s.ventes += net; s.flux.push({ t: i, v: net }); s.sorti = true; if (s.l.reserve) reserve = Math.max(0, reserve - Math.max(0, s.engagement - s.appeleEng)); log(i, s.l, 'sortie du fonds', net, s.l.decote ? 'décote ' + (s.l.decote * 100) + ' %' : ''); }
    }
    // 2. Ordres simulés au premier cours accessible
    for (const s of S) if (s.attente > 0.005 && (!s.ouvert || s.ouvert[i])) { const m = Math.min(s.attente, Math.max(0, cash - reserve)); if (s.px && !(s.px[i] > 0)) continue; acheter(s, i, m); s.attente = 0; }
    if (rebI.has(i)) rebEnAttente = true;
    if (rebEnAttente && S.every(s => !s.ouvert || s.ouvert[i])) {
      rebEnAttente = false; let T = cash; for (const s of S) T += val(s, i); const L = S.filter(s => s.px && s.px[i] > 0);
      for (const s of L) { const e = val(s, i) - s.cible * T; if (e > 1) vendre(s, i, Math.min(e, netVente(s, i)), 'rééquilibrage'); }
      for (const s of L) { const e = s.cible * T - val(s, i); if (e > 1) acheter(s, i, Math.min(e, Math.max(0, cash - reserve))); }
    }
    // 3. Revenus puis charges, transferts et réinvestissement (minage)
    for (const s of S) {
      if (s.aPayer?.length) { const p1 = s.aPayer.filter(x => x.i <= i); if (p1.length) { s.aPayer = s.aPayer.filter(x => x.i > i); for (const x of p1) { const m = x.m / (s.usd ? fx[i] : 1); cash += m; s.revenus += m; log(i, s.l, 'dividende', m); if (s.l.reinvestir) s.attente += m; } } }
      if (s.mine) { const ext = s.mine.jour(i, mk.BTC[i] * fx[i], fx[i], reseau ? reseau(i) : null, false); if (ext > 0) { const paye = besoin(i, ext, 'charges de minage ' + s.l.nom); s.achats += paye; s.frais += paye; } }
    }
    // 4. Clôture
    let t = cash; if (leger) for (const s of S) t += val(s, i);
    else {
      let mob = Math.max(0, cash - reserve), sort = 0, bloc = 0, eng = 0, rev = 0, fr = 0;
      S.forEach((s, k) => { const v = val(s, i); R.lignes[k][i] = v; t += v; rev += s.revenus + (s.mine ? 0 : 0); fr += s.frais + (s.mine ? s.mine.st.chargesEur - s.mine.st.externeEur : 0); if (s.px) { const net = netVente(s, i); mob += net; sort += v - net; } else { const libre = s.mine ? s.mine.st.retire * mk.BTC[i] : 0; mob += libre; bloc += v - libre; } if (s.pe && !s.sorti) eng += Math.max(0, s.engagement - s.appeleEng); });
      R.cash[i] = cash; R.reserve[i] = Math.min(reserve, cash); R.verse[i] = verse - retires; R.mobil[i] = mob; R.sortie[i] = sort; R.bloque[i] = bloc; R.engage[i] = eng; R.revenus[i] = rev; R.frais[i] = fr;
    }
    tot[i] = t; flux[i] = fluxJ;
    const base = prev + fluxJ; if (base > 1e-9) indice *= t / base; prev = t;
    if (indice > sommet) sommet = indice; else if (indice / sommet - 1 < dd) dd = indice / sommet - 1;
  }
  const final = tot[n], gain = final + retires - verse;
  if (leger) return { ok: true, final, gain, verse, retires, dd, deficit: deficit > 0.005 };
  const an = n / 365, fluxTri = [{ t: 0, v: -p.capital }]; for (let i = 0; i <= n; i++) if (flux[i]) fluxTri.push({ t: i, v: -flux[i] }); fluxTri.push({ t: n, v: final });
  const T = tri(fluxTri);
  const lignes = S.map((s, k) => {
    const v = R.lignes[k][n], g = v + s.ventes + s.revenus - s.achats, o = { id: s.l.id, nom: s.l.nom, cat: s.l.cat, actif: s.l.actif ?? null, valeur: v, achats: s.achats, ventes: s.ventes, revenus: s.revenus, frais: s.frais, gain: g, quantite: s.q ?? null, attente: s.attente || 0, effetFx: s.effetFx ?? null, effetPrix: s.effetPrix ?? null, bloque: !!s.bloque, mobilisable: s.px ? netVente(s, n) : s.mine ? s.mine.st.retire * mk.BTC[n] : 0 }; o.fraisSortie = s.px ? v - o.mobilisable : 0; o.indisponible = s.px ? 0 : v - o.mobilisable;
    if (s.pe) Object.assign(o, { engagement: s.engagement ?? s.l.montant, appele: s.appele, distribue: s.distribue, engagementRestant: s.sorti ? 0 : Math.max(0, s.engagement - s.appeleEng), ...multiplesFonds({ appele: s.appele, distribue: s.distribue, valeur: v }), tri: tri([...s.flux, ...(s.sorti ? [] : [{ t: n, v }])]), vlDate: s.vlDate != null ? fromDay(j0 + s.vlDate) : null, sorti: s.sorti });
    if (s.mine) { const m = s.mine.st; Object.assign(o, { minage: { jetonsEur: s.mine.valeurJetonsUsd(n) / fx[n], puissance: s.mine.puissanceTotale(), btcHeberge: m.heb, btcRetire: m.retire, chargesEur: m.chargesEur, brutBtc: m.brutBtc, netBtc: m.netBtc, reinvBtc: m.reinvBtc, revente: s.mine.valeurRevente(), joursNeg: m.joursNeg, premierNeg: m.premierNeg ? fromDay(m.premierNeg) : null, perteBtc: m.perteBtc || 0, defaillance: m.perdu, externeEur: m.externeEur } });
      if (m.joursNeg) alertes.push(s.l.nom + ' : ' + m.joursNeg + ' jours à marge négative, premier le ' + fromDay(m.premierNeg).split('-').reverse().join('/') + ' (règle : ' + (s.l.mineur.regleNeg === 'arret' ? 'arrêt sans dette' : 'maintien à frais externes') + ').'); }
    if (s.mine && s.l.mineur.revente < 1) alertes.push(s.l.nom + ' : compté dès le premier jour à sa revente supposée, soit ' + Math.round(s.l.mineur.revente * 100) + ' % du prix payé. La baisse initiale du patrimoine vient de là.');
    if (s.px && s.premierAchat === null) alertes.push(s.l.nom + ' : ordre non exécuté, aucun cours accessible ou montant inférieur à un titre. Les fonds restent en trésorerie.');
    if (s.pe && !s.sorti) alertes.push(s.l.nom + ' : position toujours bloquée à l’échéance, non mobilisable.');
    return o;
  });
  const categories = Object.fromEntries(ORDRE.map(c => { const L = lignes.filter(l => l.cat === c); return [c, { valeur: L.reduce((a, l) => a + l.valeur, 0), gain: L.reduce((a, l) => a + l.gain, 0), poids: final > 0 ? L.reduce((a, l) => a + l.valeur, 0) / final : null, cible: p.lignes.filter(l => l.cat === c).reduce((a, l) => a + affecte(l), 0) / p.capital, presente: L.length > 0 }]; }));
  const dates = Array.from({ length: N }, (_, i) => fromDay(j0 + i)), annuel = [];
  for (let a = 0; ; a++) { const i = Math.min(n, addMonths(j0, a * (p.pasMois || 12)) - j0); annuel.push({ date: dates[i], capitalVerse: R.verse[i], patrimoine: tot[i], mobilisable: R.mobil[i], indisponible: R.bloque[i], reserve: R.reserve[i], fraisSortie: R.sortie[i], tresorerie: R.cash[i], engagements: R.engage[i], revenus: R.revenus[i], frais: R.frais[i], ...Object.fromEntries(ORDRE.map(c => [c, S.reduce((x, s, k) => x + (s.l.cat === c ? R.lignes[k][i] : 0), 0)])) }); if (i >= n) break; }
  return { ok: true, j0, n, dates, btcFinal: mk.BTC?.[n], final, gain, verse, retires, perf: verse > 0 ? gain / verse : null, twr: indice - 1, twrAn: an > 0 && indice > 0 ? Math.pow(indice, 1 / an) - 1 : null, tri: T, dd,
    cagr: !fluxTri.slice(1, -1).length && final > 0 ? Math.pow(final / p.capital, 1 / an) - 1 : null, reel: p.inflation == null ? null : final / growth(p.inflation, n),
    mobilisable: R.mobil[n], indisponible: R.bloque[n], fraisSortie: R.sortie[n], cash: R.cash[n], reserve: R.reserve[n], engagements: R.engage[n], revenus: R.revenus[n], frais: R.frais[n], deficit, premierDeficit, lignes, categories, annuel, alertes, journal,
    series: { patrimoine: tot, verse: R.verse, mobilisable: R.mobil, indisponible: R.bloque, fraisSortie: R.sortie, reserve: R.reserve, frais: R.frais, cash: R.cash, lignes: S.map((s, k) => ({ id: s.l.id, nom: s.l.nom, cat: s.l.cat, v: R.lignes[k] })) } };
}
/** Références communes : mêmes flux, mêmes hypothèses. */
export function references(p0) {
  const { attente, ...p } = p0; // une référence place tout le capital : rien n'y attend un titre
  const b = { ...structuredClone(p), rebal: { mode: 'aucun' }, apportsCible: null }, etf = p.lignes.find(l => l.cat === 'etf') || LIGNE.etf();
  return [{ ...b, nom: 'Référence 100 % BTC', reference: true, lignes: [{ ...LIGNE.crypto('BTC'), id: 'refbtc', montant: p.capital }] }, { ...b, nom: 'Référence 100 % ETF', reference: true, lignes: [{ ...structuredClone(etf), id: etf.id || 'refetf', montant: p.capital }] }, { ...b, nom: 'Référence liquidités, sans rendement', reference: true, lignes: [] }];
}
export function exempleEquilibre(p, idf) {
  const L = [LIGNE.crypto('BTC'), LIGNE.crypto('ETH'), LIGNE.crypto('SOL'), LIGNE.etf(), LIGNE.pe(), LIGNE.minage(), LIGNE.action()];
  const m = [500, 300, 200, 1000, 1000, 1000, 1000]; return { ...structuredClone(p), capital: 5000, lignes: L.map((l, i) => ({ ...l, id: idf(), montant: m[i], ...(l.cat === 'pe' ? {} : {}) })) };
}

/** Un jour de la simulation : pour chaque placement, payé, déjà reçu, valeur et gain. La somme des gains égale le gain total. */
export function detailJour(r, i) {
  const date = r.dates[i], f = {}; for (const e of r.journal) if (e.date <= date && e.type !== 'déficit') { const x = f[e.id ?? e.ligne] ||= { paye: 0, recu: 0 }; if (e.montant < 0) x.paye -= e.montant; else x.recu += e.montant; }
  const m = new Map(); r.series.lignes.forEach((l, k) => { const o = m.get(l.id ?? l.nom) || { cle: l.id ?? l.nom, nom: l.nom, cat: l.cat, valeur: 0 }; o.valeur += l.v[i]; m.set(o.cle, o); });
  const lignes = [...m.values()].map(l => { const { paye = 0, recu = 0 } = f[l.cle] || {}; return { ...l, paye, recu, gain: l.valeur + recu - paye }; }), s = r.series;
  return { date, lignes, cash: s.cash[i], patrimoine: s.patrimoine[i], verse: s.verse[i], gain: s.patrimoine[i] - s.verse[i], mobilisable: s.mobilisable[i], indisponible: s.indisponible[i], reserve: s.reserve[i], fraisSortie: s.fraisSortie[i], frais: s.frais[i], operations: r.journal.filter(e => e.date === date) };
}
