/* F18 browser extras: long-ring root prior + inner-512 policy multiplier.
 * Ported from F18 source (spatial_root.hpp, inner.hpp); 15x15 only.
 */
export class RootSpatial {
  constructor(buf, n = 15) {
    if (n !== 13 && n !== 15) throw new Error('long-ring size');
    this.n = n;
    const f = new Float32Array(buf);
    if (f.length !== 173) throw new Error('long-ring length');
    this.k = f.subarray(0, 54);
    this.b1 = f.subarray(54, 60);
    this.mix = f.subarray(60, 156);
    this.bm = f.subarray(156, 164);
    this.p = f.subarray(164, 172);
    this.bp = f[172];
    this.bias = new Float32Array(n * n);
  }
  forward(s, side) {
    const n = this.n;
    const w = n + 2;
    const a = new Uint8Array(w * w);
    a.fill(3);
    for (let j = 0; j < n; j += 1) {
      for (let i = 0; i < n; i += 1) {
        const t = s.b[n * j + i];
        a[(j + 1) * w + (i + 1)] = t === 0 ? 2 : t === side ? 0 : 1;
      }
    }
    const near = new Float32Array(n * n * 6);
    const pref = new Float32Array((n + 1) * (n + 1) * 6);
    const vcol = new Float32Array(n * 6);
    const group = [0, 1, 0, 1, 2, 1, 0, 1, 0];
    for (let j = 0; j < n; j += 1) {
      const vacc = new Float32Array(6);
      for (let i = 0; i < n; i += 1) {
        const nb = (j * n + i) * 6;
        for (let y = 0; y < 3; y += 1) {
          for (let x = 0; x < 3; x += 1) {
            const v = a[(j + y) * w + (i + x)];
            if (v === 3) continue;
            const kb = (group[y * 3 + x] * 3 + v) * 6;
            for (let q = 0; q < 6; q += 1) near[nb + q] += this.k[kb + q];
          }
        }
        for (let q = 0; q < 6; q += 1) {
          const z = Math.max(0, near[nb + q] + this.b1[q]);
          near[nb + q] = z;
          vcol[i * 6 + q] += z;
          vacc[q] += vcol[i * 6 + q];
          pref[((j + 1) * (n + 1) + (i + 1)) * 6 + q] = vacc[q];
        }
      }
    }
    for (let j = 0; j < n; j += 1) {
      for (let i = 0; i < n; i += 1) {
        const xidx = n * j + i;
        if (s.b[xidx]) { this.bias[xidx] = 0; continue; }
        const yl = Math.max(0, j - 6);
        const yh = Math.min(n, j + 7);
        const xl = Math.max(0, i - 6);
        const xh = Math.min(n, i + 7);
        const a0 = Math.max(0, j - 1);
        const a1 = Math.min(n, j + 2);
        const b0 = Math.max(0, i - 1);
        const b2 = Math.min(n, i + 2);
        const area = (yh - yl) * (xh - xl) - (a1 - a0) * (b2 - b0);
        const h = new Float32Array(8);
        const nb = (j * n + i) * 6;
        for (let c = 0; c < 6; c += 1) {
          for (let q = 0; q < 8; q += 1) h[q] += near[nb + c] * this.mix[c * 8 + q];
        }
        for (let c = 0; c < 6; c += 1) {
          const outer = (pref[(yh * (n + 1) + xh) * 6 + c] - pref[(yl * (n + 1) + xh) * 6 + c]) - (pref[(yh * (n + 1) + xl) * 6 + c] - pref[(yl * (n + 1) + xl) * 6 + c]);
          const inner = (pref[(a1 * (n + 1) + b2) * 6 + c] - pref[(a0 * (n + 1) + b2) * 6 + c]) - (pref[(a1 * (n + 1) + b0) * 6 + c] - pref[(a0 * (n + 1) + b0) * 6 + c]);
          const mu = (outer - inner) / area;
          for (let q = 0; q < 8; q += 1) h[q] += mu * this.mix[(6 + c) * 8 + q];
        }
        let u = 0;
        for (let q = 0; q < 8; q += 1) u += this.p[q] * Math.max(0, h[q] + this.bm[q]);
        this.bias[xidx] = 0.25 * Math.tanh(u + this.bp);
      }
    }
  }
}

export class InnerPolicy {
  constructor(buf, n = 15) {
    if (n !== 13 && n !== 15) throw new Error('inner size');
    this.n = n;
    this.m = n * n;
    this.initialEmpty = this.m - 2 * Math.floor(n / 2);
    const f = new Float32Array(buf);
    if (f.length !== 2049) throw new Error('inner weight length');
    this.W = f.subarray(0, 62 * 32);
    this.bb = f.subarray(1984, 2016);
    this.vv = f.subarray(2016, 2048);
    this.bias = f[2048];
    this.cells = [];
    this.num = [];
    this.ix = [];
    for (let r = 0; r <= 4; r += 1) {
      for (let c = 0; c <= r; c += 1) {
        const set = new Set();
        for (const x of [-1, 1]) for (const y of [-1, 1]) {
          set.add(`${x * r},${y * c}`);
          set.add(`${x * c},${y * r}`);
        }
        const list = [...set].map((s) => s.split(',').map(Number));
        this.cells.push(list);
        this.num.push(list.length);
        for (let i = 0; i < this.m; i += 1) {
          const row = Math.floor(i / n);
          const col = i % n;
          const idx = new Uint8Array(8);
          idx.fill(225);
          for (let k = 0; k < list.length; k += 1) {
            const rr = row + list[k][0];
            const cc = col + list[k][1];
            idx[k] = rr < 0 || rr >= n || cc < 0 || cc >= n ? 225 : rr * n + cc;
          }
          this.ix.push(idx);
        }
      }
    }
    this.fac = [null, new Float32Array(this.m), new Float32Array(this.m)];
    this.rootpatch = new Uint16Array(this.m);
    this.eligible = false;
  }
  prepare(root) {
    this.eligible = root.l * 211 >= 52 * this.initialEmpty && root.l * 211 <= 181 * this.initialEmpty;
    if (!this.eligible) return;
    for (let i = 0; i < this.m; i += 1) this.rootpatch[i] = root.patch[i];
    const red = [null, new Uint8Array(226), new Uint8Array(226)];
    for (let side = 1; side <= 2; side += 1) {
      for (let i = 0; i < this.m; i += 1) red[side][i] = root.b[i] === 0 ? 0 : root.b[i] === side ? 1 : 2;
      red[side][225] = 3;
    }
    const feat = new Float32Array(62);
    const h = new Float32Array(32);
    for (let i = 0; i < this.m; i += 1) {
      for (let side = 1; side <= 2; side += 1) {
        feat.fill(0);
        const r = red[side];
        for (let j = 0; j < 15; j += 1) {
          const cnt = [0, 0, 0, 0];
          const idx = this.ix[j * this.m + i];
          const num = this.num[j];
          for (let k = 0; k < num; k += 1) cnt[r[idx[k]]] += 1;
          for (let k = 0; k < 4; k += 1) feat[4 * j + k] = cnt[k] / num;
        }
        feat[60] = root.l / this.initialEmpty;
        feat[61] = side === 1 ? 1 : 0;
        h.set(this.bb);
        for (let j = 0; j < 62; j += 1) {
          const a = feat[j];
          if (!a) continue;
          const off = j * 32;
          for (let k = 0; k < 32; k += 1) h[k] += a * this.W[off + k];
        }
        let z = this.bias;
        for (let k = 0; k < 32; k += 1) z += Math.max(0, h[k]) * this.vv[k];
        this.fac[side][i] = Math.exp(Math.tanh(z));
      }
    }
  }
  adjustEdges(edges, base, m, s, side) {
    const fac = this.fac[side];
    let total = 0;
    for (let j = 0; j < m; j += 1) {
      const e = edges[base + j];
      if (s.patch[e.a] === this.rootpatch[e.a]) e.prior *= fac[e.a];
      total += e.prior;
    }
    const inv = 1 / total;
    for (let j = 0; j < m; j += 1) edges[base + j].prior *= inv;
  }
}

export function winProbability(value) {
  return 0.5 * (1 + Math.tanh(value));
}
