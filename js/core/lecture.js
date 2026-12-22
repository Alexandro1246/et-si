// Lecture d'un résultat : expositions, origine du gain. Fonctions pures, calculées à partir d'une simulation, sans rien supposer.
/** Expositions repérées par l'actif financier de chaque ligne, jamais par son nom. Montants au terme de la simulation. */
export function expositions(r) {
  const s = f => r.lignes.filter(f).reduce((t, l) => t + l.valeur, 0), part = v => r.final > 0 ? v / r.final : 0, mine = r.lignes.filter(l => l.cat === 'minage'), btc = mine.reduce((t, l) => t + (l.minage ? l.valeur - l.minage.revente - l.minage.jetonsEur : 0), 0);
  const o = { btcDirect: s(l => l.cat === 'crypto' && l.actif === 'BTC'), autresCryptos: s(l => l.cat === 'crypto' && l.actif !== 'BTC'), minage: s(l => l.cat === 'minage'), btcProduits: btc, actions: s(l => l.cat === 'etf' || l.cat === 'action'), fonds: s(l => l.cat === 'pe'), nbActions: r.lignes.filter(l => l.cat === 'action' && l.valeur > 0).length };
  return { ...o, part: Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'nbActions').map(([k, v]) => [k, part(v)])), ensemble: o.btcDirect > 0.005 && o.minage > 0.005 };
}
export const ORIGINES = { prix: 'Variation des cours', change: 'Variation du dollar', revenus: 'Dividendes reçus', frais: 'Frais payés', revente: 'Mineur compté à son prix de revente supposé', production: 'BTC produits par le mineur, charges déduites', externe: 'Charges de minage payées à part', fonds: 'Fonds non coté : valeurs saisies ou supposées' };
/** Décompose le gain. La somme des causes égale exactement le gain du résultat. */
export function origines(r) {
  const c = Object.fromEntries(Object.keys(ORIGINES).map(k => [k, 0]));
  for (const l of r.lignes) {
    if (l.minage) { const m = l.minage, prix = l.achats - m.externeEur; c.revente += m.revente - prix; c.externe -= m.externeEur; c.production += l.valeur - m.revente; continue; }
    c.frais -= l.frais; c.revenus += l.revenus;
    if (l.effetPrix !== null) { c.change += l.effetFx; c.prix += l.gain - l.revenus + l.frais - l.effetFx; } else c.fonds += l.gain - l.revenus + l.frais;
  }
  return Object.entries(c).filter(([, v]) => Math.abs(v) > 0.005).map(([cle, v]) => ({ cle, nom: ORIGINES[cle], v })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
}
/** Phrase déterministe : la cause principale et sa part, ou la compensation entre gains et pertes. */
export function expliquer(r, f) {
  const L = origines(r); if (!L.length) return 'Aucun gain ni perte : rien n’a encore fait bouger la valeur.';
  const dit = x => (x.nom.slice(0, 3) === 'BTC' ? x.nom : x.nom[0].toLowerCase() + x.nom.slice(1)) + ' (' + f.signe(x.v) + ')', plus = L.filter(x => x.v > 0), moins = L.filter(x => x.v < 0), s = Q => Q.reduce((t, x) => t + x.v, 0);
  if (Math.abs(r.gain) < 0.005) return `Résultat nul : ${f.signe(s(plus))} et ${f.signe(s(moins))} se compensent.`;
  const [dans, contre] = r.gain < 0 ? [moins, plus] : [plus, moins], quoi = r.gain < 0 ? 'La perte' : 'Le gain';
  if (contre.length) return `${quoi} vient surtout de : ${dit(dans[0])}. En sens inverse : ${dit(contre[0])}.`;
  return `${quoi} vient ${L.length > 1 ? 'à ' + f.pct(L[0].v / r.gain) : 'entièrement'} de : ${dit(L[0])}.`;
}
