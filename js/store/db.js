// Persistance : adaptateur IndexedDB et adaptateur mémoire à interface identique (get, all, put, del, tx).
export const TABLES = ['meta', 'instruments', 'series', 'observations', 'operations', 'offres', 'releves', 'portefeuilles', 'etudes', 'executions', 'imports', 'journal', 'mineurs'];
export const SCHEMA = 2, APP = 'INV-001';
/** Migrations ordonnées. Chacune est rejouable sur une sauvegarde plus ancienne. */
export const MIGRATIONS = {
  1: d => { for (const t of TABLES) d[t] ||= []; return d; },
  2: d => { for (const o of d.observations) o.version ||= 1; for (const p of d.portefeuilles) p.espace ||= 'etudes'; return d; }
};
export function migrer(dump) { let d = structuredClone(dump.donnees), v = dump.schema || 0; if (v > SCHEMA) throw new Error('Sauvegarde créée par une version plus récente (schéma ' + v + ').'); while (v < SCHEMA) d = MIGRATIONS[++v](d); return d; }

export function memoire(init = {}) {
  let S = Object.fromEntries(TABLES.map(t => [t, new Map((init[t] || []).map(o => [o.id, structuredClone(o)]))]));
  return {
    async get(t, id) { const o = S[t].get(id); return o && structuredClone(o); }, async all(t) { return [...S[t].values()].map(o => structuredClone(o)); },
    async tx(ops) { const N = { ...S }; for (const [a, t, x] of ops) { if (N[t] === S[t]) N[t] = new Map(S[t]); if (a === 'put') { if (!x || x.id === undefined) throw new Error('Clé absente dans ' + t); N[t].set(x.id, structuredClone(x)); } else if (a === 'del') N[t].delete(x); else if (a === 'vider') N[t] = new Map(); else throw new Error('Opération inconnue'); } S = N; },
    async put(t, o) { return this.tx([['put', t, o]]); }, async del(t, id) { return this.tx([['del', t, id]]); }
  };
}
export async function indexeddb(nom = 'inv001') {
  const db = await new Promise((ok, ko) => { const r = indexedDB.open(nom, SCHEMA); r.onupgradeneeded = e => { const d = r.result; for (const t of TABLES) if (!d.objectStoreNames.contains(t)) d.createObjectStore(t, { keyPath: 'id' }); if (e.oldVersion === 1) { const c = r.transaction.objectStore('observations').openCursor(); c.onsuccess = () => { const x = c.result; if (x) { if (!x.value.version) x.update({ ...x.value, version: 1 }); x.continue(); } }; } }; r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); r.onblocked = () => ko(new Error('Fermez les autres onglets de l’application.')); });
  db.onversionchange = () => db.close();
  const p = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  return {
    ecritures: 0,
    get: (t, id) => p(db.transaction(t).objectStore(t).get(id)), all: t => p(db.transaction(t).objectStore(t).getAll()),
    tx(ops) { this.ecritures++; return new Promise((ok, ko) => { if (!ops.length) return ok(); const x = db.transaction([...new Set(ops.map(o => o[1]))], 'readwrite'); x.oncomplete = () => { this.ecritures++; ok(); }; x.onerror = x.onabort = () => ko(x.error || new Error('Transaction annulée')); try { for (const [a, t, o] of ops) { const s = x.objectStore(t); a === 'put' ? s.put(o) : a === 'del' ? s.delete(o) : s.clear(); } } catch (e) { x.abort(); ko(e); } }); },
    put(t, o) { return this.tx([['put', t, o]]); }, del(t, id) { return this.tx([['del', t, id]]); }
  };
}
export async function sauvegarder(db) { const donnees = {}; for (const t of TABLES) donnees[t] = await db.all(t); return { app: APP, schema: SCHEMA, cree: new Date().toISOString(), donnees }; }
export async function restaurer(db, dump) { if (dump?.app !== APP || !dump.donnees) throw new Error('Ce fichier n’est pas une sauvegarde INV-001.'); const d = migrer(dump), ops = []; for (const t of TABLES) { if (!Array.isArray(d[t])) throw new Error('Table ' + t + ' absente ou illisible.'); ops.push(['vider', t]); for (const o of d[t]) { if (!o || o.id === undefined) throw new Error('Ligne sans clé dans ' + t + '.'); ops.push(['put', t, o]); } } await db.tx(ops); return Object.fromEntries(TABLES.map(t => [t, d[t].length])); }
