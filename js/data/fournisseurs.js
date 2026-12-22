// Adaptateurs de données publiques. Seuls des paramètres de marché sortent de l'appareil.
export const ACTIFS = {
  BTC: { nom: 'Bitcoin', kraken: { EUR: 'XBTEUR', USD: 'XBTUSD' }, reponse: { EUR: 'XXBTZEUR', USD: 'XXBTZUSD' }, ws: { EUR: 'BTC/EUR', USD: 'BTC/USD' }, coingecko: 'bitcoin' },
  ETH: { nom: 'Ethereum', kraken: { EUR: 'ETHEUR', USD: 'ETHUSD' }, reponse: { EUR: 'XETHZEUR', USD: 'XETHZUSD' }, ws: { EUR: 'ETH/EUR', USD: 'ETH/USD' }, coingecko: 'ethereum' },
  SOL: { nom: 'Solana', kraken: { EUR: 'SOLEUR', USD: 'SOLUSD' }, reponse: { EUR: 'SOLEUR', USD: 'SOLUSD' }, ws: { EUR: 'SOL/EUR', USD: 'SOL/USD' }, coingecko: 'solana' }
};
export const normaliser = s => ({ XBT: 'BTC', XXBT: 'BTC', XETH: 'ETH' }[s.toUpperCase()] || s.toUpperCase());
export class ErreurSource extends Error { constructor(type, msg, attente) { super(msg); this.type = type; this.attente = attente; } }
const dort = ms => new Promise(r => setTimeout(r, ms));
/** Requête bornée : délai 8 s, deux reprises espacées, Retry-After respecté, erreurs 4xx non rejouées. */
export async function requete(url, { fetch: f = globalThis.fetch, delai = 8000, reprises = 2, pause = 800, texte = false } = {}) {
  for (let k = 0; ; k++) {
    try {
      const c = new AbortController(), t = setTimeout(() => c.abort(), delai); let r;
      try { r = await f(url, { signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' }); if (r.ok) return texte ? await r.text() : await r.json(); } finally { clearTimeout(t); }
      if (r.status === 429) throw new ErreurSource('quota', 'Quota atteint (429)', Math.max(60, +(r.headers?.get?.('retry-after') || 0)) * 1000);
      throw new ErreurSource(r.status >= 500 ? 'indisponible' : 'refus', 'Réponse HTTP ' + r.status);
    } catch (e) {
      const x = e instanceof ErreurSource ? e : new ErreurSource(e.name === 'AbortError' ? 'delai' : e instanceof SyntaxError ? 'format' : 'reseau', e.name === 'AbortError' ? 'Délai de ' + delai / 1000 + ' s dépassé' : 'Connexion impossible : ' + e.message);
      if (k >= reprises || ['quota', 'refus', 'format'].includes(x.type)) throw x; await dort(pause * 2 ** k);
    }
  }
}
const nb = x => { const v = Number(x); if (!Number.isFinite(v) || v <= 0) throw new ErreurSource('format', 'Valeur reçue invalide'); return v; };
/** Prix spot des paires demandées, par actif. Un échec partiel ne bloque pas les autres actifs. */
export async function krakenTicker(actifs, o = {}) {
  const out = {}, base = o.base || 'https://api.kraken.com'; const lire = (r, a) => { const v = {}; for (const d of ['EUR', 'USD']) { const t = r.result?.[ACTIFS[a].reponse[d]] || r.result?.[ACTIFS[a].kraken[d]]; if (t) v[d] = nb(t.c[0]); } if (!v.EUR && !v.USD) throw new ErreurSource('paire', 'Paire absente de la réponse'); return { ...v, source: 'Kraken', heureMarche: null, collecte: new Date().toISOString() }; };
  const u = L => base + '/0/public/Ticker?pair=' + L.flatMap(a => Object.values(ACTIFS[a].kraken)).join(',');
  try { const r = await requete(u(actifs), o); if (r.error?.length) throw new ErreurSource(/rate|limit/i.test(r.error[0]) ? 'quota' : 'paire', r.error.join(', '), 60000); for (const a of actifs) try { out[a] = lire(r, a); } catch (e) { out[a] = { erreur: e.message }; } }
  catch (e) { if (e.type !== 'paire') throw e; for (const a of actifs) try { const r = await requete(u([a]), o); if (r.error?.length) throw new ErreurSource('paire', r.error.join(', ')); out[a] = lire(r, a); } catch (x) { out[a] = { erreur: x.message }; } }
  return out;
}
/** Bougies Kraken : 720 au plus. La dernière, non clôturée, est écartée. minutes : 60 ou 1440. */
export async function krakenOHLC(a, dev, minutes, o = {}) { const r = await requete((o.base || 'https://api.kraken.com') + '/0/public/OHLC?pair=' + ACTIFS[a].kraken[dev] + '&interval=' + minutes, o); if (r.error?.length) throw new ErreurSource('paire', r.error.join(', ')); const k = Object.keys(r.result).find(x => x !== 'last'); if (!k) throw new ErreurSource('paire', 'Paire absente'); return r.result[k].slice(0, -1).map(b => [b[0] * 1000, nb(b[4])]); }
/** Repli navigateur : un instantané par abonnement WebSocket v2, non soumis à CORS. */
export function krakenWS(actifs, { WS = globalThis.WebSocket, delai = 8000 } = {}) { return new Promise((ok, ko) => { const out = {}, P = actifs.flatMap(a => Object.entries(ACTIFS[a].ws).map(([d, s]) => [s, a, d])); let w; const fini = () => { clearTimeout(t); try { w.close(); } catch { } Object.keys(out).length ? ok(Object.fromEntries(actifs.map(a => [a, out[a] || { erreur: 'Aucune donnée reçue' }]))) : ko(new ErreurSource('reseau', 'Flux Kraken indisponible')); }; const t = setTimeout(fini, delai); try { w = new WS('wss://ws.kraken.com/v2'); } catch (e) { clearTimeout(t); return ko(new ErreurSource('reseau', e.message)); } w.onopen = () => w.send(JSON.stringify({ method: 'subscribe', params: { channel: 'ticker', symbol: P.map(p => p[0]), snapshot: true } })); w.onerror = fini; w.onmessage = m => { let d; try { d = JSON.parse(m.data); } catch { return; } if (d.channel !== 'ticker') return; for (const x of d.data || []) { const p = P.find(p => p[0] === x.symbol); if (p && x.last > 0) out[p[1]] = { ...out[p[1]], [p[2]]: x.last, source: 'Kraken WebSocket', heureMarche: x.timestamp || null, collecte: new Date().toISOString() }; } if (actifs.every(a => out[a]?.EUR && out[a]?.USD)) fini(); }; }); }
export async function coingeckoTicker(actifs, o = {}) { const r = await requete('https://api.coingecko.com/api/v3/simple/price?ids=' + actifs.map(a => ACTIFS[a].coingecko).join(',') + '&vs_currencies=eur,usd&include_last_updated_at=true', o); return Object.fromEntries(actifs.map(a => { const x = r[ACTIFS[a].coingecko]; return [a, x?.eur > 0 ? { EUR: x.eur, USD: x.usd, source: 'CoinGecko', heureMarche: x.last_updated_at ? new Date(x.last_updated_at * 1000).toISOString() : null, collecte: new Date().toISOString() } : { erreur: 'Actif absent' }]; })); }
export async function coingeckoHisto(a, dev, jours, o = {}) { const r = await requete('https://api.coingecko.com/api/v3/coins/' + ACTIFS[a].coingecko + '/market_chart?vs_currency=' + dev.toLowerCase() + '&days=' + jours, o); if (!r.prices?.length) throw new ErreurSource('format', 'Historique vide'); return r.prices.map(([t, v]) => [t, nb(v)]); }
/** Taux de référence BCE : USD pour 1 EUR, jours ouvrés, publié vers 16 h CET. */
export async function bceChange(n = 400, o = {}) { const t = await requete('https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?lastNObservations=' + n + '&format=csvdata', { delai: 10000, reprises: 0, ...o, texte: true }), L = t.trim().split(/\r?\n/), e = L[0].split(','), i = e.indexOf('TIME_PERIOD'), j = e.indexOf('OBS_VALUE'); if (i < 0 || j < 0) throw new ErreurSource('format', 'Format BCE inattendu'); return L.slice(1).map(l => l.split(',')).filter(c => c[j] && Number.isFinite(+c[j])).map(c => [c[i], nb(c[j])]); }
/** Repli du change : cours de marché EUR/USD de Kraken, clôture UTC. Ce n'est pas un taux de référence. */
export async function krakenChange(o = {}) { const r = await requete((o.base || 'https://api.kraken.com') + '/0/public/OHLC?pair=EURUSD&interval=1440', o); if (r.error?.length) throw new ErreurSource('paire', r.error.join(', ')); const k = Object.keys(r.result).find(x => x !== 'last'); if (!k) throw new ErreurSource('paire', 'Paire absente'); return r.result[k].slice(0, -1).map(b => [new Date(b[0] * 1000).toISOString().slice(0, 10), nb(b[4])]); }
/** Actions et ETF : Alpha Vantage, clé gratuite facultative saisie par l'utilisateur. Cours bruts non ajustés. */
export async function alphaVantage(symbole, cle, o = {}) { const r = await requete('https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=' + encodeURIComponent(symbole) + '&apikey=' + encodeURIComponent(cle), o), s = r['Time Series (Daily)']; if (!s) throw new ErreurSource(r.Note || r.Information ? 'quota' : 'paire', r.Note || r.Information || r['Error Message'] || 'Symbole inconnu', 3600000); return Object.entries(s).map(([d, v]) => [d, nb(v['4. close'])]).sort((a, b) => a[0] < b[0] ? -1 : 1); }
