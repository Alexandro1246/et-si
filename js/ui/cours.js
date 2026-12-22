// Cours réels de « Mes actifs » : charge les séries locales, complète ce qui manque, garde le dernier cours en mémoire.
import { S, db, depot, sync, serie, memo, viderCache, chargerLive } from './etat.js';
import { toDay, today, fromDay } from '../core/util.js'; import { aSuivre } from '../core/direct.js'; import { krakenOHLC } from '../data/fournisseurs.js'; import { titresTicker, titreJours, euroDollar, reseauJours } from '../data/titres.js';
export const donnees = { auj: today(), series: {}, heure: null, erreurs: [] };
const essais = new Map(); let spots = null, enCours = null;
const plans = () => S.pfs.map(o => o.p), idSerie = k => ['BTC', 'ETH', 'SOL'].includes(k) ? k + '/EUR' : k === 'USD/EUR' || k === 'RESEAU' ? k : k + '/USD';
/** Remplit donnees.series depuis l'appareil. Le dernier point est le cours instantané, daté d'aujourd'hui. */
export async function charger() {
  if (!spots) spots = (await db.get('meta', 'spots'))?.v || {}; const { cryptos, titres } = aSuivre(plans()), auj = today(), series = {}, T = []; donnees.auj = auj;
  const poser = async (k, spot) => { const s = (await serie(idSerie(k))).p.filter(([j]) => j < toDay(auj)); if (spot?.v > 0) { const j = Math.max(toDay(spot.t.slice(0, 10)), (s.at(-1)?.[0] ?? -1) + 1); if (j <= toDay(auj)) { s.push([j, spot.v]); T.push(spot.t); } } series[k] = s; };
  for (const a of new Set([...cryptos, 'BTC'])) { const l = S.live[a]?.EUR; await poser(a, l && { v: l.valeur, t: l.collecte }); }
  for (const t of titres) await poser(t, spots[t]); await poser('USD/EUR', spots['USD/EUR']); series.RESEAU = (await serie('RESEAU')).p;
  for (const p of plans()) for (const l of p.lignes) if (l.mode === 'serie' && l.serieId) series[l.serieId] ||= (await serie(l.serieId)).p;
  donnees.series = series; donnees.heure = T.sort()[0] || null; return donnees; // heure : le plus ancien des cours utilisés
}
/** Interroge les fournisseurs. Seuls des symboles et une date partent. Renvoie true si quelque chose a changé. */
export function actualiser() {
  if (enCours) return enCours.cle === signature() ? enCours : enCours.then(actualiser, actualiser); // un placement ajouté pendant la réception relance une demande
  cle = signature(); dernier = Date.now(); enCours = maj().finally(() => { enCours = null; }); enCours.cle = cle; return enCours;
}
export const reception = () => !!enCours;
let dernier = 0, cle = ''; const signature = () => JSON.stringify(aSuivre(plans()));
/** Vrai si les cours ont vieilli ou si un nouveau placement est à suivre. */
export const perime = () => signature() !== cle || Date.now() - dernier > Math.max(30, S.reglages.intervalle) * 1000;
async function maj() {
  if (S.reglages.horsLigne || navigator.onLine === false) { donnees.erreurs = ['Mode hors ligne.']; return false; }
  const { cryptos, titres } = aSuivre(plans()), hier = toDay(today()) - 1, err = [], c = [...new Set([...cryptos, 'BTC'])], t = new Date().toISOString(); spots ||= (await db.get('meta', 'spots'))?.v || {};
  const tenter = async (nom, f) => { try { await f(); return true; } catch (e) { err.push(nom + ' : ' + e.message); return false; } };
  await Promise.all([tenter('Cryptos', async () => { const r = await sync.cours(c); for (const a of c) if (r[a]?.erreur) err.push(a + ' : ' + r[a].erreur); await chargerLive(); }),
    tenter('Actions et ETF', async () => { const r = await titresTicker(titres); for (const s of titres) r[s] ? spots[s] = { v: r[s], t } : err.push(s + ' : cours absent'); }), tenter('Euro/dollar', async () => { spots['USD/EUR'] = { v: await euroDollar(), t }; })]);
  await memo('spots', spots);
  const besoin = async (k, marge, f) => { const p = (await serie(idSerie(k))).p; if (p.length && p.at(-1)[0] >= hier - marge || Date.now() - (essais.get(k) || 0) < 6e5) return; essais.set(k, Date.now()); if (await tenter(k, f)) viderCache(); };
  const garder = (id, unite, source, L) => depot.ajouterObs(L.map(([date, valeur]) => ({ serie: id, date, valeur, unite, source })));
  for (const a of c) await besoin(a, 0, async () => garder(a + '/EUR', 'EUR pour 1 ' + a, 'Kraken', (await krakenOHLC(a, 'EUR', 1440)).map(([x, v]) => [new Date(x).toISOString().slice(0, 10), v])));
  for (const s of titres) await besoin(s, 0, async () => garder(s + '/USD', 'USD pour 1 ' + s, 'Kraken xStocks', await titreJours(s)));
  await besoin('USD/EUR', 4, async () => { const r = await sync.change(); if (r.erreur) throw new Error(r.erreur); });
  if (plans().some(p => p.lignes.some(l => l.cat === 'minage' && l.montant > 0))) await besoin('RESEAU', 1, async () => { const p = (await serie('RESEAU')).p; await garder('RESEAU', 'EH/s', 'Coin Metrics', await reseauJours(fromDay(p.length ? p.at(-1)[0] + 1 : hier - 720))); });
  donnees.erreurs = err; return true;
}
