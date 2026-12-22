// Création guidée d'un scénario : une question par écran, aucune valeur proposée. Le réglage année par année reste accessible à la fin.
import { h, ouvrir, annoncer, $ } from './dom.js'; import { S } from './etat.js';
import { ACTIFS_SCEN, BAS, HAUT, anneesGuide } from '../core/scenarios.js'; import { clone, uid, fmt, parseFr } from '../core/util.js'; import { apercu } from './p_simulateur.js';
let g = null;
const nom = k => k === 'tout' ? 'Tous vos placements' : ACTIFS_SCEN[k][0], ans = n => n + (n > 1 ? ' ans' : ' an'), pct = (v, d = 1) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt.num(Math.abs(v * 100), d) + ' %';
const annees = s => s.passe ? g.passe(s.passe) : anneesGuide(s.guide), essai = () => ({ ...g.s, annees: annees(g.s) });
/** outils : fonctions de p_scenarios, passées ici pour éviter une dépendance circulaire. */
export function guider(s, outils) { g = { ...outils, neuf: !s, s: s ? { guide: {}, ...clone(s) } : { id: uid('s'), nom: '', annees: {}, guide: {} }, nomLibre: !!s, rep: {}, pile: [] }; s ? bilan() : aller(question); }
/** Avance d'un écran ; Retour rejoue l'écran précédent. */
const aller = f => { g.pile.push(f); f(); };
function ecran(titre, sur, corps) {
  ouvrir(titre, `<div class="guide">${sur ? `<p class="sous etape">${h(sur)}</p>` : ''}${corps}${g.pile.length > 1 ? '<button class="lien" data-act="guideRetour">Retour</button>' : ''}</div>`, 'scenario guide'); const t = $('#dlg h2'); t.tabIndex = -1; t.focus({ preventScroll: true });
}
const restants = () => g.ks.filter(k => !g.s.guide[k]), SP = 'Pour les ETF et les actions, le repère est l’indice S&P 500, pas vos titres.', indice = L => L.some(k => k === 'etf' || k === 'action');
function question() {
  const L = [['passe', 'Et si une année passée se répétait ?', 'Vous choisissez l’année, avec ses vrais cours'], ['tout', 'Et si tout baissait en même temps ?', 'Vous choisissez la perte'], ['un', g.ks.length > 1 ? 'Et si un seul placement bougeait ?' : 'Et si ' + nom(g.ks[0]) + ' montait ou baissait ?', g.ks.length > 1 ? 'En hausse ou en baisse, les autres restent stables' : 'Vous choisissez de combien'], ['mois', 'Et si je versais chaque mois ?', 'Règle votre plan, sans faire bouger les cours']].filter(([k]) => k === 'passe' ? passees().length : k !== 'tout' || g.ks.length > 1);
  ecran('Quelle question ?', '', `<div class="choix questions">${L.map(([k, t, d]) => `<button data-act="guideQuestion" data-v="${k}"><span>${h(t.replace(' ?', '\u00a0?'))}</span><small>${h(d)}</small></button>`).join('')}</div>`);
}
/** Années civiles complètes pour lesquelles au moins un placement du plan a un historique, de la plus récente à la plus ancienne. */
const passees = () => { const L = []; for (let y = new Date().getFullYear(); y >= 2016; y--) { const a = g.passe({ debut: y, nb: 1 }); if (g.varient.some(k => a[k])) L.push([y, a]); } return L; };
const dit = (a, i = 0) => g.varient.filter(k => typeof a[k]?.[i] === 'number').map(k => nom(k) + ' ' + pct(a[k][i], 0)).join(', ');
const sansHist = a => { const L = g.varient.filter(k => !a[k]); return (indice(g.varient) ? ' ' + SP : '') + (L.length ? ' Sans historique, restent inchangés : ' + L.map(nom).join(', ') + '.' : ''); };
function annee() { const L = passees(); ecran('Quelle année rejouer ?', '', `<p class="petit sous">Ce que vos placements ont fait, du 1er janvier au 31 décembre, en euros.${h(sansHist(L[0][1]))}</p><div class="choix questions">${L.map(([y, a]) => `<button data-act="guideAnnee" data-y="${y}" aria-pressed="${g.s.passe?.debut === y}"><span>${y}</span><small>${h(dit(a))}</small></button>`).join('')}</div>`); }
const suites = y => { const D = passees().map(x => x[0]); let n = 1; while (n < g.nb && D.includes(y + n)) n++; return n; };
const periode = (y, n) => n > 1 ? y + ' à ' + (y + n - 1) : String(y);
function suite() { const y = g.rep.debut; ecran('Jusqu’à quelle année ?', 'À partir de ' + y, `<div class="choix">${Array.from({ length: suites(y) }, (_, i) => `<button data-act="guideSuites" data-n="${i + 1}"><span>${i ? periode(y, i + 1) : y + ' seulement'}</span><small>${ans(i + 1)}</small></button>`).join('')}</div><p class="petit sous">Ces années se rejouent à partir d’aujourd’hui, puis les cours ne bougent plus.</p>`); }
function rejouer(nb) { g.s.passe = { debut: g.rep.debut, nb }; g.s.guide = {}; bilan(); }
function placement() { g.k = null; ecran('Quel placement bouge ?', '', `<div class="choix">${restants().map(k => `<button data-act="guidePlacement" data-k="${k}"><span>${h(nom(k))}</span><small>${g.montants[k] ? fmt.eur(g.montants[k], 0) + ' dans ce plan' : 'produit par votre mineur'}</small></button>`).join('')}</div><p class="petit sous">Un seul à la fois. Vous pourrez en ajouter d’autres ensuite.</p>`); }
function choisir(k) { g.k = k; const d = g.s.guide[k]; g.rep = d ? { sens: d.total < 0 ? -1 : 1, taille: Math.abs(d.total), ans: d.ans } : { sens: k === 'tout' ? -1 : undefined }; aller(ampleur); }
/** Faits observés, pour situer un pourcentage : aucun n'est repris dans le calcul. */
function situer() {
  const L = (g.k === 'tout' ? g.ks : [g.k]).map(k => [k, g.repere(k)]).filter(x => x[1]); if (!L.length) return ''; const vu = new Set();
  return `<div class="situer"><p class="petit"><b>Pour vous situer</b><br>Sur une année réelle, depuis 2016 :</p><ul>${L.map(([k, r]) => { const n = indice([k]) ? 'Indice S&P 500' : nom(k); if (vu.has(n)) return ''; vu.add(n); return `<li><span>${h(n)}</span><small>au pire ${pct(r.pire[1], 0)} (${r.pire[0]})<br>au mieux ${pct(r.mieux[1], 0)} (${r.mieux[0]})</small></li>`; }).join('')}</ul></div>`;
}
function ampleur() {
  const { sens, taille } = g.rep, tout = g.k === 'tout';
  ecran(tout ? 'Tout baisse' : 'Il monte ou il baisse ?', nom(g.k), `${tout ? '' : `<div class="deux" role="group" aria-label="Sens">${[[1, 'Il monte'], [-1, 'Il baisse']].map(([v, t]) => `<button data-act="guideSens" data-v="${v}" aria-pressed="${sens === v}">${t}</button>`).join('')}</div>`}
  <div id="g-combien"${sens ? '' : ' hidden'}><label class="champ" for="g-taille">De combien au total ?<span class="bte"><input id="g-taille" inputmode="decimal" autocomplete="off" value="${taille ? fmt.num(taille * 100, 1) : ''}"><span>%</span></span></label><input type="range" id="g-curseur" aria-label="De combien au total, en %" min="0" max="${sens < 0 ? 90 : 200}" step="5" value="${(taille || 0) * 100}"><p id="g-phrase" aria-live="polite"></p>${situer()}</div><button class="p" id="g-suite" data-act="guideSuite" disabled>Continuer</button>`); dire();
}
function dire() {
  const { sens, taille } = g.rep, c = $('#g-curseur'), bon = sens && taille > 0 && (sens > 0 ? taille <= HAUT : taille <= -BAS), m = g.k === 'tout' ? g.ks.reduce((t, k) => t + (g.montants[k] || 0), 0) : g.montants[g.k]; c.style.setProperty('--p', Math.min(100, (taille || 0) * 100 / c.max * 100) + '%'); c.setAttribute('aria-valuetext', fmt.num((taille || 0) * 100, 1) + ' %'); $('#g-suite').disabled = !bon;
  $('#g-phrase').textContent = !sens ? '' : taille > 0 && !bon ? (sens < 0 ? 'Une baisse va jusqu’à 95 %.' : 'Une hausse va jusqu’à 10 000 %.') : !(taille > 0) ? 'Choisissez un pourcentage.' : m ? `${g.k === 'tout' ? 'Vos ' : ''}${fmt.eur(m, 0)} ${g.k === 'tout' ? 'placés ' : ''}deviendraient environ ${fmt.eur(m * (1 + sens * taille), 0)}, avant frais.` : `Le cours serait ${pct(sens * taille)} par rapport à aujourd’hui.`;
}
function duree() { ecran('En combien de temps ?', nom(g.k) + ' ' + pct(g.rep.sens * g.rep.taille), `<div class="choix durees">${Array.from({ length: Math.min(g.nb, 10) }, (_, i) => `<button data-act="guideDuree" data-n="${i + 1}" aria-pressed="${g.rep.ans === i + 1}"><span>${ans(i + 1)}</span></button>`).join('')}</div><p class="petit sous">${g.rep.sens > 0 ? 'La hausse' : 'La baisse'} de ${fmt.num(g.rep.taille * 100, 1)} % se fait régulièrement sur cette durée, puis le cours ne bouge plus.</p>`); }
const nomAuto = () => { if (g.s.passe) return (g.s.passe.nb > 1 ? '' : 'Comme ') + periode(g.s.passe.debut, g.s.passe.nb); if (g.s.guide.tout) return 'Tout ' + pct(g.s.guide.tout.total); const [[k, x], ...r] = Object.entries(g.s.guide); return (nom(k) + ' ' + pct(x.total) + (r.length ? ' et ' + r.length + (r.length > 1 ? ' autres' : ' autre') : '')).slice(0, 30); };
function bilan() {
  g.pile = [bilan]; const G = Object.entries(g.s.guide); if (!g.nomLibre) g.s.nom = nomAuto(); g.s.annees = annees(g.s); const q = g.s.passe; const r = g.calculer(essai());
  ecran('Votre scénario', '', `<div class="apercu">${apercu(r, g.r0, 'face aux cours inchangés')}</div><p class="petit sous">Valeur de votre plan à la fin, si ce scénario se réalisait. Ce n’est pas une prévision.</p>
  <ul class="reponses">${q ? Array.from({ length: q.nb }, (_, i) => `<li><span><b>Comme en ${q.debut + i}</b><small>${h(dit(g.s.annees, i))}</small></span>${i ? '' : '<button class="lien" data-act="guideRejouer">Modifier</button>'}</li>`).join('') : ''}${G.map(([k, x]) => `<li><span><b>${h(nom(k))} ${pct(x.total)}</b><small>en ${ans(x.ans)}${x.ans > g.nb ? ', au-delà de la fin de ce plan' : ''}</small></span><button class="lien" data-act="guideModifier" data-k="${k}" aria-label="Modifier ${h(nom(k))}">Modifier</button>${G.length > 1 ? `<button class="lien" data-act="guideOter" data-k="${k}" aria-label="Retirer ${h(nom(k))}">Retirer</button>` : ''}</li>`).join('')}</ul>
  ${q ? `<p class="petit sous">Chaque année est rejouée à partir d’aujourd’hui. Entre deux années, la courbe est lissée.${h(sansHist(g.s.annees))}</p>` : !g.s.guide.tout && restants().length ? '<p class="petit sous">Les autres placements restent à leur cours d’aujourd’hui.</p><button data-act="guideAjouter">Ajouter un placement</button>' : ''}
  <label class="champ" for="g-nom">Nom du scénario<input id="g-nom" type="text" maxlength="30" value="${h(g.s.nom)}"></label>
  <button class="p" data-act="guideFin">Enregistrer ce scénario</button>
  <details id="g-fin"><summary>Régler année par année (facultatif)</summary><p class="petit sous">Pour une année en hausse puis une autre en baisse, ou pour reprendre des années passées.</p><button data-act="guideDetail">Ouvrir le réglage détaillé</button></details>`);
}
document.addEventListener('input', e => {
  const x = e.target; if (!g || !['g-curseur', 'g-taille', 'g-nom'].includes(x.id)) return; if (x.id === 'g-nom') { g.nomLibre = true; g.s.nom = x.value; return; }
  if (x.id === 'g-curseur') { g.rep.taille = +x.value / 100; $('#g-taille').value = +x.value ? x.value : ''; } else { let v; try { v = parseFr(x.value); } catch { v = null; } g.rep.taille = v > 0 ? v / 100 : 0; $('#g-curseur').value = g.rep.taille * 100; } dire();
});
export const actions = {
  guideQuestion: b => { const v = b.dataset.v; if (v === 'mois') { const f = g.versement; g = null; $('#dlg').close(); f(); } else if (v === 'passe') aller(annee); else if (v === 'tout') choisir('tout'); else g.ks.length === 1 ? choisir(g.ks[0]) : aller(placement); },
  guideAnnee: b => { g.rep = { debut: +b.dataset.y }; suites(g.rep.debut) > 1 ? aller(suite) : rejouer(1); }, guideSuites: b => rejouer(+b.dataset.n), guideRejouer: () => aller(annee),
  guidePlacement: b => choisir(b.dataset.k), guideSens: b => { const v = +b.dataset.v; if (g.rep.sens !== v) g.rep = { sens: v, ans: g.rep.ans }; ampleur(); $(`#dlg [data-act=guideSens][data-v="${v}"]`).focus({ preventScroll: true }); }, guideSuite: () => aller(duree),
  guideDuree: b => { g.s.guide[g.k] = { total: +(g.rep.sens * g.rep.taille).toFixed(6), ans: +b.dataset.n }; bilan(); },
  guideRetour: () => { g.pile.pop(); g.pile.at(-1)(); },
  guideModifier: b => choisir(b.dataset.k), guideOter: b => { delete g.s.guide[b.dataset.k]; bilan(); }, guideAjouter: () => aller(placement),
  guideFin: async () => { const s = { ...clone(g.s), nom: g.s.nom.trim() || nomAuto() }, neuf = g.neuf; await g.garder(s); g = null; $('#dlg').close(); annoncer(neuf ? 'Scénario enregistré et appliqué.' : 'Scénario modifié.'); },
  guideDetail: () => { const s = { ...clone(g.s), nom: g.s.nom.trim() || nomAuto() }, f = g.detail; g = null; f(s); }
};
