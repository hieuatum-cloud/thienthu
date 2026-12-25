import './style.css';
import { View, type Mode } from './view/view.ts';
import { makeMap } from './game/map.ts';
import { newHalf, decodePath, type Half, type Build } from './game/sim.ts';
import { TOOLS, RAID, CAY, DA, NUOC, RAN, GO, CHU, cell, cx, cy, W, H } from './game/rules.ts';
import { Session, lastSaved, type Hold } from './net/session.ts';
import { $, el, esc, txt, mmss } from './ui/dom.ts';
import { home, lobby, result, share, setUrl, roomFromUrl } from './ui/screens.ts';
import { Hud } from './ui/hud.ts';
import { drumTexture } from './view/textures.ts';
import { wake, play, mood, setMuted, isMuted, buzz } from './audio.ts';

const app = $('#app'), cover = $('#cover');
let view: View;
try { view = new View($('#cv') as unknown as HTMLCanvasElement); } catch (e) {
  app.innerHTML = '<div class="sheet solid"><div class="panel"><h2>Máy này chưa vẽ được 3D</h2><p>Trình duyệt đang tắt WebGL. Hãy bật tăng tốc phần cứng, hoặc mở bằng Chrome hay Safari mới hơn.</p></div></div>';
  throw e;
}
const resize = () => view.resize(innerWidth, innerHeight);
addEventListener('resize', resize); visualViewport?.addEventListener('resize', resize); resize();
for (const t of ['pointerdown', 'keydown', 'touchend']) addEventListener(t, wake, { passive: true });
document.addEventListener('gesturestart', (e) => e.preventDefault());

let ses: Session | null = null, hud: Hud | null = null, tick: (() => void) | null = null, stage = '';
let recap: { t: number; dur: number; path: ReturnType<typeof decodePath>; line: string; done: boolean } | null = null;
let lock: any = null;

// ---- cảnh nền màn hình chính ----
const demoMap = makeMap(11, 0);
const demo: Half = (() => {
  const h = newHalf(demoMap); let i = 1;
  const add = (k: number, x: number, y: number, cs?: number[]) => { if (!demoMap.wall[cell(x, y)]) h.b.push({ i: i++, k, c: cell(x, y), t: -99, on: true, cs, lie: false, d: 1 } as Build); };
  add(CAY, 5, 7); add(CAY, 11, 5); add(DA, 8, 11); add(NUOC, 7, 9, [cell(6, 9), cell(7, 9), cell(8, 9)]); add(RAN, 4, 9); add(CAY, 1, 9); add(DA, 3, 15); add(GO, 5, 13); add(CHU, 7, 7);
  h.t = 0; return h;
})();

function leave() {
  hud?.destroy(); hud = null; recap = null; tick = null; cover.replaceChildren(); pauseSig = '';
  ses?.leave(); ses = null; stage = ''; setUrl(''); lock?.release?.().catch(() => {}); lock = null;
  home(enter);
}
function enter(room: string, creator: boolean, name: string) {
  if (navigator.userActivation?.hasBeenActive !== false) wake(); play('tap');
  ses?.leave(); ses = new Session(room, creator, name); setUrl(room); stage = '';
}

function setStage() {
  const s = ses!, S = s.S, key = `${S.m}.${S.half}.${S.phase === 'raid' ? 'prep' : S.phase}.${s.role}.${s.slot}`;
  if (key === stage) return;
  stage = key; tick = null; recap = null; hud?.destroy(); hud = null; app.replaceChildren();
  if (S.phase === 'lobby') { tick = lobby(s, leave); return; }
  if (s.map) view.setMap(s.map);
  if (S.phase === 'prep' || S.phase === 'raid') {
    hud = new Hud(s, view);
    if (S.h!.t < 0) hud.say(s.role === 'king' ? 'Bạn là Vua<small>Xây bẫy trước khi cửa mộ mở</small>' : 'Bạn là Kẻ Trộm Mộ<small>Ghi nhớ lăng mộ và chỗ giấu cổ vật</small>', 'big', 6);
    play('go');
    (navigator as any).wakeLock?.request('screen').then((l: any) => (lock = l)).catch(() => {});
  } else if (S.phase === 'recap') startRecap();
  else { tick = result(s, leave); play(S.walk === s.slot ? 'win' : 'end'); }
}

// ---- tua lại một nghìn năm ----
function startRecap() {
  const s = ses!, h = s.S.h!, thief = s.S.names[s.thiefSlot];
  recap = { t: 0, dur: Math.max(7, Math.min(18, (h.t / RAID) * 18)), path: decodePath(h.path), line: '', done: false };
  const box = el(`<div class="recap"><span class="cap-l p">Thời Vua</span><span class="cap-l f">Nghìn năm sau</span>
    <div class="tl"><div class="line"></div><div class="bar"><i></i>${h.marks.filter((m) => m[1] !== 'glass').map((m) => `<u style="left:${(m[0] / h.t) * 100}%;background:${m[1] === 'down' ? '#ff6b4a' : TOOLS[m[2]].color}"></u>`).join('')}</div>
    <button class="btn">Xem kết quả</button></div></div>`);
  app.replaceChildren(box);
  const place = () => { const a = $('.cap-l.p', box), b = $('.cap-l.f', box), wide = innerWidth / (innerHeight - 200) > 0.95; a.style.cssText = `left:${wide ? '25%' : '16px'};top:calc(14px + var(--st));${wide ? 'transform:translateX(-50%)' : ''}`; b.style.cssText = wide ? 'left:75%;top:calc(14px + var(--st));transform:translateX(-50%)' : `left:16px;top:${(innerHeight - 130) / 2 + 8}px`; };
  place();
  const show = () => { if (!recap) return; recap.done = true; tick = result(s, leave); if (s.S.half) tick = finalStep(s); };
  $('.btn', box).addEventListener('click', show);
  const say = (m: [number, string, number]) => { const T = TOOLS[m[2]]; return `${mmss(m[0])}  ` + (m[1] === 'erase' ? `Lấy ${T.relic}. ${T.erased}.` : m[1] === 'bank' ? `${T.relic} ra khỏi mộ` : m[1] === 'glass' ? 'Đồng hồ cát lật ngược' : m[2] === RAN ? `${thief} bị rắn cắn` : `${thief} sập sàn gỗ`); };
  tick = () => {
    if (!recap || recap.done) return; const T = Math.min(1, recap.t / recap.dur) * h.t;
    const m = [...h.marks].reverse().find((q) => q[0] <= T); txt($('.line', box), m ? say(m) : `${thief} bước vào lăng mộ`);
    $('.bar i', box).style.transform = `scaleX(${T / h.t})`;
    if (recap.t > recap.dur + 1.2) show();
  };
}
/** Sau hiệp 2, xem xong tua lại thì cả hai cùng sang bảng chung cuộc, không cần bấm thêm. */
function finalStep(s: Session) {
  const box = el('<div class="sheet solid"><div class="panel"><h2>Tổng kết</h2><p class="note">Chờ người kia xem xong đoạn tua lại.</p><button class="link">Rời phòng</button></div></div>');
  $('.link', box).addEventListener('click', leave);
  app.replaceChildren(box);
  s.ready(true);
  return () => {};
}
function recapHalf(h: Half, T: number): Half {
  const a = [0, 0, 0, 0, 0, 0];
  for (const [t, k, v] of h.marks) { if (t > T) break; if (k === 'erase') a[v] = 1; if (k === 'bank') a[v] = 2; if (k === 'down') a.forEach((s, i) => { if (s === 1) a[i] = 0; }); }
  const b: Build[] = [];
  h.log.forEach((l, i) => { if (l.t0 <= T && (l.t1 < 0 || l.t1 > T)) b.push({ i: 1000 + i, k: l.k, c: l.c, cs: l.cs, lie: l.lie, d: l.d, t: l.t0, on: T - l.t0 > 1.5 || T >= h.t }); });
  return { ...h, t: T, b, s: [], a, th: { ...h.th, torch: false, down: 0, di: -1, gl: 0 } };
}

// ---- tạm dừng ----
let pauseSig = ''; let drum: HTMLCanvasElement | null = null;
function pause(s: Session, why: Hold) {
  const run = s.run, on = why !== '' || run !== -1;
  if (!on) { if (pauseSig) { cover.replaceChildren(); pauseSig = ''; } return; }
  const p = esc(s.S.names[1 - s.slot] || s.peer?.name || 'Đối thủ'), left = s.goneAt ? 60 - (performance.now() - s.goneAt) / 1000 : 60;
  const offline = why !== '' && !s.net.relayUp && !s.net.rtc, can = left <= 0 && !offline;
  const kind = why === '' ? (run > 0 ? 'count' : 'sync') : why;
  const sig = kind + (offline ? 'x' : '') + (can ? 'c' : '') + (isMuted() ? 'm' : '');
  if (sig !== pauseSig) {
    pauseSig = sig;
    if (kind === 'count') cover.replaceChildren(el('<div class="sheet" style="background:rgba(10,4,3,.55)"><div class="num" data-n role="timer"></div></div>'));
    else {
      const T: Record<string, [string, string]> = {
        manual: ['Tạm dừng', `${p} cũng đang dừng. Sân đấu được che lại cho công bằng.`],
        'peer-manual': [`${p} tạm dừng`, 'Trận đấu đứng yên cho tới khi họ chơi tiếp.'],
        'peer-hidden': [`${p} vừa rời màn hình`, 'Trận đấu đứng yên. Khi họ quay lại, trận tự tiếp tục.'],
        'peer-lost': [`${p} đã thoát`, `Trận đấu đứng yên. Họ mở lại link phòng ${esc(s.room)} là vào tiếp đúng chỗ này.`],
        alone: [`Đang chờ ${p}`, `Trận đấu đang dở. Họ mở lại link phòng ${esc(s.room)} là vào tiếp đúng chỗ này.`],
        sync: ['Đang nối lại', 'Hai máy đang khớp lại trận đấu.'],
      };
      let [h, b] = T[kind] ?? T.sync;
      if (offline) { h = 'Bạn đang mất mạng'; b = 'Trận đấu đứng yên. Có mạng lại là chơi tiếp.'; }
      const gone = kind === 'peer-lost' || kind === 'alone';
      const box = el(`<div class="pause"><div class="in"><h2>${h}</h2><p>${b}</p>
        ${kind === 'manual' ? `<button class="btn" data-a="go">Chơi tiếp</button><button class="btn alt" data-a="mute">${isMuted() ? 'Bật âm thanh' : 'Tắt âm thanh'}</button><button class="link" data-a="leave">Rời trận</button>`
        : offline || kind === 'sync' ? '<button class="link" data-a="leave">Rời trận</button>'
        : can ? `<button class="btn" data-a="wait">Chờ tiếp</button><button class="btn alt" data-a="claim">Nhận thắng</button>`
        : `<div class="bar"><i></i></div><p class="note" data-w></p>${gone ? '<button class="btn alt" data-a="share">Gửi lại link</button>' : ''}<button class="link" data-a="leave">Rời trận</button>`}</div></div>`);
      drum ??= drumTexture(900, '#170806', '#eab95c'); box.prepend(drum);
      box.addEventListener('click', (e) => {
        const t = (e.target as HTMLElement).closest<HTMLElement>('[data-a]'), a = t?.dataset.a;
        if (a === 'go') s.man = false; if (a === 'mute') { setMuted(!isMuted()); } if (a === 'leave') leave();
        if (a === 'wait') s.goneAt = performance.now(); if (a === 'claim') s.claim(); if (a === 'share') share(s.room, t!);
      });
      cover.replaceChildren(box);
    }
  }
  const n = cover.querySelector<HTMLElement>('[data-n]'); if (n) { const v = String(Math.max(1, Math.ceil(run))); if (n.textContent !== v) { n.textContent = v; play('tick'); buzz(15); } }
  const w = cover.querySelector<HTMLElement>('[data-w]'); if (w) { txt(w, `Bạn có thể nhận thắng sau ${Math.max(0, Math.ceil(left))} giây`); $('.bar i', cover).style.transform = `scaleX(${Math.max(0, left / 60)})`; }
}

// ---- vòng lặp ----
let last = performance.now();
function loop(now: number) {
  requestAnimationFrame(loop);
  const raw = Math.max(0, (now - last) / 1000), dt = Math.min(0.1, raw); last = now;
  if (!ses) { view.setMap(demoMap); view.setInsets({ t: 0, r: 0, b: 0, l: 0 }); view.render(dt, demo, 'title', { now: 0 }); mood(0.5, false); return; }
  setStage();
  const s = ses, inp = hud?.role === 'thief' ? hud.input() : { x: 0, y: 0 };
  const live = s.frame(Math.min(raw, 0.25), inp);
  setStage();
  if (s.playing && hud && s.S.h) {
    const why = s.hold(), h = s.S.h; pause(s, why);
    const survey = s.role === 'thief' && h.t < -4.5;
    const mode: Mode = s.role === 'king' ? 'king' : survey ? 'survey' : 'thief';
    hud.update(dt, live, survey);
    view.setInsets(hud.insets());
    const show = s.role === 'thief' && h.t < -2.6 ? { ...h, b: [], s: [] } : h;
    view.render(dt, show, mode, { now: h.t, hover: hud.hover });
    mood(live ? (h.t > RAID - 60 ? 1.6 : 0.8) : 0.2, s.role === 'thief');
    tick?.(); return;
  }
  pause(s, ''); if (pauseSig) { cover.replaceChildren(); pauseSig = ''; }
  tick?.();
  if (recap && s.S.h && s.map) {
    if (!recap.done) {
      recap.t += dt; const h = s.S.h, T = Math.min(1, recap.t / recap.dur) * h.t, i = Math.min(recap.path.length - 1, Math.floor(T * 2)), p = recap.path[i];
      const foot = app.querySelector('.tl')?.getBoundingClientRect(); view.setInsets({ t: 44, r: 6, b: foot ? innerHeight - foot.top + 6 : 120, l: 6 });
      view.render(dt * 2, recapHalf(h, T), 'recap', { now: T, trail: recap.path.slice(Math.max(0, i - 60), i + 1), ghost: p ? { x: p.x, y: p.y, r: 1 } : null });
    }
    return;
  }
  view.setMap(demoMap); view.setInsets({ t: 0, r: 0, b: 0, l: 0 }); view.render(dt, demo, 'title', { now: 0 }); mood(0.4, false);
}

// Mở lại link của một trận đang dở thì vào thẳng, không hỏi gì thêm.
const room = roomFromUrl();
let mine = lastSaved(); if (room && mine?.room !== room) { try { const s = JSON.parse(localStorage.getItem('thienthu:tran:' + room) ?? 'null'); mine = s && s.S.phase !== 'lobby' && s.S.phase !== 'end' && Date.now() - s.at < 6 * 3600e3 ? s : null; } catch { mine = null; } }
if (room && mine) enter(room, mine.slot === 0, mine.S.names[mine.slot] || 'Khách'); else home(enter);
requestAnimationFrame(loop);
if (import.meta.env.DEV) Object.assign(window, { tt: { get ses() { return ses; }, get hud() { return hud; }, view, cx, cy, W, H } });
