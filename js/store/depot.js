// Dépôt métier : versions d'observations, imports transactionnels et annulables, synchronisation isolée par série.
import { FORMATS, valider } from '../core/csv.js';
import { uid, toDay, fromDay, today, hash } from '../core/util.js';
import { dernierAvant } from '../core/risk.js';
export const ESPACES = { etudes: 'Simulations', reel: 'Portefeuille réel', demo: 'Démonstration' };
const SERIES_MARCHE = { btc_usd: ['BTC/USD', 'USD pour 1 BTC'], usd_per_eur: ['USD/EUR', 'USD pour 1 EUR'], hashprice_usd_ph_day: ['HASHPRICE', 'USD/PH/s/jour'], difficulty: ['DIFFICULTE', 'sans unité'], network_hashrate_eh_s: ['RESEAU', 'EH/s'], subsidy_btc_block: ['SUBVENTION', 'BTC/bloc'], fees_btc_block: ['FRAIS_BLOC', 'BTC/bloc'], etf_eur: ['ETF/EUR', 'EUR par part'] };
export const obsId = (serie, date, src, v) => [serie, date, src, v].join('|');
export class Depot {
  constructor(db) { this.db = db; }
  /** Observations groupées par série, relues seulement après une écriture (le téléphone évite des dizaines de lectures complètes). */
  async parSerie() {
    const v = this.db.ecritures; if (v !== undefined && this.groupes?.v === v) return this.groupes.m;
    const m = new Map(); for (const o of await this.db.all('observations')) { const L = m.get(o.serie); L ? L.push(o) : m.set(o.serie, [o]); }
    if (v !== undefined && v === this.db.ecritures) this.groupes = { v, m }; return m;
  }
  /** Versions actives : pour chaque date, dernière version non annulée ; à égalité de date, dernière collecte. */
  async serie(id, { origine } = {}) { const M = new Map(); for (const o of (await this.parSerie()).get(id) || []) if (!o.annule && (!origine || o.origine === origine)) { const p = M.get(o.date); if (!p || o.version > p.version || (o.version === p.version && o.collecte > p.collecte)) M.set(o.date, o); } return [...M.values()].sort((a, b) => a.date < b.date ? -1 : 1); }
  async paires(id, f) { return (await this.serie(id, f)).map(o => [toDay(o.date), o.valeur]); }
  /** Ajoute des observations sans écraser : valeur identique ignorée, valeur différente = nouvelle version. */
  async ajouterObs(L, { importId = null } = {}) {
    const ex = new Map(); for (const o of await this.db.all('observations')) if (!o.annule) { const k = o.serie + '|' + o.date + '|' + o.source; if (!ex.has(k) || ex.get(k).version < o.version) ex.set(k, o); }
    const ops = []; let nouveaux = 0, versions = 0, inchanges = 0;
    for (const o of L) { const k = o.serie + '|' + o.date + '|' + o.source, p = ex.get(k); if (p && p.valeur === o.valeur) { inchanges++; continue; } const n = { statut: 'observé', origine: 'reel', ...o, version: (p?.version || 0) + 1, importId, collecte: o.collecte || new Date().toISOString() }; n.id = obsId(n.serie, n.date, n.source, n.version + (importId ? ':' + importId : '')); ops.push(['put', 'observations', n]); ex.set(k, n); p ? versions++ : nouveaux++; }
    await this.db.tx(ops); return { nouveaux, versions, inchanges };
  }
  /** Prépare un import : aucune écriture. */
  async previsualiser(csv, format, map, espace) {
    const v = valider(csv, format, map), conflits = [], identiques = [], neufs = [];
    if (format === 'marche' || format === 'cours') {
      const ex = new Map(); for (const o of await this.db.all('observations')) if (!o.annule && o.source === 'import CSV') { const k = o.serie + '|' + o.date; if (!ex.has(k) || ex.get(k).version < o.version) ex.set(k, o); }
      for (const l of v.ok) { const obs = this.enObs(format, l.o); let n = 0; for (const o of obs) { const p = ex.get(o.serie + '|' + o.date); if (!p) { n++; neufs.push({ ...l, obs: o }); } else if (p.valeur === o.valeur) identiques.push(l); else conflits.push({ ligne: l.ligne, cle: o.serie + ' au ' + o.date, avant: p.valeur, apres: o.valeur, obs: o }); } }
    } else {
      const T = { offres: 'offres', releves: 'releves', operations: 'operations' }[format], ex = new Map((await this.db.all(T)).filter(o => o.espace === espace && !o.annule).map(o => [o.cle, o]));
      for (const l of v.ok) { const p = ex.get(l.cle); if (!p) neufs.push(l); else if (p.h === l.h) identiques.push(l); else conflits.push({ ligne: l.ligne, cle: l.cle, avant: JSON.stringify(p.o), apres: JSON.stringify(l.o), l, p }); }
    }
    return { format, espace, ...v, neufs, identiques: identiques.length + v.doublons, conflits };
  }
  enObs(format, o) { if (format === 'cours') return [{ serie: o.series_id + '/' + o.currency, date: o.date_utc, valeur: o.value, unite: o.currency, source: 'import CSV', statut: 'déclaré' }]; return Object.entries(SERIES_MARCHE).filter(([k]) => o[k] !== null).map(([k, [s, u]]) => ({ serie: s, date: o.date_utc, valeur: o[k], unite: u, source: 'import CSV', statut: 'déclaré' })); }
  /** Écrit en une transaction. Les conflits sont refusés sauf correction explicite (nouvelle version). */
  async importer(p, { corriger = false, nom = 'import' } = {}) {
    if (p.conflits.length && !corriger) throw new Error(p.conflits.length + ' conflit(s) : choisissez « Enregistrer comme nouvelle version » ou annulez.');
    const id = uid('imp'), ops = [], maintenant = new Date().toISOString();
    if (p.format === 'marche' || p.format === 'cours') {
      const max = new Map(); for (const o of await this.db.all('observations')) if (o.source === 'import CSV') max.set(o.serie + '|' + o.date, Math.max(max.get(o.serie + '|' + o.date) || 0, o.version));
      for (const x of [...p.neufs, ...(corriger ? p.conflits : [])]) { const o = x.obs, v = (max.get(o.serie + '|' + o.date) || 0) + 1; ops.push(['put', 'observations', { ...o, id: obsId(o.serie, o.date, o.source, v), version: v, importId: id, collecte: maintenant, origine: p.espace === 'demo' ? 'demo' : 'reel' }]); }
    } else {
      const T = p.format, ecrire = (l, v) => ops.push(['put', T, { id: p.espace + '|' + l.cle + '|v' + v, espace: p.espace, cle: l.cle, h: l.h, o: l.o, version: v, importId: id, collecte: maintenant }]);
      const tous = await this.db.all(T), vmax = cle => Math.max(0, ...tous.filter(o => o.espace === p.espace && o.cle === cle).map(o => o.version));
      for (const l of p.neufs) ecrire(l, vmax(l.cle) + 1);
      if (corriger) for (const c of p.conflits) { ops.push(['put', T, { ...c.p, annule: id }]); ecrire(c.l, vmax(c.l.cle) + 1); }
    }
    ops.push(['put', 'imports', { id, espace: p.espace, format: p.format, nom, date: maintenant, lignes: ops.length, rejets: p.rejets, annule: false }]); await this.db.tx(ops); return id;
  }
  async annulerImport(id) { const imp = await this.db.get('imports', id); if (!imp || imp.annule) throw new Error('Import introuvable ou déjà annulé.'); const ops = []; for (const t of ['observations', 'operations', 'offres', 'releves']) for (const o of await this.db.all(t)) { if (o.importId === id) ops.push(['del', t, o.id]); else if (o.annule === id) { const r = { ...o }; delete r.annule; ops.push(['put', t, r]); } } ops.push(['put', 'imports', { ...imp, annule: true }]); await this.db.tx(ops); }
  async lignes(t, espace) { return (await this.db.all(t)).filter(o => o.espace === espace && !o.annule); }
  async ajouterLigne(t, espace, cle, o) { if ((await this.lignes(t, espace)).some(x => x.cle === cle)) throw new Error('La clé ' + cle + ' existe déjà. Utilisez une correction.'); const v = Math.max(0, ...(await this.db.all(t)).filter(x => x.espace === espace && x.cle === cle).map(x => x.version)) + 1; await this.db.put(t, { id: espace + '|' + cle + '|v' + v, espace, cle, h: hash(o), o, version: v, importId: null, collecte: new Date().toISOString() }); }
  async retirerLigne(t, id) { const o = await this.db.get(t, id); if (o) await this.db.put(t, { ...o, annule: 'manuel ' + new Date().toISOString() }); }
  async journal(niveau, serie, message) { await this.db.put('journal', { id: new Date().toISOString() + '|' + uid('j'), date: new Date().toISOString(), niveau, serie, message }); const J = (await this.db.all('journal')).sort((a, b) => a.id < b.id ? 1 : -1); if (J.length > 300) await this.db.tx(J.slice(300).map(j => ['del', 'journal', j.id])); }
  /** Exécution archivée : entrées figées, empreinte, version de calcul. */
  async archiver(espace, type, nom, entrees, resultat, version) { const o = { id: uid('exe'), espace, type, nom, date: new Date().toISOString(), version, entrees: structuredClone(entrees), empreinte: hash(entrees), resultat }; await this.db.put('executions', o); return o; }
}
export { dernierAvant };
