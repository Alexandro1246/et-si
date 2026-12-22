// Curseurs : répartition d'un capital fixe entre catégories. Fonctions pures, montants en euros au centime.
const bas = v => Math.floor(v * 100 + 1e-6) / 100;
/** Porte la catégorie c à `cible`. Puise d'abord dans le solde non investi, puis réduit les autres au prorata. Une baisse libère du solde. */
export function ajusterCategorie(montants, c, cible, capital) {
  const m = { ...montants }, autres = Object.keys(m).filter(k => k !== c), t = autres.reduce((s, k) => s + m[k], 0);
  m[c] = bas(Math.max(0, Math.min(cible, capital))); const place = capital - m[c];
  if (t > place + 0.004) for (const k of autres) m[k] = bas(m[k] * place / t);
  return m;
}
/** Change le capital en gardant les proportions, solde non investi compris. */
export function ajusterCapital(montants, ancien, nouveau) { return Object.fromEntries(Object.entries(montants).map(([k, v]) => [k, ancien > 0 ? bas(v * nouveau / ancien) : 0])); }
