import { lotMC } from '../core/risk.js';
self.onmessage = e => { const { pfs, mc, ctx, de, a } = e.data; try { postMessage({ de, a, res: lotMC(pfs, mc, ctx, de, a) }); } catch (x) { postMessage({ erreur: x.message }); } };
