import { GN } from './world.js';

const INF = 1e9;
const WALL = 40; // 高于此代价视为“需破坏才能通过”

// Dijkstra 距离场：以车队周边为目标，所有敌人沿梯度下降逼近；墙是“很贵但可通过”的格子
export class FlowField {
  constructor() {
    this.dist = new Float32Array(GN * GN);
    const cap = GN * GN * 6;
    this.hIdx = new Int32Array(cap); this.hD = new Float32Array(cap); this.n = 0;
  }
  at(i, j) { return this.dist[j * GN + i]; }
  _push(d, i) { let k = this.n++; this.hD[k] = d; this.hIdx[k] = i; // 上浮
    while (k > 0) { const p = (k - 1) >> 1; if (this.hD[p] <= this.hD[k]) break;
      [this.hD[p], this.hD[k]] = [this.hD[k], this.hD[p]]; [this.hIdx[p], this.hIdx[k]] = [this.hIdx[k], this.hIdx[p]]; k = p; } }
  _pop() { const top = this.hIdx[0]; this.n--; this.hD[0] = this.hD[this.n]; this.hIdx[0] = this.hIdx[this.n]; let k = 0;
    for (;;) { const l = k * 2 + 1, r = l + 1; let m = k;
      if (l < this.n && this.hD[l] < this.hD[m]) m = l; if (r < this.n && this.hD[r] < this.hD[m]) m = r;
      if (m === k) break; [this.hD[m], this.hD[k]] = [this.hD[k], this.hD[m]]; [this.hIdx[m], this.hIdx[k]] = [this.hIdx[k], this.hIdx[m]]; k = m; }
    return top; }

  compute(costAt, goals) {
    const d = this.dist; d.fill(INF); this.n = 0;
    for (const g of goals) { if (costAt(g % GN, (g / GN) | 0) >= INF) continue; d[g] = 0; this._push(0, g); }
    while (this.n > 0) {
      const cur = this._pop(), cd = d[cur];
      if (cd > d[cur]) continue;
      const i = cur % GN, j = (cur / GN) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) continue;
        const c = costAt(ni, nj); if (c >= INF) continue;
        if (di && dj && (costAt(i, nj) >= WALL || costAt(ni, j) >= WALL)) continue; // 禁止斜穿墙角
        const nd = cd + c * (di && dj ? 1.414 : 1);
        const k = nj * GN + ni;
        if (nd < d[k]) { d[k] = nd; this._push(nd, k); }
      }
    }
  }

  // 当前格的下一个最优格
  next(i, j) {
    const d = this.dist; let best = null, bd = d[j * GN + i];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) continue;
      const v = d[nj * GN + ni];
      if (v < bd) { bd = v; best = { i: ni, j: nj }; }
    }
    return best;
  }
}
