// Synchronisation à la demande. Chaque série réussit ou échoue seule, la dernière version valide est conservée.
import { ACTIFS, krakenTicker, krakenOHLC, krakenWS, coingeckoTicker, coingeckoHisto, bceChange, krakenChange } from './fournisseurs.js';
import { fromDay } from '../core/util.js';
const iso = ms => new Date(ms).toISOString();
export class Synchro {
  constructor(depot, opt = {}) { this.d = depot; this.o = opt; this.pause = 0; this.enCours = null; }
  /** Cours instantanés : Kraken REST, puis WebSocket, puis CoinGecko. */
  async cours(actifs) { if (this.enCours) return this.enCours; return this.enCours = this._cours(actifs).finally(() => this.enCours = null); }
  async _cours(actifs) {
    const connus = actifs.filter(a => ACTIFS[a]), res = {}; for (const a of actifs) if (!ACTIFS[a]) res[a] = { erreur: 'Aucun fournisseur configuré : importez les cours' };
    if (Date.now() < this.pause) return Object.fromEntries(actifs.map(a => [a, { erreur: 'Pause après quota jusqu’à ' + new Date(this.pause).toLocaleTimeString('fr-FR') }]));
    if (this.o.horsLigne?.()) return Object.fromEntries(actifs.map(a => [a, { erreur: 'Mode hors ligne : aucun appel réseau' }]));
    let reste = connus; const err = {};
    for (const [nom, f] of [['Kraken', krakenTicker], ...(this.o.WS === null ? [] : [['Kraken WebSocket', krakenWS]]), ['CoinGecko', coingeckoTicker]]) {
      if (!reste.length) break;
      try { const r = await f(reste, { ...this.o, WS: this.o.WS || globalThis.WebSocket }); for (const a of reste) { if (r[a]?.erreur) err[a] = nom + ' : ' + r[a].erreur; else if (r[a]) res[a] = r[a]; } }
      catch (e) { if (e.type === 'quota') this.pause = Date.now() + (e.attente || 60000); for (const a of reste) err[a] = nom + ' : ' + e.message; }
      reste = reste.filter(a => !res[a]);
    }
    for (const a of reste) res[a] = { erreur: err[a] || 'Indisponible' };
    const obs = []; for (const a of connus) { const r = res[a]; if (r.erreur) { await this.d.journal('erreur', a, r.erreur); continue; } for (const dev of ['EUR', 'USD']) if (r[dev]) obs.push({ serie: a + '/' + dev + ':spot', date: r.collecte, valeur: r[dev], unite: dev + ' pour 1 ' + a, source: r.source, heureMarche: r.heureMarche, collecte: r.collecte }); }
    if (obs.length) await this.d.db.tx(obs.map(o => ['put', 'observations', { ...o, id: [o.serie, o.date, o.source, 1].join('|'), version: 1, statut: 'observé', origine: 'reel', importId: null }]));
    if (obs.length) await this.d.journal('ok', connus.filter(a => !res[a].erreur).join(', '), 'Cours reçus : ' + obs.length + ' valeurs'); return res;
  }
  /** Historiques quotidiens (720 j) et horaires (30 j), par actif. */
  async historique(actifs, devises = ['EUR', 'USD']) {
    const out = {}; if (this.o.horsLigne?.()) return Object.fromEntries(actifs.map(a => [a, { erreur: 'Mode hors ligne' }]));
    for (const a of actifs.filter(a => ACTIFS[a])) { out[a] = { recus: 0 }; for (const dev of devises) {
      let j, h, src = 'Kraken'; try { j = await krakenOHLC(a, dev, 1440, this.o); h = await krakenOHLC(a, dev, 60, this.o); }
      catch (e) { try { src = 'CoinGecko'; const x = await coingeckoHisto(a, dev, 365, this.o); j = [...new Map(x.map(([t, v]) => [Math.floor(t / 864e5) * 864e5 - 864e5, v])).entries()]; h = null; } catch (f) { out[a].erreur = e.message + ' ; repli CoinGecko : ' + f.message; await this.d.journal('erreur', a + '/' + dev, out[a].erreur); continue; } }
      const c = new Date().toISOString(), r = await this.d.ajouterObs(j.map(([t, v]) => ({ serie: a + '/' + dev, date: iso(t).slice(0, 10), valeur: v, unite: dev + ' pour 1 ' + a, source: src, collecte: c }))); if (h) await this.d.ajouterObs(h.slice(-744).map(([t, v]) => ({ serie: a + '/' + dev + ':1h', date: iso(t + 36e5), valeur: v, unite: dev + ' pour 1 ' + a, source: src, collecte: c }))); out[a].recus += r.nouveaux + r.versions; await this.d.journal('ok', a + '/' + dev, src + ' : ' + j.length + ' jours, du ' + iso(j[0][0]).slice(0, 10) + ' au ' + iso(j.at(-1)[0]).slice(0, 10));
    } } return out;
  }
  /** Taux BCE ; s'il manque, cours de marché Kraken, identifié comme tel et jamais substitué à un taux BCE déjà reçu. */
  async change() {
    if (this.o.horsLigne?.()) return { erreur: 'Mode hors ligne' }; let motif = '';
    for (const [source, f] of [['BCE', () => bceChange(400, this.o)], ['Kraken EUR/USD, cours de marché', () => krakenChange(this.o)]]) try {
      const r = await f(), bce = source === 'BCE' ? new Set() : new Set((await this.d.db.all('observations')).filter(o => o.serie === 'USD/EUR' && o.source === 'BCE' && !o.annule).map(o => o.date)), x = await this.d.ajouterObs(r.filter(([d]) => !bce.has(d)).map(([d, v]) => ({ serie: 'USD/EUR', date: d, valeur: v, unite: 'USD pour 1 EUR', source }))); await this.d.journal('ok', 'USD/EUR', source + ' : ' + r.length + ' jours, dernier ' + r.at(-1)[0]); return { ...x, dernier: r.at(-1), source, motif };
    } catch (e) { motif += (motif ? ' ; ' : '') + source + ' : ' + e.message; await this.d.journal('erreur', 'USD/EUR', source + ' : ' + e.message); }
    return { erreur: motif };
  }
}
/** Fraîcheur : 3 intervalles manqués = ancien. */
export function fraicheur(collecte, intervalle = 60, maintenant = Date.now()) { if (!collecte) return { etat: 'absent', libelle: 'Indisponible' }; const s = (maintenant - Date.parse(collecte)) / 1000; if (s <= intervalle * 3) return { etat: 'frais', libelle: 'Collecté il y a ' + Math.max(0, Math.round(s)) + ' s' }; const a = s < 5400 ? Math.round(s / 60) + ' min' : s < 172800 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' j'; return { etat: 'ancien', libelle: 'Ancien, ' + a }; }
export function variation(serie, dernier, ms, maintenant = Date.now()) { const c = maintenant - ms; let p = null; for (const [t, v] of serie) if (t <= c) p = [t, v]; else break; return p && c - p[0] <= Math.max(ms * 0.1, 2 * 864e5) && dernier > 0 ? dernier / p[1] - 1 : null; }
