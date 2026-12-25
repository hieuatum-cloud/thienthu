import {
  W, H, N, DX, DY, cell, cx, cy, inside, PREP, RAID, LAST, ARM, LABOR_MAX, LABOR_START, LABOR_RATE,
  LOST_TOOL_BOOST, TRUTH_REWARD, CLEAR_BONUS, THIEF_SPEED, THIEF_R, CARRY_SLOW, TORCH_BURN, TORCH_REST,
  GLASS_TIME, GLASS_N, DOWN_TIME, DIG, CHU, GO, CAY, NUOC, RAN, DA, TOOLS,
} from './rules.ts';
import { bfs, type TombMap } from './map.ts';

export interface Build {
  i: number; k: number; c: number;
  /** thời điểm đặt (giây của hiệp, âm trong lúc chuẩn bị) */
  t: number;
  /** đã thành hình ở tương lai */
  on: boolean;
  /** các ô của dòng sông */
  cs?: number[];
  lie?: boolean; d?: number;
  /** thời điểm chữ khắc bị đọc */
  rd?: number;
}
export interface Snake { i: number; b: number; x: number; y: number; to: number; m: number; w: number }
export interface Thief {
  x: number; y: number; a: number; mv: boolean;
  torch: boolean; fuel: number; wet: boolean;
  down: number; inv: number; gl: number; gn: number;
  on: number; ont: number; skip: number;
  /** cổ vật đang đào (-1 là không) và tiến độ 0..1 */
  di: number; dp: number;
}
export interface Ev { i: number; k: string; x?: number; y?: number; a?: number; b?: number }
export interface LogB { k: number; c: number; cs?: number[]; lie?: boolean; d?: number; t0: number; t1: number }
export interface Half {
  /** -PREP..0 chuẩn bị, 0..RAID đột nhập */
  t: number;
  labor: number;
  b: Build[]; s: Snake[]; nid: number;
  /** trạng thái cổ vật theo công cụ: 0 tại chỗ, 1 đang mang, 2 đã ra khỏi mộ */
  a: number[];
  th: Thief;
  pts: number; lb: number; downs: number; built: number;
  done: '' | 'time' | 'clear';
  wv: number; ack: number;
  ev: Ev[]; nev: number;
  log: LogB[]; path: string; marks: [number, string, number][];
}
export interface Cmd { n: number; k: number; c: number; lie?: boolean }
export interface Input { x: number; y: number; torch?: boolean; glass?: boolean }

export function newHalf(map: TombMap): Half {
  return {
    t: -PREP, labor: LABOR_START, b: [], s: [], nid: 1, a: [0, 0, 0, 0, 0, 0],
    th: {
      x: map.spawn.x, y: map.spawn.y, a: -Math.PI / 2, mv: false, torch: true, fuel: 1, wet: false,
      down: 0, inv: 0, gl: 0, gn: GLASS_N, on: 0, ont: 0, skip: 0, di: -1, dp: 0,
    },
    pts: 0, lb: 0, downs: 0, built: 0, done: '', wv: 1, ack: 0, ev: [], nev: 1, log: [], path: '', marks: [],
  };
}

export interface World {
  solid: Uint8Array; water: Uint8Array; root: Uint8Array;
  /** tường gốc bị rễ phá */
  crack: Uint8Array;
  giant: Set<number>;
}

export const activeBuild = (h: Half, b: Build) => h.a[b.k] === 0;

function near(c: number, r: number, f: (n: number) => void) {
  const x = cx(c), y = cy(c);
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if ((i || j) && inside(x + i, y + j)) f(cell(x + i, y + j));
}

/** Tính thế giới từ bản đồ gốc và những gì Vua đã xây. */
export function derive(map: TombMap, h: Half, pending = false, builds: Build[] = h.b): World {
  const w: World = {
    solid: map.wall.slice(), water: new Uint8Array(N), root: new Uint8Array(N), crack: new Uint8Array(N), giant: new Set(),
  };
  const live = builds.filter((b) => (b.on || pending) && activeBuild(h, b));
  for (const b of live) if (b.k === NUOC) for (const c of b.cs!) w.water[c] = 1;
  for (const b of live) {
    if (b.k !== CAY) continue;
    let giant = false;
    near(b.c, 1, (n) => { if (w.water[n]) giant = true; });
    if (giant) w.giant.add(b.i);
    const crack = (n: number) => {
      const x = cx(n), y = cy(n);
      if (map.wall[n] && x > 0 && y > 0 && x < W - 1 && y < H - 1) { w.crack[n] = 1; w.solid[n] = 0; }
      else if (giant && !map.wall[n]) w.root[n] = 1;
    };
    if (giant) near(b.c, 1, crack);
    else for (let k = 0; k < 4; k++) if (inside(cx(b.c) + DX[k], cy(b.c) + DY[k])) crack(cell(cx(b.c) + DX[k], cy(b.c) + DY[k]));
  }
  for (const b of live) if (b.k === DA || b.k === CAY) w.solid[b.c] = 1;
  return w;
}

export function connected(map: TombMap, h: Half, w: World): boolean {
  const d = bfs(w.solid, [map.gate]);
  return map.relic.every((c, i) => h.a[i] === 2 || d[c] >= 0);
}

/** Dòng nước chảy dọc theo hướng thoáng nhất, tối đa 5 ô. */
export function riverCells(map: TombMap, h: Half, c: number): number[] {
  const free = (n: number) => !map.wall[n] && map.gateDist[n] > 2 && !map.relic.includes(n)
    && !h.b.some((b) => (b.cs ? b.cs.includes(n) : b.c === n));
  const run = (k: number) => {
    const out: number[] = [];
    for (let s = 1; s < 5; s++) {
      const x = cx(c) + DX[k] * s, y = cy(c) + DY[k] * s;
      if (!inside(x, y) || !free(cell(x, y))) break;
      out.push(cell(x, y));
    }
    return out;
  };
  const line = (a: number, b: number) => {
    const p = run(a), q = run(b), out = [c];
    while (out.length < 5 && (p.length || q.length)) {
      if (p.length) out.unshift(p.shift()!);
      if (out.length < 5 && q.length) out.push(q.shift()!);
    }
    return out;
  };
  const v = line(0, 2), hz = line(3, 1);
  return v.length > hz.length ? v : hz;
}

const isTrap = (b: Build) => b.k === GO || b.k === RAN || b.k === NUOC;

export function carveDir(map: TombMap, h: Half, c: number, lie: boolean): number {
  const w = derive(map, h, true);
  const goals = map.relic.filter((_, i) => h.a[i] === 0);
  if (!goals.length) return -1;
  const safe = w.solid.slice();
  for (const b of h.b) if (isTrap(b) && activeBuild(h, b)) for (const n of b.cs ?? [b.c]) safe[n] = 1;
  safe[c] = 0;
  let d = bfs(safe, goals);
  if (d[c] < 0) d = bfs(w.solid, goals);
  const dirs: number[] = [];
  for (let k = 0; k < 4; k++) {
    const x = cx(c) + DX[k], y = cy(c) + DY[k];
    if (inside(x, y) && !w.solid[cell(x, y)]) dirs.push(k);
  }
  if (dirs.length < 2) return -1;
  const at = (k: number) => cell(cx(c) + DX[k], cy(c) + DY[k]);
  const truth = dirs.reduce((m, k) => {
    const a = d[at(k)] < 0 ? 999 : d[at(k)], b = m < 0 || d[at(m)] < 0 ? 1000 : d[at(m)];
    return a < b ? k : m;
  }, -1);
  if (!lie) return truth;
  let best = -1, score = 1e9;
  const block = w.solid.slice(); block[c] = 1;
  for (const k of dirs) {
    if (k === truth) continue;
    const f = bfs(block, [at(k)]);
    let s = 500 - d[at(k)];
    for (const b of h.b) if (isTrap(b) && activeBuild(h, b)) for (const n of b.cs ?? [b.c]) if (f[n] >= 0) s = Math.min(s, f[n]);
    if (s < score) { score = s; best = k; }
  }
  return best;
}

export type Deny = '' | 'lost' | 'labor' | 'wall' | 'busy' | 'gate' | 'relic' | 'seal' | 'dir' | 'over';
export const DENY_TEXT: Record<Deny, string> = {
  '': '', lost: 'Công cụ này đã bị xóa khỏi lịch sử', labor: 'Chưa đủ nhân công', wall: 'Chỉ xây được trên lối đi',
  busy: 'Ô này đã có thứ khác', gate: 'Quá gần cửa mộ', relic: 'Không được xây lên bệ cổ vật',
  seal: 'Sẽ bịt kín mọi lối, phải chừa đường', dir: 'Chỗ này không có hướng để chỉ', over: 'Hết giờ',
};

function prune(h: Half, k: number): Build[] {
  const same = h.b.filter((b) => b.k === k);
  if (same.length < TOOLS[k].cap) return h.b;
  const old = same[0];
  return h.b.filter((b) => b !== old);
}

export function canBuild(map: TombMap, h: Half, k: number, c: number, lie = false): Deny {
  if (h.done) return 'over';
  if (h.a[k] !== 0) return 'lost';
  if (c < 0 || c >= N || map.wall[c]) return 'wall';
  if (map.gateDist[c] <= 2) return 'gate';
  if (map.relic.includes(c)) return 'relic';
  if (h.b.some((b) => (b.cs ? b.cs.includes(c) : b.c === c))) return 'busy';
  if (h.labor < (k === CHU && !lie ? 0 : TOOLS[k].cost)) return 'labor';
  if (k === CHU && carveDir(map, h, c, lie) < 0) return 'dir';
  if (k === DA || k === CAY) {
    const list = prune(h, k).concat({ i: -1, k, c, t: 0, on: true });
    if (!connected(map, h, derive(map, h, true, list))) return 'seal';
  }
  return '';
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export class Sim {
  map: TombMap;
  h: Half;
  world: World;
  private wv = -1;
  private fieldKey = '';
  private field: Int16Array = new Int16Array(N);

  constructor(map: TombMap, h: Half) {
    this.map = map; this.h = h; this.world = derive(map, h);
  }

  private dirty() { this.h.wv++; this.refresh(); }
  refresh() {
    if (this.wv === this.h.wv) return;
    this.wv = this.h.wv;
    this.world = derive(this.map, this.h);
    this.fieldKey = '';
  }

  emit(k: string, e: Partial<Ev> = {}) {
    this.h.ev.push({ i: this.h.nev++, k, ...e });
    if (this.h.ev.length > 14) this.h.ev.shift();
  }
  private mark(k: string, v = 0) { this.h.marks.push([r2(this.h.t), k, v]); }

  private drop(b: Build) {
    const h = this.h;
    h.b = h.b.filter((o) => o !== b);
    h.s = h.s.filter((s) => s.b !== b.i);
    const l = h.log.find((o) => o.t1 < 0 && o.k === b.k && o.c === b.c);
    if (l) l.t1 = r2(h.t);
  }

  command(cmd: Cmd): Deny {
    const h = this.h;
    if (cmd.n <= h.ack) return '';
    h.ack = cmd.n;
    const lie = !!cmd.lie;
    const why = canBuild(this.map, h, cmd.k, cmd.c, lie);
    if (why) { this.emit('deny', { a: cmd.n }); return why; }
    const same = h.b.filter((b) => b.k === cmd.k);
    if (same.length >= TOOLS[cmd.k].cap) this.drop(same[0]);
    const b: Build = { i: h.nid++, k: cmd.k, c: cmd.c, t: r2(h.t), on: false };
    if (b.k === NUOC) b.cs = riverCells(this.map, h, b.c);
    if (b.k === CHU) { b.lie = lie; b.d = carveDir(this.map, h, b.c, lie); }
    h.labor -= b.k === CHU && !lie ? 0 : TOOLS[b.k].cost;
    h.b.push(b); h.built++;
    h.log.push({ k: b.k, c: b.c, cs: b.cs, lie: b.lie, d: b.d, t0: r2(h.t), t1: -1 });
    this.emit('build', { a: b.k, x: cx(b.c) + 0.5, y: cy(b.c) + 0.5 });
    this.dirty();
    return '';
  }

  private thiefCell() {
    const t = this.h.th;
    return cell(Math.max(0, Math.min(W - 1, Math.floor(t.x))), Math.max(0, Math.min(H - 1, Math.floor(t.y))));
  }

  /** Nếu kẻ trộm đang đứng trong khối đặc, đẩy ra ô trống gần nhất còn thông với cửa mộ. */
  private unstick() {
    const t = this.h.th, c = this.thiefCell();
    if (!this.world.solid[c]) return;
    const d = bfs(this.world.solid, [this.map.gate]);
    let best = -1, bd = 1e9;
    for (let n = 0; n < N; n++) {
      if (d[n] < 0) continue;
      const q = (cx(n) + 0.5 - t.x) ** 2 + (cy(n) + 0.5 - t.y) ** 2;
      if (q < bd) { bd = q; best = n; }
    }
    if (best >= 0) { t.x = cx(best) + 0.5; t.y = cy(best) + 0.5; }
  }

  /** Lịch sử vừa đổi: nếu mọi lối bị bịt thì khối mới nhất tự sụp. */
  private reconcile() {
    const h = this.h;
    this.dirty();
    for (let guard = 0; guard < 12 && !connected(this.map, h, this.world); guard++) {
      const b = [...h.b].reverse().find((o) => (o.k === DA || o.k === CAY) && activeBuild(h, o) && o.on);
      if (!b) break;
      this.drop(b);
      this.dirty();
    }
    this.unstick();
  }

  private arm(b: Build) {
    const h = this.h, t = h.th, tc = this.thiefCell();
    b.on = true;
    this.dirty();
    if (!activeBuild(h, b)) return;
    if (b.k === DA || b.k === CAY) {
      this.unstick();
      const d = bfs(this.world.solid, [this.map.gate]);
      if (!connected(this.map, h, this.world) || d[this.thiefCell()] < 0) {
        h.labor = Math.min(LABOR_MAX, h.labor + TOOLS[b.k].cost);
        this.drop(b); this.dirty();
        this.emit('fizzle', { x: cx(b.c) + 0.5, y: cy(b.c) + 0.5 });
        return;
      }
    }
    if (b.k === GO && tc === b.c) t.skip = b.i;
    if (b.k === RAN) for (let j = 0; j < 2; j++) h.s.push({ i: h.nid++, b: b.i, x: cx(b.c) + 0.5, y: cy(b.c) + 0.5, to: b.c, m: 0, w: 1.2 + j * 0.5 });
    this.emit('arm', { a: b.k, x: cx(b.c) + 0.5, y: cy(b.c) + 0.5 });
  }

  private knock(cause: number) {
    const h = this.h, t = h.th;
    if (t.down > 0 || t.inv > 0) return;
    t.down = DOWN_TIME; t.gl = 0; t.torch = false; t.mv = false; t.on = 0; t.ont = 0; t.di = -1; t.dp = 0;
    h.downs++;
    const had = h.a.filter((s) => s === 1).length;
    this.emit('down', { a: cause, b: had, x: t.x, y: t.y });
    this.mark('down', cause);
    if (had) {
      h.a = h.a.map((s) => (s === 1 ? 0 : s));
      this.emit('restore');
      this.reconcile();
    }
  }

  tick(dt: number, inp: Input) {
    const h = this.h, t = h.th;
    if (h.done) return;
    const before = h.t;
    h.t += dt;
    if (before < 0 && h.t >= 0) this.emit('go');
    if (before < RAID - LAST && h.t >= RAID - LAST) this.emit('last');

    const lost = h.a.filter((s) => s === 2).length;
    const rate = LABOR_RATE * (1 + LOST_TOOL_BOOST * lost) * (h.t >= RAID - LAST ? 2 : 1);
    if (h.t > -PREP + 1) h.labor = Math.min(LABOR_MAX, h.labor + rate * dt);

    for (const b of [...h.b]) {
      if (!b.on && h.t - b.t >= ARM) this.arm(b);
      if (b.rd !== undefined && h.t - b.rd > 8) { this.drop(b); this.dirty(); }
    }
    this.refresh();
    if (h.t < 0) return;

    this.moveThief(dt, inp);
    this.moveSnakes(dt);

    const step = Math.floor(h.t * 2);
    if (step > Math.floor(before * 2) || before < 0) {
      const p = (v: number, n: number) => Math.max(0, Math.min(1295, Math.round((v / n) * 1295))).toString(36).padStart(2, '0');
      h.path += p(t.x, W) + p(t.y, H) + (t.down > 0 ? 2 : t.torch ? 1 : 0);
    }
    if (h.t >= RAID) { h.t = RAID; h.done = 'time'; this.emit('end'); }
  }

  private moveThief(dt: number, inp: Input) {
    const h = this.h, t = h.th, w = this.world;
    if (t.inv > 0) t.inv = Math.max(0, t.inv - dt);
    if (t.down > 0) {
      t.down -= dt;
      if (t.down <= 0) {
        t.down = 0; t.x = this.map.spawn.x; t.y = this.map.spawn.y; t.fuel = 1; t.inv = 1.5; t.torch = true; t.skip = 0; t.wet = false;
        this.emit('rise', { x: t.x, y: t.y });
      }
      return;
    }
    const tc0 = this.thiefCell();
    if (inp.torch !== undefined && inp.torch !== t.torch) {
      if (!inp.torch) { t.torch = false; this.emit('torch', { a: 0 }); }
      else if (!w.water[tc0] && t.fuel > 0.06) { t.torch = true; this.emit('torch', { a: 1, x: t.x, y: t.y }); }
      else this.emit('nofire');
    }
    if (inp.glass && t.gl <= 0 && t.gn > 0) { t.gn--; t.gl = GLASS_TIME; this.emit('glass', { x: t.x, y: t.y }); this.mark('glass'); }
    if (t.gl > 0) t.gl = Math.max(0, t.gl - dt);

    if (map_dist(this.map, tc0) <= 1) t.fuel = Math.min(1, t.fuel + dt / 1.5);
    else if (t.torch) t.fuel = Math.max(0, t.fuel - dt * TORCH_BURN);
    else t.fuel = Math.min(1, t.fuel + dt * TORCH_REST);
    if (t.torch && t.fuel <= 0) { t.torch = false; this.emit('burnt'); }

    const carry = h.a.filter((s) => s === 1).length;
    let sp = THIEF_SPEED * Math.max(0.5, 1 - CARRY_SLOW * carry);
    if (w.water[tc0]) sp *= 0.5;
    else if (w.root[tc0] || w.crack[tc0]) sp *= 0.7;
    let mx = inp.x, my = inp.y;
    const mag = Math.hypot(mx, my);
    t.mv = mag > 0.12;
    if (t.mv) {
      if (mag > 1) { mx /= mag; my /= mag; }
      t.a = Math.atan2(my, mx);
      const steps = 2;
      for (let s = 0; s < steps; s++) this.slide((mx * sp * dt) / steps, (my * sp * dt) / steps);
    }

    const tc = this.thiefCell();
    const wet = !!w.water[tc];
    if (wet && !t.wet) { this.emit('splash', { x: t.x, y: t.y }); if (t.torch) { t.torch = false; this.emit('douse'); } }
    t.wet = wet;

    // Sàn gỗ mục
    const wood = h.b.find((b) => b.k === GO && b.on && b.c === tc && activeBuild(h, b));
    if (t.skip && (!wood || wood.i !== t.skip)) t.skip = 0;
    if (t.on && (!wood || wood.i !== t.on)) {
      const old = h.b.find((b) => b.i === t.on);
      if (old && activeBuild(h, old)) { this.emit('crumble', { x: cx(old.c) + 0.5, y: cy(old.c) + 0.5 }); this.drop(old); this.dirty(); }
      t.on = 0; t.ont = 0;
    }
    if (wood && t.skip !== wood.i) {
      if (t.on !== wood.i) { t.on = wood.i; t.ont = 0; this.emit('creak', { x: t.x, y: t.y }); }
      t.ont += dt;
      if (t.ont > 0.28) {
        this.emit('crumble', { x: cx(wood.c) + 0.5, y: cy(wood.c) + 0.5 });
        this.drop(wood); this.dirty(); this.knock(GO);
        return;
      }
    }

    // Chữ khắc
    for (const b of h.b) {
      if (b.k !== CHU || !b.on || b.rd !== undefined || !activeBuild(h, b)) continue;
      if (Math.hypot(cx(b.c) + 0.5 - t.x, cy(b.c) + 0.5 - t.y) > 1.05) continue;
      b.rd = r2(h.t);
      if (!b.lie) h.labor = Math.min(LABOR_MAX, h.labor + TRUTH_REWARD);
      this.emit('read', { a: b.lie ? 1 : 0, b: b.d, x: cx(b.c) + 0.5, y: cy(b.c) + 0.5 });
      h.wv++; this.refresh();
    }

    // Đào cổ vật
    const at = this.map.relic.findIndex((c, i) => h.a[i] === 0 && Math.hypot(cx(c) + 0.5 - t.x, cy(c) + 0.5 - t.y) < 0.6);
    if (at !== t.di) { t.di = at; t.dp = 0; if (at >= 0) this.emit('dig', { a: at, x: t.x, y: t.y }); }
    if (at >= 0) t.dp += dt / DIG;
    if (at >= 0 && t.dp >= 1) {
      const i = at;
      t.di = -1; t.dp = 0;
      h.a[i] = 1;
      this.emit('erase', { a: i, x: t.x, y: t.y });
      this.mark('erase', i);
      this.reconcile();
    }

    // Ra tới cửa mộ
    if (tc === this.map.gate && h.a.includes(1)) {
      const gain = h.t >= RAID - LAST ? 2 : 1;
      let n = 0;
      h.a.forEach((s, i) => {
        if (s !== 1) return;
        h.a[i] = 2; h.pts += gain; n += gain;
        for (const b of h.b.filter((o) => o.k === i)) this.drop(b);
        this.mark('bank', i);
      });
      h.lb = r2(h.t);
      this.emit('bank', { a: n, x: t.x, y: t.y });
      this.dirty();
      if (h.a.every((s) => s === 2)) { h.pts += CLEAR_BONUS; h.done = 'clear'; this.emit('end'); }
    }
  }

  private slide(dx: number, dy: number) {
    const t = this.h.th, solid = this.world.solid;
    t.x += dx; t.y += dy;
    for (let pass = 0; pass < 2; pass++) {
      const gx = Math.floor(t.x), gy = Math.floor(t.y);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const x = gx + i, y = gy + j;
        if (inside(x, y) && !solid[cell(x, y)]) continue;
        const px = Math.max(x, Math.min(x + 1, t.x)), py = Math.max(y, Math.min(y + 1, t.y));
        const ex = t.x - px, ey = t.y - py, d = Math.hypot(ex, ey);
        if (d >= THIEF_R || d === 0) continue;
        t.x = px + (ex / d) * THIEF_R; t.y = py + (ey / d) * THIEF_R;
      }
    }
    t.y = Math.min(t.y, H - THIEF_R);
  }

  private moveSnakes(dt: number) {
    const h = this.h, t = h.th, w = this.world;
    if (!h.s.length || h.a[RAN] !== 0) return;
    const tc = this.thiefCell(), key = tc + ':' + h.wv;
    if (key !== this.fieldKey) { this.fieldKey = key; this.field = bfs(w.solid, [tc]); }
    const f = this.field, hunt = t.down <= 0 && t.inv <= 0;
    for (const s of h.s) {
      if (s.w > 0) { s.w -= dt; continue; }
      const nest = h.b.find((b) => b.i === s.b);
      if (!nest) continue;
      const sc = cell(Math.floor(s.x), Math.floor(s.y));
      const dist = Math.hypot(s.x - t.x, s.y - t.y);
      const scared = hunt && t.torch && dist < 3;
      const home = Math.abs(cx(sc) - cx(nest.c)) + Math.abs(cy(sc) - cy(nest.c));
      const was = s.m;
      s.m = scared ? 2 : hunt && f[sc] >= 0 && f[sc] <= 6 && home <= 8 && !(t.torch && dist < 3.6) ? 1 : 0;
      if (s.m === 1 && was !== 1) this.emit('hiss', { x: s.x, y: s.y });
      const tx = cx(s.to) + 0.5, ty = cy(s.to) + 0.5;
      const sp = (s.m === 1 ? 2.35 : s.m === 2 ? 2.5 : 0.9) * dt;
      const dx = tx - s.x, dy = ty - s.y, d = Math.hypot(dx, dy);
      if (d <= sp || w.solid[s.to]) {
        if (!w.solid[s.to]) { s.x = tx; s.y = ty; }
        const at = w.solid[s.to] ? sc : s.to;
        const opts: number[] = [];
        for (let k = 0; k < 4; k++) {
          const n = cell(cx(at) + DX[k], cy(at) + DY[k]);
          if (!inside(cx(at) + DX[k], cy(at) + DY[k]) || w.solid[n] || n === this.map.gate) continue;
          opts.push(n);
        }
        if (!opts.length) { s.to = at; continue; }
        if (s.m === 1) s.to = opts.reduce((a, b) => ((f[b] < 0 ? 999 : f[b]) < (f[a] < 0 ? 999 : f[a]) ? b : a));
        else if (s.m === 2) s.to = opts.reduce((a, b) => (f[b] > f[a] ? b : a));
        else {
          const ok = opts.filter((n) => Math.abs(cx(n) - cx(nest.c)) + Math.abs(cy(n) - cy(nest.c)) <= 3);
          const from = ok.length ? ok : opts;
          s.to = from[(Math.random() * from.length) | 0];
        }
      } else { s.x += (dx / d) * sp; s.y += (dy / d) * sp; }
      if (hunt && !t.torch && dist < 0.46) { this.knock(RAN); return; }
    }
  }
}

const map_dist = (m: TombMap, c: number) => m.gateDist[c] < 0 ? 99 : m.gateDist[c];

export function decodePath(p: string): { x: number; y: number; s: number }[] {
  const out: { x: number; y: number; s: number }[] = [];
  for (let i = 0; i + 5 <= p.length; i += 5) {
    out.push({ x: (parseInt(p.slice(i, i + 2), 36) / 1295) * W, y: (parseInt(p.slice(i + 2, i + 4), 36) / 1295) * H, s: +p[i + 4] });
  }
  return out;
}
