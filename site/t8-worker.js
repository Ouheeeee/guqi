import { Context, Policy, Value, T8Engine } from './t8-engine.js';

const engines = new Map();
let loading = new Map();

async function getEngine(size) {
  if (engines.has(size)) return engines.get(size);
  if (!loading.has(size)) {
    loading.set(size, (async () => {
      const base = new URL('./t8/', import.meta.url);
      const [pb, vb] = await Promise.all([
        fetch(new URL(`net-g8-${size}.bin`, base)).then((r) => { if (!r.ok) throw new Error('policy load failed'); return r.arrayBuffer(); }),
        fetch(new URL('t8trust.bin', base)).then((r) => { if (!r.ok) throw new Error('value load failed'); return r.arrayBuffer(); }),
      ]);
      const engine = new T8Engine(new Context(size), Policy.fromBuffer(pb, size), new Value(vb));
      engines.set(size, engine);
      return engine;
    })());
  }
  return loading.get(size);
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  const { id, type, size, board, turn, ms, timeLimitMs, seed } = msg;
  try {
    const engine = await getEngine(Number(size));
    if (type === 'winrate') {
      const out = engine.winrate(board, Number(turn), { timeLimitMs: Number(timeLimitMs || 6000), ms: Number(ms || 2), seed: Number(seed || 1) });
      self.postMessage({ id, ...out });
      return;
    }
    const t0 = performance.now();
    const out = engine.analyze(board, Number(turn), Number(ms || 600), Number(seed || 1));
    self.postMessage({ id, ...out, us: Math.round((performance.now() - t0) * 1000) });
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error) });
  }
};
