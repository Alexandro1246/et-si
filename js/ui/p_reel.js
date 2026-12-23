// Le portefeuille réel vu depuis « Mes actifs » : un résumé en lecture seule, et le départ d'une simulation. Le registre des opérations n'est jamais modifié ici.
import { h, annoncer } from './dom.js'; import { S, pfVide, changerEspace, garderReglages, garderPf, choisirPlan } from './etat.js'; import { evaluer, suivreCours } from './p_portefeuille.js'; import { nomActif, listePlacements, quantiteDe } from './p_apport.js'; import { TITRES } from '../data/titres.js';
import { SANS_COURS } from '../core/ledger.js'; import { LIGNE } from '../core/portfolio.js'; import { fmt, uid, today } from '../core/util.js'; import { signeDe, montant, ajouter, nomLibre } from './p_simulateur.js'; import { rendre as maj } from './app.js';
const FIAT = 'Argent disponible';
/** Nom réservé au plan tiré du portefeuille réel. */
export const NOM_REEL = 'Mon portefeuille';
/** Une ligne par placement, tous comptes réunis, de la plus grosse à la plus petite. v est null quand aucun cours n'est connu. */
export function parActif(r) { const M = new Map(), plus = (k, nom, v, q = 0) => { const x = M.get(k) || { k, nom, v: 0, q: 0 }; x.q += q; x.v = v === null || x.v === null ? null : x.v + v; M.set(k, x); }; for (const p of r.positions) plus(p.actif, nomActif(p.actif), p.valeur, +p.quantite); for (const f of r.fonds) plus('PE|' + f.actif, f.actif, f.valeur); for (const t of r.tresorerie) plus('CASH', FIAT, t.valeur); return [...M.values()].sort((a, b) => (b.v ?? -1) - (a.v ?? -1)); }
/** Résumé réel. Vide s'il n'y a aucune opération, ou pendant la démonstration. */
export async function monReel() {
  if (S.espace === 'demo') return ''; const { L, r } = await evaluer(today(), 'reel'), ici = S.espace === 'reel'; if (!L.length) return ''; suivreCours(L); const A = parActif(r), n = ici ? A.length : 5;
  return `<section class="bloc ouvert reel" id="reel"><h2>Mon portefeuille réel</h2><p class="montant">${montant(r.connu)}</p><p class="gain ${signeDe(r.gain)}">${r.gain === null ? (r.sansCout.length ? 'Gain non calculable : il manque un montant payé.' : 'Total des placements dont le cours est connu.') : fmt.signe(r.gain) + ' de gain total'}</p>
  ${ici ? listePlacements(A) : `<dl class="lignes">${A.slice(0, n).map(x => `<div><dt>${h(x.nom)}${quantiteDe(x)}</dt><dd>${x.v === null ? 'cours inconnu' : fmt.eur(x.v)}</dd></div>`).join('')}</dl>`}${A.length > n ? `<p class="petit sous">Et ${A.length - n} autre${A.length - n > 1 ? 's' : ''}.</p>` : ''}
  <div class="rang noprint">${r.connu > 0 ? `<button${ici ? ' class="p"' : ''} data-act="simulerReel">Simuler avec ce portefeuille</button>` : ''}${ici ? '<button data-act="apport">Ajouter un placement</button>' : ''}<button data-act="voirReel">Voir le détail</button></div></section>`;
}
/** Plan de simulation qui reprend la valeur actuelle de chaque placement. Ce qui n'a pas de modèle reste en argent non réparti. */
export function planDepuis(r, nom) {
  const p = pfVide(nom), v = x => +x.toFixed(2), poser = l => p.lignes.push({ ...l, id: uid('l') }), sans = { fraisPct: 0 }; p.lignes = [];
  for (const x of parActif(r)) {
    if (!(x.v >= 0.01) || x.k === 'CASH') continue; const m = v(x.v);
    if (['BTC', 'ETH', 'SOL'].includes(x.k)) poser({ ...LIGNE.crypto(x.k), ...sans, montant: m }); else if (TITRES.etf[x.k]) poser({ ...LIGNE.etf(), ...sans, nom: x.nom, suivi: x.k, fraction: true, montant: m }); else if (TITRES.action[x.k]) poser({ ...LIGNE.action(), ...sans, nom: x.nom, symbole: x.k, suivi: x.k, fraction: true, montant: m });
    else if (x.k === SANS_COURS.fonds || x.k.startsWith('PE|')) poser({ ...LIGNE.pe(), nom: x.nom, appels: [{ mois: 0, part: 1 }], montant: m }); else if (x.k === SANS_COURS.mineur) poser({ ...LIGNE.minage(), montant: m });
  }
  p.capital = v(Math.max(r.connu, p.lignes.reduce((s, l) => s + l.montant, 0))); for (const l of pfVide().lignes) if (!p.lignes.some(x => x.cat === l.cat && (l.cat !== 'crypto' || x.actif === l.actif))) p.lignes.push(l); return p;
}
/** Ce qui vient du portefeuille réel dans un plan. Sert à savoir si la répartition a été changée à la main depuis. */
const empreinte = p => JSON.stringify([p.capital, p.lignes.filter(l => l.montant > 0).map(l => [l.cat, l.actif || '', l.suivi || '', l.nom, l.montant])]);
/** Même placement d'un plan à l'autre, quel que soit son montant. */
const cle = l => [l.cat, l.actif || '', l.suivi || '', l.nom].join('|');
/**
 * Garde le plan « Mon portefeuille » égal au portefeuille réel, à sa valeur du moment. Les autres réglages (durée, frais, versements) restent.
 * Dès que ses montants sont changés à la main, ce plan devient une simulation comme les autres et perd ce nom.
 */
export async function accorder() {
  if (S.espace !== 'etudes' || !S.pfs.some(o => o.reel)) return; const { L, r } = await evaluer(today(), 'reel');
  for (const o of S.pfs.filter(o => o.reel)) {
    const p = planDepuis(r, o.p.nom);
    if (empreinte(o.p) !== o.reel || !L.length || !r.sansValorisation.length && !(p.capital > 0)) { delete o.reel; if (o.p.nom === NOM_REEL) { o.p.nom = nomLibre(); annoncer('Montants modifiés : ce plan s’appelle maintenant « ' + o.p.nom + ' ».'); } await garderPf(o); continue; }
    if (r.sansValorisation.length || empreinte(p) === o.reel) continue;
    o.p.lignes = p.lignes.map(l => { const v = o.p.lignes.find(x => cle(x) === cle(l)); return v ? { ...v, montant: l.montant } : l; }); o.p.capital = p.capital; o.reel = empreinte(o.p); await garderPf(o);
  }
}
export const actions = {
  voirReel: async () => { if (S.espace !== 'reel') await changerEspace('reel'); if (S.route !== 'portefeuille') history.pushState(null, '', '#/portefeuille'); await maj({ haut: true }); },
  simulerReel: async () => {
    const { r } = await evaluer(today(), 'reel'); if (S.espace !== 'etudes') await changerEspace('etudes');
    await accorder(); const k = S.pfs.findIndex(o => o.reel);
    if (k >= 0) await choisirPlan(k); else { if (S.pfs.length >= 8) throw new Error('Huit plans au plus. Supprimez-en avec « Gérer mes plans ».'); const p = planDepuis(r, NOM_REEL); await ajouter(p, false, empreinte(p)); }
    S.tmp.ajust = null; S.reglages.vueActifs = 'futur'; S.reglages.scenActif = null; await garderReglages(); await maj({ haut: true });
  }
};
