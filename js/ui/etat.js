// État partagé, accès aux séries et démarrage du stockage.
import { indexeddb, memoire } from '../store/db.js'; import { Depot, ESPACES } from '../store/depot.js'; import { Synchro } from '../data/sync.js';
import { toDay, clone, uid } from '../core/util.js'; import { dernierAvant } from '../core/risk.js';
import { PF_DEFAUT, LIGNE, exempleEquilibre } from '../core/portfolio.js'; import { ETUDE_DEFAUT } from '../core/mining.js';
export const S = { espace: 'etudes', route: '', pfs: [], sel: 0, etudes: [], esel: 0, hist: null, live: {}, watch: ['BTC', 'ETH', 'SOL'], reglages: { intervalle: 60, auto: true, horsLigne: false, cleAV: '' }, tmp: {}, choix: {} };
export let db, depot, sync; export { ESPACES };
export async function demarrer() {
  try { db = await indexeddb(); } catch (e) { db = memoire(); S.volatil = 'Stockage indisponible (' + e.message + ') : rien ne sera conservé après fermeture.'; }
  depot = new Depot(db); const r = await db.get('meta', 'reglages'); if (r) Object.assign(S.reglages, r.v); S.choix = (await db.get('meta', 'selection'))?.v || {}; await ouvrirEspacePerso(); const w = await db.get('meta', 'watch'); if (w) S.watch = w.v;
  sync = new Synchro(depot, { horsLigne: () => S.reglages.horsLigne || navigator.onLine === false });
  try { S.hist = await (await fetch('data/historique.json')).json(); } catch { S.hist = null; } await chargerEspace(); await chargerLive(); navigator.storage?.persist?.();
}
export const memo = (id, v) => db.put('meta', { id, v });
// ---------- Espaces : la démonstration ne vit que le temps d'une session ----------
const PERSO = ['etudes', 'reel'], SCENE = ['vueActifs', 'depuis', 'mesScenarios', 'scenActif']; let rangement = null; // réglages de simulation de l'utilisateur, mis de côté pendant la démonstration
/** Espace à ouvrir au lancement. Une ancienne version a pu enregistrer « demo » : on revient alors à l'espace personnel, sans rien effacer. */
export async function ouvrirEspacePerso() {
  const v = (await db.get('meta', 'espace'))?.v; if (PERSO.includes(v)) { S.espace = v; return; }
  S.espace = !(await db.all('portefeuilles')).some(p => p.espace === 'etudes') && (await db.all('operations')).some(o => o.espace === 'reel' && !o.annule) ? 'reel' : 'etudes'; if (v !== undefined) await memo('espace', S.espace);
}
export async function changerEspace(v) {
  if (v === 'demo' && !rangement) { rangement = Object.fromEntries(SCENE.map(k => [k, S.reglages[k]])); Object.assign(S.reglages, { vueActifs: undefined, depuis: undefined, mesScenarios: [], scenActif: null }); }
  if (v !== 'demo' && rangement) { Object.assign(S.reglages, rangement); rangement = null; }
  S.espace = v; if (v !== 'demo') await memo('espace', v); await chargerEspace();
}
/** Quitte la démonstration pour l'espace personnel qui était ouvert avant elle. */
export async function quitterDemo() { const v = (await db.get('meta', 'espace'))?.v; await changerEspace(PERSO.includes(v) ? v : 'etudes'); }
export const garderReglages = () => memo('reglages', rangement ? { ...S.reglages, ...rangement } : S.reglages);
/** Retient le plan ou l'étude choisis, par identifiant. En démonstration, rien n'est écrit. */
export async function choisirPlan(i) { S.sel = S.pfs[i] ? i : 0; S.choix[S.espace] = S.pfs[S.sel]?.id; if (S.espace !== 'demo') await memo('selection', S.choix); }
export async function choisirEtude(i) { S.esel = S.etudes[i] ? i : 0; S.choix[S.espace + '|comparateur'] = S.etudes[S.esel]?.id; if (S.espace !== 'demo') await memo('selection', S.choix); }
export async function chargerEspace() { S.pfs = (await db.all('portefeuilles')).filter(p => p.espace === S.espace && p.genre !== 'comparateur').sort((a, b) => a.ordre - b.ordre); for (const o of S.pfs) for (const l of o.p.lignes) if (l.nom === 'Action (à renommer)') l.nom = LIGNE.action().nom; // ancien libellé par défaut
  S.etudes = (await db.all('portefeuilles')).filter(p => p.espace === S.espace && p.genre === 'comparateur').sort((a, b) => a.ordre - b.ordre); S.sel = Math.max(0, S.pfs.findIndex(o => o.id === S.choix[S.espace])); S.esel = Math.max(0, S.etudes.findIndex(o => o.id === S.choix[S.espace + '|comparateur'])); S.tmp = {}; }
export const nouveau = p => ({ id: uid('pf'), espace: S.espace, ordre: Date.now() + S.pfs.length, p });
export const garderPf = o => db.put('portefeuilles', clone(o));
export function pfVide(nom = 'Plan A') { const p = clone(PF_DEFAUT); p.nom = nom; p.lignes = [LIGNE.crypto('BTC'), LIGNE.crypto('ETH'), LIGNE.crypto('SOL'), LIGNE.etf(), LIGNE.pe(), LIGNE.minage(), LIGNE.action()].map(l => ({ ...l, id: uid('l') })); return p; }
export const pfExemple = nom => ({ ...exempleEquilibre(PF_DEFAUT, () => uid('l')), nom });
export const etudeVide = nom => ({ ...clone(ETUDE_DEFAUT), nom });
export async function chargerLive() { const O = await db.all('observations'); S.live = {}; for (const o of O) if (o.serie.endsWith(':spot')) { const [a, d] = o.serie.slice(0, -5).split('/'); const L = S.live[a] ||= {}; if (!L[d] || o.collecte > L[d].collecte) L[d] = o; } }
// ---------- Séries embarquées + observations locales ----------
const cache = new Map(); export const viderCache = () => cache.clear();
export function embarquee(k) { if (!S.hist?.[k]) return []; if (cache.has(k)) return cache.get(k); const s = S.hist[k], b = toDay(s.debut), r = s.jours.map((j, i) => [b + j, s.valeurs[i]]); cache.set(k, r); return r; }
export const NOMS = { 'BTC/EUR': 'Bitcoin en euros', 'BTC/USD': 'Bitcoin en dollars', 'ETH/EUR': 'Ethereum en euros', 'ETH/USD': 'Ethereum en dollars', 'SOL/EUR': 'Solana en euros', 'SOL/USD': 'Solana en dollars', 'USD/EUR': 'Dollars pour 1 euro', RESEAU: 'Puissance du réseau Bitcoin', BTC_MINEURS: 'BTC distribués aux mineurs', 'SP500TR/EUR': 'S&P 500 dividendes réinvestis (substitut)', HASHPRICE: 'Hashprice', DIFFICULTE: 'Difficulté', 'ETF/EUR': 'ETF importé', SUBVENTION: 'Subvention par bloc', FRAIS_BLOC: 'Frais par bloc' };
const EMB = { 'BTC/USD': 'btc_usd', 'ETH/USD': 'eth_usd', 'USD/EUR': 'usd_par_eur', RESEAU: 'reseau_eh', BTC_MINEURS: 'btc_mineurs', 'SP500TR/EUR': 'sp500_tr_eur' };
/** Série complète : archive embarquée, complétée puis corrigée par les observations locales. Renvoie {p, sources, unite}. */
export async function serie(id) {
  const demo = S.espace === 'demo', ck = 'S' + demo + id; if (cache.has(ck)) return cache.get(ck); let base = [], src = [], unite = '';
  if (EMB[id]) { base = embarquee(EMB[id]); const m = S.hist?.[EMB[id]]; if (m) { src.push(m.source + ' (' + m.licence + ', ' + m.statut + ')'); unite = m.unite; } }
  else if (id === 'BTC/EUR' || id === 'ETH/EUR') { const u = await serie(id.slice(0, 3) + '/USD'), f = await serie('USD/EUR'); base = u.p.map(([j, v]) => { const x = dernierAvant(f.p, j); return x && j - x[0] <= 10 ? [j, v / x[1]] : null; }).filter(Boolean); src.push('Calculé : cours en USD ÷ USD pour 1 EUR'); unite = 'EUR'; }
  const L = await depot.serie(id, demo ? {} : { origine: 'reel' }), M = new Map(base); for (const o of L) { M.set(toDay(o.date), o.valeur); unite = o.unite; if (!src.includes(o.source)) src.push(o.source); }
  const r = { id, nom: NOMS[id] || id, p: [...M].sort((a, b) => a[0] - b[0]), sources: src, unite, obs: L, collecte: L.map(o => o.collecte).sort().at(-1) || (S.hist?.[EMB[id]]?.collecte ?? (base.length ? '2026-12-21' : null)) }; cache.set(ck, r); return r;
}
export async function catalogue() { const O = await db.all('observations'), s = new Set(['BTC/EUR', 'ETH/EUR', 'SOL/EUR', 'BTC/USD', 'ETH/USD', 'SOL/USD', 'USD/EUR', 'SP500TR/EUR', 'RESEAU', 'BTC_MINEURS']); for (const o of O) if (!o.annule && (S.espace === 'demo' || o.origine !== 'demo') && !/:(spot|1h)$/.test(o.serie)) s.add(o.serie); const r = []; for (const i of s) r.push(await serie(i)); return r; }
