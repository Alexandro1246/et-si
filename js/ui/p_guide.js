// Création guidée d'un scénario : une question par écran, aucune valeur proposée. Le réglage année par année reste accessible à la fin.
import { h, ouvrir, annoncer, $ } from './dom.js'; import { S } from './etat.js';
import { ACTIFS_SCEN, BAS, HAUT, anneesGuide } from '../core/scenarios.js'; import { clone, uid, fmt, parseFr } from '../core/util.js'; import { apercu } from './p_simulateur.js';
let g = null;
const nom = k => ACTIFS_SCEN[k][0], ans = n => n + (n > 1 ? ' ans' : ' an'), pct = v => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt.num(Math.abs(v * 100), 1) + ' %';
const essai = () => ({ ...g.s, annees: { ...anneesGuide(g.s.guide) } });
/** outils : fonctions de p_scenarios, passées ici pour éviter une dépendance circulaire. */
export function guider(s, outils) {
  const { ks, montants, nb } = outils; g = { ...outils, nb, ks, montants, neuf: !s, s: s ? clone(s) : { id: uid('s'), nom: '', annees: {}, guide: {} }, nomLibre: !!s, rep: {} };
  s ? bilan() : ks.length === 1 ? choisir(ks[0]) : placement();
}
function ecran(titre, n, corps, retour) {
  ouvrir(titre, `<div class="guide">${n ? `<p class="sous etape">Question ${n} sur 3${n > 1 ? ' · ' + h(nom(g.k)) : ''}</p>` : ''}${corps}${retour ? '<button class="lien" data-act="guideRetour">Retour</button>' : ''}</div>`, 'scenario guide'); const t = $('#dlg h2'); t.tabIndex = -1; t.focus({ preventScroll: true });
}
const restants = () => g.ks.filter(k => !g.s.guide[k]);
function placement() { g.etape = 1; g.k = null; ecran('Quel placement bouge ?', 1, `<div class="choix">${restants().map(k => `<button data-act="guidePlacement" data-k="${k}"><span>${h(nom(k))}</span><small>${g.montants[k] ? fmt.eur(g.montants[k], 0) + ' dans ce plan' : 'produit par votre mineur'}</small></button>`).join('')}</div><p class="petit sous">Un seul à la fois. Vous pourrez en ajouter d’autres ensuite.</p>`, Object.keys(g.s.guide).length > 0); }
function choisir(k) { g.k = k; const d = g.s.guide[k]; g.rep = d ? { sens: d.total < 0 ? -1 : 1, taille: Math.abs(d.total), ans: d.ans } : {}; ampleur(); }
function ampleur() {
  g.etape = 2; const { sens, taille } = g.rep;
  ecran('Il monte ou il baisse ?', 2, `<div class="deux" role="group" aria-label="Sens">${[[1, 'Il monte'], [-1, 'Il baisse']].map(([v, t]) => `<button data-act="guideSens" data-v="${v}" aria-pressed="${sens === v}">${t}</button>`).join('')}</div>
  <div id="g-combien"${sens ? '' : ' hidden'}><label class="champ" for="g-taille">De combien au total ?<span class="bte"><input id="g-taille" inputmode="decimal" autocomplete="off" value="${taille ? fmt.num(taille * 100, 1) : ''}"><span>%</span></span></label><input type="range" id="g-curseur" aria-label="De combien au total, en %" min="0" max="${sens < 0 ? 90 : 200}" step="5" value="${(taille || 0) * 100}"><p id="g-phrase" aria-live="polite"></p></div><button class="p" id="g-suite" data-act="guideSuite" disabled>Continuer</button>`, g.ks.length > 1 || Object.keys(g.s.guide).length > 0); dire();
}
function dire() {
  const { sens, taille } = g.rep, c = $('#g-curseur'), bon = sens && taille > 0 && (sens > 0 ? taille <= HAUT : taille <= -BAS), m = g.montants[g.k]; c.style.setProperty('--p', Math.min(100, (taille || 0) * 100 / c.max * 100) + '%'); c.setAttribute('aria-valuetext', fmt.num((taille || 0) * 100, 1) + ' %'); $('#g-suite').disabled = !bon;
  $('#g-phrase').textContent = !sens ? '' : taille > 0 && !bon ? (sens < 0 ? 'Une baisse va jusqu’à 95 %.' : 'Une hausse va jusqu’à 10 000 %.') : !(taille > 0) ? 'Choisissez un pourcentage.' : m ? `${fmt.eur(m, 0)} deviendraient environ ${fmt.eur(m * (1 + sens * taille), 0)}, avant frais.` : `Le cours serait ${pct(sens * taille)} par rapport à aujourd’hui.`;
}
function duree() { g.etape = 3; ecran('En combien de temps ?', 3, `<div class="choix durees">${Array.from({ length: Math.min(g.nb, 10) }, (_, i) => `<button data-act="guideDuree" data-n="${i + 1}" aria-pressed="${g.rep.ans === i + 1}"><span>${ans(i + 1)}</span></button>`).join('')}</div><p class="petit sous">${g.rep.sens > 0 ? 'La hausse' : 'La baisse'} de ${fmt.num(g.rep.taille * 100, 1)} % se fait régulièrement sur cette durée, puis le cours ne bouge plus.</p>`, true); }
const nomAuto = () => { const [[k, x], ...r] = Object.entries(g.s.guide); return (nom(k) + ' ' + pct(x.total) + (r.length ? ' et ' + r.length + (r.length > 1 ? ' autres' : ' autre') : '')).slice(0, 30); };
function bilan() {
  g.etape = 4; const G = Object.entries(g.s.guide); if (!g.nomLibre) g.s.nom = nomAuto(); g.s.annees = anneesGuide(g.s.guide); const r = g.calculer(essai());
  ecran('Votre scénario', 0, `<div class="apercu">${apercu(r, g.r0, 'face aux cours inchangés')}</div><p class="petit sous">Valeur de votre plan à la fin, si ce scénario se réalisait. Ce n’est pas une prévision.</p>
  <ul class="reponses">${G.map(([k, x]) => `<li><span><b>${h(nom(k))} ${pct(x.total)}</b><small>en ${ans(x.ans)}${x.ans > g.nb ? ', au-delà de la fin de ce plan' : ''}</small></span><button class="lien" data-act="guideModifier" data-k="${k}" aria-label="Modifier ${h(nom(k))}">Modifier</button>${G.length > 1 ? `<button class="lien" data-act="guideOter" data-k="${k}" aria-label="Retirer ${h(nom(k))}">Retirer</button>` : ''}</li>`).join('')}</ul>
  ${restants().length ? '<p class="petit sous">Les autres placements restent à leur cours d’aujourd’hui.</p><button data-act="guideAjouter">Ajouter un placement</button>' : ''}
  <label class="champ" for="g-nom">Nom du scénario<input id="g-nom" type="text" maxlength="30" value="${h(g.s.nom)}"></label>
  <button class="p" data-act="guideFin">Enregistrer ce scénario</button>
  <details id="g-fin"><summary>Régler année par année (facultatif)</summary><p class="petit sous">Pour une année en hausse puis une autre en baisse, ou pour reprendre des années passées.</p><button data-act="guideDetail">Ouvrir le réglage détaillé</button></details>`);
}
document.addEventListener('input', e => {
  const x = e.target; if (!g || !['g-curseur', 'g-taille', 'g-nom'].includes(x.id)) return; if (x.id === 'g-nom') { g.nomLibre = true; g.s.nom = x.value; return; }
  if (x.id === 'g-curseur') { g.rep.taille = +x.value / 100; $('#g-taille').value = +x.value ? x.value : ''; } else { let v; try { v = parseFr(x.value); } catch { v = null; } g.rep.taille = v > 0 ? v / 100 : 0; $('#g-curseur').value = g.rep.taille * 100; } dire();
});
export const actions = {
  guidePlacement: b => choisir(b.dataset.k), guideSens: b => { const v = +b.dataset.v; if (g.rep.sens !== v) g.rep = { sens: v, ans: g.rep.ans }; ampleur(); $(`#dlg [data-act=guideSens][data-v="${v}"]`).focus({ preventScroll: true }); }, guideSuite: () => duree(),
  guideDuree: b => { g.s.guide[g.k] = { total: +(g.rep.sens * g.rep.taille).toFixed(6), ans: +b.dataset.n }; bilan(); },
  guideRetour: () => g.etape === 3 ? ampleur() : g.etape === 2 && !g.s.guide[g.k] && g.ks.length > 1 ? placement() : bilan(),
  guideModifier: b => choisir(b.dataset.k), guideOter: b => { delete g.s.guide[b.dataset.k]; bilan(); }, guideAjouter: () => placement(),
  guideFin: async () => { const s = { ...clone(g.s), nom: g.s.nom.trim() || nomAuto() }, neuf = g.neuf; await g.garder(s); g = null; $('#dlg').close(); annoncer(neuf ? 'Scénario enregistré et appliqué.' : 'Scénario modifié.'); },
  guideDetail: () => { const s = { ...clone(g.s), nom: g.s.nom.trim() || nomAuto() }, f = g.detail; g = null; f(s); }
};
