import { Context, Policy, Value, T8Engine } from './t8-engine.js?v=f18-7';
import { RootSpatial, InnerPolicy } from './f18-engine.js?v=f18-7';

const engines = new Map();
let loading = new Map();

async function gunzip(buf) {
  if (typeof DecompressionStream === 'function') {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).arrayBuffer();
  }
  return buf;
}

async function fetchWeights(name) {
  const base = new URL('./t8/', import.meta.url);
  try {
    const r = await fetch(new URL(`${name}.gz`, base), { cache: 'force-cache' });
    if (!r.ok) throw new Error('gz missing');
    return await gunzip(await r.arrayBuffer());
  } catch (error) {
    const r = await fetch(new URL(`${name}.bin`, base), { cache: 'force-cache' });
    if (!r.ok) throw new Error(`${name} load failed`);
    return r.arrayBuffer();
  }
}

async function fetchPolicy(size) {
  const base = new URL('./t8/', import.meta.url);
  // F18 uses the same 15x15 policy table for both 13x13 and 15x15.
  try {
    const r = await fetch(new URL('net-g8-15.q8.gz', base), { cache: 'force-cache' });
    if (!r.ok) throw new Error('q8 missing');
    return Policy.fromQuantized(await gunzip(await r.arrayBuffer()));
  } catch (error) {
    return Policy.fromBuffer(await fetchWeights('net-g8-15'), 15);
  }
}

async function fetchExtras(size) {
  if (size !== 13 && size !== 15) return null;
  const [rb, ib] = await Promise.all([
    fetchWeights('long-ring-173.f32'),
    fetchWeights('inner-512.f32'),
  ]);
  return { spatial: new RootSpatial(rb, size), inner: new InnerPolicy(ib, size) };
}

async function getEngine(size) {
  if (engines.has(size)) return engines.get(size);
  if (!loading.has(size)) {
    loading.set(size, (async () => {
      const [policy, vb, extras] = await Promise.all([fetchPolicy(size), fetchWeights('t8trust'), fetchExtras(size)]);
      const engine = new T8Engine(new Context(size), policy, new Value(vb), extras);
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
      const out = engine.winrate(board, Number(turn), {
        timeLimitMs: Number(timeLimitMs || 8000),
        ms: Number(ms || 2),
        seed: Number(seed || 1),
        onProgress: (p) => self.postMessage({ id, progress: true, ...p }),
      });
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
