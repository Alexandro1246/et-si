// Dates (UTC, numéro de jour), décimaux exacts (BigInt) et formats français.
export const VERSION_CALCUL = '1.1.0';
const JOUR = 86400000;
export const toDay = s => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
  if (!m) return NaN;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? t / JOUR : NaN;
};
export const fromDay = n => new Date(n * JOUR).toISOString().slice(0, 10);
/** Ajoute des mois en bornant au dernier jour du mois cible (31 janv. + 1 mois = 28/29 févr.). */
export const addMonths = (n, k) => {
  const d = new Date(n * JOUR), j = d.getUTCDate();
  const c = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k + 1, 0));
  return Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), Math.min(j, c.getUTCDate())) / JOUR;
};
export const today = () => new Date().toISOString().slice(0, 10);
export const isWeekend = n => { const w = new Date(n * JOUR).getUTCDay(); return w === 0 || w === 6; };
/** Taux annuel effectif -> facteur sur j jours, composé ACT/365. */
export const growth = (r, j) => typeof r === 'object' && r ? parAnnee(r, j) : r <= -1 ? (j > 0 ? 0 : 1) : Math.pow(1 + r, j / 365);
/** Taux qui change chaque année : a[k] pour l'année k (null : taux du plan r), puis r au-delà. Utilisable partout où growth attend un taux. */
export function tauxAnnuels(a, r) { const t = a.map(v => v ?? r), c = [1]; for (const v of t) c.push(c.at(-1) * growth(v, 365)); return { t, c, r }; }
function parAnnee({ t, c, r }, j) { const k = Math.min(Math.floor(j / 365), t.length); return c[k] * growth(k < t.length ? t[k] : r, j - 365 * k); }
/** Croissance entre deux jours de la simulation. */
export const growthEntre = (r, d, i) => typeof r === 'object' && r ? growth(r, i) / growth(r, d) : growth(r, i - d);

// ---------- Décimaux exacts, 12 décimales ----------
const SC = 12, ONE = 10n ** 12n;
export const D = {
  ONE,
  parse(s) {
    if (typeof s === 'bigint') return s;
    s = String(s).trim();
    if (/e/i.test(s)) s = Number(s).toFixed(SC);
    const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(s);
    if (!m || (!m[2] && !m[3])) throw new Error('Nombre invalide : ' + s);
    const f = (m[3] || '').slice(0, SC).padEnd(SC, '0');
    const v = BigInt(m[2] || '0') * ONE + BigInt(f || '0');
    return m[1] === '-' ? -v : v;
  },
  mul: (a, b) => rdiv(a * b, ONE),
  div: (a, b) => { if (b === 0n) throw new Error('Division par zéro'); return rdiv(a * ONE, b); },
  num: a => Number(a) / 1e12,
  str(a) {
    const n = a < 0n, x = n ? -a : a;
    const f = (x % ONE).toString().padStart(SC, '0').replace(/0+$/, '');
    return (n ? '-' : '') + (x / ONE) + (f ? '.' + f : '');
  }
};
function rdiv(a, b) { // arrondi au plus proche, demi à l'écart de zéro
  const s = (a < 0n) !== (b < 0n); if (a < 0n) a = -a; if (b < 0n) b = -b;
  const q = (a * 2n + b) / (b * 2n); return s ? -q : q;
}

// ---------- Formats ----------
const nf = {};
const F = (min, max) => nf[min + '/' + max] ||= new Intl.NumberFormat('fr-FR', { minimumFractionDigits: min, maximumFractionDigits: max });
const ok = x => x !== null && x !== undefined && Number.isFinite(x);
const z = (x, d = 9) => Math.abs(x) < 0.5 * 10 ** -d ? 0 : x; // jamais de « −0,00 »
export const NC = 'non calculable';
export const fmt = {
  eur: (x, d = 2) => ok(x) ? F(d, d).format(z(x, d)) + '\u00a0€' : NC,
  cur: (x, c, d = 2) => ok(x) ? F(d, d).format(z(x)) + '\u00a0' + (c === 'EUR' ? '€' : c === 'USD' ? '$' : c) : NC,
  signe: (x, d = 2) => ok(x) ? (z(x, d) > 0 ? '+' : '') + F(d, d).format(z(x, d)) + '\u00a0€' : NC,
  pct: (x, d = 1) => ok(x) ? F(0, d).format(z(x) * 100) + '\u00a0%' : NC,
  pctS: (x, d = 1) => ok(x) ? (z(x, d + 2) > 0 ? '+' : '') + F(0, d).format(z(x, d + 2) * 100) + '\u00a0%' : NC,
  num: (x, d = 2) => ok(x) ? F(0, d).format(z(x)) : NC,
  btc: x => ok(x) ? F(8, 8).format(z(x)) + '\u00a0BTC' : NC,
  sats: x => ok(x) ? F(0, 0).format(Math.round(x * 1e8)) + '\u00a0sats' : NC,
  satsS: x => ok(x) ? (x > 0 ? '+' : '') + F(0, 0).format(Math.round(x * 1e8)) + '\u00a0sats' : NC,
  date: s => { const n = typeof s === 'number' ? fromDay(s) : s; return n ? n.slice(8, 10) + '/' + n.slice(5, 7) + '/' + n.slice(0, 4) : '—'; },
  heure: iso => iso ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso)) : '—'
};
/** Saisie française non ambiguë : « 1 234,56 », « 1234.56 ». « 1.234,56 » et « 1,234.56 » sont refusés. */
export function parseFr(s) { if (typeof s === 'string') s = s.replace(/^\s*[−–]/, '-');
  if (typeof s === 'number') return s;
  s = String(s ?? '').trim().replace(/[\u00a0\u202f ]/g, '');
  if (s === '') return null;
  if (s.includes(',') && s.includes('.')) return NaN;
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(s)) return NaN;
  return Number(s.replace(',', '.'));
}
export const clone = o => structuredClone(o);
let k = 0;
export const uid = (p = 'id') => p + '_' + Date.now().toString(36) + (k++).toString(36) + Math.random().toString(36).slice(2, 7);
/** Empreinte stable (FNV-1a 53 bits) d'un objet JSON, clés triées. */
export function hash(o) {
  const st = v => v && typeof v === 'object' ? (Array.isArray(v) ? '[' + v.map(st).join() + ']' : '{' + Object.keys(v).sort().filter(q => v[q] !== undefined).map(q => JSON.stringify(q) + ':' + st(v[q])).join() + '}') : JSON.stringify(v) ?? 'null';
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of st(o)) { const x = c.codePointAt(0); a = Math.imul(a ^ x, 2654435761); b = Math.imul(b ^ x, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
}
