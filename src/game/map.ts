import { W, H, N, DX, DY, cell, cx, cy, inside } from './rules.ts';

export interface TombMap {
  seed: number;
  wall: Uint8Array;
  gate: number;
  spawn: { x: number; y: number };
  /** relic[tool] = ô đặt cổ vật gắn với công cụ đó */
  relic: number[];
  gateDist: Int16Array;
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function bfs(solid: Uint8Array, from: number[]): Int16Array {
  const d = new Int16Array(N).fill(-1);
  const q: number[] = [];
  for (const f of from) if (d[f] < 0) { d[f] = 0; q.push(f); }
  for (let i = 0; i < q.length; i++) {
    const c = q[i], x = cx(c), y = cy(c);
    for (let k = 0; k < 4; k++) {
      const nx = x + DX[k], ny = y + DY[k];
      if (!inside(nx, ny)) continue;
      const n = cell(nx, ny);
      if (solid[n] || d[n] >= 0) continue;
      d[n] = d[c] + 1;
      q.push(n);
    }
  }
  return d;
}

const openN = (w: Uint8Array, x: number, y: number) => {
  let n = 0;
  for (let k = 0; k < 4; k++) if (inside(x + DX[k], y + DY[k]) && !w[cell(x + DX[k], y + DY[k])]) n++;
  return n;
};

function attempt(r: () => number): { wall: Uint8Array; spots: number[] } | null {
  const w = new Uint8Array(N).fill(1);
  const open = (x: number, y: number) => { w[cell(x, y)] = 0; w[cell(W - 1 - x, y)] = 0; };

  // Mê cung nửa trái (cột 1,3,5), soi gương sang phải như lăng tẩm đối xứng qua trục thần đạo.
  const seen = new Set<number>();
  const stack = [[1, 1]];
  seen.add(cell(1, 1)); open(1, 1);
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const opts: number[][] = [];
    for (let k = 0; k < 4; k++) {
      const nx = x + DX[k] * 2, ny = y + DY[k] * 2;
      if (nx < 1 || nx > 5 || ny < 1 || ny > H - 2 || seen.has(cell(nx, ny))) continue;
      opts.push([nx, ny, x + DX[k], y + DY[k]]);
    }
    if (!opts.length) { stack.pop(); continue; }
    const [nx, ny, mx, my] = opts[(r() * opts.length) | 0];
    seen.add(cell(nx, ny)); open(mx, my); open(nx, ny); stack.push([nx, ny]);
  }
  const room = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) w[cell(x, y)] = 0;
  };
  room(4, 6, 8, 10);
  room(5, 1, 7, 2);
  room(5, 14, 7, 15);
  for (const y of [3, 5, 11, 13]) if (r() < 0.5) open(6, y);

  // Xóa ngõ cụt để luôn có đường vòng.
  for (let pass = 0; pass < 4; pass++) {
    for (let y = 1; y < H - 1; y += 2) for (let x = 1; x <= 5; x += 2) {
      if (w[cell(x, y)] || openN(w, x, y) > 1) continue;
      const opts: number[][] = [];
      for (let k = 0; k < 4; k++) {
        const mx = x + DX[k], my = y + DY[k], nx = x + DX[k] * 2, ny = y + DY[k] * 2;
        if (my < 1 || my > H - 2 || mx < 1 || nx > 7 || ny < 1 || ny > H - 2 || !w[cell(mx, my)]) continue;
        opts.push([mx, my]);
      }
      if (opts.length) { const o = opts[(r() * opts.length) | 0]; open(o[0], o[1]); }
    }
  }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x <= 5; x++) {
    if (!w[cell(x, y)] || (x % 2 === 0) === (y % 2 === 0)) continue;
    if (r() < 0.2) open(x, y);
  }
  w[cell(6, H - 1)] = 0;

  const d = bfs(w, [cell(6, H - 1)]);
  for (let c = 0; c < N; c++) if (!w[c] && d[c] < 0) return null;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (!w[cell(x, y)] && openN(w, x, y) < 2) return null;

  const pick = (y0: number, y1: number, min: number) => {
    const o: number[] = [];
    for (let y = y0; y <= y1; y++) for (const x of [1, 2, 3]) {
      const c = cell(x, y);
      if (!w[c] && d[c] >= min && openN(w, x, y) === 2) o.push(c);
    }
    return o.length ? o[(r() * o.length) | 0] : -1;
  };
  const a = pick(2, 5, 12), b = pick(8, 12, 7);
  if (a < 0 || b < 0) return null;
  const m = (c: number) => cell(W - 1 - cx(c), cy(c));
  return { wall: w, spots: [cell(6, 1), cell(6, 8), a, m(a), b, m(b)] };
}

export function makeMap(seed: number, half: 0 | 1): TombMap {
  const r = rng(seed);
  let g: ReturnType<typeof attempt> = null;
  for (let i = 0; i < 400 && !g; i++) g = attempt(r);
  if (!g) throw new Error('Không dựng được lăng mộ');
  const perm = [0, 1, 2, 3, 4, 5];
  for (let i = 5; i > 0; i--) { const j = (r() * (i + 1)) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; }
  // Hiệp 2 lật gương: độ khó y hệt, nhưng người từng làm Vua không thuộc sẵn chỗ giấu.
  const spots = half ? [g.spots[0], g.spots[1], g.spots[3], g.spots[2], g.spots[5], g.spots[4]] : g.spots;
  const gate = cell(6, H - 1);
  return {
    seed, wall: g.wall, gate,
    spawn: { x: 6.5, y: H - 0.55 },
    relic: perm.map((p) => spots[p]),
    gateDist: bfs(g.wall, [gate]),
  };
}
