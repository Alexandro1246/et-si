// Sensibilité, stress patrimonial, Monte-Carlo et entrées historiques glissantes.
import { toDay, addMonths, fromDay, growth, hash } from './util.js';
import { quantile, zero } from './finance.js';
import { simuler, CATEGORIES } from './portfolio.js';
import { comparer } from './mining.js';

// ---------- Paramètres balayables ----------
/** Chemin d'un paramètre : 'marche.BTC.r', 'lignes.<id>.mineur.diffAn'… */
const acces = (p, ch) => { const c = ch.split('.'); let o = p; if (c[0] === 'lignes') { o = p.lignes.find(l => l.id === c[1]); c.splice(0, 2); } while (c.length > 1) o = o?.[c.shift()]; return [o, c[0]]; };
export const lireP = (p, ch) => { const [o, k] = acces(p, ch); return o?.[k]; };
export const poserP = (p, ch, v) => { const q = structuredClone(p), [o, k] = acces(q, ch); if (o) o[k] = v; return q; };
export function parametres(p) {
  const r = [], add = (ch, nom, cat, pas, min = -0.95, max = 3, u = 'pct') => { const v = lireP(p, ch); if (typeof v === 'number') r.push({ chemin: ch, nom, cat, base: v, pas, min, max, unite: u }); };
  const act = new Set(), P = p.parcours || {}, ecart = (k, nom, cat, pas) => { if (!P[k] || act.has('~' + k)) return; act.add('~' + k); add('decalage.' + k, nom + ' : écart au scénario, chaque année', cat, pas); }, cle = l => l.cat === 'crypto' ? (P[l.actif] ? l.actif : 'BTC') : l.cat; // sous un scénario, on décale ses années au lieu d'un taux qu'il remplace
  for (const l of p.lignes.filter(l => l.montant > 0)) {
    const L = 'lignes.' + l.id + '.';
    if (l.cat === 'crypto' && l.mode === 'marche' && !act.has(l.actif)) { act.add(l.actif); P[l.actif] ? ecart(l.actif, l.actif, 'crypto', 0.1) : add('marche.' + l.actif + '.r', l.actif + ' : évolution annuelle', 'crypto', 0.1); }
    if (l.mode === 'taux') P[cle(l)] && l.cat !== 'minage' ? ecart(cle(l), l.nom, l.cat, 0.05) : add(L + 'taux', l.nom + ' : évolution annuelle', l.cat, 0.05);
    if ('fraisPct' in l && l.mode !== 'taux' || ['etf', 'action', 'crypto'].includes(l.cat)) add(L + 'fraisPct', l.nom + ' : frais d’entrée', l.cat, 0.005, 0, 0.5);
    if (l.cat === 'pe' && l.mode !== 'taux') { if (!l.vl.length) P.pe ? ecart('pe', l.nom, 'pe', 0.05) : add(L + 'vlAuto', l.nom + ' : croissance de la valeur', 'pe', 0.05); add(L + 'decote', l.nom + ' : décote de sortie', 'pe', 0.1, 0, 1); add(L + 'reportMois', l.nom + ' : report de sortie (mois)', 'pe', 12, 0, 120, 'mois'); }
    if (l.cat === 'minage' && l.mode !== 'taux') { if (!act.has('BTC')) { act.add('BTC'); P.BTC ? ecart('BTC', 'BTC', 'minage', 0.1) : add('marche.BTC.r', 'BTC : évolution annuelle', 'minage', 0.1); }
      P.minage ? ecart('minage', 'Minage, difficulté', 'minage', 0.1) : add(L + 'mineur.diffAn', 'Minage : difficulté annuelle', 'minage', 0.1); add(L + 'mineur.elec', 'Minage : électricité', 'minage', 0.01, 0, 1, 'USD/kWh'); add(L + 'mineur.elecAn', 'Minage : hausse de l’électricité', 'minage', 0.05); add(L + 'mineur.remise', 'Minage : remise', 'minage', 0.1, 0, 1); add(L + 'mineur.revente', 'Minage : revente', 'minage', 0.2, 0, 2); add(L + 'mineur.prixTH', 'Minage : prix €/TH/s', 'minage', 5, 1, 500, '€'); }
  }
  if (p.lignes.some(l => l.montant > 0 && (l.devise === 'USD' || l.cat === 'minage'))) add('marche.fxAn', 'USD pour 1 EUR : évolution annuelle', 'change', 0.03);
  return r;
}
const fin = p => { const r = simuler(p, { leger: true }); return r.ok ? r : null; };
const borne = (x, a) => Math.min(a.max, Math.max(a.min, x));
export function tornade(p) {
  const b = fin(p); if (!b) return [];
  return parametres(p).map(a => { const bas = borne(a.base - a.pas, a), haut = borne(a.base + a.pas, a); return { ...a, bas, haut, fBas: fin(poserP(p, a.chemin, bas))?.gain ?? null, fHaut: fin(poserP(p, a.chemin, haut))?.gain ?? null, ref: b.gain }; })
    .sort((x, y) => Math.abs(y.fHaut - y.fBas) - Math.abs(x.fHaut - x.fBas));
}
export function matrice(p, a, b, n = 5) {
  const v = q => [...new Set(Array.from({ length: n }, (_, i) => +borne(q.base + (i - (n - 1) / 2) * q.pas, q).toFixed(6)))];
  const va = v(a), vb = v(b); return { a, b, va, vb, z: vb.map(y => va.map(x => fin(poserP(poserP(p, a.chemin, x), b.chemin, y))?.gain ?? null)) };
}
/** Valeur du paramètre qui ramène le gain à zéro. */
export const seuilGain = (p, a) => zero(x => fin(poserP(p, a.chemin, x))?.gain ?? NaN, a.min, a.max, 30);

// ---------- Stress ----------
export const STRESS = [
  { id: 'crypto', nom: 'Choc crypto commun −60 %', d: 'BTC, ETH et SOL perdent 60 % au 12e mois, sans rebond. La production minière est valorisée au même cours.', f: p => { p.chocs.push({ cible: 'crypto', mois: 12, facteur: 0.4 }); for (const l of p.lignes) if (l.cat === 'crypto' && l.mode !== 'marche') p.chocs.push({ cible: l.id, mois: 12, facteur: 0.4 }); } },
  { id: 'action', nom: 'Chute d’une action −70 %', d: 'La première ligne d’action perd 70 % au 12e mois.', f: p => { const l = p.lignes.find(l => l.cat === 'action' && l.montant > 0); if (!l) return false; p.chocs.push({ cible: l.id, mois: 12, facteur: 0.3 }); } },
  { id: 'bourse', nom: 'Baisse boursière −35 %', d: 'ETF et actions perdent 35 % au 12e mois.', f: p => { p.chocs.push({ cible: 'etf', mois: 12, facteur: 0.65 }, { cible: 'action', mois: 12, facteur: 0.65 }); } },
  { id: 'frais', nom: 'Frais multipliés', d: 'Frais d’achat et de vente ×3, électricité et service de minage ×1,5.', f: p => { for (const l of p.lignes) { for (const k of ['fraisPct', 'fraisFixe', 'sortiePct', 'sortieFixe']) if (l[k]) l[k] *= 3; if (l.mineur) { l.mineur.elec *= 1.5; l.mineur.service *= 1.5; } } } },
  { id: 'change', nom: 'Dollar −20 %', d: 'Un euro vaut 25 % de dollars en plus dès le 12e mois. Touche les lignes en USD ; les charges de minage en USD baissent en euros.', f: p => { p.chocs.push({ cible: 'change', mois: 12, facteur: 1.25 }); } },
  { id: 'report', nom: 'Sortie du fonds repoussée', d: 'Sortie du fonds non coté reportée de 24 mois.', f: p => { let k = 0; for (const l of p.lignes) if (l.cat === 'pe' && l.montant > 0) { l.reportMois = (l.reportMois || 0) + 24; k++; } return k > 0; } },
  { id: 'appel', nom: 'Appel de capital imprévu', d: 'Appel hors engagement de 20 % au 18e mois, payé par la trésorerie disponible.', f: p => { let k = 0; for (const l of p.lignes) if (l.cat === 'pe' && l.mode !== 'taux' && l.montant > 0) { l.appels.push({ mois: 18, montant: l.montant * 0.2, imprevu: true }); k++; } return k > 0; } },
  { id: 'gomining', nom: 'Défaillance de GoMining', d: 'Au 24e mois, le mineur, les jetons et les BTC encore hébergés sont perdus. Les BTC déjà retirés sont conservés.', f: p => { let k = 0; for (const l of p.lignes) if (l.cat === 'minage' && l.montant > 0) { if (l.mode === 'taux') return false; l.mineur.defaillanceMois = 24; k++; } return k > 0; } }
];
export function stress(p, ids = STRESS.map(s => s.id)) {
  const av = simuler(p); if (!av.ok) return av;
  return { ok: true, avant: av, cas: ids.map(id => {
    const s = STRESS.find(x => x.id === id), q = structuredClone(p); q.chocs = q.chocs || [];
    if (s.f(q) === false) return { ...s, f: undefined, sansObjet: true };
    const ap = simuler(q); if (!ap.ok) return { ...s, f: undefined, erreur: ap.erreurs.join(' ') };
    const impact = Object.entries(CATEGORIES).map(([c, nom]) => ({ cat: c, nom, avant: av.categories[c].gain, apres: ap.categories[c].gain, delta: ap.categories[c].gain - av.categories[c].gain })).filter(x => Math.abs(x.delta) > 0.005);
    const m = ap.lignes.find(l => l.minage); return { ...s, f: undefined, avant: av.final, apres: ap.final, delta: ap.final - av.final, mobAvant: av.mobilisable, mobApres: ap.mobilisable, impact, deficit: ap.premierDeficit, minage: id === 'gomining' && m ? { perdus: m.minage.perteBtc, conserves: m.minage.btcRetire } : null };
  }) };
}

// ---------- Monte-Carlo ----------
export function alea(graine) { // mulberry32
  let a = graine >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const normale = u => { let s = null; return () => { if (s !== null) { const x = s; s = null; return x; } const r = Math.sqrt(-2 * Math.log(1 - u())), t = 2 * Math.PI * u(); s = r * Math.sin(t); return r * Math.cos(t); }; };
const h32 = o => parseInt(hash(o).slice(-8), 16) >>> 0;
export const MC_DEFAUT = { trajectoires: 1000, graine: 20261222, bloc: 6, volSOL: 1.0, corrSOL: 0.7, volAction: 0.35, corrAction: 0.6, volPE: 0.25, reportMaxPE: 24, historique: true, volBTC: 0.65, volETH: 0.85, corrETH: 0.75, volETF: 0.15, corrETF: 0.35 };
const cleActif = l => l.cat + ':' + (l.isin || l.symbole || l.nom);
/** rend. : {BTC:[…], ETH:[…], ETF:[…]} rendements logarithmiques mensuels alignés. Null si insuffisant. */
export function preparerMC(pfs, mc, rend) {
  const prof = rend ? rend.BTC.length : 0, blocs = mc.historique && prof >= 36, manq = [];
  if (mc.historique && !blocs) manq.push('Historique mensuel aligné insuffisant (' + prof + ' mois, 36 requis) : désactivez le rééchantillonnage pour utiliser les volatilités saisies.');
  const deter = [];
  for (const p of pfs) for (const l of p.lignes.filter(l => l.montant > 0)) {
    if (['serie', 'trajectoire'].includes(l.mode)) manq.push(p.nom + ', ' + l.nom + ' : saisissez une hypothèse de taux annuel, une trajectoire figée ne peut pas être tirée au sort.');
    if ((l.cat === 'pe' || l.cat === 'minage') && l.mode === 'taux') deter.push(l.nom);
  }
  const stat = a => { const m = a.reduce((s, x) => s + x, 0) / a.length; return { m, s: Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)) }; };
  const st = blocs ? { BTC: stat(rend.BTC), ETH: stat(rend.ETH), ETF: stat(rend.ETF) } : null;
  return { ok: !manq.length, manquants: [...new Set(manq)], deterministes: [...new Set(deter)], blocs, prof, st, rend };
}
/** Trajectoire n° k : mêmes chocs pour tous les portefeuilles, indépendants du découpage en lots. */
function chocs(k, mc, ctx, mois) {
  const u = alea(h32([mc.graine, k, 'marche'])), g = normale(u), z = { BTC: new Float64Array(mois), ETH: new Float64Array(mois), ETF: new Float64Array(mois) }; // écarts log mensuels centrés
  if (ctx.blocs) { let pos = 0, r = 0; for (let m = 0; m < mois; m++) { if (r === 0) { pos = Math.floor(u() * ctx.prof); r = mc.bloc; } for (const a of ['BTC', 'ETH', 'ETF']) z[a][m] = ctx.rend[a][pos] - ctx.st[a].m; pos = (pos + 1) % ctx.prof; r--; } }
  else { const q = Math.sqrt(12); for (let m = 0; m < mois; m++) { const b = g(), e = g(), f = g(); z.BTC[m] = mc.volBTC / q * b; z.ETH[m] = mc.volETH / q * (mc.corrETH * b + Math.sqrt(1 - mc.corrETH ** 2) * e); z.ETF[m] = mc.volETF / q * (mc.corrETF * b + Math.sqrt(1 - mc.corrETF ** 2) * f); } }
  return z;
}
const std = (ctx, mc, a) => ctx.blocs ? ctx.st[a].s : { BTC: mc.volBTC, ETH: mc.volETH, ETF: mc.volETF }[a] / Math.sqrt(12);
export function lotMC(pfs, mc, ctx, de, a) {
  const res = pfs.map(() => ({ final: new Float64Array(a - de), gain: new Float64Array(a - de), dd: new Float64Array(a - de), verse: new Float64Array(a - de), deficit: new Uint8Array(a - de) }));
  const p0 = pfs[0], j0 = toDay(p0.debut), n = (p0.fin ? toDay(p0.fin) : addMonths(j0, Math.round(p0.annees * 12))) - j0, mois = Math.ceil(n / 30.4375) + 1;
  const im = new Int32Array(n + 1), fr = new Float64Array(n + 1); for (let i = 0; i <= n; i++) { const x = i / 30.4375; im[i] = Math.floor(x); fr[i] = x - im[i]; }
  const chemin = (v0, r, dz, ter = 0) => { const c = new Float64Array(mois + 1), d = Math.log(Math.max(1e-9, 1 + r) * (1 - ter)) / 12; for (let m = 0; m < mois; m++) c[m + 1] = c[m] + d + dz[m]; const o = new Float64Array(n + 1); for (let i = 0; i <= n; i++) o[i] = v0 * Math.exp(c[im[i]] + (c[im[i] + 1] - c[im[i]]) * fr[i]); return o; };
  for (let k = de; k < a; k++) {
    const z = chocs(k, mc, ctx, mois), cache = {};
    const corr = (cle, base, vol, rho) => cache[cle] ||= (() => { const g = normale(alea(h32([mc.graine, k, cle]))), s = std(ctx, mc, base), o = new Float64Array(mois); for (let m = 0; m < mois; m++) o[m] = vol / Math.sqrt(12) * (rho * z[base][m] / s + Math.sqrt(1 - rho * rho) * g()); return o; })();
    pfs.forEach((p0, x) => {
      const M = p0.marche, marche = {}; let p = p0;
      if (M.BTC) marche.BTC = chemin(M.BTC.px, M.BTC.r, z.BTC); if (M.ETH) marche.ETH = chemin(M.ETH.px, M.ETH.r, z.ETH); if (M.SOL) marche.SOL = chemin(M.SOL.px, M.SOL.r, corr('SOL', 'BTC', mc.volSOL, mc.corrSOL));
      const cours = {};
      for (const l of p0.lignes) if (l.montant > 0 && l.mode === 'taux') {
        if (l.cat === 'etf') cours[l.id] = chemin(l.px0, l.taux, z.ETF, l.brut ? l.ter || 0 : 0);
        else if (l.cat === 'action') cours[l.id] = l.taux <= -1 ? undefined : chemin(l.px0, l.taux, corr(cleActif(l), 'ETF', mc.volAction, mc.corrAction));
        else if (l.cat === 'crypto') cours[l.id] = chemin(l.px0, l.taux, ['BTC', 'ETH'].includes(l.actif) ? z[l.actif] : corr(l.actif === 'SOL' ? 'SOL' : cleActif(l), 'BTC', mc.volSOL, mc.corrSOL));
      }
      if (p0.lignes.some(l => l.cat === 'pe' && l.mode !== 'taux' && l.montant > 0)) {
        p = { ...p0, lignes: p0.lignes.map(l => { if (l.cat !== 'pe' || l.mode === 'taux') return l; const u = alea(h32([mc.graine, k, cleActif(l)])), e = normale(u)(), rep = Math.floor(u() * (mc.reportMaxPE + 1)), an = Math.max(1, (l.sortieMois || 60) / 12); return { ...l, reportMois: (l.reportMois || 0) + rep, vlAuto: l.vlAuto == null ? null : (1 + l.vlAuto) * Math.exp(mc.volPE * e / Math.sqrt(an)) - 1, vl: (l.vl || []).map(v => ({ ...v, valeur: v.valeur * Math.exp(mc.volPE * e * Math.sqrt(v.mois / 12)) })) }; }) };
      }
      const r = simuler(p, { leger: true, marche, cours }), o = res[x], i = k - de;
      if (!r.ok) throw new Error(r.erreurs.join(' '));
      o.final[i] = r.final; o.gain[i] = r.gain; o.dd[i] = r.dd; o.verse[i] = r.verse; o.deficit[i] = r.deficit ? 1 : 0;
    });
  }
  return res;
}
export function fusionner(lots) { const f = (a, k, T) => { const o = new T(a.reduce((s, x) => s + x[k].length, 0)); let i = 0; for (const x of a) { o.set(x[k], i); i += x[k].length; } return o; }; return lots[0].map((_, x) => { const a = lots.map(l => l[x]); return { final: f(a, 'final', Float64Array), gain: f(a, 'gain', Float64Array), dd: f(a, 'dd', Float64Array), verse: f(a, 'verse', Float64Array), deficit: f(a, 'deficit', Uint8Array) }; }); }
export function resumeMC(res, noms, ref = 0) {
  return res.map((o, x) => { const n = o.final.length, s = Float64Array.from(o.final).sort(), d = Float64Array.from(o.dd).sort(), c = f => { let k = 0; for (let i = 0; i < n; i++) if (f(i)) k++; return k / n; };
    const lo = s[0], hi = quantile(s, 0.99), nb = 24, w = (hi - lo) / nb || 1, hist = new Array(nb).fill(0); for (const v of s) hist[Math.min(nb - 1, Math.floor((v - lo) / w))]++;
    return { nom: noms[x], n, p5: quantile(s, 0.05), mediane: quantile(s, 0.5), p95: quantile(s, 0.95), ddMediane: quantile(d, 0.5), perte: c(i => o.gain[i] < -0.005), perte50: c(i => o.gain[i] < -0.5 * o.verse[i]), deficit: c(i => o.deficit[i]), batRef: x === ref ? null : c(i => o.final[i] > res[ref].final[i]), hist, lo, w }; });
}

// ---------- Historique : séries [[jour, valeur]] ----------
export const dernierAvant = (s, j) => { let a = 0, b = s.length; while (a < b) { const m = (a + b) >> 1; if (s[m][0] <= j) a = m + 1; else b = m; } return a ? s[a - 1] : null; };
export const finMois = (j, k) => { const d = new Date(j * 86400000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k + 1, 0) / 86400000; };
/** Rendements logarithmiques mensuels alignés (fins de mois), mois incomplets exclus. */
export function rendementsAlignes(series) {
  const noms = Object.keys(series), a = Math.max(...noms.map(n => series[n][0][0])), b = Math.min(...noms.map(n => series[n].at(-1)[0])), out = Object.fromEntries(noms.map(n => [n, []])), dates = [];
  let prev = null; for (let j = finMois(a, 0); j <= b; j = finMois(j + 1, 0)) { const v = noms.map(n => dernierAvant(series[n], j)); if (v.some(x => !x || j - x[0] > 5)) { prev = null; continue; } if (prev) { noms.forEach((n, i) => out[n].push(Math.log(v[i][1] / prev[i]))); dates.push(fromDay(j)); } prev = v.map(x => x[1]); }
  return { ...out, dates };
}
/**
 * Entrées mensuelles glissantes. strategies : [{nom, serie}] en EUR ou {nom, mineur:{etude}, series} ou {nom, mix:[[serie, poids]]}.
 * La décision du jour j n'utilise que la dernière observation datée ≤ j (ancienneté maximale 5 jours).
 */
export function cohortes(strategies, { debut, fin, mois, budget, frais = 0 }) {
  const j1 = toDay(debut), j2 = toDay(fin), r = [], exclues = [];
  const val = (s, a, b) => { const x = dernierAvant(s, a), y = dernierAvant(s, b); return !x || !y || a - x[0] > 5 || b - y[0] > 5 ? null : y[1] / x[1]; };
  for (let j = finMois(j1, 0); j <= j2; j = finMois(j + 1, 0)) {
    const e = finMois(j + 1, mois - 1); if (e > j2) { exclues.push({ entree: fromDay(j), motif: 'fenêtre incomplète' }); continue; }
    const v = strategies.map(s => {
      if (s.mix) { let t = 0; for (const [x, w] of s.mix) { const f = val(x, j, e); if (f === null) return null; t += w * f; } return budget / (1 + frais) * t; }
      if (s.etude) { const b = dernierAvant(s.series.btcUsd, j), q = dernierAvant(s.series.btcUsd, e), eh = dernierAvant(s.series.eh, e); if (!b || !q || !eh || j - b[0] > 5 || e - q[0] > 5 || e - eh[0] > 5) return null; const et = structuredClone(s.etude);
        if (s.prixJours) { const bj = dernierAvant(s.series.btcJour, j), fx = dernierAvant(s.series.fx, j), eh0 = dernierAvant(s.series.eh, j); if (!bj || !fx || !eh0) return null; et.mineur.prixTH = et.mineur.upgradeTH = s.prixJours * bj[1] / (eh0[1] * 1e6) * b[1] / fx[1]; }
        const c = comparer({ ...et, budget, debut: fromDay(j), fin: fromDay(e), codes: [s.code || 'B'], series: s.series }, { details: false }); return c.ok ? c.variantes[s.code || 'B'][s.sansRevente ? 'finalSans' : 'final'] : null; }
      const f = val(s.serie, j, e); return f === null ? null : budget / (1 + frais) * f;
    });
    if (v.every(x => x === null)) { exclues.push({ entree: fromDay(j), motif: 'données absentes' }); continue; }
    r.push({ entree: fromDay(j), sortie: fromDay(e), v });
  }
  const stats = strategies.map((s, k) => { const L = r.filter(x => x.v[k] !== null), vv = L.map(x => x.v[k]).sort((a, b) => a - b), com = r.filter(x => x.v[k] !== null && x.v[0] !== null); return { nom: s.nom, fenetres: L.length, mediane: quantile(vv, 0.5), min: vv[0] ?? null, max: vv.at(-1) ?? null, perte: L.length ? L.filter(x => x.v[k] < budget).length / L.length : null, surperf: k && com.length ? com.filter(x => x.v[k] > x.v[0]).length / com.length : null, communes: com.length, pires: L.slice().sort((a, b) => a.v[k] - b.v[k]).slice(0, 3).map(x => ({ entree: x.entree, sortie: x.sortie, valeur: x.v[k] })), independantes: L.length ? Math.max(1, Math.floor((L.length - 1) / mois) + 1) : 0 }; });
  return { lignes: r, exclues, stats };
}
