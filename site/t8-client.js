/* Promise wrapper around the T8 web worker. No network / no C++ bridge needed. */
export function createT8Client() {
  const worker = new Worker(new URL('./t8-worker.js?v=claude14', import.meta.url), { type: 'module' });
  let seq = 0;
  const pending = new Map();
  worker.onmessage = (event) => {
    const data = event.data || {};
    const entry = pending.get(data.id);
    if (!entry) return;
    if (data.progress) { if (entry.onProgress) entry.onProgress(data); return; }
    pending.delete(data.id);
    if (data.error) entry.reject(new Error(data.error));
    else entry.resolve(data);
  };
  worker.onerror = (event) => {
    for (const entry of pending.values()) entry.reject(new Error(event.message || 'T8 worker error'));
    pending.clear();
  };
  const request = (type, payload, onProgress = null) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject, onProgress });
    worker.postMessage({ id, type, ...payload });
  });
  return {
    analyze: (size, board, turn, ms = 600, seed = 1) => request('analyze', { size, board, turn, ms, seed }),
    winrate: (size, board, turn, timeLimitMs = 8000, ms = 2, seed = 1, onProgress = null) => request('winrate', { size, board, turn, timeLimitMs, ms, seed }, onProgress),
    terminate: () => { for (const entry of pending.values()) entry.reject(new Error('terminated')); pending.clear(); worker.terminate(); },
  };
}
