import { W, H, N, TOOLS, CHU, GO, RAN, PREP, RAID, LAST, LABOR_MAX, TRUTH_REWARD, cx, cy } from '../game/rules.ts';
import { DENY_TEXT, canBuild, type Ev, type Input } from '../game/sim.ts';
import type { Session } from '../net/session.ts';
import type { View, Hover, Insets } from '../view/view.ts';
import { $, el, esc, txt, mmss } from './dom.ts';
import { TOOL_ICON, TORCH, GLASS, PAUSE, ARROW } from './icons.ts';
import { play, buzz } from '../audio.ts';

const DIRS = ['bắc', 'đông', 'nam', 'tây'];
const RING = (c: string) => `<svg class="ring" viewBox="0 0 78 78"><circle cx="39" cy="39" r="37" stroke="${c}" pathLength="100" stroke-dasharray="100 100"/></svg>`;

export class Hud {
  root: HTMLElement; ses: Session; view: View; role: 'king' | 'thief';
  tool = GO; lie = true; hover: Hover | null = null;
  private keys = new Set<string>(); private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  private wantTorch: boolean | null = null; private wantGlass = false;
  private lastEv: number; private toasts: { e: HTMLElement; t: number }[] = [];
  private chips: HTMLElement[] = []; private ins: Insets = { t: 0, r: 0, b: 0, l: 0 }; private insAt = 0;
  private off = new AbortController(); private hissed = false; private lastSec = -99; private stepT = 0;

  constructor(ses: Session, view: View) {
    this.ses = ses; this.view = view; this.role = ses.role;
    this.lastEv = Math.max(0, ...(ses.S.h?.ev.map((e) => e.i) ?? []));
    const r = (this.root = $('#hud')); r.hidden = false; r.dataset.role = this.role;
    const relics = TOOLS.map((t) => `<i style="--c:${t.color}" title="${t.relic}">${TOOL_ICON[t.id]}</i>`).join('');
    r.innerHTML = `<div class="vig"></div><div class="chips"></div>
      <div class="top"><div class="who"><b>${this.role === 'king' ? 'Vua' : 'Kẻ Trộm Mộ'}</b><span data-w></span></div><div class="clock"><span data-t></span><small data-s></small></div><div class="right"><div class="pts"><span data-p>0</span><small>điểm</small></div><button class="ic" data-pause aria-label="Tạm dừng">${PAUSE}</button></div></div>
      <div class="relics">${relics}</div>
      ${this.role === 'king' ? `<div class="king"><div class="labor"><span>Nhân công <b data-l></b></span><div class="pips">${'<i></i>'.repeat(LABOR_MAX)}</div></div>
        <div class="hint" data-h></div>
        <div class="tools">${TOOLS.map((t) => `<button class="tool" data-k="${t.id}" style="--c:${t.color}" aria-pressed="false">${TOOL_ICON[t.id]}<span class="nm">${t.name}</span><span class="fate">${t.fate}</span><span class="cost">${t.cost}</span><span class="cap"></span></button>`).join('')}</div></div>`
      : `<div class="pad idle"><i></i></div><div class="acts2"><button class="act small" data-g aria-label="Đồng hồ cát">${GLASS}<span class="n"></span><kbd>Q</kbd></button><button class="act" data-f aria-label="Đuốc">${RING('#ffb04a')}${TORCH}<kbd>Space</kbd></button></div><div class="hurt"><div><h2></h2><p></p></div></div>`}
      <div class="toast" role="status" aria-live="polite"></div>`;
    const chips = $('.chips', r);
    for (const t of TOOLS) { const c = el(`<div class="edge" style="--c:${t.color}">${TOOL_ICON[t.id]}</div>`); c.hidden = true; chips.append(c); this.chips.push(c); }
    const o = { signal: this.off.signal }, cv = $('#cv');
    if (this.role === 'king') {
      r.querySelectorAll<HTMLElement>('.tool').forEach((b) => b.addEventListener('click', () => this.select(+b.dataset.k!), o));
      $('[data-h]', r).addEventListener('click', (e) => { const l = (e.target as HTMLElement).closest<HTMLElement>('[data-lie]'); if (l) { this.lie = l.dataset.lie === '1'; this.hint(); play('tap'); } }, o);
      const over = (e: PointerEvent) => this.view.pick(e.clientX, e.clientY);
      let down = false;
      cv.addEventListener('pointerdown', (e) => { down = true; cv.setPointerCapture(e.pointerId); this.aim(over(e)); }, o);
      cv.addEventListener('pointermove', (e) => { if (down || e.pointerType === 'mouse') this.aim(over(e)); }, o);
      cv.addEventListener('pointerup', (e) => { if (!down) return; down = false; const c = over(e); this.place(c); if (e.pointerType !== 'mouse') this.hover = null; }, o);
      cv.addEventListener('pointercancel', () => { down = false; this.hover = null; }, o);
      cv.addEventListener('pointerleave', () => { if (!down) this.hover = null; }, o);
      this.select(GO, true);
    } else {
      const pad = $('.pad', r), nub = $('i', pad);
      const rest = () => { pad.classList.add('idle'); pad.style.left = `calc(86px + var(--sl))`; pad.style.top = 'auto'; pad.style.bottom = 'calc(-24px + 62px + 26px + var(--sb))'; nub.style.transform = ''; };
      rest();
      cv.addEventListener('pointerdown', (e) => {
        if (this.stick) return; cv.setPointerCapture(e.pointerId);
        this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
        pad.classList.remove('idle'); pad.style.left = e.clientX + 'px'; pad.style.top = e.clientY + 'px'; pad.style.bottom = 'auto';
      }, o);
      cv.addEventListener('pointermove', (e) => {
        const s = this.stick; if (!s || s.id !== e.pointerId) return;
        let dx = e.clientX - s.x, dy = e.clientY - s.y; const d = Math.hypot(dx, dy), R = 46;
        // cần điều khiển trôi theo ngón tay khi kéo quá xa
        if (d > R * 1.5) { const k = (d - R * 1.5) / d; s.x += dx * k; s.y += dy * k; pad.style.left = s.x + 'px'; pad.style.top = s.y + 'px'; dx = e.clientX - s.x; dy = e.clientY - s.y; }
        const q = Math.hypot(dx, dy) || 1, m = Math.min(1, q / R); s.dx = (dx / q) * m; s.dy = (dy / q) * m;
        nub.style.transform = `translate(${s.dx * R}px,${s.dy * R}px)`;
      }, o);
      const up = (e: PointerEvent) => { if (this.stick?.id === e.pointerId) { this.stick = null; rest(); } };
      cv.addEventListener('pointerup', up, o); cv.addEventListener('pointercancel', up, o);
      $('[data-f]', r).addEventListener('pointerdown', (e) => { e.preventDefault(); this.torch(); }, o);
      $('[data-g]', r).addEventListener('pointerdown', (e) => { e.preventDefault(); this.wantGlass = true; }, o);
    }
    addEventListener('keydown', (e) => {
      if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
      if (this.role === 'king') {
        const n = +e.key; if (n >= 1 && n <= 6) this.select(n - 1);
        if (e.code === 'KeyT') { this.lie = !this.lie; this.hint(); }
        return;
      }
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'KeyE') { e.preventDefault(); this.torch(); }
      if (e.code === 'KeyQ' || e.code === 'KeyF') this.wantGlass = true;
      if (e.code.startsWith('Arrow')) e.preventDefault();
    }, o);
    addEventListener('keyup', (e) => this.keys.delete(e.code), o);
    addEventListener('blur', () => { this.keys.clear(); this.stick = null; }, o);
    $('[data-pause]', r).addEventListener('click', () => { ses.man = true; }, o);
  }
  destroy() { this.off.abort(); this.root.hidden = true; this.root.innerHTML = ''; }

  // ---- Vua ----
  private select(k: number, quiet = false) {
    const h = this.ses.S.h; if (h && h.a[k] !== 0) { this.say(DENY_TEXT.lost, 'bad'); play('deny'); return; }
    this.tool = k; if (!quiet) play('tap');
    this.root.querySelectorAll<HTMLElement>('.tool').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.k! === k)));
    this.hint();
  }
  private hint() {
    const h = $('[data-h]', this.root), t = TOOLS[this.tool];
    h.classList.toggle('plain', this.tool !== CHU);
    h.innerHTML = this.tool === CHU
      ? `<span>${this.lie ? 'Lời dối: chỉ về phía nguy hiểm. Tốn 1.' : `Lời thật: miễn phí, được ${TRUTH_REWARD} nhân công khi bị đọc.`}</span><span class="seg"><button data-lie="0" aria-pressed="${!this.lie}">Thật</button><button class="lie" data-lie="1" aria-pressed="${this.lie}">Dối</button></span>`
      : `<span>${t.fate}</span>`;
  }
  private aim(c: number) {
    const h = this.ses.S.h; if (c < 0 || !h || !this.ses.map) { this.hover = null; return; }
    if (this.hover?.c === c && this.hover.k === this.tool) return;
    this.hover = { c, k: this.tool, ok: canBuild(this.ses.map, h, this.tool, c, this.lie) === '' };
  }
  private place(c: number) {
    if (c < 0) return;
    const why = this.ses.build(this.tool, c, this.lie);
    if (why) { if (why !== 'over') { this.say(DENY_TEXT[why], 'bad'); play('deny'); buzz(40); } return; }
    play('build'); buzz(12); this.hover = null;
  }

  // ---- Kẻ trộm ----
  private torch() { const t = this.ses.S.h?.th; if (t) this.wantTorch = !(this.wantTorch ?? t.torch); }
  input(): Input {
    const k = this.keys, a = (...c: string[]) => (c.some((x) => k.has(x)) ? 1 : 0);
    let x = a('KeyD', 'ArrowRight') - a('KeyA', 'ArrowLeft'), y = a('KeyS', 'ArrowDown') - a('KeyW', 'ArrowUp');
    if (this.stick) { x = this.stick.dx; y = this.stick.dy; }
    const o: Input = { x, y };
    if (this.wantTorch !== null) { o.torch = this.wantTorch; this.wantTorch = null; }
    if (this.wantGlass) { o.glass = true; this.wantGlass = false; }
    return o;
  }

  // ---- thông báo ----
  say(html: string, cls = '', sec = 2.6) {
    const box = $('.toast', this.root); if (!box) return;
    if (this.toasts.some((t) => t.e.innerHTML === html)) return;
    if (cls.includes('big')) for (const t of this.toasts.splice(0)) t.e.remove();
    if (this.toasts.length > 1) this.toasts.shift()!.e.remove();
    const e = el(`<div class="${cls}">${html}</div>`); box.append(e); this.toasts.push({ e, t: sec });
  }
  private on(e: Ev) {
    const king = this.role === 'king', T = TOOLS[e.a ?? 0], v = this.view;
    if (king && ['splash', 'creak', 'douse', 'burnt', 'nofire', 'torch', 'hiss', 'rise', 'crumble'].includes(e.k)) {
      if (e.k === 'crumble') { v.event(e); play('crumble'); } return;
    }
    if (!king && ['build', 'arm', 'deny', 'fizzle'].includes(e.k)) {
      if (e.k === 'fizzle') return;
      const t = this.ses.S.h!.th, d = Math.hypot((e.x ?? 0) - t.x, (e.y ?? 0) - t.y);
      if (e.k === 'build' && d < 5 && this.ses.S.h!.t > 0) { play('rift'); if (d < 2) buzz([20, 40, 20]); }
      return;
    }
    v.event(e);
    switch (e.k) {
      case 'go': this.say(king ? 'Cửa mộ đã mở<small>Kẻ Trộm đang vào lăng</small>' : 'Vào lăng<small>Đào cổ vật rồi mang ra cửa mộ phía nam</small>', 'big'); play('go'); buzz(60); break;
      case 'arm': play('arm'); break;
      case 'dig': if (king) this.say(`Có tiếng đào ở ${T.relic}`); play('dig'); break;
      case 'erase':
        this.say(king ? `${T.relic} bị lấy<small>${T.erased}</small>` : `Lấy được ${T.relic}<small>${T.erased}</small>`, king ? 'big bad' : 'big', 3.4);
        play('erase'); buzz([30, 30, 80]);
        if (king && this.tool === e.a) { const n = this.ses.S.h!.a.findIndex((s, i) => s === 0 && i !== e.a); if (n >= 0) this.select(n, true); }
        break;
      case 'restore': if (king) this.say('Lịch sử trở lại như cũ'); play('restore'); break;
      case 'down':
        play('down'); buzz([80, 40, 160]);
        if (king) this.say(`${e.a === RAN ? 'Kẻ Trộm bị rắn cắn' : 'Kẻ Trộm sập sàn gỗ'}<small>${e.b ? `Rơi lại ${e.b} cổ vật` : 'Phải quay về cửa mộ'}</small>`, 'big');
        else { txt($('.hurt h2', this.root), e.a === RAN ? 'Rắn cắn trong bóng tối' : 'Sàn mục sập dưới chân'); txt($('.hurt p', this.root), e.b ? 'Cổ vật rơi hết, lịch sử trở lại như cũ.' : 'Bạn tỉnh lại ở cửa mộ.'); }
        break;
      case 'bank': this.say(king ? `Kẻ Trộm được ${e.a} điểm<small>Công cụ đã mất vĩnh viễn, nhân công hồi nhanh hơn</small>` : `+${e.a} điểm<small>Vua mất hẳn công cụ này</small>`, king ? 'big bad' : 'big', 3); play('bank'); buzz(120); break;
      case 'read':
        play('read');
        if (king) this.say(e.a ? 'Kẻ Trộm vừa đọc lời dối' : `Kẻ Trộm đọc lời thật: +${TRUTH_REWARD} nhân công`);
        else this.say(`<span class="arw" style="transform:rotate(${(e.b ?? 0) * 90}deg)">${ARROW}</span><span>Chữ khắc: “Lối ${DIRS[e.b ?? 0]} an toàn.”</span>`, '', 4);
        break;
      case 'glass': play('glass'); if (king) this.say('Có kẻ từ tương lai đang nhìn lại', 'bad'); break;
      case 'last': this.say(`Mộ sập!<small>Mỗi cổ vật mang ra được 2 điểm. ${king ? 'Nhân công hồi gấp đôi.' : 'Còn 60 giây.'}</small>`, 'big', 4); play('last'); buzz([100, 60, 100, 60, 200]); break;
      case 'burnt': this.say('Đuốc cháy hết', 'bad'); play('douse'); break;
      case 'douse': this.say('Nước dập tắt đuốc', 'bad'); play('douse'); break;
      case 'nofire': this.say(this.ses.S.h!.th.wet ? 'Dưới nước không châm được đuốc' : 'Đuốc chưa đủ dầu', 'bad'); play('deny'); break;
      case 'torch': play(e.a ? 'torch' : 'douse'); break;
      case 'splash': play('splash'); break;
      case 'creak': play('creak'); buzz(50); break;
      case 'crumble': play('crumble'); break;
      case 'hiss': play('hiss'); buzz([30, 30, 30]); if (!this.hissed) { this.hissed = true; this.say('Rắn đang lao tới. Bật đuốc để xua!', 'bad'); } break;
    }
  }

  insets(): Insets {
    if (performance.now() - this.insAt < 300) return this.ins;
    this.insAt = performance.now();
    const t = $('.top', this.root).getBoundingClientRect(), land = innerWidth > innerHeight;
    if (this.role === 'king') {
      const k = $('.king', this.root).getBoundingClientRect(), q = $('.relics', this.root).getBoundingClientRect();
      this.ins = land ? { t: t.bottom + 2, r: innerWidth - k.left - 10, b: 10, l: 10 } : { t: q.bottom + 4, r: 6, b: innerHeight - k.top + 2, l: 6 };
    } else this.ins = { t: t.bottom + (land ? 0 : 30), r: 8, b: this.survey ? 24 : land ? 8 : 96, l: 8 };
    return this.ins;
  }
  private survey = false;

  update(dt: number, live: boolean, survey: boolean) {
    const S = this.ses.S, h = S.h; if (!h) return; const r = this.root; if (survey !== this.survey) { this.survey = survey; this.insAt = 0; }
    for (const e of h.ev) if (e.i > this.lastEv) { this.lastEv = e.i; this.on(e); }
    this.toasts = this.toasts.filter((t) => { t.t -= dt; if (t.t <= 0) { t.e.remove(); return false; } return true; });
    const prep = h.t < 0, left = prep ? -h.t : RAID - h.t, clk = $('.clock', r);
    txt($('[data-t]', r), mmss(left)); clk.classList.toggle('hot', !prep && left <= LAST);
    txt($('[data-s]', r), prep ? 'cửa mộ mở sau' : left <= LAST ? 'mộ sập, 2 điểm' : `hiệp ${S.half + 1}/2`);
    const sec = Math.ceil(left); if (live && sec !== this.lastSec) { this.lastSec = sec; if (sec <= 5 && sec > 0) play('tick'); }
    txt($('[data-w]', r), 'đấu với ' + (S.names[1 - this.ses.slot] || this.ses.peer?.name || 'đối thủ'));
    txt($('[data-p]', r), String(h.pts));
    r.querySelectorAll<HTMLElement>('.relics i').forEach((e, i) => { const c = 's' + h.a[i]; if (e.className !== c) e.className = c; });

    if (this.role === 'king') {
      txt($('[data-l]', r), String(Math.floor(h.labor)));
      r.querySelectorAll<HTMLElement>('.pips i').forEach((p, i) => p.style.setProperty('--v', String(Math.max(0, Math.min(1, h.labor - i)))));
      r.querySelectorAll<HTMLElement>('.tool').forEach((b, k) => {
        const n = h.b.filter((x) => x.k === k).length, cost = k === CHU && !this.lie ? 0 : TOOLS[k].cost;
        b.classList.toggle('poor', h.labor < cost); b.classList.toggle('lost', h.a[k] !== 0);
        txt($('.cap', b), h.a[k] === 2 ? 'mất' : `${n}/${TOOLS[k].cap}`); txt($('.cost', b), String(cost));
      });
      if (this.hover && this.ses.map) this.hover.ok = canBuild(this.ses.map, h, this.tool, this.hover.c, this.lie) === '', this.hover.k = this.tool;
    } else {
      const t = h.th, f = $('[data-f]', r), g = $('[data-g]', r);
      f.classList.toggle('on', t.torch); f.classList.toggle('off', !t.torch && (t.wet || t.fuel < 0.06)); $('.ring circle', f).setAttribute('stroke-dasharray', `${(t.fuel * 100).toFixed(1)} 100`);
      g.classList.toggle('off', t.gn === 0 && t.gl <= 0); g.classList.toggle('on', t.gl > 0); txt($('.n', g), String(t.gn));
      const hu = $('.hurt', r); hu.style.opacity = t.down > 0 ? String(Math.min(1, (5 - t.down) * 3, t.down * 2.5)) : '0';
      if (t.mv && live && h.t > 0 && t.down <= 0) { this.stepT -= dt; if (this.stepT <= 0) { this.stepT = 0.3; play('step'); } }
    }
    this.placeChips(h.a, survey);
  }

  private placeChips(a: number[], survey: boolean) {
    const m = this.ses.map; if (!m) return; const th = this.ses.S.h!.th, king = this.role === 'king';
    const x0 = this.ins.l + 24, x1 = innerWidth - this.ins.r - 24, y0 = this.ins.t + 24, y1 = innerHeight - (king ? this.ins.b : 30);
    const mx = innerWidth / 2, my = (y0 + y1) / 2;
    m.relic.forEach((c, i) => {
      const e = this.chips[i]; if (a[i] !== 0 || (!king && !survey && th.gl > 0.3)) { e.hidden = true; return; }
      const p = this.view.screen(cx(c) + 0.5, cy(c) + 0.5, king ? 1.5 : survey ? 0.7 : 1.35); let { x, y } = p, out = false;
      if (!king && !survey) {
        if (x < x0 || x > x1 || y < y0 || y > y1) { out = true; const dx = x - mx, dy = y - my, k = Math.min(Math.abs((dx < 0 ? x0 - mx : x1 - mx) / (dx || 1e-6)), Math.abs((dy < 0 ? y0 - my : y1 - my) / (dy || 1e-6))); x = mx + dx * k; y = my + dy * k; e.style.setProperty('--r', Math.atan2(dy, dx) + 'rad'); }
      }
      e.hidden = false; e.classList.toggle('in', !out);
      e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${out ? 0.9 : king ? 0.7 : 0.74})`;
    });
  }
}
export const mapBounds = { W, H, N, PREP };
