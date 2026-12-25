import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMap, bfs, type TombMap } from '../src/game/map.ts';
import { Sim, newHalf, canBuild, connected, derive, decodePath, carveDir } from '../src/game/sim.ts';
import { W, H, N, cell, cx, cy, DX, DY, GO, CAY, DA, NUOC, RAN, CHU, RAID, PREP, TOOLS } from '../src/game/rules.ts';

const mk = (seed = 7) => { const m = makeMap(seed, 0); const s = new Sim(m, newHalf(m)); return s; };
const run = (s: Sim, sec: number, inp = { x: 0, y: 0 }) => { for (let i = 0; i < sec * 30; i++) s.tick(1 / 30, inp); };
const show = (m: TombMap) => { let o = ''; for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) { const c = cell(x, y); const r = m.relic.indexOf(c); o += m.wall[c] ? '█' : r >= 0 ? r : c === m.gate ? 'G' : '·'; } o += '\n'; } return o; };
const free = (s: Sim, k: number, lie = false) => { for (let c = 0; c < N; c++) if (canBuild(s.map, s.h, k, c, lie) === '') return c; return -1; };

test('bản đồ: liên thông, đối xứng, 6 cổ vật khác chỗ', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const m = makeMap(seed, 0), m2 = makeMap(seed, 1);
    assert.equal(new Set(m.relic).size, 6);
    const d = bfs(m.wall, [m.gate]);
    for (const c of m.relic) assert.ok(d[c] >= 5, 'quá gần cửa');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) assert.equal(m.wall[cell(x, y)], m.wall[cell(W - 1 - x, y)]);
    for (let i = 0; i < 6; i++) assert.equal(m2.relic[i], cell(W - 1 - cx(m.relic[i]), cy(m.relic[i])));
  }
  console.log(show(makeMap(3, 0))); console.log(show(makeMap(11, 0)));
});

test('không bao giờ bịt kín được lăng', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const s = mk(seed); let n = 1;
    for (let c = 0; c < N; c++) for (const k of [DA, CAY]) { s.h.labor = 10; s.command({ n: n++, k, c }); run(s, 0.1); assert.ok(connected(s.map, s.h, derive(s.map, s.h, true))); }
  }
});

test('sàn gỗ sập khi đứng lại, cổ vật rơi về chỗ cũ', () => {
  const s = mk(); run(s, PREP + 0.1);
  s.h.labor = 10;
  const c = free(s, GO); s.command({ n: 1, k: GO, c }); run(s, 1.7);
  s.h.a[DA] = 1;
  s.h.th.x = cx(c) + 0.5; s.h.th.y = cy(c) + 0.5; run(s, 0.5);
  assert.ok(s.h.th.down > 0); assert.equal(s.h.a[DA], 0); assert.equal(s.h.downs, 1);
  run(s, 5.2); assert.equal(s.h.th.down, 0); assert.ok(s.h.th.y > H - 1);
});

test('nhấc cổ vật xóa lịch sử, mang ra cửa thì mất vĩnh viễn', () => {
  const s = mk(); run(s, PREP + 0.1); s.h.labor = 10;
  const c = free(s, DA); assert.equal(s.command({ n: 1, k: DA, c }), ''); run(s, 1.7);
  assert.equal(s.world.solid[c], 1);
  const r = s.map.relic[DA]; s.h.th.x = cx(r) + 0.5; s.h.th.y = cy(r) + 0.5; run(s, 1); assert.equal(s.h.a[DA], 0); run(s, 2.7);
  assert.equal(s.h.a[DA], 1); assert.equal(s.world.solid[c], 0); assert.equal(canBuild(s.map, s.h, DA, c), 'lost');
  s.h.th.x = s.map.spawn.x; s.h.th.y = s.map.spawn.y; run(s, 0.1);
  assert.equal(s.h.a[DA], 2); assert.equal(s.h.pts, 1); assert.equal(s.h.b.length, 0);
});

test('cây phá tường, gần nước thì to gấp đôi', () => {
  const s = mk(); run(s, 2); s.h.labor = 10;
  const c = free(s, NUOC); s.command({ n: 1, k: NUOC, c }); const river = s.h.b[0].cs!;
  s.h.labor = 10; let t = -1;
  for (const r of river) for (let k = 0; k < 4; k++) { const n = cell(cx(r) + DX[k], cy(r) + DY[k]); if (t < 0 && canBuild(s.map, s.h, CAY, n) === '') t = n; }
  if (t >= 0) { s.command({ n: 2, k: CAY, c: t }); run(s, 1.7); assert.equal(s.world.giant.size, 1); assert.ok(s.world.crack.some((v) => v)); }
});

test('nước dập đuốc và không cho châm lại; đuốc xua rắn', () => {
  const s = mk(); run(s, PREP + 0.1); s.h.labor = 10;
  const c = free(s, NUOC); s.command({ n: 1, k: NUOC, c }); run(s, 1.7);
  s.h.th.torch = true; s.h.th.x = cx(c) + 0.5; s.h.th.y = cy(c) + 0.5; run(s, 0.1); assert.equal(s.h.th.torch, false);
  s.tick(1 / 30, { x: 0, y: 0, torch: true }); assert.equal(s.h.th.torch, false);
  const q = mk(9); run(q, PREP + 0.1); q.h.labor = 10; const n = free(q, RAN); q.command({ n: 1, k: RAN, c: n }); run(q, 1.6);
  q.h.th.x = cx(n) + 0.5; q.h.th.y = cy(n) + 0.5; q.h.th.torch = true; run(q, 4); assert.equal(q.h.downs, 0);
  q.h.th.torch = false; run(q, 8); assert.equal(q.h.downs, 1);
});

test('chữ khắc: thật và dối chỉ khác hướng, đọc lời thật thì Vua được thưởng', () => {
  const s = mk(); run(s, PREP + 0.1); s.h.labor = 2;
  let c = -1; for (let i = 0; i < N && c < 0; i++) if (!canBuild(s.map, s.h, CHU, i, true) && !canBuild(s.map, s.h, CHU, i, false)) c = i;
  assert.notEqual(carveDir(s.map, s.h, c, true), carveDir(s.map, s.h, c, false));
  s.command({ n: 1, k: CHU, c, lie: false }); assert.ok(s.h.labor >= 2); run(s, 1.7);
  const l = s.h.labor; s.h.th.x = cx(c) + 0.5; s.h.th.y = cy(c) + 0.5; s.tick(1 / 30, { x: 0, y: 0 }); assert.ok(s.h.labor - l >= 2.9);
  run(s, 9); assert.equal(s.h.b.length, 0);
});

test('lệnh trùng chỉ chạy một lần, trạng thái qua JSON chạy tiếp y hệt', () => {
  const s = mk(); run(s, 3); s.h.labor = 10; const c = free(s, GO);
  s.command({ n: 1, k: GO, c }); s.command({ n: 1, k: GO, c }); assert.equal(s.h.b.length, 1);
  const s2 = new Sim(s.map, JSON.parse(JSON.stringify(s.h)));
  run(s, 20, { x: 0, y: -1 }); run(s2, 20, { x: 0, y: -1 });
  assert.deepEqual(s2.h.th, s.h.th); assert.equal(s2.h.t, s.h.t);
});

// Bot thô: chỉ để chắc rằng trận đấu không lệch hẳn về một phía, không thay cho người chơi thật.
function play(seed: number, eye: number, king: number) {
  const s = mk(seed); let n = 1, next = 0, torch = true; const R = Math.random;
  let last = cell(6, H - 2), side = 0;
  const pos = () => cell(Math.min(W - 1, Math.floor(s.h.th.x)), Math.min(H - 1, Math.floor(s.h.th.y)));
  while (!s.h.done) {
    const h = s.h, t = h.th;
    if (t.torch || t.di >= 0) last = pos();
    if (h.t > next) {
      next = h.t + 1 + R() * 2;
      const ks = [0, 1, 1, 1, 2, 3, 4, 4, 5, 5].filter((k) => h.a[k] === 0);
      const k = ks[(R() * ks.length) | 0];
      const goals = h.a.includes(1) && !h.a.includes(0) ? [s.map.gate] : s.map.relic.filter((_, i) => h.a[i] === 0).concat(h.a.includes(1) ? [s.map.gate] : []);
      const goal = goals[(R() * goals.length) | 0], f = bfs(s.world.solid, [goal]);
      if (k !== undefined) for (let i = 0; i < 12; i++) {
        let c = -1;
        if (R() < king) { c = last; const steps = 4 + ((R() * 5) | 0); for (let j = 0; j < steps; j++) for (let q = 0; q < 4; q++) { const x = cx(c) + DX[q], y = cy(c) + DY[q]; if (x >= 0 && y >= 0 && x < W && y < H && f[cell(x, y)] >= 0 && f[cell(x, y)] < f[c]) { c = cell(x, y); break; } } }
        else c = cell(1 + ((R() * 11) | 0), 1 + ((R() * 15) | 0));
        const lie = R() < 0.5;
        if (!canBuild(s.map, h, k, c, lie)) { s.command({ n: n++, k, c, lie }); break; }
      }
    }
    const carry = h.a.filter((x) => x === 1).length;
    const goals = carry >= 2 || (carry && h.t > 265) || !h.a.includes(0) ? [s.map.gate] : s.map.relic.filter((_, i) => h.a[i] === 0);
    const solid = s.world.solid.slice();
    for (const b of h.b) if (b.on && t.torch && (b.i * 37 % 100) / 100 < eye && Math.hypot(cx(b.c) + .5 - t.x, cy(b.c) + .5 - t.y) < 2.4 && b.k === GO) solid[b.c] = 1;
    const tc = pos(); solid[tc] = 0;
    let f = bfs(solid, goals); if (f[tc] < 0) f = bfs(s.world.solid, goals);
    let to = tc; for (let k = 0; k < 4; k++) { const x = cx(tc) + DX[k], y = cy(tc) + DY[k]; if (x < 0 || y < 0 || x >= W || y >= H) continue; const c = cell(x, y); if (f[c] >= 0 && f[c] < f[to]) to = c; }
    const dx = cx(to) + 0.5 - t.x, dy = cy(to) + 0.5 - t.y, d = Math.hypot(dx, dy) || 1;
    if (t.torch && t.fuel < 0.05) torch = false; if (!t.torch && t.fuel > 0.5) torch = true;
    // người thật chần chừ, nhìn đường: đi khoảng 75% thời gian
    side = (side + 1) % 40; const go = side < 30 ? 1 : 0;
    s.tick(1 / 20, { x: dx / d * go, y: dy / d * go, torch });
  }
  return s.h;
}
test('cân bằng thô bằng bot', () => {
  for (const [eye, king] of [[0, 0], [0.5, 0.3], [0.5, 0.7], [0.9, 0.7], [1, 0]]) {
    const r = Array.from({ length: 24 }, (_, i) => play(i + 1, eye, king));
    const avg = (f: (h: typeof r[0]) => number) => (r.reduce((a, h) => a + f(h), 0) / r.length).toFixed(1);
    console.log(`tinh mắt ${eye}, Vua khéo ${king}: điểm ${avg((h) => h.pts)}, bị hạ ${avg((h) => h.downs)}, xây ${avg((h) => h.built)}, hết lúc ${avg((h) => h.t)}s, vét sạch ${r.filter((h) => h.done === 'clear').length}/24 | ${r.map((h) => h.pts).sort((a, b) => a - b).join(' ')}`);
  }
  const h = play(5, 0.5, 0.7);
  console.log('JSON đủ:', JSON.stringify(h).length, 'JSON gọn:', JSON.stringify({ ...h, log: [], path: '', marks: [] }).length);
  assert.ok(decodePath(h.path).length > 60);
});
