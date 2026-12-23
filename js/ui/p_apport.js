// Apport réel en trois réponses : quel placement, combien d'euros, quel jour. La quantité est déduite du cours, sauf si l'utilisateur la connaît.
import { h, ouvrir, annoncer, $ } from './dom.js'; import { S, depot } from './etat.js'; import { TITRES } from '../data/titres.js'; import { coursDe } from './cours.js'; import { verifierOperation, TYPES } from '../core/csv.js';
import { D, fmt, uid, toDay, today, parseFr } from '../core/util.js'; import { SANS_COURS } from '../core/ledger.js'; import { rendre as maj } from './app.js';
const CRYPTO = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' }, AUTRES = { [SANS_COURS.fonds]: 'Fonds non coté', [SANS_COURS.mineur]: 'Minage GoMining' }, NOMS = { XBT: 'Bitcoin', ...CRYPTO, ...TITRES.etf, ...TITRES.action, ...AUTRES, EUR: 'Euros' };
export const nomActif = a => NOMS[a] || a;
const auCours = a => !!CRYPTO[a] || !!TITRES.etf[a] || !!TITRES.action[a], groupe = (n, L) => `<optgroup label="${n}">${Object.entries(L).map(([k, t]) => `<option value="${h(k)}">${h(t)}</option>`).join('')}</optgroup>`, virgule = s => String(s).replace('.', ',');
/** Écart avec le cours du jour au-delà duquel le montant saisi est signalé, jamais refusé. */
const ECART = 0.25; let ap = null, jeton = 0, attente = 0;
/** ligne : opération existante à compléter ou à corriger, sinon un nouvel apport. */
export function saisirApport(ligne, compte) {
  const o = ligne?.o, paye = o && (o.asset === 'EUR' ? +o.quantity : o.unit_price ? D.num(D.mul(D.parse(o.quantity), D.parse(o.unit_price))) : null), paie = paye && !o.montantEstime ? virgule(+paye.toFixed(2)) : '', exacte = o && !o.estime && o.asset !== 'EUR' && !AUTRES[o.asset]; ap = { ligne, cours: null };
  ouvrir(!o ? 'Ajouter un placement' : paye ? 'Modifier cet apport' : 'Montant payé', `<form id="f-apport" class="apport">
  ${o ? `<p class="sous">${h(nomActif(o.asset))}, le ${fmt.date(o.timestamp_utc.slice(0, 10))}</p>` : `<label class="champ" for="ap-actif">Placement<select id="ap-actif"><option value="">Choisir…</option>${groupe('Cryptomonnaies', CRYPTO)}${groupe('ETF', TITRES.etf)}${groupe('Actions', TITRES.action)}${groupe('Sans cours public', AUTRES)}${groupe('Pas encore placé', { EUR: 'Euros' })}</select></label>`}
  <label class="champ" for="ap-montant">Montant payé<span class="bte"><input id="ap-montant" inputmode="decimal" autocomplete="off" value="${paie}"${exacte ? ' placeholder="laisser vide pour l’estimer"' : ''}><span>€</span></span></label>
  <label class="champ" for="ap-frais">Dont frais (facultatif)<span class="bte"><input id="ap-frais" inputmode="decimal" autocomplete="off" value="${o?.frais_inclus ? virgule(o.frais_inclus) : ''}"><span>€</span></span></label>
  <label class="champ" for="ap-date">Date<input id="ap-date" type="date" max="${today()}" value="${o ? o.timestamp_utc.slice(0, 10) : today()}"></label>
  <p id="ap-dit" class="petit" role="status"></p><button type="button" class="lien" id="ap-aide" data-act="montantDuJour" hidden></button>
  <details id="ap-plus"${exacte ? ' open' : ''}><summary>Préciser (facultatif)</summary><label class="champ" for="ap-qte">Quantité exacte reçue<input id="ap-qte" inputmode="decimal" autocomplete="off" value="${exacte ? virgule(o.quantity) : ''}"></label><label class="champ" for="ap-compte">Compte<input id="ap-compte" type="text" value="${h(o?.account || compte || 'Principal')}"></label></details>
  <button type="button" class="p" data-act="validerApport">Enregistrer</button>${o ? '<button type="button" class="lien" data-act="supprimerApport">Supprimer cet apport</button>' : ''}</form>`, 'scenario guide'); const t = $('#dlg h2'); t.tabIndex = -1; t.focus({ preventScroll: true }); estimer();
}
/** Euros en attente et placements sans cours : le montant versé est compté tel quel, sans part de frais. */
const avecFrais = () => { const a = ap.ligne?.o.asset || $('#ap-actif').value; return a !== 'EUR' && !AUTRES[a]; };
const refusFrais = f => Number.isNaN(f.frais) || f.frais < 0 ? 'Frais invalides.' : f.montant && f.frais >= f.montant ? 'Les frais doivent être inférieurs au montant payé.' : '';
const lire = () => { const n = s => { const v = parseFr($(s).value); return v === null ? null : v > 0 ? v : NaN; }; return { actif: ap.ligne?.o.asset || $('#ap-actif').value, montant: n('#ap-montant'), date: $('#ap-date').value, qte: n('#ap-qte'), frais: avecFrais() ? parseFr($('#ap-frais').value) || (Number.isNaN(parseFr($('#ap-frais').value)) ? NaN : 0) : 0, compte: $('#ap-compte').value.trim() || 'Principal' }; };
const bonneDate = d => !Number.isNaN(toDay(d)) && d <= today(), decimales = a => CRYPTO[a] ? 8 : 6;
const alias = a => a === 'XBT' ? 'BTC' : a;
/** Cherche le cours du jour choisi et dit ce qui sera enregistré, avant toute validation. */
async function estimer() {
  const j = ++jeton, f = lire(), dire = t => { const e = $('#ap-dit'); if (j === jeton && e) e.textContent = t; }, a = alias(f.actif); $('#ap-qte').closest('label').hidden = f.actif === 'EUR' || !!AUTRES[f.actif]; ap.cours = null; $('#ap-aide').hidden = true; $('#ap-frais').closest('label').hidden = !avecFrais();
  if (!f.actif || !bonneDate(f.date)) return dire(''); if (f.actif === 'EUR') return dire('Compté comme de l’argent disponible.'); if (AUTRES[f.actif]) return dire('Aucun cours public : il reste compté au montant payé.');
  if (!auCours(a)) return dire(f.qte ? '' : 'Indiquez la quantité reçue : aucun cours suivi pour ce placement.');
  if (refusFrais(f)) return dire(refusFrais(f)); const net = f.montant ? f.montant - f.frais : f.montant, part = f.montant && f.frais ? fmt.eur(net) + ' investis et ' + fmt.eur(f.frais) + ' de frais. ' : '';
  dire('Recherche du cours…'); const c = await coursDe(a, f.date).catch(() => null); if (j !== jeton || !ap) return; ap.cours = c && { ...c, a, d: f.date };
  if (f.qte) {
    if (!c) return dire(f.montant ? part : 'Cours introuvable à cette date. Indiquez le montant payé.'); const v = f.qte * c.eur, jour = 'Le ' + fmt.date(c.date) + ', cette quantité valait environ ' + fmt.eur(v) + '.'; if (!f.montant) return dire(jour + ' Ce montant sera utilisé' + (f.frais ? ', plus ' + fmt.eur(f.frais) + ' de frais' : '') + ', et marqué comme estimé.');
    dire(part + jour); const loin = Math.abs(net / v - 1) > ECART; if (loin && j === jeton) { $('#ap-dit').textContent = jour + ' Vous avez indiqué ' + fmt.eur(f.montant) + (f.frais ? ', dont ' + fmt.eur(f.frais) + ' de frais' : '') + ' : vérifiez, sinon le gain sera faux.'; const b = $('#ap-aide'); b.textContent = 'Utiliser ' + fmt.eur(v + f.frais); b.hidden = false; } return;
  }
  if (!c) { $('#ap-plus').open = true; return dire('Cours introuvable à cette date. Indiquez la quantité reçue, ou choisissez une autre date.'); }
  dire(part + (f.montant ? 'Environ ' + fmt.num(net / c.eur, decimales(a)) + ' ' + a + ', au' : 'Au') + ' cours de ' + fmt.eur(c.eur) + ' le ' + fmt.date(c.date) + '. Quantité estimée, modifiable ensuite.');
}
document.addEventListener('input', e => { if (!ap || !e.target.closest?.('#f-apport') || e.target.id === 'ap-compte') return; clearTimeout(attente); attente = setTimeout(() => { if ($('#f-apport')) estimer(); }, 250); });
document.addEventListener('submit', e => { if (e.target.id === 'f-apport') { e.preventDefault(); $('#f-apport [data-act=validerApport]').click(); } });
/** Un refus s'affiche dans la fenêtre : le bandeau du bas est masqué derrière elle. */
export async function validerApport() { try { await enregistrer(); } catch (e) { const d = $('#ap-dit'); if (!d) throw e; jeton++; d.textContent = e.message; } }
async function enregistrer() {
  const f = lire(), a = alias(f.actif), vieux = ap.ligne; if (!f.actif) throw new Error('Choisissez un placement.'); if (Number.isNaN(f.montant) || !f.montant && !f.qte) throw new Error('Indiquez le montant payé, par exemple 100.'); if (Number.isNaN(f.qte)) throw new Error('Quantité invalide.'); if (!bonneDate(f.date)) throw new Error('Date absente ou future.'); if (refusFrais(f)) throw new Error(refusFrais(f));
  const trouver = async () => ap.cours?.a === a && ap.cours.d === f.date ? ap.cours : auCours(a) ? await coursDe(a, f.date).catch(() => null) : null; let montantEstime = false;
  if (!f.montant) { const c = f.actif !== 'EUR' && !AUTRES[f.actif] ? await trouver() : null; if (!c) throw new Error('Cours introuvable à cette date. Indiquez le montant payé.'); f.montant = f.qte * c.eur + f.frais; montantEstime = true; if (!(f.montant >= 0.005)) throw new Error('Quantité trop petite.'); }
  const m = String(+f.montant.toFixed(2)); let q = m, pu = null, estime = false;
  if (AUTRES[f.actif]) pu = '1'; else if (f.actif !== 'EUR') {
    if (f.qte) q = f.qte.toFixed(12).replace(/\.?0+$/, ''); else { const c = await trouver(); if (!c) { $('#ap-plus').open = true; throw new Error('Cours introuvable. Indiquez la quantité reçue.'); } q = ((f.montant - f.frais) / c.eur).toFixed(decimales(a)); estime = true; if (!(+q > 0)) throw new Error('Montant trop petit pour ce placement.'); }
    pu = D.str(D.div(D.parse(m), D.parse(q)));
  }
  const o = { event_id: uid('op'), timestamp_utc: f.date + (vieux?.o.timestamp_utc.slice(0, 10) === f.date ? vieux.o.timestamp_utc.slice(10) : 'T12:00:00.000Z'), account: f.compte, asset: a, event_type: 'deposit', quantity: q, unit_price: pu, currency: 'EUR', fee: vieux?.o.fee ?? null, fee_currency: vieux?.o.fee_currency ?? 'EUR', transfer_id: vieux?.o.transfer_id ?? null, ...(f.frais ? { frais_inclus: String(f.frais) } : {}), ...(estime ? { estime: true } : {}), ...(montantEstime ? { montantEstime: true } : {}) };
  const e = verifierOperation(o); if (e) throw new Error(e); await depot.ajouterLigne('operations', S.espace, o.event_id, o); if (vieux) await depot.retirerLigne('operations', vieux.id); ap = null; $('#dlg').close(); await maj(); annoncer(vieux ? 'Apport mis à jour.' : 'Placement ajouté.');
}
const MONNAIES = ['EUR', 'USD', 'GBP', 'CHF'], nomDe = k => k === 'CASH' ? 'Argent disponible' : nomActif(k.replace(/^PE\|/, ''));
const operationsDe = async k => (await depot.lignes('operations', S.espace)).filter(l => k === 'CASH' ? MONNAIES.includes(l.o.asset) : alias(l.o.asset) === k.replace(/^PE\|/, ''));
/** Quantité détenue, tous comptes réunis. Rien pour l'argent disponible et les placements comptés au montant versé. */
export const quantiteDe = x => x.q > 0 && auCours(x.k) ? `<small>${h(virgule(x.q.toFixed(decimales(x.k)).replace(/\.?0+$/, '')))} ${h(x.k)}</small>` : '';
/** Liste des placements, un appui ouvre la fiche. A vient de parActif. */
export const listePlacements = A => `<div class="lignes placements">${A.map(x => `<button data-act="placement" data-k="${h(x.k)}"><span>${h(x.nom)}${quantiteDe(x)}</span><b>${x.v === null ? 'cours inconnu' : fmt.eur(x.v)}</b></button>`).join('')}</div>`;
export const actions = {
  validerApport, montantDuJour: () => { const c = ap?.cours, f = lire(); if (!c || !f.qte) return; $('#ap-montant').value = ''; estimer(); },
  supprimerApport: async () => { const l = ap?.ligne; if (!l || !confirm('Supprimer cet apport ? Votre patrimoine et votre gain seront recalculés.')) return; await depot.retirerLigne('operations', l.id); ap = null; $('#dlg').close(); await maj(); annoncer('Apport supprimé.'); },
  /** Fiche d'un placement : ses opérations, et sa suppression complète. */
  placement: async b => {
    const k = b.dataset.k, L = (await operationsDe(k)).sort((x, y) => x.o.timestamp_utc < y.o.timestamp_utc ? 1 : -1), nom = nomDe(k); if (!L.length) return ouvrir(nom, '<p>Cet argent vient de vos ventes ou de vos revenus. Il suit les opérations du registre, plus bas.</p>', 'scenario guide');
    ouvrir(nom, `<ul class="operations">${L.map(l => { const o = l.o, m = o.asset === 'EUR' ? +o.quantity : o.unit_price ? o.quantity * o.unit_price : null; return `<li><span><b>${TYPES[o.event_type]}${m === null ? '' : ' de ' + fmt.cur(m, o.asset === 'EUR' ? 'EUR' : o.currency) + (o.montantEstime ? ' (estimé)' : '')}</b><small>${o.frais_inclus && m ? fmt.eur(m - o.frais_inclus) + ' investis, ' + fmt.eur(+o.frais_inclus) + ' de frais<br>' : ''}${fmt.date(o.timestamp_utc.slice(0, 10))}${o.asset === 'EUR' || AUTRES[o.asset] ? '' : ', ' + h(virgule(o.quantity)) + ' ' + h(alias(o.asset)) + (o.estime ? ' (quantité estimée)' : '')}${m === null ? ', montant payé inconnu' : ''}</small></span>${modifiable(o) ? `<button class="lien" data-act="apport" data-id="${h(o.event_id)}">Modifier</button>` : ''}</li>`; }).join('')}</ul>${k === 'CASH' ? '' : `<button data-act="supprimerPlacement" data-k="${h(k)}">Supprimer le placement</button>`}`, 'scenario guide');
  },
  supprimerPlacement: async b => { const L = await operationsDe(b.dataset.k), n = L.length; if (!n || !confirm('Supprimer « ' + nomDe(b.dataset.k) + ' » de votre portefeuille ? ' + (n > 1 ? 'Ses ' + n + ' opérations seront retirées.' : 'Son opération sera retirée.'))) return; for (const l of L) await depot.retirerLigne('operations', l.id); $('#dlg').close(); await maj(); annoncer('Placement supprimé.'); }
};
/** Seuls les apports saisis en euros passent par le formulaire court. */
export const modifiable = o => o.event_type === 'deposit' && (!o.unit_price || o.currency === 'EUR') && !['USD', 'GBP', 'CHF'].includes(o.asset);
