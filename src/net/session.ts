import { Net, type Msg } from './transport.ts';
import { makeMap, type TombMap } from '../game/map.ts';
import { Sim, newHalf, canBuild, type Half, type Cmd, type Input, type Deny } from '../game/sim.ts';

export type Phase = 'lobby' | 'prep' | 'raid' | 'recap' | 'end';
const RANK: Record<Phase, number> = { lobby: 0, prep: 1, raid: 2, recap: 3, end: 4 };

export interface Result { pts: number; lb: number; downs: number; built: number; clear: boolean; got: number }
export interface Match {
  m: number; half: 0 | 1; phase: Phase; v: number;
  seed: number; first: 0 | 1; names: [string, string];
  res: Result[]; wins: [number, number];
  /** người được xử thắng vì đối thủ bỏ trận */
  walk: -1 | 0 | 1;
  h: Half | null;
}
export interface Peer { iid: string; slot: number; name: string; vis: boolean; man: boolean; rd: string; up: number; last: number; ver: number[]; bye: boolean }

export type Hold = '' | 'self' | 'manual' | 'peer-manual' | 'peer-hidden' | 'peer-lost' | 'alone' | 'sync';

const DEAD = 3200;
const now = () => performance.now();
const rid = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
export const newRoomCode = () => rid(6).toUpperCase();

const slim = (h: Half): Half => ({ ...h, log: [], path: '', marks: [] });

export interface Saved { room: string; slot: 0 | 1; at: number; S: Match }
const KEY = 'thienthu:tran';
export function lastSaved(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    if (!s || Date.now() - s.at > 6 * 3600e3 || s.S.phase === 'end' || s.S.phase === 'lobby') return null;
    return s;
  } catch { return null; }
}

export class Session {
  room: string;
  slot: 0 | 1;
  name: string;
  S: Match;
  map: TombMap | null = null;
  sim: Sim | null = null;
  net: Net;
  full = false;
  /** đã có ghế; người mới vào phải nghe ngóng trước để không tranh ghế người đang chơi */
  seated: boolean;
  private upAt = 0;
  private gone = false;
  peers = new Map<string, Peer>();
  man = false;
  rd = '';
  /** đếm ngược 3-2-1 còn lại; -1 là đang chạy, 0 là đang dừng */
  run = 0;
  goneAt = 0;
  onEvent: () => void = () => {};
  private born = now();
  private acc = 0;
  private pend: Cmd[] = [];
  private pendAt = 0;
  private cmdN = 0;
  private hbAt = 0;
  private frAt = 0;
  private fullAt = 0;
  private reqAt = 0;
  private fullWv = -1;
  private saveAt = 0;
  private snaps: { at: number; v: number; h: string }[] = [];
  private snapAt = 0;
  private timer: ReturnType<typeof setInterval>;
  private closed = false;
  private mapKey = '';

  constructor(room: string, creator: boolean, name: string) {
    this.room = room; this.name = name;
    this.slot = creator ? 0 : 1;
    this.S = { m: 0, half: 0, phase: 'lobby', v: creator ? 1 : 0, seed: 0, first: 1, names: ['', ''], res: [], wins: [0, 0], walk: -1, h: null };
    this.seated = this.restore() || creator;
    this.net = new Net(rid(10));
    this.net.onMsg = (m) => this.recv(m);
    if (new URLSearchParams(location.search).has('nortc')) this.net.noRtc = true;
    this.net.open(room);
    this.timer = setInterval(() => this.beat(), 150);
    document.addEventListener('visibilitychange', this.onVis);
    addEventListener('pagehide', this.onHide);
    addEventListener('pageshow', this.onShow);
  }

  // ---- lưu & khôi phục ----
  private restore(): boolean {
    let s: Saved | null = null;
    try {
      s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
      if (s?.room !== this.room) s = JSON.parse(localStorage.getItem(`${KEY}:${this.room}`) ?? 'null');
    } catch { /* bộ nhớ trình duyệt bị chặn */ }
    if (!s || s.room !== this.room) return false;
    this.slot = s.slot;
    this.adopt(s.S);
    return true;
  }
  save(force = false) {
    if (!this.seated || (!force && now() - this.saveAt < 1000)) return;
    this.saveAt = now();
    const d = JSON.stringify({ room: this.room, slot: this.slot, at: Date.now(), S: this.S } satisfies Saved);
    try {
      sessionStorage.setItem(KEY, d);
      localStorage.setItem(KEY, d);
      localStorage.setItem(`${KEY}:${this.room}`, d);
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith(KEY + ':') || k === `${KEY}:${this.room}`) continue;
        if (Date.now() - (JSON.parse(localStorage.getItem(k)!) as Saved).at > 6 * 3600e3) localStorage.removeItem(k);
      }
    } catch { /* hết chỗ hoặc chế độ riêng tư */ }
  }

  // ---- vai trò ----
  get thiefSlot(): 0 | 1 { return (this.S.half === 0 ? this.S.first : 1 - this.S.first) as 0 | 1; }
  get role(): 'thief' | 'king' { return this.slot === this.thiefSlot ? 'thief' : 'king'; }
  get playing() { return this.S.phase === 'prep' || this.S.phase === 'raid'; }
  /** Máy của Kẻ Trộm nắm mô phỏng để điều khiển không trễ; lúc ngoài trận thì chủ phòng nắm. */
  get auth() { return this.playing ? this.slot === this.thiefSlot : this.slot === 0; }
  get key() { return `${this.S.m}.${this.S.half}.${this.S.phase}`; }

  get peer(): Peer | null {
    // Ưu tiên người đang sống và ngồi lâu nhất; nếu không ai sống thì người vừa rời.
    const t = now(), live = (p: Peer) => !p.bye && t - p.last < DEAD;
    let b: Peer | null = null;
    for (const p of this.peers.values()) {
      if (p.slot !== 1 - this.slot) continue;
      if (!b || (live(p) !== live(b) ? live(p) : live(p) ? p.up > b.up : p.last > b.last)) b = p;
    }
    return b;
  }
  get peerHere() { const p = this.peer; return !!p && !p.bye && now() - p.last < DEAD; }

  /** Vì sao trận đang phải dừng. */
  hold(): Hold {
    if (document.visibilityState !== 'visible') return 'self';
    if (this.man) return 'manual';
    const p = this.peer;
    if (!p) return 'alone';
    if (p.bye || now() - p.last > DEAD) return 'peer-lost';
    if (!p.vis) return 'peer-hidden';
    if (p.man) return 'peer-manual';
    return '';
  }

  // ---- gửi ----
  private ver() { return [this.S.m, this.S.half, RANK[this.S.phase], this.S.v]; }
  private hb() {
    if (this.gone) return;
    this.hbAt = now();
    this.net.send({
      k: 'hb', s: this.seated ? this.slot : -1, nm: this.name, vis: document.visibilityState === 'visible', man: this.man, rd: this.rd,
      up: Math.round(now() - this.born), ver: this.ver(),
    }, 'all');
  }
  private sendFull() {
    this.fullAt = now();
    const S = this.S, keep = S.phase === 'recap';
    this.fullWv = S.h?.wv ?? -1;
    this.net.send({ k: 'full', S: S.h && !keep ? { ...S, h: slim(S.h) } : S, r: this.run });
  }
  private sendFrame() {
    const S = this.S, h = S.h!;
    this.frAt = now();
    const r = (v: number) => Math.round(v * 1000) / 1000;
    const th = { ...h.th, x: r(h.th.x), y: r(h.th.y), a: r(h.th.a), fuel: r(h.th.fuel), dp: r(h.th.dp), down: r(h.th.down), inv: r(h.th.inv), gl: r(h.th.gl), ont: r(h.th.ont) };
    this.net.send({
      k: 'fr', id: [S.m, S.half, RANK[S.phase]], v: S.v, t: r(h.t), l: r(h.labor), th,
      s: h.s.map((s) => [s.i, r(s.x), r(s.y), s.m, r(s.w), s.to, s.b]), a: h.a, p: h.pts, lb: h.lb, d: h.downs, ack: h.ack, wv: h.wv,
      ev: h.ev.slice(-6), r: this.run,
    }, 'fast');
  }

  private beat() {
    if (this.closed) return;
    const t = now();
    for (const [k, p] of this.peers) if (t - p.last > 20000 && k !== this.peer?.iid) this.peers.delete(k);
    if (t - this.hbAt > 450) this.hb();
    const p = this.peer;
    if (p && this.peerHere) {
      this.net.keepRtc(p.iid);
      if (this.behind(p.ver) && t - this.fullAt > 500) this.sendFull();
    }
    if (!this.seated) {
      if (!this.net.relayUp && !this.net.rtc) this.upAt = 0; else if (!this.upAt) this.upAt = t;
      if (this.upAt && t - this.upAt > 1100) this.trySeat();
      return;
    }
    if (this.pend.length && t - this.pendAt > 280) { this.pendAt = t; this.net.send({ k: 'cmd', l: this.pend }); }
    if (!this.playing) this.offstage();
    else if (this.auth && this.run !== -1 && t - this.frAt > 400 && this.S.h) this.sendFrame();
    this.save();
  }

  private behind(v: number[]) {
    const m = this.ver();
    for (let i = 0; i < 3; i++) if (v[i] !== m[i]) return v[i] < m[i];
    return m[3] - v[3] > (this.playing && this.run === -1 ? 90 : 0);
  }

  // ---- nhận ----
  private recv(m: Msg) {
    if (this.closed) return;
    if (m.k === 'hb') return this.onHb(m);
    if (!this.seated) return;
    const p = this.peers.get(m.f);
    if (!p || p.slot !== 1 - this.slot) return;
    p.last = now();
    if (m.k === 'bye') { p.bye = true; return; }
    p.bye = false;
    if (m.k === 'full') {
      const S = m.S as Match;
      const a = [S.m, S.half, RANK[S.phase], S.v], b = this.ver();
      let d = 0; for (let i = 0; i < 4 && !d; i++) d = a[i] - b[i];
      if (d > 0) this.adopt(S);
      if (d >= 0 && !this.auth) this.run = m.r;
      // hiệp vừa mở và mình là người cầm mô phỏng: vào luôn, không đếm ngược
      if (d > 0 && this.auth && S.phase === 'prep' && S.v === 1) this.run = -1;
    } else if (m.k === 'fr') this.onFrame(m);
    else if (m.k === 'cmd') { if (this.auth && this.playing && this.sim && this.run === -1) for (const c of m.l as Cmd[]) this.sim.command(c); }
    else if (m.k === 'req') { if (now() - this.fullAt > 120) this.sendFull(); }
  }

  private onHb(m: Msg) {
    const p: Peer = this.peers.get(m.f) ?? { iid: m.f, slot: m.s, name: '', vis: true, man: false, rd: '', up: 0, last: 0, ver: [0, 0, 0, 0], bye: false };
    p.slot = m.s; p.name = m.nm; p.vis = m.vis; p.man = m.man; p.rd = m.rd; p.up = m.up; p.last = now(); p.ver = m.ver; p.bye = false;
    this.peers.set(m.f, p);
    if (m.s === this.slot && this.seated) {
      // Trùng ghế: người ngồi trước giữ ghế.
      const mine = now() - this.born;
      if (p.up > mine || (p.up === mine && p.iid < this.net.iid)) { this.seated = false; this.trySeat(); }
    }
  }

  private trySeat() {
    const wait = this.full ? 10000 : DEAD;
    const live = (s: number) => [...this.peers.values()].some((p) => p.slot === s && !p.bye && now() - p.last < wait);
    const want = ([this.slot, 1 - this.slot] as (0 | 1)[]).find((s) => !live(s));
    if (want === undefined) { this.full = true; return; }
    this.slot = want; this.full = false; this.seated = true; this.born = now();
    this.hb();
  }

  private onFrame(m: Msg) {
    const S = this.S, h = S.h;
    if (this.auth || !h) return;
    const me = this.ver();
    if (m.id[0] !== me[0] || m.id[1] !== me[1]) return;
    if (m.id[2] !== me[2]) { if (m.id[2] > me[2] && this.playing && m.id[2] === 2) S.phase = 'raid'; else return; }
    this.run = m.r;
    if (m.v < S.v) return;
    S.v = m.v; h.t = m.t; h.labor = m.l; h.th = m.th; h.a = m.a; h.pts = m.p; h.lb = m.lb; h.downs = m.d; h.ack = m.ack;
    h.s = (m.s as number[][]).map((s) => ({ i: s[0], x: s[1], y: s[2], m: s[3], w: s[4], to: s[5], b: s[6] }));
    h.ev = m.ev;
    this.pend = this.pend.filter((c) => c.n > h.ack);
    if (m.wv !== h.wv && now() - this.reqAt > 200) { this.reqAt = now(); this.net.send({ k: 'req' }); }
  }

  private adopt(S: Match) {
    const old = this.S;
    if (S.h && old.h && !S.h.path && old.m === S.m && old.half === S.half) { S.h.log = old.h.log; S.h.path = old.h.path; S.h.marks = old.h.marks; }
    this.S = S;
    const key = `${S.m}.${S.half}`;
    if (S.h) {
      if (key !== this.mapKey) { this.map = makeMap(S.seed, S.half); this.mapKey = key; this.snaps = []; this.pend = []; this.run = 0; }
      this.sim = new Sim(this.map!, S.h);
      this.pend = this.pend.filter((c) => c.n > S.h!.ack);
      this.cmdN = Math.max(this.cmdN, S.h.ack);
    } else { this.sim = null; this.map = null; this.mapKey = ''; }
    this.onEvent();
  }

  // ---- ngoài trận ----
  ready(on = true) { this.rd = on ? this.key : ''; this.hb(); }
  get iReady() { return this.rd === this.key; }
  get peerReady() { return this.peer?.rd === this.key; }

  setFirst(f: 0 | 1) { if (this.slot === 0 && this.S.phase === 'lobby') { this.S.first = f; this.S.v++; this.sendFull(); } }

  private offstage() {
    if (!this.auth || !this.peerHere || !this.iReady || !this.peerReady) return;
    const S = this.S;
    const names = [...S.names] as [string, string];
    names[this.slot] = this.name; names[1 - this.slot] = this.peer!.name;
    const start = (m: number, half: 0 | 1, first: 0 | 1, seed: number, res: Result[]) => {
      const map = makeMap(seed, half);
      this.adopt({ m, half, phase: 'prep', v: 1, seed, first, names, res, wins: S.wins, walk: -1, h: newHalf(map) });
      this.run = -1;
      this.sendFull(); this.hb();
    };
    const seed = (crypto.getRandomValues(new Uint32Array(1))[0] % 1e6) + 1;
    if (S.phase === 'lobby') start(S.m + 1, 0, S.first, seed, []);
    else if (S.phase === 'end') start(S.m + 1, 0, (1 - S.first) as 0 | 1, seed, []);
    else if (S.phase === 'recap' && S.half === 0) start(S.m, 1, S.first, S.seed, S.res);
    else if (S.phase === 'recap') { this.finish(-1); this.sendFull(); this.hb(); }
  }

  private finish(walk: -1 | 0 | 1) {
    const S = { ...this.S, phase: 'end' as Phase, walk, v: this.S.v + 1 };
    const w = winner(S);
    S.wins = [...S.wins] as [number, number];
    if (w !== -1) S.wins[w]++;
    this.adopt(S);
  }

  /** Đối thủ bỏ trận quá lâu: người ở lại nhận thắng. */
  claim() {
    if (!this.playing && this.S.phase !== 'recap') return;
    this.finish(this.slot);
    this.S.v += 1e6;
    this.sendFull(); this.hb(); this.save(true);
  }

  // ---- lệnh của Vua ----
  build(k: number, c: number, lie: boolean): Deny {
    const S = this.S;
    if (this.role !== 'king' || !this.playing || !S.h || !this.map || this.run !== -1 || this.hold()) return 'over';
    // tính cả những lệnh đang bay tới máy kia
    const cost = this.pend.reduce((a, p) => a + (p.k === 0 && !p.lie ? 0 : [1, 1, 2, 3, 3, 4][p.k]), 0);
    const why = canBuild(this.map, { ...S.h, labor: S.h.labor - cost }, k, c, lie);
    if (why) return why;
    if (this.pend.some((p) => p.c === c)) return 'busy';
    this.cmdN = Math.max(this.cmdN, S.h.ack) + 1;
    this.pend.push({ n: this.cmdN, k, c, lie });
    this.pendAt = now();
    this.net.send({ k: 'cmd', l: this.pend });
    return '';
  }
  get pending() { return this.pend; }

  // ---- nhịp chính, gọi mỗi khung hình ----
  frame(dt: number, inp: Input): boolean {
    const S = this.S, why = this.playing ? this.hold() : '';
    if (why && why !== 'self' && why !== 'manual') { if (!this.goneAt) this.goneAt = now(); } else this.goneAt = 0;
    if (!this.playing) return false;
    if (!this.auth) return !why && this.run === -1;
    if (!S.h || !this.sim) return false;
    if (why) {
      if (this.run === -1 && why === 'peer-lost') this.rewind();
      if (this.run !== 0) { this.run = 0; this.save(true); }
      return false;
    }
    if (this.run === 0) this.run = 3;
    if (this.run > 0) {
      this.run -= dt;
      if (this.run <= 0) this.run = -1;
      if (now() - this.frAt > 100) this.sendFrame();
      return false;
    }
    this.acc = Math.min(0.25, this.acc + dt);
    const h = this.sim.h;
    let once = inp;
    while (this.acc >= 1 / 60) {
      this.acc -= 1 / 60;
      this.sim.tick(1 / 60, once);
      once = { x: inp.x, y: inp.y };
      S.v++;
      if (S.phase === 'prep' && h.t >= 0) { S.phase = 'raid'; this.sendFull(); }
      if (h.done) { this.endHalf(); return false; }
    }
    const t = now();
    if (t - this.snapAt > 500) { this.snapAt = t; this.snaps.push({ at: t, v: S.v, h: JSON.stringify(h) }); if (this.snaps.length > 10) this.snaps.shift(); }
    if (h.wv !== this.fullWv ? t - this.fullAt > 90 : t - this.fullAt > 5000) this.sendFull();
    if (t - this.frAt > (this.net.rtc ? 50 : 105)) this.sendFrame();
    return true;
  }

  /** Mất mạng chỉ được phát hiện sau vài giây: tua về đúng lúc còn nghe thấy đối thủ. */
  private rewind() {
    const last = this.peer?.last ?? 0;
    const s = [...this.snaps].reverse().find((o) => o.at <= last + 250) ?? this.snaps[0];
    if (!s || this.S.v - s.v < 45) return;
    this.S.v = s.v;
    this.S.h = JSON.parse(s.h);
    this.sim = new Sim(this.map!, this.S.h!);
    this.snaps = this.snaps.filter((o) => o.v <= s.v);
  }

  private endHalf() {
    const h = this.S.h!;
    const r: Result = { pts: h.pts, lb: h.lb, downs: h.downs, built: h.built, clear: h.done === 'clear', got: h.a.filter((s) => s === 2).length };
    const res = [...this.S.res]; res[this.S.half] = r;
    this.adopt({ ...this.S, phase: 'recap', v: this.S.v + 1, res });
    this.sendFull(); this.hb(); this.save(true);
  }

  private onVis = () => { this.hb(); if (document.visibilityState !== 'visible') this.save(true); };
  private onHide = () => { this.save(true); this.net.send({ k: 'bye' }, 'all'); this.gone = true; };
  private onShow = () => { this.gone = false; this.hb(); };

  leave() {
    if (this.closed) return;
    this.save(true);
    this.net.send({ k: 'bye' }, 'all');
    this.closed = true;
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onVis);
    removeEventListener('pagehide', this.onHide);
    removeEventListener('pageshow', this.onShow);
    try { sessionStorage.removeItem(KEY); } catch { /* bỏ qua */ }
    this.net.close();
  }
}

/** Ghế thắng, hoặc -1 nếu hòa tuyệt đối. */
export function winner(S: Match): -1 | 0 | 1 {
  if (S.walk >= 0) return S.walk;
  const a = S.res[0], b = S.res[1];
  if (!a || !b) return -1;
  const A = S.first, B = (1 - S.first) as 0 | 1;
  if (a.pts !== b.pts) return a.pts > b.pts ? A : B;
  if (a.pts === 0 || a.lb === b.lb) return -1;
  return a.lb < b.lb ? A : B;
}
