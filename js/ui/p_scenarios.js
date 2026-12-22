// Éditeur des scénarios : l'utilisateur fixe chaque année, la simulation suit le doigt.
import { h, ouvrir, annoncer, lireChamp, $ } from './dom.js';
import { S, garderReglages } from './etat.js';
import { simuler } from '../core/portfolio.js';
import { ACTIFS_SCEN, BAS, HAUT, nettoyer, tauxPlan, anneesReelles, estGuide, estPasse, anneesPasse, reperes } from '../core/scenarios.js'; import { enDirect, neutre, projeter } from '../core/direct.js'; import { donnees } from './cours.js';
import { clone, uid, toDay, addMonths, fromDay, fmt } from '../core/util.js';
import { rendre as maj } from './app.js';
import { apercu } from './p_simulateur.js';
import { guider, actions as actGuide } from './p_guide.js';
export const mes = () => S.reglages.mesScenarios || [];
export const actif = () => mes().find(s => s.id === S.reglages.scenActif) || null;
export const direct = () => S.reglages.vueActifs !== 'futur';
/** Départ du suivi réel, commun à tous les plans : six mois en arrière tant que rien n'est choisi. */
export const depuis = () => S.reglages.depuis || fromDay(addMonths(toDay(donnees.auj), -6));
export const planReel = p => enDirect(p, { debut: depuis(), auj: donnees.auj, series: donnees.series });
export const scene = (p, s = actif()) => direct() ? planReel(p).p : projeter(p, s, donnees);
/** Calcule un plan dans la vue affichée. Un cours réel manquant suspend le résultat, jamais remplacé par une estimation. */
export function calculer(p, s = actif()) { if (!direct()) return simuler(projeter(p, s, donnees)); const d = planReel(p); return d.manque.length ? { ok: false, erreurs: d.manque, attente: true } : simuler(d.p); }
/** Rappel du plan, de la période et du scénario analysés. */
export function contexte(p) { const f = p.fin && p.fin > donnees.auj ? 'jusqu’au ' + fmt.date(p.fin) : 'sur ' + p.annees + (p.annees > 1 ? ' ans' : ' an'); return `<p class="contexte">Plan <b>« ${h(p.nom)} »</b>, ${fmt.eur(p.capital, 0)}. ${direct() ? 'Investi le ' + fmt.date(depuis()) + ', aux cours réels.' : 'Investi aujourd’hui, ' + f + ', ' + (actif() ? 'scénario « ' + h(actif().nom) + ' »' : 'cours inchangés') + '.'} <a href="#/">Changer</a></p>`; }
export const nomScen = n => direct() ? n + ' (réel)' : n + ' (' + (actif()?.nom || SANS) + ')';
const SANS = 'cours inchangés';
const garder = garderReglages, plan = () => S.pfs[S.sel].p;
let ed = null, image = 0;
const nbAns = p => { const q = neutre(p, donnees), d = toDay(q.debut); return Math.max(1, Math.ceil(((q.fin ? toDay(q.fin) : addMonths(d, Math.round(q.annees * 12))) - d - 1) / 365.25)); };
/** 0 % si un plan utilise l'actif, null sinon. */
const base = k => { for (const p of [plan(), ...S.pfs.map(o => o.p)]) { const t = tauxPlan(neutre(p, donnees), k); if (t !== null) return t; } return null; };
const valeur = (k, i) => ed.s.annees[k]?.[i] ?? null;
const pc = v => String(+(v * 100).toFixed(1)).replace('.', ',').replace('-', '−'), borne = (k, v) => Math.min(ACTIFS_SCEN[k][2], Math.max(ACTIFS_SCEN[k][1], v));
function poser(k, i, v) { const a = ed.s.annees[k] || []; for (let j = a.length; j < ed.nb; j++) a[j] = null; if (i === 'tout') for (let j = 0; j < ed.nb; j++) a[j] = v; else a[i] = v; if (a.some(x => x !== null)) ed.s.annees[k] = a; else delete ed.s.annees[k]; }
function rangee(k, i, lib, note) {
  const [, min, max, pas] = ACTIFS_SCEN[k], v = i === 'tout' ? ed.b[k] : valeur(k, i) ?? ed.b[k], x = borne(k, v), libre = i !== 'tout' && valeur(k, i) === null;
  return `<div class="an${libre ? ' libre' : ''}"><label for="a-${i}">${lib}<small>${note}</small></label><span class="bte"><input id="n-${i}" data-ann="${i}" data-t="pct" inputmode="text" autocomplete="off" aria-label="${lib}, en %" value="${i === 'tout' ? '' : pc(v)}"${i === 'tout' ? ' placeholder="…"' : ''}><span>%</span></span><input type="range" id="a-${i}" data-an="${i}" min="${min}" max="${max}" step="${pas}" value="${x}" aria-valuetext="${pc(v)} %" style="--p:${(x - min) / (max - min) * 100}%"></div>`;
}
const fin = i => new Date(addMonths(toDay(donnees.auj), 12 * (i + 1)) * 864e5).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric', timeZone: 'UTC' });
function corps() {
  const k = ed.k, reelles = []; for (let y = 2016; y <= 2025; y++) reelles.push(`<option value="${y}"${ed.dep === y ? ' selected' : ''}>${ed.nb > 1 && y < 2025 ? `Les années ${y} à ${Math.min(2025, y + ed.nb - 1)}` : `L’année ${y}`}</option>`);
  return `<label class="champ" for="scen-nom">Nom<input id="scen-nom" type="text" maxlength="30" value="${h(ed.s.nom)}"></label>
  <div class="choix2 actifs" role="group" aria-label="Placement à régler">${ed.ks.map(a => `<button data-act="scenActifChoix" data-k="${a}" aria-pressed="${a === k}">${ACTIFS_SCEN[a][0]}</button>`).join('')}</div>
  <p class="petit sous">${k === 'minage' ? 'Plus la difficulté monte, moins le mineur produit de BTC.' : 'Évolution sur l’année. Une année en gris reste à 0 % : rien n’est supposé à votre place.'}${ed.dep && ed.sans.includes(k) ? ' Pas d’historique embarqué pour ce placement : ses cours restent inchangés.' : ''}${ed.dep && k === 'action' && !ed.sans.includes(k) ? ' Repère utilisé : l’indice S&amp;P 500, pas vos titres.' : ''}</p>
  ${rangee(k, 'tout', 'Toutes les années', 'Met la même valeur partout')}${Array.from({ length: ed.nb }, (_, i) => rangee(k, i, 'Année ' + (i + 1), 'jusqu’en ' + fin(i))).join('')}
  <button class="lien" data-act="scenVider">Remettre ce placement à 0 %</button>
  <details id="d-passe"${ed.dep ? ' open' : ''}><summary>Reprendre des années passées (facultatif)</summary><label class="champ" for="scen-dep">Remplir avec<select id="scen-dep"><option value="">Mes propres valeurs</option><option value="plan">0 % partout</option>${reelles.join('')}</select></label></details>
  <p class="petit sous">Entre deux années, la courbe est lissée : une chute puis une reprise dans la même année ne se voit pas. Une trajectoire saisie dans un plan ne change pas.</p>
  <div class="rang"><button class="p" data-act="fermer">Terminé</button><button data-act="scenCopier">Dupliquer</button><button data-act="scenSupprimer">Supprimer</button></div>`;
}
const voir = () => { $('#apercu-scen').innerHTML = apercu(calculer(plan(), ed.s), ed.r0, 'face aux cours inchangés'); };
const dessiner = () => { $('#edit-scen').innerHTML = corps(); voir(); };
/** Remet curseurs et champs à jour sans les recréer, pour ne pas couper le geste en cours. */
function suivre(sauf) {
  const [, min, max] = ACTIFS_SCEN[ed.k]; for (let i = 0; i < ed.nb; i++) { const v = valeur(ed.k, i) ?? ed.b[ed.k], c = $('#a-' + i), n = $('#n-' + i), x = borne(ed.k, v); if (c !== sauf) c.value = x; c.style.setProperty('--p', (x - min) / (max - min) * 100 + '%'); c.setAttribute('aria-valuetext', pc(v) + ' %'); if (n !== sauf) { n.value = pc(v); n.removeAttribute('aria-invalid'); } c.parentElement.classList.toggle('libre', valeur(ed.k, i) === null); }
  const d = $('#scen-dep'); if (d) d.value = ''; ed.dep = null;
}
const enregistrer = () => garderScenario(ed.s);
async function garderScenario(x) { const L = mes(), i = L.findIndex(s => s.id === x.id), s = { ...clone(x), annees: nettoyer(x.annees) }; if (!estGuide(s)) delete s.guide; if (!estPasse(s, S.hist)) delete s.passe; S.reglages.mesScenarios = i < 0 ? [...L, s] : L.map((x, j) => j === i ? s : x); S.reglages.scenActif = s.id; await garder(); await maj(); }
/** Vrai si le plan n'a rien qu'un scénario puisse faire varier ; l'explication est alors affichée. */
function bloque(p, utiles) {
  const vide = !p.lignes.some(l => l.montant > 0); if (!vide && utiles.length) return false; ouvrir(vide ? 'Capital à répartir' : 'Rien à faire varier', `<p>${vide ? `Vos ${fmt.eur(p.capital, 0)} sont bien enregistrés, mais ils ne sont placés nulle part. Un scénario fait varier des placements : choisissez d’abord où va cet argent.` : 'Un scénario fait varier des cours. Ce plan n’a pour l’instant aucun placement qui en suit un : choisissez le titre de votre action, ou placez un montant ailleurs.'}</p><button class="p" data-act="versRepartition">Répartir mon capital</button>`, 'avis'); return true;
}
function editer(s) {
  const p = plan(), utiles = Object.keys(ACTIFS_SCEN).filter(k => base(k) !== null);
  if (bloque(p, utiles)) return;
  const ici = utiles.filter(k => tauxPlan(neutre(p, donnees), k) !== null); ed = { s: clone(s), nb: nbAns(p), ks: [...ici, ...utiles.filter(k => !ici.includes(k))], k: ici[0] || utiles[0], b: Object.fromEntries(utiles.map(k => [k, base(k)])), r0: calculer(p, null), dep: null, sans: [] };
  ouvrir('Mon scénario', '<div class="apercu" id="apercu-scen" aria-live="off"></div><div id="edit-scen"></div>', 'scenario'); dessiner();
}
/** Parcours guidé : seuls les placements de ce plan, et la durée entière du plan au plus. */
function guide(s) {
  const p = plan(), n = neutre(p, donnees), ks = Object.keys(ACTIFS_SCEN).filter(k => k !== 'minage' && tauxPlan(n, k) !== null); if (bloque(p, ks)) return;
  const montants = {}; for (const l of n.lignes) if (l.montant > 0 && l.cat !== 'minage') { const k = l.cat === 'crypto' ? l.actif : l.cat; montants[k] = (montants[k] || 0) + l.montant; }
  const varient = Object.keys(ACTIFS_SCEN).filter(k => tauxPlan(n, k) !== null), jours = n.fin ? toDay(n.fin) - toDay(n.debut) : n.annees * 365.25; guider(s, { ks: [...new Set([...ks, ...Object.keys(s?.guide || {}).filter(k => k !== 'tout')])], montants, nb: Math.max(1, Math.floor(jours / 365 + 0.01)), r0: calculer(p, null), calculer: x => calculer(p, x), garder: garderScenario, detail: editer,
    varient, passe: x => anneesPasse(S.hist, x), repere: k => reperes(S.hist, k), versement: () => { document.querySelector('[data-act=groupe][data-g=total]').click(); const e = document.getElementById('k-mensuel'); e.scrollIntoView({ block: 'center' }); e.focus({ preventScroll: true }); } });
}
document.addEventListener('input', e => { const i = e.target.dataset?.an; if (i === undefined || !ed) return; const v = +(+e.target.value).toFixed(4); poser(ed.k, i === 'tout' ? i : +i, v); if (i === 'tout') { const [, min, max] = ACTIFS_SCEN[ed.k]; e.target.style.setProperty('--p', (v - min) / (max - min) * 100 + '%'); $('#n-tout').value = pc(v); } suivre(e.target); cancelAnimationFrame(image); image = requestAnimationFrame(voir); });
document.addEventListener('change', async e => {
  const x = e.target; if (!ed || !x.closest?.('#edit-scen')) return; try {
    if (x.dataset.an !== undefined) return await enregistrer();
    if (x.dataset.ann !== undefined) { let v; try { v = lireChamp(x); } catch { v = NaN; } if (v !== null && !(v >= BAS && v <= HAUT)) { x.setAttribute('aria-invalid', 'true'); annoncer('Écrivez un pourcentage entre −95 et 10 000.'); return; } if (x.dataset.ann === 'tout' && v === null) return; poser(ed.k, x.dataset.ann === 'tout' ? 'tout' : +x.dataset.ann, v); suivre(); voir(); return await enregistrer(); }
    if (x.id === 'scen-nom') { ed.s.nom = x.value.trim() || ed.s.nom; x.value = ed.s.nom; return await enregistrer(); }
    if (x.id === 'scen-dep' && x.value) {
      if (x.value === 'plan') { ed.s.annees = {}; ed.dep = null; } else { const y = +x.value; if (!S.hist) throw new Error('Historique embarqué indisponible.'); const a = anneesReelles(S.hist, y, ed.nb); ed.s.annees = nettoyer(Object.fromEntries(ed.ks.filter(k => a[k]).map(k => [k, a[k]]))); ed.dep = y; ed.sans = ed.ks.filter(k => !ed.s.annees[k]); }
      dessiner(); return await enregistrer();
    }
  } catch (z) { console.error(z); annoncer(z.message); }
});
/** Ajoute le scénario d'une archive, ou retrouve celui qui est identique. */
export async function reprendre(parcours) {
  if (!parcours) S.reglages.scenActif = null; else { const annees = nettoyer(parcours), j = JSON.stringify(annees); let s = mes().find(x => JSON.stringify(nettoyer(x.annees)) === j); if (!s) { s = { id: uid('s'), nom: 'Scénario d’archive', annees }; S.reglages.mesScenarios = [...mes(), s]; } S.reglages.scenActif = s.id; } await garder();
}
export const barre = (p, r) => `<div class="scen" role="group" aria-label="Scénario de marché">${[null, ...mes()].map(s => { const on = s === actif(), z = on ? r : calculer(p, s); return `<button data-act="scenario" data-k="${s ? h(s.id) : ''}" aria-pressed="${on}"><span>${s ? h(s.nom) : 'Cours inchangés'}</span><b>${z.ok ? fmt.eur(z.final, 0) : '—'}</b></button>`; }).join('')}</div><button class="modif" data-act="scenNouveau"${actif() ? ' aria-label="Nouveau scénario">Nouveau' : '>Nouveau scénario'}</button>
  ${actif() ? ' <button class="modif" data-act="scenModifier" aria-label="Modifier ce scénario">Modifier</button> <button class="modif" data-act="scenRetirer" aria-label="Supprimer ce scénario">Supprimer</button>' : `<p class="petit sous">${'Ici, rien n’est prévu : les cours restent à leur valeur d’aujourd’hui. ' + (mes().length ? 'Choisissez un de vos scénarios pour les faire bouger.' : 'Touchez « Nouveau scénario » pour poser une question : et si une année passée se répétait, et si tout baissait…')}</p>`}`;
export const actions = {
  scenRetirer: async () => { const s = actif(); if (!s || !confirm('Supprimer le scénario « ' + s.nom + ' » ? Vos plans ne changent pas.')) return; S.reglages.mesScenarios = mes().filter(x => x.id !== s.id); S.reglages.scenActif = null; await garder(); await maj(); annoncer('Scénario supprimé.'); },
  scenario: async b => { S.reglages.scenActif = b.dataset.k || null; await garder(); await maj(); },
  ...actGuide, scenNouveau: () => guide(null), scenModifier: () => estGuide(actif()) || estPasse(actif(), S.hist) ? guide(actif()) : editer(actif()),
  scenActifChoix: b => { ed.k = b.dataset.k; $('#edit-scen').innerHTML = corps(); $(`#edit-scen [data-k="${ed.k}"]`).focus({ preventScroll: true }); },
  scenVider: async () => { delete ed.s.annees[ed.k]; suivre(); voir(); await enregistrer(); },
  scenCopier: async () => { ed.s = { ...clone(ed.s), id: uid('s'), nom: (ed.s.nom.slice(0, 22) + ' (copie)') }; await enregistrer(); dessiner(); annoncer('Scénario dupliqué. Vous réglez maintenant la copie.'); },
  scenSupprimer: async b => { if (!b.dataset.sur) { b.dataset.sur = 1; b.textContent = 'Confirmer la suppression'; return; } S.reglages.mesScenarios = mes().filter(s => s.id !== ed.s.id); S.reglages.scenActif = null; ed = null; await garder(); $('#dlg').close(); await maj(); annoncer('Scénario supprimé.'); }
};
