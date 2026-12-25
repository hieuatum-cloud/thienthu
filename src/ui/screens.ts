import qrcode from 'qrcode-generator';
import { TOOLS, RAID, LAST, DIG, GLASS_N, TRUTH_REWARD, CLEAR_BONUS } from '../game/rules.ts';
import { lastSaved, newRoomCode, winner, type Session } from '../net/session.ts';
import { $, el, esc, mmss } from './dom.ts';
import { TOOL_ICON } from './icons.ts';

const app = () => $('#app');
let name = '';
try { name = localStorage.getItem('thienthu:ten') ?? ''; } catch { /* bỏ qua */ }
const keep = (v: string) => { name = v.trim().slice(0, 16); try { localStorage.setItem('thienthu:ten', name); } catch { /* bỏ qua */ } return name || 'Khách'; };
export const roomFromUrl = () => (new URLSearchParams(location.search).get('p') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
export function setUrl(room: string) {
  const u = new URL(location.href); if (room) u.searchParams.set('p', room); else u.searchParams.delete('p');
  history.replaceState(null, '', u);
}
export const link = (room: string) => { const u = new URL(location.href); u.search = ''; u.hash = ''; u.searchParams.set('p', room); return u.href; };

export function home(go: (room: string, creator: boolean, name: string) => void) {
  const room = roomFromUrl(), sv = lastSaved();
  const box = el(`<main class="home">
    <header><h1>Thiên<br>Thu</h1><p class="tag">Một người là Vua đang xây lăng. Người kia là Kẻ Trộm Mộ, đến sau một nghìn năm.</p></header>
    <div class="acts">
      ${sv && sv.room !== room ? `<div class="resume"><div><b>Trận đang dở</b><br><span class="note">Phòng ${esc(sv.room)}</span></div><button class="btn" data-a="resume">Chơi tiếp</button></div>` : ''}
      <div><label for="nm">Tên của bạn</label><input class="fld" id="nm" maxlength="16" autocomplete="nickname" placeholder="Để trống cũng được" value="${esc(name)}"></div>
      ${room
        ? `<button class="btn" data-a="join">Vào phòng ${esc(room)}</button><button class="btn alt" data-a="new">Tạo phòng khác</button>`
        : `<button class="btn" data-a="new">Tạo phòng</button><form class="row" data-f><input class="fld code-in" id="cd" maxlength="8" placeholder="Mã phòng" aria-label="Mã phòng" autocapitalize="characters" autocomplete="off" spellcheck="false"><button class="btn alt">Vào phòng</button></form>`}
      <button class="link" data-a="how">Cách chơi</button>
    </div></main>`);
  app().replaceChildren(box);
  const nm = () => keep($<HTMLInputElement>('#nm', box).value);
  box.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'new') go(newRoomCode(), true, nm());
    if (a === 'join') go(room, false, nm());
    if (a === 'resume') go(sv!.room, sv!.slot === 0, nm());
    if (a === 'how') how();
  });
  box.querySelector('[data-f]')?.addEventListener('submit', (e) => {
    e.preventDefault(); const i = $<HTMLInputElement>('#cd', box), v = i.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (v.length < 6) { i.focus(); i.placeholder = 'Mã gồm 6 ký tự'; i.value = ''; return; }
    go(v, false, nm());
  });
}

export function how() {
  const row = TOOLS.map((t) => `<div style="--c:${t.color}"><span style="color:${t.color}">${TOOL_ICON[t.id]}</span><p><b>${t.name}</b><span>${t.fate}</span><span class="note">Gắn với cổ vật: ${t.relic}</span></p><i>${t.cost}</i></div>`).join('');
  const s = el(`<div class="sheet solid"><section class="panel how">
    <h2>Cách chơi</h2>
    <p>Hai người ở cùng một lăng mộ nhưng cách nhau một nghìn năm. Vua xây gì, Kẻ Trộm thấy ngay thứ đó đã cũ đi nghìn năm. Mỗi hiệp ${RAID / 60} phút, hết hiệp thì đổi vai. Ai lấy được nhiều điểm hơn thì thắng.</p>
    <h3>Kẻ Trộm Mộ</h3>
    <ul><li>Đứng cạnh cổ vật ${String(DIG).replace('.', ',')} giây để đào, rồi mang ra <b>cửa mộ</b> phía nam mới có điểm.</li>
    <li><b>Đuốc</b> soi được bẫy và xua rắn, nhưng Vua sẽ thấy bóng ma của bạn. Đuốc cháy hết phải chờ hồi.</li>
    <li><b>Đồng hồ cát</b> dùng ${GLASS_N} lần mỗi hiệp: nhìn lại lăng mộ nghìn năm trước, bẫy lộ nguyên hình, chữ dối hiện màu đỏ.</li>
    <li>Bị hạ thì rơi hết cổ vật. Mang càng nhiều, chạy càng chậm.</li></ul>
    <h3>Vua</h3>
    <ul><li>Chọn công cụ rồi chạm vào lối đi để xây. Nhân công hồi dần.</li>
    <li>Bạn chỉ thấy Kẻ Trộm khi họ cầm đuốc hoặc đang đào.</li>
    <li>Khắc <b>lời thật</b> thì miễn phí, và được thưởng ${TRUTH_REWARD} nhân công khi Kẻ Trộm đọc. Khắc <b>lời dối</b> thì tốn 1.</li></ul>
    <h3>Xóa lịch sử</h3>
    <p>Mỗi cổ vật gắn với một công cụ của Vua. Khi nó bị lấy đi, Vua mất công cụ đó và mọi thứ từng xây bằng nó tan biến. Nếu Kẻ Trộm bị hạ trước khi ra tới cửa, tất cả trở lại.</p>
    <div class="tools-t">${row}</div>
    <h3>Phút cuối: mộ sập</h3>
    <p>${LAST} giây cuối, mỗi cổ vật mang ra được 2 điểm và nhân công của Vua hồi nhanh gấp đôi. Vét sạch 6 cổ vật được thưởng thêm ${CLEAR_BONUS} điểm và hiệp kết thúc ngay.</p>
    <p>Hòa điểm thì ai mang món cuối ra sớm hơn sẽ thắng.</p>
    <button class="btn" data-x>Đã hiểu</button></section></div>`);
  s.querySelector('[data-x]')!.addEventListener('click', () => s.remove());
  app().append(s);
}

export function qr(text: string) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="Mã QR vào phòng" shape-rendering="crispEdges"><path d="${d}" fill="#170806"/></svg>`;
}
export async function share(room: string, btn: HTMLElement) {
  const url = link(room), old = btn.textContent;
  const touch = matchMedia('(pointer: coarse)').matches;
  try {
    if (touch && navigator.share) { await navigator.share({ title: 'Thiên Thu', text: 'Vào trận Thiên Thu với mình', url }); return; }
    await navigator.clipboard.writeText(url); btn.textContent = 'Đã chép link';
  } catch (e) { if ((e as Error).name === 'AbortError') return; btn.textContent = url; }
  setTimeout(() => (btn.textContent = old), 2400);
}

/** Phòng chờ. Trả về hàm cập nhật, gọi mỗi khung hình. */
export function lobby(s: Session, leave: () => void) {
  const box = el(`<div class="sheet"><section class="panel">
    <div class="invite"><div class="stack"><label style="margin:0">Mã phòng</label><div class="code">${esc(s.room)}</div></div><div class="qr">${qr(link(s.room))}</div></div>
    <button class="btn alt" data-a="share">Gửi link mời</button>
    <div><label>Ai làm Kẻ Trộm trước?</label><div class="seats"></div></div>
    <button class="btn" data-a="ready"></button>
    <p class="note" data-n role="status"></p>
    <div class="row"><button class="link" data-a="how">Cách chơi</button><button class="link" data-a="leave">Rời phòng</button></div>
  </section></div>`);
  app().replaceChildren(box);
  box.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-a]'); if (!t) return;
    const a = t.dataset.a;
    if (a === 'share') share(s.room, t);
    if (a === 'ready') s.ready(!s.iReady);
    if (a === 'how') how();
    if (a === 'leave') leave();
    if (a === 's0' || a === 's1') s.setFirst(a === 's0' ? 0 : 1);
  });
  const t0 = performance.now(); let sig = '';
  return () => {
    const p = s.peerHere ? s.peer : null, up = s.net.relayUp, via = p ? s.net.via : '', late = performance.now() - t0 > 9000;
    const k = [s.slot, s.S.first, s.iReady, s.peerReady && !!p, p?.name, p?.vis, up > 0, via, late, s.full, s.seated].join('|');
    if (k === sig) return; sig = k;
    const names = [s.slot === 0 ? s.name : p?.name, s.slot === 1 ? s.name : p?.name];
    $('.seats', box).innerHTML = [0, 1].map((i) => {
      const me = i === s.slot, there = me || !!p, thief = s.S.first === i, rd = me ? s.iReady : !!p && s.peerReady;
      const st = !there ? 'Đang chờ người vào' : rd ? 'Sẵn sàng' : p || me ? 'Chưa sẵn sàng' : '';
      return `<button class="seat ${rd ? 'ok' : ''}" data-a="s${i}" ${s.slot ? 'disabled' : ''} aria-pressed="${thief}"><b>${there ? esc(names[i] ?? '') + (me ? ' (bạn)' : '') : 'Ghế trống'}</b><span style="color:${thief ? 'var(--xanh)' : 'var(--vang)'};font-weight:600">${thief ? 'Kẻ Trộm trước' : 'Vua trước'}</span><small>${st}</small></button>`;
    }).join('');
    const b = $<HTMLButtonElement>('[data-a=ready]', box);
    b.disabled = !p || s.full; b.textContent = !p ? 'Chờ đối thủ' : s.iReady ? 'Bỏ sẵn sàng' : 'Sẵn sàng';
    const n = $('[data-n]', box);
    n.className = 'note' + (s.full || (!up && late) ? ' warn' : '');
    n.textContent = s.full ? 'Phòng đã đủ hai người. Hãy tạo phòng khác.'
      : !up ? (late ? 'Chưa nối được máy chủ. Kiểm tra mạng, hoặc thử đổi giữa Wi-Fi và 4G.' : 'Đang nối máy chủ…')
      : !s.seated ? 'Đang tìm ghế trống…'
      : !p ? (s.slot === 1 && late ? `Chưa thấy ai trong phòng ${s.room}. Kiểm tra lại mã, hoặc gửi link để mời người khác vào.` : 'Phòng đã mở. Gửi link hoặc cho người kia quét mã.')
      : `${via === 'rtc' ? 'Hai máy đã nối thẳng với nhau.' : 'Hai máy nối qua trạm trung gian.'}${s.slot === 0 ? ' Chạm vào một ghế để chọn ai làm Kẻ Trộm trước.' : ' Chủ phòng chọn ai làm Kẻ Trộm trước.'}`;
  };
}

/** Bảng kết quả hiệp và chung cuộc. */
export function result(s: Session, leave: () => void) {
  const S = s.S, end = S.phase === 'end', w = end ? winner(S) : -1;
  const by = (slot: number) => S.res[slot === S.first ? 0 : 1];
  const me = s.slot, op = 1 - me, A = by(me), B = by(op);
  const nm = (i: number) => esc(i === me ? s.name : S.names[i] || s.peer?.name || 'Đối thủ');
  const v = (f: (r: NonNullable<typeof A>) => string | number) => [A ? f(A) : '–', B ? f(B) : '–'];
  const line = (l: string, a: (string | number)[]) => `<div><b>${a[0]}</b><span>${l}</span><b>${a[1]}</b></div>`;
  const title = !end ? 'Hết hiệp 1' : w === -1 ? 'Hòa tuyệt đối' : w === me ? 'Bạn thắng' : `${nm(op)} thắng`;
  const tie = end && S.walk < 0 && A && B && A.pts === B.pts && w !== -1;
  const box = el(`<div class="sheet solid"><section class="panel">
    <h2>${title}</h2>
    ${S.walk >= 0 && end ? `<p>${S.walk === me ? `${nm(op)} đã rời trận.` : 'Bạn rời trận quá lâu nên bị xử thua.'}</p>` : ''}
    ${tie ? '<p>Hòa điểm, nhưng món cuối cùng ra khỏi mộ sớm hơn.</p>' : ''}
    <div class="score"><span class="nm">${nm(me)}</span><span></span><span class="nm">${nm(op)}</span><span class="n ${w === me ? 'w' : ''}">${A ? A.pts : '–'}</span><span class="x">:</span><span class="n ${w === op ? 'w' : ''}">${B ? B.pts : '–'}</span></div>
    <div class="stats">${line('Cổ vật mang ra', v((r) => r.got + '/6'))}${line('Lần bị hạ', v((r) => r.downs))}${line('Món cuối ra lúc', v((r) => (r.pts ? mmss(r.lb) : '–')))}${line('Đã xây khi làm Vua', [B?.built ?? '–', A?.built ?? '–'])}${end ? line('Trận thắng trong phòng', [S.wins[me], S.wins[op]]) : ''}</div>
    ${!end ? `<p>Đổi vai. Hiệp 2 bạn là <b>${me === S.first ? 'Vua' : 'Kẻ Trộm Mộ'}</b>, lăng mộ lật gương so với hiệp 1.</p>` : ''}
    <button class="btn" data-a="ready"></button><p class="note" data-n role="status"></p>
    <button class="link" data-a="leave">Rời phòng</button></section></div>`);
  app().replaceChildren(box);
  box.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'ready') s.ready(!s.iReady); if (a === 'leave') leave();
  });
  return () => {
    const b = $('[data-a=ready]', box), n = $('[data-n]', box), t = s.iReady ? 'Đang chờ…' : end ? 'Đấu lại' : 'Vào hiệp 2';
    if (b.textContent !== t) b.textContent = t;
    const m = !s.peerHere ? 'Đối thủ đang vắng mặt. Trận sẽ đợi họ quay lại.' : s.peerReady && !s.iReady ? 'Đối thủ đã sẵn sàng.' : s.iReady ? 'Chờ đối thủ bấm sẵn sàng.' : '';
    if (n.textContent !== m) n.textContent = m;
  };
}
