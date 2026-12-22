// Apport réel en trois réponses : quel placement, combien d'euros, quel jour. La quantité est déduite du cours, sauf si l'utilisateur la connaît.
import { h, ouvrir, annoncer, $ } from './dom.js'; import { S, depot } from './etat.js'; import { TITRES } from '../data/titres.js'; import { coursDe } from './cours.js'; import { verifierOperation } from '../core/csv.js';
import { D, fmt, uid, toDay, today, parseFr } from '../core/util.js'; import { SANS_COURS } from '../core/ledger.js'; import { rendre as maj } from './app.js';
const CRYPTO = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' }, AUTRES = { [SANS_COURS.fonds]: 'Fonds non coté', [SANS_COURS.mineur]: 'Minage GoMining' }, NOMS = { XBT: 'Bitcoin', ...CRYPTO, ...TITRES.etf, ...TITRES.action, ...AUTRES, EUR: 'Euros' };
export const nomActif = a => NOMS[a] || a;
const auCours = a => !!CRYPTO[a] || !!TITRES.etf[a] || !!TITRES.action[a], groupe = (n, L) => `<optgroup label="${n}">${Object.entries(L).map(([k, t]) => `<option value="${h(k)}">${h(t)}</option>`).join('')}</optgroup>`, virgule = s => String(s).replace('.', ',');
let ap = null, jeton = 0, attente = 0;
/** ligne : opération existante à compléter ou à corriger, sinon un nouvel apport. */
export function saisirApport(ligne, compte) {
  const o = ligne?.o, paye = o && (o.asset === 'EUR' ? +o.quantity : o.unit_price ? D.num(D.mul(D.parse(o.quantity), D.parse(o.unit_price))) : null), exacte = o && !o.estime && o.asset !== 'EUR' && !AUTRES[o.asset]; ap = { ligne, cours: null };
  ouvrir(!o ? 'Ajouter un placement' : paye ? 'Modifier cet apport' : 'Montant payé', `<form id="f-apport" class="apport">
  ${o ? `<p class="sous">${h(nomActif(o.asset))}, le ${fmt.date(o.timestamp_utc.slice(0, 10))}</p>` : `<label class="champ" for="ap-actif">Placement<select id="ap-actif"><option value="">Choisir…</option>${groupe('Cryptomonnaies', CRYPTO)}${groupe('ETF', TITRES.etf)}${groupe('Actions', TITRES.action)}${groupe('Sans cours public', AUTRES)}${groupe('Pas encore placé', { EUR: 'Euros' })}</select></label>`}
  <label class="champ" for="ap-montant">Montant payé<span class="bte"><input id="ap-montant" inputmode="decimal" autocomplete="off" value="${paye ? virgule(+paye.toFixed(2)) : ''}"><span>€</span></span></label>
  <label class="champ" for="ap-date">Date<input id="ap-date" type="date" max="${today()}" value="${o ? o.timestamp_utc.slice(0, 10) : today()}"></label>
  <p id="ap-dit" class="petit" role="status"></p>
  <details id="ap-plus"${exacte ? ' open' : ''}><summary>Préciser (facultatif)</summary><label class="champ" for="ap-qte">Quantité exacte reçue<input id="ap-qte" inputmode="decimal" autocomplete="off" value="${exacte ? virgule(o.quantity) : ''}"></label><label class="champ" for="ap-compte">Compte<input id="ap-compte" type="text" value="${h(o?.account || compte || 'Principal')}"></label></details>
  <button type="button" class="p" data-act="validerApport">Enregistrer</button></form>`, 'scenario guide'); const t = $('#dlg h2'); t.tabIndex = -1; t.focus({ preventScroll: true }); estimer();
}
const lire = () => { const n = s => { const v = parseFr($(s).value); return v === null ? null : v > 0 ? v : NaN; }; return { actif: ap.ligne?.o.asset || $('#ap-actif').value, montant: n('#ap-montant'), date: $('#ap-date').value, qte: n('#ap-qte'), compte: $('#ap-compte').value.trim() || 'Principal' }; };
const bonneDate = d => !Number.isNaN(toDay(d)) && d <= today(), decimales = a => CRYPTO[a] ? 8 : 6;
const alias = a => a === 'XBT' ? 'BTC' : a;
/** Cherche le cours du jour choisi et dit ce qui sera enregistré, avant toute validation. */
async function estimer() {
  const j = ++jeton, f = lire(), dire = t => { const e = $('#ap-dit'); if (j === jeton && e) e.textContent = t; }, a = alias(f.actif); $('#ap-qte').closest('label').hidden = f.actif === 'EUR' || !!AUTRES[f.actif]; ap.cours = null;
  if (!f.actif || !bonneDate(f.date)) return dire(''); if (f.actif === 'EUR') return dire('Compté comme de l’argent disponible.'); if (AUTRES[f.actif]) return dire('Aucun cours public : il reste compté au montant payé.');
  if (f.qte) return dire(f.montant ? 'Soit ' + fmt.eur(f.montant / f.qte) + ' l’unité, frais compris.' : ''); if (!auCours(a)) return dire('Indiquez la quantité reçue : aucun cours suivi pour ce placement.');
  dire('Recherche du cours…'); const c = await coursDe(a, f.date).catch(() => null); if (j !== jeton || !ap) return; ap.cours = c && { ...c, a, d: f.date };
  if (!c) { $('#ap-plus').open = true; return dire('Cours introuvable à cette date. Indiquez la quantité reçue, ou choisissez une autre date.'); }
  dire((f.montant ? 'Environ ' + fmt.num(f.montant / c.eur, decimales(a)) + ' ' + a + ', au' : 'Au') + ' cours de ' + fmt.eur(c.eur) + ' le ' + fmt.date(c.date) + '. Quantité estimée, modifiable ensuite.');
}
document.addEventListener('input', e => { if (!ap || !e.target.closest?.('#f-apport') || e.target.id === 'ap-compte') return; clearTimeout(attente); attente = setTimeout(() => { if ($('#f-apport')) estimer(); }, 250); });
document.addEventListener('submit', e => { if (e.target.id === 'f-apport') { e.preventDefault(); $('#f-apport [data-act=validerApport]').click(); } });
/** Un refus s'affiche dans la fenêtre : le bandeau du bas est masqué derrière elle. */
export async function validerApport() { try { await enregistrer(); } catch (e) { const d = $('#ap-dit'); if (!d) throw e; jeton++; d.textContent = e.message; } }
async function enregistrer() {
  const f = lire(), a = alias(f.actif), vieux = ap.ligne; if (!f.actif) throw new Error('Choisissez un placement.'); if (!f.montant) throw new Error('Indiquez le montant payé, par exemple 100.'); if (Number.isNaN(f.qte)) throw new Error('Quantité invalide.'); if (!bonneDate(f.date)) throw new Error('Date absente ou future.');
  const m = String(+f.montant.toFixed(2)); let q = m, pu = null, estime = false;
  if (AUTRES[f.actif]) pu = '1'; else if (f.actif !== 'EUR') {
    if (f.qte) q = f.qte.toFixed(12).replace(/\.?0+$/, ''); else { const c = ap.cours?.a === a && ap.cours.d === f.date ? ap.cours : auCours(a) ? await coursDe(a, f.date).catch(() => null) : null; if (!c) { $('#ap-plus').open = true; throw new Error('Cours introuvable. Indiquez la quantité reçue.'); } q = (f.montant / c.eur).toFixed(decimales(a)); estime = true; if (!(+q > 0)) throw new Error('Montant trop petit pour ce placement.'); }
    pu = D.str(D.div(D.parse(m), D.parse(q)));
  }
  const o = { event_id: uid('op'), timestamp_utc: f.date + (vieux?.o.timestamp_utc.slice(0, 10) === f.date ? vieux.o.timestamp_utc.slice(10) : 'T12:00:00.000Z'), account: f.compte, asset: a, event_type: 'deposit', quantity: q, unit_price: pu, currency: 'EUR', fee: vieux?.o.fee ?? null, fee_currency: vieux?.o.fee_currency ?? 'EUR', transfer_id: vieux?.o.transfer_id ?? null, ...(estime ? { estime: true } : {}) };
  const e = verifierOperation(o); if (e) throw new Error(e); await depot.ajouterLigne('operations', S.espace, o.event_id, o); if (vieux) await depot.retirerLigne('operations', vieux.id); ap = null; $('#dlg').close(); await maj(); annoncer(vieux ? 'Apport mis à jour.' : 'Placement ajouté.');
}
