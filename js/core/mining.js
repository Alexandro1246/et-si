// Moteur de minage quotidien (chapitre 7 du mandat). Aucune dépendance à l'interface.
import { toDay, addMonths, growth } from './util.js';
import { zero } from './finance.js';

/** Calcul unitaire d'une journée. H TH/s, W W/TH, e USD/kWh, s USD/TH/j, d remise [0;1], hp USD/PH/j, P USD/BTC. */
export function jourMinage({ H, W, e, s, d, hashprice, P }) {
  if (!(P > 0)) throw new Error('Cours BTC absent ou nul : calcul impossible');
  if (!(d >= 0 && d <= 1)) throw new Error('Remise hors de [0 ; 1]');
  const kwh = H * W * 24 / 1000;
  const elecUsd = kwh * e, serviceUsd = H * s;
  const chargesUsd = (elecUsd + serviceUsd) * (1 - d);
  const brutUsd = H / 1000 * hashprice;
  const margeUsd = brutUsd - chargesUsd;
  return { kwh, elecUsd, serviceUsd, remiseUsd: (elecUsd + serviceUsd) * d, chargesUsd, brutUsd, margeUsd, netBtc: margeUsd / P };
}

// Changements de subvention. Les dates postérieures au bloc 840 000 sont des estimations à 144 blocs/jour.
export const HALVINGS = [['2012-11-28', 25], ['2016-07-09', 12.5], ['2020-05-11', 6.25], ['2024-04-20', 3.125], ['2028-04-17', 1.5625], ['2032-04-15', 0.78125], ['2036-04-13', 0.390625], ['2040-04-11', 0.1953125]]
  .map(([d, v]) => [toDay(d), v]);
export const subvention = j => { let v = 50; for (const [d, s] of HALVINGS) if (j >= d) v = s; return v; };
/** Hashprice physique en BTC par PH/s et par jour. eh : puissance réseau EH/s. */
export const hashpriceBtc = (eh, btcBloc, blocsJour = 144, poolFee = 0) => btcBloc * blocsJour * (1 - poolFee) / (eh * 1000);

export const MINEUR_DEFAUT = {
  prixTH: 20, W: 15, elec: 0.05, service: 0.0089, remise: 0.1, elecAn: 0,
  hpMode: 'physique', hpUsd: 35, reseauEH: 1100, diffAn: 0.2, fraisBloc: 0.03, poolFee: 0,
  reinvest: 0, upgradeTH: 20, upgradeMin: 0.01, upgradePas: 0.01, delaiJours: 1,
  revente: 0.3, regleNeg: 'arret',
  paiement: 'btc', jetons: 0, jetonUsd: 0.4, jetonAn: 0,
  retraitMois: 1, retraitFraisBtc: 0, arretMois: null, defaillanceMois: null
};

/**
 * Crée un mineur simulé. La puissance achetée le jour i produit à partir du jour i + delaiJours.
 * jour(i, P, fx, reseau) applique : revenus, charges, retraits, réinvestissement, clôture.
 */
export function creerMineur(p, jour0) {
  const st = { H: 0, coutInitial: 0, coutUp: 0, heb: 0, retire: 0, poche: 0, jetons: p.jetons || 0, attente: [], actif: true, perdu: false,
    brutBtc: 0, chargesUsd: 0, chargesEur: 0, chargesBtc: 0, netBtc: 0, externeEur: 0, reinvBtc: 0, thAjoute: 0, jetonsDebit: 0, joursNeg: 0, joursProd: 0, fraisRetraitBtc: 0, premierNeg: null };
  const stop = p.arretMois != null ? addMonths(jour0, p.arretMois) : Infinity;
  const def = p.defaillanceMois != null ? addMonths(jour0, p.defaillanceMois) : Infinity;
  let moisR = 1, prochain = p.retraitMois > 0 ? addMonths(jour0, p.retraitMois) : Infinity;
  return {
    st, p,
    acheter(i, eur) { if (eur <= 0) return 0; const th = eur / p.prixTH; st.attente.push({ j: i + p.delaiJours, th }); st.coutInitial += eur; return th; },
    puissanceTotale() { return st.H + st.attente.reduce((s, a) => s + a.th, 0); },
    /** Valeur de cession nette hypothétique : fraction du prix initial, hors améliorations. */
    valeurRevente() { return st.perdu ? 0 : st.coutInitial * p.revente; },
    btc() { return st.heb + st.retire; },
    valeurJetonsUsd(i) { return st.perdu ? 0 : st.jetons * p.jetonUsd * growth(p.jetonAn || 0, i); },
    /** reseau: {eh, btcBloc, blocsJour, hpUsd} éventuellement observé pour ce jour, sinon null. */
    jour(i, P, fx, reseau, details) {
      const j = jour0 + i;
      if (j >= def && !st.perdu) { st.perdu = true; st.actif = false; st.perteBtc = st.heb; st.heb = 0; st.poche = 0; st.H = 0; st.attente = []; }
      if (st.attente.length) { const pret = st.attente.filter(a => a.j <= i); if (pret.length) { for (const a of pret) st.H += a.th; st.attente = st.attente.filter(a => a.j > i); } }
      const ouverture = st.heb + st.retire;
      if (j >= stop) st.actif = false;
      let hp = 0, brutUsd = 0, brutBtc = 0, ch = 0, kwh = 0, el = 0, se = 0, d = 0, net = 0, ext = 0, jet = 0, reinv = 0, th = 0, fr = 0, retire = 0;
      const H = st.H;
      if (st.actif && H > 0 && P > 0) {
        if (reseau && reseau.hpUsd > 0) hp = reseau.hpUsd;
        else if (p.hpMode === 'constant') hp = p.hpUsd;
        else {
          const eh = reseau && reseau.eh > 0 ? reseau.eh : p.reseauEH * growth(p.diffAn, i);
          const bb = reseau && reseau.btcJour > 0 ? reseau.btcJour / 144 : subvention(j) + p.fraisBloc;
          hp = hashpriceBtc(eh, bb, 144, p.poolFee) * P;
        }
        brutUsd = H / 1000 * hp; brutBtc = brutUsd / P;
        kwh = H * p.W * 24 / 1000; el = kwh * p.elec * growth(p.elecAn, i); se = H * p.service;
        const jp = p.jetonUsd * growth(p.jetonAn || 0, i);
        const plein = el + se;
        if (p.paiement === 'jetons') { // remise acquise seulement si le stock couvre la charge du jour
          d = p.remise; const besoin = plein * (1 - d) / jp;
          if (jp > 0 && st.jetons + 1e-9 >= besoin) { jet = Math.min(besoin, st.jetons); } else d = 0;
        } else d = p.remise;
        ch = plein * (1 - d);
        const marge = brutUsd - ch;
        if (marge < 0) { st.joursNeg++; if (st.premierNeg === null) st.premierNeg = j; }
        if (marge < 0 && p.regleNeg === 'arret') { brutUsd = 0; brutBtc = 0; ch = 0; jet = 0; kwh = 0; el = 0; se = 0; }
        else if (jet > 0) { st.jetons -= jet; st.jetonsDebit += jet; net = brutBtc; } // débit en jetons : aucun second prélèvement en BTC
        else if (marge >= 0) net = marge / P;
        else ext = -marge / fx;                                                       // maintien : complément payé en euros
        st.joursProd += brutUsd > 0 ? 1 : 0;
        st.brutBtc += brutBtc; st.chargesUsd += ch; st.chargesEur += ch / fx; if (!jet) st.chargesBtc += Math.min(ch, brutUsd) / P;
        st.netBtc += net; st.externeEur += ext; st.heb += net;
      }
      // Réinvestissement en fin de journée, reliquat conservé
      if (p.reinvest > 0 && net > 0) st.poche += net * p.reinvest;
      if (st.poche > 0 && st.actif && p.upgradeTH > 0) {
        const cout = p.upgradeTH * fx / P; // BTC par TH/s
        th = st.poche / cout; if (p.upgradePas > 0) th = Math.floor(th / p.upgradePas + 1e-9) * p.upgradePas;
        if (th > 0 && th >= (p.upgradeMin || 0)) {
          reinv = Math.min(st.poche, th * cout); st.poche -= reinv; st.heb -= reinv; if (st.heb < 1e-15) st.heb = 0; if (st.poche < 1e-15) st.poche = 0;
          st.reinvBtc += reinv; st.thAjoute += th; st.coutUp += reinv * P / fx; st.attente.push({ j: i + Math.max(1, p.delaiJours), th });
        } else th = 0;
      }
      // Transfert du solde hébergé vers le solde retiré (hors poche de réinvestissement) : transfert interne, pas un revenu
      if (j >= prochain) {
        moisR++; prochain = addMonths(jour0, moisR * p.retraitMois);
        const m = st.heb - st.poche; if (m > p.retraitFraisBtc && m > 0) { fr = p.retraitFraisBtc; retire = m - fr; st.heb -= m; st.retire += retire; st.fraisRetraitBtc += fr; }
      }
      if (!details) return ext;
      return { j, P, fx, H, hashpriceUsd: hp, kwh, elecUsd: el, serviceUsd: se, remise: d, chargesUsd: ch, brutUsd, brutBtc, netBtc: net, externeEur: ext, jetons: jet, reinvBtc: reinv, thAjoute: th, retireBtc: retire, fraisRetraitBtc: fr, ouverture, cloture: st.heb + st.retire, heberge: st.heb, retire: st.retire };
    }
  };
}

/** Trajectoires quotidiennes à partir d'hypothèses et/ou de séries figées. */
export function trajectoires(h, n, j0) {
  const f = (v0, r) => { const a = new Float64Array(n + 1); for (let i = 0; i <= n; i++) a[i] = v0 * growth(r, i); return a; };
  const s = (o, repli) => { if (!o || !o.length) return repli; const a = new Float64Array(n + 1); let k = 0, v = 0; for (let i = 0; i <= n; i++) { while (k < o.length && o[k][0] <= j0 + i) v = o[k++][1]; a[i] = v; } return a; };
  const S = h.series || {};
  const P = s(S.btcUsd, f(h.btcUsd, h.btcAn)), fx = s(S.fx, f(h.usdEur, h.fxAn || 0)), etf = s(S.etf, f(h.etf0 || 100, h.etfAn));
  let reseau = null;
  if (S.eh || S.btcJour || S.hpUsd) { const eh = s(S.eh, null), b = s(S.btcJour, null), hp = s(S.hpUsd, null); reseau = i => ({ eh: eh?.[i], btcJour: b?.[i], hpUsd: hp?.[i] }); }
  return { P, fx, etf, reseau };
}

export const ETUDE_DEFAUT = {
  nom: 'BTC ou minage', budget: 500, debut: '2027-01-01', annees: 5, fin: null,
  btcUsd: 80000, btcAn: 0.1, usdEur: 1.1, fxAn: 0, etfAn: 0.05, etf0: 100,
  achatBtcFrais: 0.0026, achatBtcSpread: 0, venteBtcFrais: 0, etfFraisFixe: 0, etfFrais: 0.0035, etfEntiere: false,
  hybride: 0.5, mineur: { ...MINEUR_DEFAUT }, codes: ['A', 'B', 'C', 'D', 'E']
};
export const LIBELLES = { A: 'Achat direct de BTC', B: 'Mineur, BTC conservés', C: 'Mineur, 100 % réinvesti', D: 'Mineur hybride', E: 'ETF Monde (indice hypothétique)' };

/** Liste précise des données manquantes ou incohérentes. */
export function controlerEtude(h) {
  const m = [], pos = (v, l) => { if (!(typeof v === 'number' && v > 0)) m.push(l); }, nb = (v, l) => { if (typeof v !== 'number' || !Number.isFinite(v)) m.push(l); };
  pos(h.budget, 'Budget en euros'); if (Number.isNaN(toDay(h.debut))) m.push('Date de départ');
  if (!h.series?.btcUsd) { pos(h.btcUsd, 'Cours initial BTC en USD'); nb(h.btcAn, 'Évolution annuelle du BTC'); }
  if (!h.series?.fx) pos(h.usdEur, 'Change USD pour 1 EUR');
  if (h.codes.includes('E') && !h.series?.etf) nb(h.etfAn, 'Rendement annuel ETF');
  if (h.codes.some(c => 'BCD'.includes(c))) {
    const q = h.mineur; pos(q.prixTH, 'Prix du mineur en €/TH/s'); pos(q.W, 'Efficacité en W/TH'); nb(q.elec, 'Électricité en USD/kWh'); nb(q.service, 'Service en USD/TH/jour'); nb(q.revente, 'Valeur de revente');
    if (!(q.remise >= 0 && q.remise <= 1)) m.push('Remise entre 0 et 100 %');
    if (q.hpMode === 'constant') pos(q.hpUsd, 'Hashprice en USD/PH/jour'); else if (!h.series?.eh) pos(q.reseauEH, 'Puissance du réseau en EH/s');
    if (q.paiement === 'jetons') pos(q.jetonUsd, 'Cours du jeton en USD');
    if (h.codes.some(c => 'CD'.includes(c))) pos(q.upgradeTH, 'Prix d’amélioration en €/TH/s');
  }
  return m;
}

/** Performance relative à A, en équivalent BTC. btcA nul ou négatif : ratio non calculable. */
export function ratios({ btc, autresEur, eurBtc, btcA }) { const avec = btc + autresEur / eurBtc; return { eqBtc: avec, ratio: btcA > 0 ? avec / btcA : null, ratioSans: btcA > 0 ? btc / btcA : null }; }

/** Comparateur A à E. Chaque variante est indépendante et mutuellement exclusive. */
export function comparer(h, { details = true } = {}) {
  const manquants = controlerEtude(h); if (manquants.length) return { ok: false, manquants };
  const j0 = toDay(h.debut), jf = h.fin ? toDay(h.fin) : addMonths(j0, Math.round(h.annees * 12)), n = jf - j0;
  if (!(n > 0)) return { ok: false, manquants: ['Date de fin postérieure à la date de départ'] };
  const T = h._traj || trajectoires(h, n, j0);
  if (!(T.P[0] > 0)) return { ok: false, manquants: ['Cours BTC au ' + h.debut] };
  if (!(T.fx[0] > 0)) return { ok: false, manquants: ['Change USD/EUR au ' + h.debut] };
  const Pf = T.P[n], fxf = T.fx[n], eurBtc = Pf / fxf;
  const achat = (eur, i) => eur / (1 + h.achatBtcFrais) * T.fx[i] / (T.P[i] * (1 + h.achatBtcSpread / 2));
  const refA = ext => { // A reçoit les mêmes apports externes, aux mêmes dates
    let q = achat(h.budget, 0), fr = h.budget - h.budget / (1 + h.achatBtcFrais), c = details ? new Float64Array(n + 1) : null, sats = c && new Float64Array(n + 1), apports = 0;
    for (let i = 0; i <= n; i++) { if (ext && ext[i] > 0) { q += achat(ext[i], i); apports += ext[i]; fr += ext[i] - ext[i] / (1 + h.achatBtcFrais); } if (c) { c[i] = q * T.P[i] / T.fx[i]; sats[i] = q; } }
    return { btc: q, final: q * eurBtc * (1 - h.venteBtcFrais), frais: fr, courbe: c, sats, apports };
  };
  const A = refA(null), out = {};
  for (const c of h.codes) {
    if (c === 'A') { out.A = { code: 'A', final: A.final, finalSans: A.final, btc: A.btc, charges: 0, frais: A.frais, courbe: A.courbe, courbeSans: A.courbe, sats: A.sats, revente: 0, apports: 0, refA: A }; continue; }
    if (c === 'E') {
      if (!(T.etf[0] > 0)) { out.E = { code: 'E', erreur: 'Cours ETF absent au ' + h.debut }; continue; }
      let parts = (h.budget - h.etfFraisFixe) / (1 + h.etfFrais) / T.etf[0]; if (h.etfEntiere) parts = Math.floor(parts + 1e-9); parts = Math.max(0, parts);
      const achatE = parts * T.etf[0], fr = parts > 0 ? h.etfFraisFixe + achatE * h.etfFrais : 0, reste = h.budget - achatE - fr;
      const co = details ? Float64Array.from({ length: n + 1 }, (_, i) => parts * T.etf[i] + reste) : null, v = parts * T.etf[n] + reste;
      out.E = { code: 'E', final: v, finalSans: v, btc: 0, parts, reste, frais: fr, charges: 0, courbe: co, courbeSans: co, revente: 0, apports: 0, refA: A }; continue;
    }
    const q = { ...h.mineur, reinvest: c === 'B' ? 0 : c === 'C' ? 1 : h.hybride };
    const budgetJetons = q.paiement === 'jetons' ? Math.min(h.budget, q.jetonsBudget || 0) : 0;
    if (q.paiement === 'jetons') q.jetons = budgetJetons * T.fx[0] / q.jetonUsd;
    const m = creerMineur(q, j0); m.acheter(0, h.budget - budgetJetons);
    const jours = details ? [] : null, co = details ? new Float64Array(n + 1) : null, cs = details ? new Float64Array(n + 1) : null, sats = details ? new Float64Array(n + 1) : null, ext = new Float64Array(n + 1);
    let recup = 0, jr = null;
    for (let i = 0; i <= n; i++) {
      const avN = m.st.netBtc, avR = m.st.reinvBtc, r = m.jour(i, T.P[i], T.fx[i], T.reseau ? T.reseau(i) : null, details);
      ext[i] = details ? r.externeEur : r;
      recup += (m.st.netBtc - avN - (m.st.reinvBtc - avR)) * T.P[i] / T.fx[i] - ext[i];
      if (jr === null && recup >= h.budget) jr = i;
      if (details) { jours.push(r); const jet = m.valeurJetonsUsd(i) / T.fx[i]; cs[i] = m.btc() * T.P[i] / T.fx[i] + jet; co[i] = cs[i] + m.valeurRevente(); sats[i] = m.btc(); }
    }
    const A2 = m.st.externeEur > 0 ? refA(ext) : A, jet = m.valeurJetonsUsd(n) / fxf, sans = m.btc() * eurBtc * (1 - h.venteBtcFrais) + jet, rev = m.valeurRevente();
    out[c] = { code: c, final: sans + rev, finalSans: sans, btc: m.btc(), heberge: m.st.heb, retire: m.st.retire, revente: rev, jetonsEur: jet, charges: m.st.chargesEur, frais: 0, apports: m.st.externeEur,
      brutBtc: m.st.brutBtc, netBtc: m.st.netBtc, reinvBtc: m.st.reinvBtc, thAjoute: m.st.thAjoute, puissance: m.puissanceTotale(), joursNeg: m.st.joursNeg, premierNeg: m.st.premierNeg, fraisRetraitBtc: m.st.fraisRetraitBtc, jetonsDebit: m.st.jetonsDebit,
      courbe: co, courbeSans: cs, sats, jours, refA: A2, recuperation: jr, cessionMin: A2.final - sans };
  }
  for (const v of Object.values(out)) if (!v.erreur) {
    v.eqBtc = v.final / eurBtc; v.eqBtcSans = v.finalSans / eurBtc;
    v.ecart = v.final - v.refA.final; v.ecartSans = v.finalSans - v.refA.final;
    v.ecartBtc = v.eqBtc - v.refA.btc * (1 - h.venteBtcFrais); v.ecartBtcSans = v.eqBtcSans - v.refA.btc * (1 - h.venteBtcFrais);
    const rt = ratios({ btc: v.eqBtcSans, autresEur: v.final - v.finalSans, eurBtc, btcA: v.refA.btc * (1 - h.venteBtcFrais) }); v.ratio = rt.ratio; v.ratioSans = rt.ratioSans;
    v.gain = v.final - h.budget - v.apports;
  }
  return { ok: true, j0, n, eurBtc, fxf, Pf, T, variantes: out };
}

/** Seuils de bascule : valeur du paramètre pour laquelle la variante égale A (autres hypothèses inchangées). */
export const SEUILS = [
  ['btcAn', 'Évolution annuelle du BTC', -0.9, 3, 'pct'], ['mineur.diffAn', 'Hausse annuelle de la difficulté', -0.9, 3, 'pct'],
  ['mineur.elec', 'Électricité (USD/kWh)', 0, 1, 'usd'], ['mineur.remise', 'Remise sur les charges', 0, 1, 'pct'],
  ['mineur.prixTH', 'Prix du mineur (€/TH/s)', 0.1, 500, 'eur'], ['mineur.revente', 'Revente (part du prix initial)', 0, 5, 'pct']];
export function poser(o, chemin, v) { const c = structuredClone({ ...o, _traj: undefined }); const p = chemin.split('.'); let x = c; while (p.length > 1) x = x[p.shift()]; x[p[0]] = v; return c; }
export const lire = (o, chemin) => chemin.split('.').reduce((x, k) => x?.[k], o);
export function seuils(h, code = 'B') {
  const f = (ch, x) => comparer({ ...poser(h, ch, x), codes: ['A', code] }, { details: false }).variantes[code].ecart;
  return SEUILS.map(([ch, nom, a, b, u]) => ({ chemin: ch, nom, unite: u, reference: lire(h, ch), min: a, max: b, seuil: zero(x => f(ch, x), a, b, 40) }));
}

/** Grille pédagogique fictive : 3^5 = 243 combinaisons, modèle physique. */
export const GRILLE = [
  { cle: 'btcAn', nom: 'BTC annuel', valeurs: [-0.2, 0.1, 0.3] }, { cle: 'mineur.diffAn', nom: 'Difficulté annuelle', valeurs: [0.05, 0.2, 0.4] },
  { cle: 'mineur.elecAn', nom: 'Électricité annuelle', valeurs: [0, 0.05, 0.15] }, { cle: 'mineur.remise', nom: 'Remise', valeurs: [0, 0.1, 0.2] },
  { cle: 'mineur.revente', nom: 'Revente à 5 ans', valeurs: [0, 0.3, 0.6] }];
export function grille243(h, code = 'B') {
  const base = { ...structuredClone({ ...h, _traj: undefined }), annees: 5, fin: null, series: null, codes: ['A', code] }; base.mineur.hpMode = 'physique';
  const r = [];
  for (const a of GRILLE[0].valeurs) for (const b of GRILLE[1].valeurs) for (const c of GRILLE[2].valeurs) for (const d of GRILLE[3].valeurs) for (const e of GRILLE[4].valeurs) {
    const x = { ...base, btcAn: a, mineur: { ...base.mineur, diffAn: b, elecAn: c, remise: d, revente: e } }, v = comparer(x, { details: false }).variantes[code];
    r.push({ v: [a, b, c, d, e], ecart: v.ecart, ecartSans: v.ecartSans, final: v.final, finalA: v.refA.final, ratio: v.ratio });
  }
  return r;
}
