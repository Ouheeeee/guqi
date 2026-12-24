/* T8-trust in-browser engine — JS port of models/Guqi-R2-T8-Trust (engine/tree/model).
 * Weights: net-g8-{size}.bin (policy) and t8trust.bin (value).
 * Used by t8-worker.js so T8 works on static GitHub Pages without a C++ bridge.
 */

const MAX = 225;

export class RNG {
  constructor(seed) {
    this.x = ((Number(seed) >>> 0) || 1) >>> 0;
    this.next();
  }
  next() {
    let x = this.x;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.x = x >>> 0;
    return this.x;
  }
  below(n) { return Math.floor((this.next() / 4294967296) * n); }
}

export class Context {
  constructor(n) {
    this.n = n;
    this.m = n * n;
    this.nt = new Uint8Array(MAX);
    this.off = new Uint16Array(MAX);
    this.linkI = new Uint8Array(MAX * 8);
    this.linkS = new Uint8Array(MAX * 8);
    this.up = new Int16Array(MAX);
    this.left = new Int16Array(MAX);
    for (let a = 0; a < this.m; a += 1) {
      const r = Math.floor(a / n);
      const c = a % n;
      this.up[a] = r ? a - n : -1;
      this.left[a] = c ? a - 1 : -1;
      let k = 0;
      let off = 0;
      let nt = 0;
      for (let i = -1; i <= 1; i += 1) {
        for (let j = -1; j <= 1; j += 1) {
          if (!i && !j) continue;
          const u = r + i;
          const v = c + j;
          if (u < 0 || v < 0 || u >= n || v >= n) {
            off |= 3 << (2 * k);
          } else {
            this.linkI[a * 8 + nt] = u * n + v;
            this.linkS[a * 8 + nt] = 2 * (7 - k);
            nt += 1;
          }
          k += 1;
        }
      }
      this.nt[a] = nt;
      this.off[a] = off;
    }
  }
}

export class State {
  constructor(c, board) {
    this.c = c;
    this.m = c.m;
    this.patch = new Uint16Array(c.m);
    this.b = new Uint8Array(c.m);
    this.e = new Uint8Array(c.m);
    this.idx = new Uint8Array(c.m);
    this.l = c.m;
    for (let i = 0; i < c.m; i += 1) {
      this.patch[i] = c.off[i];
      this.e[i] = i;
      this.idx[i] = i;
    }
    for (let a = 0; a < c.m; a += 1) {
      const v = board[a];
      if (v) this.put(a, v);
    }
  }
  clone() {
    const t = Object.create(State.prototype);
    t.c = this.c;
    t.m = this.m;
    t.patch = this.patch.slice();
    t.b = this.b.slice();
    t.e = this.e.slice();
    t.idx = this.idx.slice();
    t.l = this.l;
    return t;
  }
  put(a, side) {
    const c = this.c;
    const j = this.idx[a];
    const z = this.e[--this.l];
    this.e[j] = z;
    this.idx[z] = j;
    this.b[a] = side;
    const nt = c.nt[a];
    const base = a * 8;
    for (let k = 0; k < nt; k += 1) {
      const i = c.linkI[base + k];
      this.patch[i] |= side << c.linkS[base + k];
    }
  }
  score() {
    const c = this.c;
    const m = c.m;
    const b = this.b;
    const p = new Int16Array(m);
    let diff = 0;
    const root = (a) => {
      let x = a;
      while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; }
      return x;
    };
    for (let i = 0; i < m; i += 1) {
      const z = b[i];
      const step = z === 2 ? 1 : -1;
      const u = c.up[i];
      const w = c.left[i];
      const top = u !== -1 && b[u] === z;
      if (w !== -1 && b[w] === z) {
        p[i] = root(w);
        if (top) {
          const a = root(u);
          if (a !== p[i]) { p[a] = p[i]; diff -= step; }
        }
      } else if (top) {
        p[i] = root(u);
      } else {
        p[i] = i;
        diff += step;
      }
    }
    return 2 * diff - 1;
  }
}

export class Policy {
  constructor(q1, q2) {
    this.q = [null, q1, q2];
  }
  static fromBuffer(buf, n) {
    const f = new Float32Array(buf);
    const q1 = new Float32Array(65536);
    const q2 = new Float32Array(65536);
    for (let i = 0; i < 65536; i += 1) {
      q1[i] = f[i];
      const j = ((i & 0x5555) << 1) | ((i & 0xaaaa) >> 1);
      q2[i] = f[65536 + j];
    }
    return new Policy(q1, q2);
  }
  static fromQuantized(buf) {
    const dv = new DataView(buf);
    const lo = dv.getFloat32(0, true);
    const scale = dv.getFloat32(4, true);
    const q8 = new Uint8Array(buf, 8, 131072);
    const q1 = new Float32Array(65536);
    const q2 = new Float32Array(65536);
    for (let i = 0; i < 65536; i += 1) {
      q1[i] = lo + q8[i] * scale;
      const j = ((i & 0x5555) << 1) | ((i & 0xaaaa) >> 1);
      q2[i] = lo + q8[65536 + j] * scale;
    }
    return new Policy(q1, q2);
  }
}

export class Value {
  constructor(buf) {
    const f = new Float32Array(buf);
    this.q = f.subarray(0, 262144);
    this.bias = f[262144];
  }
  eval(c, s) {
    let v = 0;
    const q = this.q;
    for (let i = 0; i < c.m; i += 1) v += q[s.patch[i] | (s.b[i] << 16)];
    return v;
  }
  delta(c, s, a, side) {
    const q = this.q;
    let d = q[s.patch[a] | (side << 16)] - q[s.patch[a]];
    const nt = c.nt[a];
    const base = a * 8;
    for (let k = 0; k < nt; k += 1) {
      const j = c.linkI[base + k];
      const x = s.patch[j] | (s.b[j] << 16);
      d += q[x | (side << c.linkS[base + k])] - q[x];
    }
    return d;
  }
}

const CFG = { wp: 0.55, wd: 12, cp: 0.86, uniform: 0.025, mix: 0.5 };

export class Tree {
  constructor(c, p, v, capacity = 40000, extras = null) {
    this.c = c;
    this.p = p;
    this.v = v;
    this.extras = extras;
    this.spatial = extras?.spatial || null;
    this.inner = extras?.inner || null;
    this.rootRingBias = null;
    this.cfg = CFG;
    this.nodes = [];
    this.edges = [];
    this.maxNodes = capacity;
    this.maxEdges = Math.min(extras ? 16000000 : 3000000, capacity * c.m);
    this.maxChildren = extras ? 64 : 225;
  }
  add(s, side, absolute, rng, isRoot = false) {
    const cfg = this.cfg;
    const sign = side === 1 ? 1 : -1;
    const base = this.edges.length;
    const m = s.l;
    if (!m) {
      const d = 0.5 * s.score() * sign;
      this.nodes.push({ sum: d, visits: 1, first: base, count: 0 });
      return this.nodes.length - 1;
    }
    const off = rng.below(m);
    const cand = [];
    for (let j = 0; j < m; j += 1) {
      const a = s.e[(j + off) % m];
      const del = this.v.delta(this.c, s, a, side);
      const d = sign * del;
      const ring = isRoot && this.rootRingBias ? this.rootRingBias[a] : 0;
      const z = cfg.wp * this.p.q[side][s.patch[a]] + cfg.wd * d + ring;
      cand.push({ a, del, d, z });
    }
    const chosen = isRoot || m <= this.maxChildren
      ? cand
      : cand.slice().sort((x, y) => y.z - x.z).slice(0, this.maxChildren);
    const count = chosen.length;
    let mx = -1e30;
    let maxd = -1e30;
    for (let j = 0; j < count; j += 1) {
      const c = chosen[j];
      this.edges.push({ prior: c.z, delta: c.del, a: c.a, child: -1 });
      if (c.z > mx) mx = c.z;
      if (c.d > maxd) maxd = c.d;
    }
    let sum = 0;
    for (let i = base; i < base + count; i += 1) {
      const e = this.edges[i];
      e.prior = Math.exp(e.prior - mx);
      sum += e.prior;
    }
    for (let i = base; i < base + count; i += 1) {
      const e = this.edges[i];
      e.prior = e.prior * ((1 - cfg.uniform) / sum) + cfg.uniform / count;
    }
    if (!isRoot && this.inner && this.inner.eligible) this.inner.adjustEdges(this.edges, base, count, s, side);
    const staticV = sign * (absolute - 0.5) - this.v.bias;
    const afterV = sign * (absolute - 0.5) + maxd + this.v.bias;
    const leaf = (1 - cfg.mix) * staticV + cfg.mix * afterV;
    this.nodes.push({ sum: leaf, visits: 1, first: base, count });
    return this.nodes.length - 1;
  }
  search(root, side, seed, cap, deadline = 0) {
    const rng = new RNG(seed);
    const result = { a: -1, work: 0, deep: 0, exact: 0, d: 0, value: 0, visits: new Int32Array(this.c.m) };
    const m = root.l;
    if (!m) throw new Error('terminal');
    if (m === 1) { result.a = root.e[0]; result.visits[result.a] = 1; return result; }
    this.nodes.length = 0;
    this.edges.length = 0;
    if (this.inner) this.inner.prepare(root);
    this.rootRingBias = null;
    if (this.spatial && root.l > 14) {
      this.spatial.forward(root, side);
      this.rootRingBias = this.spatial.bias;
    }
    const initial = this.v.eval(this.c, root);
    this.add(root, side, initial, rng, true);
    this.rootRingBias = null;
    const path = new Int32Array(256);
    let count = 0;
    const t0 = performance.now();
    for (; count < cap && this.nodes.length < this.maxNodes && this.edges.length < this.maxEdges; count += 1) {
      if (deadline && (count & 7) === 0 && performance.now() - t0 >= deadline) break;
      const s = root.clone();
      let score = initial;
      let turn = side;
      let id = 0;
      let h = 0;
      let leaf = 0;
      while (true) {
        const cur = this.nodes[id];
        if (h < path.length) path[h] = id;
        h += 1;
        if (!cur.count) { leaf = cur.sum / cur.visits; break; }
        const sign = turn === 1 ? 1 : -1;
        const bonus = this.cfg.cp * Math.sqrt(cur.visits);
        let best = -1e30;
        let selected = -1;
        for (let i = cur.first; i < cur.first + cur.count; i += 1) {
          const ed = this.edges[i];
          const k = ed.child;
          let q = 0;
          let vv = 0;
          if (k < 0) q = sign * (score + ed.delta - 0.5) + this.v.bias;
          else { const ch = this.nodes[k]; vv = ch.visits; q = -ch.sum / vv; }
          const u = q + (bonus * ed.prior) / (1 + vv);
          if (u > best) { best = u; selected = i; }
        }
        const ed = this.edges[selected];
        s.put(ed.a, turn);
        turn = 3 - turn;
        score += ed.delta;
        if (ed.child < 0) {
          const k = this.add(s, turn, score, rng);
          ed.child = k;
          leaf = -this.nodes[k].sum;
          break;
        }
        id = ed.child;
      }
      if (h > result.deep) result.deep = h;
      while (h > 0) {
        h -= 1;
        const node = this.nodes[path[h]];
        node.visits += 1;
        node.sum += leaf;
        leaf = -leaf;
      }
    }
    let best = -1e30;
    for (let i = 0; i < m; i += 1) {
      const ed = this.edges[i];
      const k = ed.child;
      const nv = k < 0 ? 0 : this.nodes[k].visits;
      result.visits[ed.a] = nv;
      const criterion = nv + 0.5 * ed.prior;
      if (criterion > best) {
        best = criterion;
        result.a = ed.a;
        result.value = k < 0 ? 0 : -this.nodes[k].sum / nv;
      }
    }
    result.work += count;
    return result;
  }
}

export class T8Engine {
  constructor(context, policy, value, extras = null) {
    this.context = context;
    this.policy = policy;
    this.value = value;
    this.extras = extras;
    this.capacity = extras ? 200000 : 40000;
  }
  analyze(board, turn, ms = 600, seed = 1) {
    const c = this.context;
    const root = new State(c, board);
    if (root.l === 0) throw new Error('full board');
    const tree = new Tree(c, this.policy, this.value, this.capacity, this.extras);
    const z = tree.search(root, turn, seed, 1e9, ms);
    const top = [];
    for (let i = 0; i < c.m; i += 1) if (z.visits[i] > 0) top.push({ move: i, visits: z.visits[i] });
    top.sort((a, b) => b.visits - a.visits);
    return { move: z.a, work: z.work, top: top.slice(0, 16), value: z.value, exact: 0 };
  }
  /* T8 self-play winrate; 2ms/move default like the local bridge. */
  winrate(board, turn, { timeLimitMs = 8000, ms = 2, games = 500, seed = 1, onProgress = null, progressStart = 4000, progressEvery = 2000 } = {}) {
    const c = this.context;
    const start = performance.now();
    const deadline = start + Math.max(200, timeLimitMs - 120);
    let blackWins = 0;
    let whiteWins = 0;
    let draws = 0;
    let made = 0;
    let spent = 0;
    let rng = new RNG(seed);
    let nextProgress = progressStart;
    const snapshot = (partial) => ({
      games: made, ms, blackWins, whiteWins, draws,
      spentMs: Math.round(spent), elapsedMs: Math.round(performance.now() - start),
      timeLimitMs, exact: false, partial,
    });
    while (made < games && performance.now() < deadline) {
      const b = board.slice();
      let t = turn;
      let s = seed + made * 7919;
      while (b.includes(0)) {
        const before = performance.now();
        const root = new State(c, b);
        const tree = new Tree(c, this.policy, this.value, 12000, this.extras);
        const left = deadline - performance.now();
        if (left <= 0) break;
        const z = tree.search(root, t, s >>> 0, 1e9, Math.min(ms, left));
        spent += performance.now() - before;
        if (z.a < 0 || b[z.a] !== 0) break;
        b[z.a] = t;
        t = 3 - t;
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      }
      if (b.includes(0)) break;
      const st = new State(c, b);
      const d = st.score();
      // d = 2*(W-B)-1 ; black wins if B + .5 < W, i.e. d > 0
      if (d > 0) blackWins += 1; else if (d < 0) whiteWins += 1; else draws += 1;
      made += 1;
      const now = performance.now();
      if (onProgress && now - start >= nextProgress && now - start < timeLimitMs - 50) {
        onProgress(snapshot(true));
        nextProgress += progressEvery;
      }
    }
    return snapshot(false);
  }
}

export function contextFor(size) { return new Context(size); }
