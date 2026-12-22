// Cours réels de « Mes actifs » : charge les séries locales, complète ce qui manque, garde le dernier cours en mémoire.
import { fmt } from '../core/util.js'; import { S, db, depot, sync, serie, memo, viderCache, chargerLive } from './etat.js';
import { toDay, today, fromDay } from '../core/util.js'; import { aSuivre, suivi, enAttente } from '../core/direct.js'; import { krakenOHLC } from '../data/fournisseurs.js'; import { TITRES, titresTicker, titreJours, euroDollar, reseauJours } from '../data/titres.js';
export const donnees = { auj: today(), series: {}, heure: null, erreurs: [] };
const essais = new Map(); let spots = null, enCours = null;
const plans = () => S.pfs.map(o => o.p), idSerie = k => ['BTC', 'ETH', 'SOL'].includes(k) ? k + '/EUR' : k === 'USD/EUR' || k === 'RESEAU' ? k : k + '/USD';
/** Remplit donnees.series depuis l'appareil. Le dernier point est le cours instantané, daté d'aujourd'hui. */
export async function charger() {
  if (!spots) spots = (await db.get('meta', 'spots'))?.v || {}; const { cryptos, titres } = aSuivre(plans()), auj = today(), series = {}, T = [], C = []; donnees.auj = auj;
  const poser = async (k, spot) => { const s = (await serie(idSerie(k))).p.filter(([j]) => j < toDay(auj)); const der = s.at(-1)?.[0] ?? -1, j = spot?.v > 0 ? toDay(spot.t.slice(0, 10)) : -1; if (j > der && j <= toDay(auj)) { s.push([j, spot.v]); T.push(spot.t); } else if (der >= 0) C.push(der); series[k] = s; }; // un cours reçu avant la dernière clôture ne la remplace pas
  for (const a of new Set([...cryptos, 'BTC'])) { const l = S.live[a]?.EUR; await poser(a, l && { v: l.valeur, t: l.collecte }); }
  for (const t of titres) await poser(t, spots[t]); await poser('USD/EUR', spots['USD/EUR']); series.RESEAU = (await serie('RESEAU')).p;
  for (const p of plans()) for (const l of p.lignes) if (l.mode === 'serie' && l.serieId) series[l.serieId] ||= (await serie(l.serieId)).p;
  donnees.series = series; donnees.heure = T.sort()[0] || null; donnees.cloture = C.length ? fromDay(Math.min(...C)) : null; return donnees; // heure : le plus ancien des cours utilisés
}
/** Interroge les fournisseurs. Seuls des symboles et une date partent. Renvoie true si quelque chose a changé. */
export function actualiser() {
  if (enCours) return enCours.cle === signature() ? enCours : enCours.then(actualiser, actualiser); // un placement ajouté pendant la réception relance une demande
  cle = signature(); dernier = Date.now(); enCours = maj().finally(() => { enCours = null; }); enCours.cle = cle; return enCours;
}
export const reception = () => !!enCours;
let dernier = 0, cle = ''; const signature = () => JSON.stringify(aSuivre(plans()));
const titre = a => !!(TITRES.etf[a] || TITRES.action[a]), reseauOk = () => !S.reglages.horsLigne && navigator.onLine !== false && S.espace !== 'demo';
/** Cours du moment d'un titre suivi, converti en euros, s'il a déjà été reçu aujourd'hui. */
export async function spotTitre(a) { spots ||= (await db.get('meta', 'spots'))?.v || {}; const s = titre(a) && spots[a], x = spots['USD/EUR']; return s && x && s.t.slice(0, 10) === today() ? { eur: s.v / x.v, collecte: s.t, source: 'Kraken xStocks' } : null; }
/** Reçoit les cours du moment des placements réels détenus. Seuls des symboles partent, jamais une quantité ni un montant. */
export async function recevoir(L) {
  if (!reseauOk()) return; const c = L.filter(a => ['BTC', 'ETH', 'SOL'].includes(a)), t = L.filter(titre), d = new Date().toISOString(); spots ||= (await db.get('meta', 'spots'))?.v || {};
  await Promise.all([c.length && sync.cours(c).then(chargerLive), t.length && titresTicker(t).then(r => { for (const s of t) if (r[s]) spots[s] = { v: r[s], t: d }; }), t.length && euroDollar().then(v => { spots['USD/EUR'] = { v, t: d }; })].filter(Boolean).map(x => x.catch(console.error))); if (t.length) await memo('spots', spots);
}
/** Cours en euros d'un placement à une date : maintenant, ou la clôture de ce jour (3 jours avant au plus). null si aucun cours réel n'existe. */
export async function coursDe(a, date) {
  if (date === today() && S.espace !== 'demo') { await recevoir([a]); const l = S.live[a]?.EUR; if (l?.collecte.slice(0, 10) === date) return { eur: l.valeur, date, source: l.source }; const s = await spotTitre(a); if (s) return { eur: s.eur, date, source: s.source }; }
  const j = toDay(date), avant = async (id, marge) => { const x = (await serie(id)).p.filter(p => p[0] <= j).at(-1); return x && j - x[0] <= marge ? x : null; }, garder = async (id, unite, source, L) => { await depot.ajouterObs(L.map(([d, valeur]) => ({ serie: id, date: d, valeur, unite, source }))); viderCache(); };
  const enUsd = async () => { const x = await avant(a + '/USD', 3); if (!x) return null; let f = await avant('USD/EUR', 7); if (!f && reseauOk()) { await sync.change(); viderCache(); f = await avant('USD/EUR', 7); } return f ? { eur: x[1] / f[1], date: fromDay(x[0]) } : null; };
  const lu = async () => { const x = titre(a) ? null : await avant(a + '/EUR', 3); return x ? { eur: x[1], date: fromDay(x[0]) } : enUsd(); };
  let r = await lu(); if (r || !reseauOk()) return r;
  if (titre(a)) await garder(a + '/USD', 'USD pour 1 ' + a, 'Kraken xStocks', await titreJours(a)); else await garder(a + '/EUR', 'EUR pour 1 ' + a, 'Kraken', (await krakenOHLC(a, 'EUR', 1440)).map(([x, v]) => [new Date(x).toISOString().slice(0, 10), v]));
  return lu();
}
/** Vrai si les cours ont vieilli ou si un nouveau placement est à suivre. */
export const perime = () => signature() !== cle || Date.now() - dernier > Math.max(30, S.reglages.intervalle) * 1000;
async function maj() {
  if (S.reglages.horsLigne || navigator.onLine === false) { donnees.erreurs = ['Mode hors ligne.']; return false; }
  const { cryptos, titres, reseau } = aSuivre(plans()), hier = toDay(today()) - 1, err = [], c = [...new Set([...cryptos, 'BTC'])], t = new Date().toISOString(); spots ||= (await db.get('meta', 'spots'))?.v || {};
  const tenter = async (nom, f) => { try { await f(); return true; } catch (e) { err.push(nom + ' : ' + e.message); return false; } };
  await Promise.all([tenter('Cryptos', async () => { const r = await sync.cours(c); for (const a of c) if (r[a]?.erreur) err.push(a + ' : ' + r[a].erreur); await chargerLive(); }),
    tenter('Actions et ETF', async () => { const r = await titresTicker(titres); for (const s of titres) r[s] ? spots[s] = { v: r[s], t } : err.push(s + ' : cours absent'); }), tenter('Euro/dollar', async () => { spots['USD/EUR'] = { v: await euroDollar(), t }; })]);
  await memo('spots', spots);
  const besoin = async (k, marge, f) => { const p = (await serie(idSerie(k))).p; if (p.length && p.at(-1)[0] >= hier - marge || Date.now() - (essais.get(k) || 0) < 6e5) return; essais.set(k, Date.now()); if (await tenter(k, f)) viderCache(); };
  const garder = (id, unite, source, L) => depot.ajouterObs(L.map(([date, valeur]) => ({ serie: id, date, valeur, unite, source })));
  for (const a of c) await besoin(a, 0, async () => garder(a + '/EUR', 'EUR pour 1 ' + a, 'Kraken', (await krakenOHLC(a, 'EUR', 1440)).map(([x, v]) => [new Date(x).toISOString().slice(0, 10), v])));
  for (const s of titres) await besoin(s, 0, async () => garder(s + '/USD', 'USD pour 1 ' + s, 'Kraken xStocks', await titreJours(s)));
  await besoin('USD/EUR', 4, async () => { const r = await sync.change(); if (r.erreur) throw new Error(r.erreur); });
  if (reseau) await besoin('RESEAU', 1, async () => { const p = (await serie('RESEAU')).p; await garder('RESEAU', 'EH/s', 'Coin Metrics', await reseauJours(fromDay(p.length ? p.at(-1)[0] + 1 : hier - 720))); });
  donnees.erreurs = err; return true;
}

// ---------- État de chaque cours utilisé par un plan ----------
export const ETATS = { frais: 'Actualisé', cours: 'En cours', ancien: 'Ancien', absent: 'Indisponible' };
const NOMS = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', 'USD/EUR': 'Euro/dollar', RESEAU: 'Puissance du réseau Bitcoin' };
/** Une entrée par série nécessaire : dernier cours, heure de collecte, début de l'historique, source et état. */
export function etatCours(p) {
  const K = new Set(), titre = new Set(), auj = toDay(donnees.auj);
  for (const l of p.lignes) { if (!(l.montant > 0) || enAttente(l) || l.mode === 'trajectoire') continue; if (l.cat === 'minage') { K.add('BTC').add('USD/EUR').add('RESEAU'); continue; } if (l.mode === 'serie') { if (l.serieId) K.add(l.serieId); if (l.devise === 'USD') K.add('USD/EUR'); continue; } const s = suivi(l); if (s) { K.add(s.cle); if (s.devise === 'USD') { titre.add(s.cle); K.add('USD/EUR'); } } }
  return [...K].map(cle => {
    const s = donnees.series[cle] || [], der = s.at(-1), live = S.live[cle]?.EUR, spot = spots?.[cle], quotidien = cle === 'RESEAU' || cle.includes('/') && cle !== 'USD/EUR';
    const collecte = live?.collecte || spot?.t || null, age = collecte ? (Date.now() - Date.parse(collecte)) / 1000 : Infinity, frais = quotidien ? der && auj - der[0] <= 3 : age <= Math.max(300, 3 * S.reglages.intervalle);
    const etat = !der ? (enCours ? 'cours' : 'absent') : frais ? 'frais' : enCours ? 'cours' : 'ancien', devise = cle === 'RESEAU' ? 'EH/s' : cle === 'USD/EUR' ? 'USD pour 1 EUR' : titre.has(cle) || /USD$/.test(cle) ? 'USD' : 'EUR';
    return { cle, nom: NOMS[cle] || TITRES.etf[cle] || TITRES.action[cle] || cle, etat, valeur: der?.[1] ?? null, devise, date: der ? fromDay(der[0]) : null, collecte, heureMarche: live?.heureMarche || null, depuis: s.length ? fromDay(s[0][0]) : null, points: s.length, source: cle === 'RESEAU' ? 'Coin Metrics' : live?.source || (titre.has(cle) ? 'Kraken xStocks' : cle === 'USD/EUR' ? 'Kraken, BCE pour l’historique' : NOMS[cle] ? 'Kraken, archive embarquée' : 'Vos cours importés') };
  });
}
/** Pour chaque placement : ce qui est demandé, la série réellement utilisée et ce qu'elle vaut comme preuve. */
export function sourcesLignes(p) {
  const E = Object.fromEntries(etatCours(p).map(e => [e.cle, e])), fx = E['USD/EUR'], ch = fx?.valeur ? '1 EUR = ' + fmt.num(fx.valeur, 4) + ' USD' : 'change absent';
  return p.lignes.filter(l => l.montant > 0).map(l => {
    const o = { nom: l.nom, demande: l.nom, serie: 'aucune', source: '—', devise: 'EUR', change: 'Sans objet', distributions: 'Sans objet', date: '—', etat: '—', nature: 'Hypothétique' };
    if (enAttente(l)) return { ...o, nature: 'En attente : aucun titre choisi, rien n’est acheté' };
    if (l.cat === 'pe') return { ...o, serie: l.vl?.length ? 'vos valeurs liquidatives' : 'montant versé', source: 'Votre saisie', distributions: 'Celles que vous saisissez', nature: l.vl?.length ? 'Déclaré par vous' : 'Hypothétique : valeur inchangée faute de valeur publiée' };
    if (l.cat === 'minage') return { ...o, serie: 'BTC et puissance du réseau', source: 'Kraken, Coin Metrics', devise: 'USD et EUR', change: ch, date: E.BTC?.date ? fmt.date(E.BTC.date) : '—', etat: ETATS[E.BTC?.etat] || '—', nature: 'Mixte : BTC et réseau observés, prix, charges et revente supposés' };
    if (l.mode === 'trajectoire') return { ...o, serie: 'votre trajectoire', source: 'Votre saisie', nature: 'Hypothétique' };
    const s = l.mode === 'serie' ? { cle: l.serieId, devise: l.devise } : suivi(l), e = E[s.cle], usd = s.devise === 'USD', titre = l.cat !== 'crypto';
    return { ...o, demande: titre && l.mode !== 'serie' ? (l.isin || l.symbole || l.nom) : l.nom, serie: titre && l.mode !== 'serie' ? s.cle + ', version numérique (xStocks)' : s.cle, source: e?.source || '—', devise: s.devise, change: usd ? ch : 'Sans objet', distributions: titre ? (l.mode === 'serie' ? 'Selon vos réglages' : 'Non comprises') : 'Sans objet', date: e?.date ? fmt.date(e.date) : '—', etat: ETATS[e?.etat || 'absent'], nature: l.mode === 'serie' ? 'Importé par vous' : titre ? 'Approché : suit le titre sans être le titre' : 'Observé' };
  });
}
/** Dernier cours du moment d'une paire en dollars, pour préparer une étude. */
export const coursUsd = () => ({ btc: S.live.BTC?.USD?.valeur || null, usdEur: spots?.['USD/EUR']?.v || donnees.series['USD/EUR']?.at(-1)?.[1] || null, reseau: donnees.series.RESEAU?.at(-1)?.[1] || null });
