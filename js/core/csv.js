// Lecture CSV stricte, validation, exports protégés contre l'exécution de formules.
import { parseFr, toDay, today, hash } from './util.js';

export function lireCSV(texte) {
  texte = texte.replace(/^\ufeff/, ''); const l1 = texte.split(/\r?\n/).find(l => l.trim()) || '';
  const sans = l1.replace(/"[^"]*"/g, ''), sep = (sans.match(/;/g) || []).length >= Math.max(1, (sans.match(/,/g) || []).length) ? ';' : ',';
  const rows = []; let r = [], c = '', q = false, ligne = 1, deb = 1;
  for (let i = 0; i < texte.length; i++) { const x = texte[i];
    if (q) { if (x === '"') { if (texte[i + 1] === '"') { c += '"'; i++; } else q = false; } else { if (x === '\n') ligne++; c += x; } }
    else if (x === '"' && c === '') q = true; else if (x === sep) { r.push(c); c = ''; }
    else if (x === '\n') { r.push(c.replace(/\r$/, '')); if (r.some(v => v.trim())) rows.push({ n: deb, c: r }); r = []; c = ''; ligne++; deb = ligne; } else c += x; }
  r.push(c.replace(/\r$/, '')); if (r.some(v => v.trim())) rows.push({ n: deb, c: r });
  if (q) throw new Error('Guillemet non fermé : fichier tronqué ou mal formé.');
  return { sep, entete: (rows[0]?.c || []).map(h => h.trim()), lignes: rows.slice(1) };
}
const pos = { min: 0, strict: true }, nn = { min: 0 }, frac = { min: 0, max: 1 };
export const FORMATS = {
  marche: { nom: 'Marché et réseau', cle: ['date_utc'], cols: { date_utc: 'date', btc_usd: pos, usd_per_eur: { min: 0.3, max: 3 }, hashprice_usd_ph_day: nn, difficulty: pos, network_hashrate_eh_s: { min: 0, strict: true, max: 1e5 }, subsidy_btc_block: { min: 0, max: 50 }, fees_btc_block: nn, etf_eur: pos }, requis: ['date_utc'], fichier: 'marche.csv' },
  offres: { nom: 'Offres de mineurs', cle: ['date_utc', 'miner_id'], cols: { date_utc: 'date', miner_id: 'texte', price_eur: pos, power_th_s: pos, efficiency_w_th: { min: 0, strict: true, max: 500 }, electricity_usd_kwh: { min: 0, max: 5 }, service_usd_th_day: { min: 0, max: 5 }, discount_fraction: frac, upgrade_eur_th: nn, resale_net_eur: nn }, requis: ['date_utc', 'miner_id', 'price_eur', 'power_th_s'], fichier: 'offres_mineurs.csv' },
  releves: { nom: 'Relevés de minage', cle: ['date_utc', 'miner_id'], cols: { date_utc: 'date', miner_id: 'texte', gross_btc: nn, electricity_usd: nn, service_usd: nn, discount_usd: nn, net_btc: nn, external_cost_eur: nn, reinvested_btc: nn, added_th_s: nn }, requis: ['date_utc', 'miner_id', 'net_btc'], fichier: 'releves_minage.csv' },
  operations: { nom: 'Opérations', cle: ['event_id'], cols: { event_id: 'texte', timestamp_utc: 'instant', account: 'texte', asset: 'texte', event_type: 'type', quantity: { }, unit_price: nn, currency: 'devise', fee: nn, fee_currency: 'texte', transfer_id: 'texte', frais_inclus: nn }, requis: ['event_id', 'timestamp_utc', 'account', 'asset', 'event_type', 'quantity'], fichier: 'operations.csv' },
  cours: { nom: 'Cours d’un instrument', cle: ['date_utc', 'series_id'], cols: { date_utc: 'date', series_id: 'texte', value: pos, currency: 'devise' }, requis: ['date_utc', 'series_id', 'value', 'currency'], fichier: 'cours.csv' }
};
export const TYPES = { deposit: 'Apport', withdrawal: 'Retrait', buy: 'Achat', sell: 'Vente', dividend: 'Revenu', fee: 'Frais', transfer_out: 'Transfert sortant', transfer_in: 'Transfert entrant', split: 'Division de titres', mining_reward: 'Récompense nette de minage', maintenance: 'Maintenance en jetons', upgrade: 'Amélioration de mineur', pe_commitment: 'Engagement de fonds', pe_call: 'Appel de fonds', pe_distribution: 'Distribution de fonds', valuation: 'Valorisation datée' };
export const detecter = e => Object.keys(FORMATS).map(k => [k, Object.keys(FORMATS[k].cols).filter(c => e.includes(c)).length / Object.keys(FORMATS[k].cols).length]).sort((a, b) => b[1] - a[1])[0];
/** Associe les colonnes par nom, à la casse près. L'utilisateur peut corriger. */
export const associer = (e, f) => Object.fromEntries(Object.keys(FORMATS[f].cols).map(c => { const i = e.findIndex(h => h.toLowerCase().replace(/[ -]/g, '_') === c); return [c, i]; }));
export function valider(csv, format, map = associer(csv.entete, format)) {
  const F = FORMATS[format], ok = [], rejets = [], vus = new Map(), auj = toDay(today());
  const man = F.requis.filter(c => !(map[c] >= 0)); if (man.length) return { ok, rejets: [{ ligne: 1, motif: 'Colonnes obligatoires absentes : ' + man.join(', ') }], doublons: 0 };
  let doublons = 0;
  for (const { n, c } of csv.lignes) {
    const o = {}, err = [];
    if (c.length !== csv.entete.length) { rejets.push({ ligne: n, motif: c.length + ' colonnes au lieu de ' + csv.entete.length + (csv.sep === ',' ? ' (décimale à virgule sans séparateur point-virgule ?)' : '') }); continue; }
    for (const [k, t] of Object.entries(F.cols)) {
      const brut = map[k] >= 0 ? String(c[map[k]] ?? '').trim() : '';
      if (brut === '') { if (F.requis.includes(k)) err.push(k + ' absent'); o[k] = null; continue; } // absent ≠ zéro
      if (t === 'date' || t === 'instant') { const j = toDay(brut); if (Number.isNaN(j) || (t === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(brut))) err.push(k + ' : date AAAA-MM-JJ attendue, reçu « ' + brut + ' »'); else if (j > auj) err.push(k + ' : date future'); else if (t === 'instant') { const d = new Date(/T/.test(brut) ? (/[Zz]|[+-]\d\d:?\d\d$/.test(brut) ? brut : brut + 'Z') : brut + 'T00:00:00Z'); Number.isNaN(+d) ? err.push(k + ' : horodatage invalide') : o[k] = d.toISOString(); } else o[k] = brut; }
      else if (t === 'texte') o[k] = brut.slice(0, 200);
      else if (t === 'type') TYPES[brut] ? o[k] = brut : err.push('event_type inconnu : ' + brut);
      else if (t === 'devise') /^[A-Z]{3,5}$/.test(brut) ? o[k] = brut : err.push(k + ' : code devise invalide « ' + brut + ' »');
      else { const v = parseFr(brut); if (!Number.isFinite(v)) err.push(k + ' : nombre ambigu ou invalide « ' + brut + ' »'); else if (t.min !== undefined && (t.strict ? v <= t.min : v < t.min)) err.push(k + ' : valeur ' + brut + ' hors bornes (minimum ' + t.min + ')'); else if (t.max !== undefined && v > t.max) err.push(k + ' : valeur ' + brut + ' hors bornes (maximum ' + t.max + ', vérifiez l’unité)'); else o[k] = format === 'operations' ? brut.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.') : v; }
    }
    if (format === 'operations' && !err.length) { const e = verifierOperation(o); if (e) err.push(e); }
    if (err.length) { rejets.push({ ligne: n, motif: err.join(' ; ') }); continue; }
    const cle = F.cle.map(k => o[k]).join('|'), h = hash(o);
    if (vus.has(cle)) { if (vus.get(cle).h === h) { doublons++; continue; } rejets.push({ ligne: n, motif: 'conflit avec la ligne ' + vus.get(cle).n + ' pour la même clé ' + cle }); continue; }
    vus.set(cle, { h, n }); ok.push({ ligne: n, cle, h, o });
  }
  return { ok, rejets, doublons };
}
export function verifierOperation(o) {
  const q = Number(o.quantity), t = o.event_type;
  if (!Number.isFinite(q) || q < 0 || (q === 0 && t !== 'valuation')) return 'quantité strictement positive attendue, le sens vient du type';
  if (['buy', 'sell', 'valuation'].includes(t) && (o.unit_price === null || o.unit_price === '' || o.unit_price === undefined)) return 'unit_price absent';
  if (['buy', 'sell', 'dividend', 'valuation', 'upgrade'].includes(t) && !o.currency) return 'currency absente';
  if (t.startsWith('transfer') && !o.transfer_id) return 'transfer_id obligatoire pour un transfert interne';
  if (o.fee && Number(o.fee) > 0 && !o.fee_currency) return 'fee_currency absente';
  return null;
}
/** Neutralise =, +, -, @, tabulation et retour en tête de texte. Les nombres restent des nombres. */
export const cellule = v => {
  if (v === null || v === undefined) return ''; if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let s = String(v); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; return /[",;\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export const ecrireCSV = (cols, rows) => [cols.join(','), ...rows.map(r => cols.map(c => cellule(r[c])).join(','))].join('\r\n') + '\r\n';
