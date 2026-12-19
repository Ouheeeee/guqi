import { Context, Policy, Value, T8Engine } from './t8-engine.js';

const engines = new Map();
let loading = new Map();

async function fetchWeights(name) {
  const base = new URL('./t8/', import.meta.url);
  // Prefer gzip: 1 MB value -> 62 KB, 512 KB policy -> 284 KB.
  try {
    const r = await fetch(new URL(`${name}.gz`, base), { cache: 'force-cache' });
    if (!r.ok) throw new Error('gz missing');
    const buf = await r.arrayBuffer();
    if (typeof DecompressionStream === 'function') {
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      return await new Response(stream).arrayBuffer();
    }
    return buf;
  } catch (error) {
    const r = await fetch(new URL(`${name}.bin`, base), { cache: 'force-cache' });
    if (!r.ok) throw new Error(`${name} load failed`);
    return r.arrayBuffer();
  }
}

async function getEngine(size) {
  if (engines.has(size)) return engines.get(size);
  if (!loading.has(size)) {
    loading.set(size, (async () => {
      const [pb, vb] = await Promise.all([fetchWeights(`net-g8-${size}`), fetchWeights('t8trust')]);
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
