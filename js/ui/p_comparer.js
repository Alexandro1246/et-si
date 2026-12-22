// Comparer : mes plans entre eux et face à trois références, à capital, période et versements égaux.
import { h, table, msg, courbes } from './dom.js'; import { S } from './etat.js'; import { references } from '../core/portfolio.js'; import { fmt } from '../core/util.js';
import { charger, perime, actualiser, reception } from './cours.js'; import { calculer, contexte } from './p_scenarios.js'; import { alignes, egaux, couleurPlan, EGALITE, bascule } from './p_simulateur.js'; import { rendre as maj } from './app.js';
const TEINTES = ['var(--s6)', 'var(--s7)', 'var(--encre2)'];
export async function rendre() {
  const T = '<h1>Comparer</h1>'; if (S.espace === 'reel') return T + '<div class="bloc"><p>La comparaison porte sur vos simulations, pas sur votre portefeuille réel.</p><button class="p" data-act="espace" data-v="etudes">Ouvrir mes simulations</button></div>';
  if (!S.pfs.length) return T + '<div class="bloc"><p>Créez une simulation pour la comparer à d’autres plans ou aux références.</p><button class="p" data-act="creerEtude">Créer une simulation</button></div>';
  await charger(); if (perime()) actualiser().then(() => { if (S.route === 'comparer') return maj(); }).catch(console.error);
  const p = S.pfs[S.sel].p, r = calculer(p), tous = await alignes(p, r), refs = references(p).map(q => [q, calculer(q)]), o = [T, bascule(), contexte(p)];
  if (!r.ok) return o.join('') + msg(r.attente && reception() ? 'Réception des cours réels…' : r.erreurs, r.attente && reception() ? '' : 'err');
  const pts = z => Array.from(z.series.patrimoine, (v, k) => [z.j0 + k, v]), nom = (q, z, i) => ({ html: i === undefined ? h(q.nom) : `<span class="pastille" style="background:${couleurPlan(i)}"></span> ${h(q.nom)}` });
  o.push(courbes([...tous.filter(([, z]) => z.ok).map(([q, z, i]) => ({ nom: q.nom, c: couleurPlan(i), role: i === S.sel ? 'fort' : undefined, p: pts(z) })), ...refs.filter(([, z]) => z.ok).map(([q, z], i) => ({ nom: q.nom, c: TEINTES[i], role: 'fin', p: pts(z) }))]));
  const rang = ([q, z, i]) => z.ok ? [nom(q, z, i), fmt.eur(z.final), fmt.signe(z.gain), fmt.signe(z.final - r.final), fmt.eur(z.mobilisable), fmt.pct(z.dd), fmt.eur(z.frais)] : [nom(q, z, i), 'suspendu : ' + z.erreurs[0], '—', '—', '—', '—', '—'];
  o.push(`<section class="bloc ouvert"><h2>Résultats de mes plans</h2>${egaux(p) ? '' : msg(EGALITE)}${table(['Plan', 'Valeur finale', 'Gain', 'Écart avec ce plan', 'Net mobilisable', 'Baisse maximale', 'Frais payés'], tous.map(rang), { cls: 'v', cap: 'Écart face à « ' + p.nom + ' ».' })}</section>
  <section class="bloc ouvert"><h2>Références</h2><p class="petit sous">Le même capital placé d’une seule façon. Ce sont des repères de calcul, pas des plans ni des conseils.</p>${table(['Référence', 'Valeur finale', 'Gain', 'Écart avec ce plan', 'Net mobilisable', 'Baisse maximale', 'Frais payés'], refs.map(rang), { cls: 'v' })}</section>`);
  return o.join('');
}
export async function modifier() { }
export const actions = {};
