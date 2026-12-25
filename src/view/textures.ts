import * as THREE from 'three';
import { W, H, cell, inside } from '../game/rules.ts';
import { rng, type TombMap } from '../game/map.ts';

type Ctx = CanvasRenderingContext2D;
const cv = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; };
export function tex(c: HTMLCanvasElement, wrap = false, mip = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.flipY = false;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  return t;
}
const shade = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16), f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

/** Mặt trống đồng: ngôi sao 14 cánh, vành răng cưa, vòng chim Lạc. */
export function drum(g: Ctx, R: number, ink: string, fill: string, line = 1, wear = 0, r = rng(5)) {
  g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
  g.fillStyle = fill; g.strokeStyle = ink; g.lineWidth = line;
  g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
  const ring = (q: number, w = 1) => { g.lineWidth = line * w; g.beginPath(); g.arc(0, 0, R * q, 0, 7); g.stroke(); };
  [0.99, 0.95, 0.83, 0.8, 0.56, 0.53, 0.43, 0.4].forEach((q, i) => ring(q, i % 2 ? 0.7 : 1.3));
  g.fillStyle = ink;
  g.beginPath();
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2 - Math.PI / 2, q = i % 2 ? 0.13 : 0.385; g.lineTo(Math.cos(a) * R * q, Math.sin(a) * R * q); }
  g.closePath(); g.fill();
  g.fillStyle = fill; g.beginPath(); g.arc(0, 0, R * 0.055, 0, 7); g.fill(); g.fillStyle = ink;
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, b = a + Math.PI / 60;
    g.beginPath(); g.moveTo(Math.cos(a) * R * 0.95, Math.sin(a) * R * 0.95); g.lineTo(Math.cos(b) * R * 0.84, Math.sin(b) * R * 0.84); g.lineTo(Math.cos(a + Math.PI / 30) * R * 0.95, Math.sin(a + Math.PI / 30) * R * 0.95); g.fill();
  }
  for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; g.beginPath(); g.arc(Math.cos(a) * R * 0.48, Math.sin(a) * R * 0.48, R * 0.014, 0, 7); g.fill(); }
  for (let i = 0; i < 8; i++) {
    g.save(); g.rotate((i / 8) * Math.PI * 2); g.translate(0, -R * 0.68); g.scale(R / 100, R / 100);
    bird(g); g.restore();
  }
  if (wear) {
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 90 * wear; i++) { const a = r() * 7, q = Math.sqrt(r()) * R; g.globalAlpha = r() * 0.7; g.beginPath(); g.arc(Math.cos(a) * q, Math.sin(a) * q, R * (0.01 + r() * 0.06), 0, 7); g.fill(); }
  }
  g.restore();
}
/** Chim Lạc bay, dài khoảng 44 đơn vị. */
export function bird(g: Ctx) {
  g.beginPath();
  g.moveTo(-24, 1); g.lineTo(-10, -2); g.quadraticCurveTo(-8, -7, -2, -6);
  g.lineTo(6, -4); g.quadraticCurveTo(0, 0, -7, 1); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(-3, -3); g.lineTo(9, -11); g.lineTo(12, -9); g.lineTo(6, 0); g.lineTo(14, 9); g.lineTo(10, 11); g.lineTo(-2, 2); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(5, -3); g.lineTo(24, -4); g.lineTo(20, 0); g.lineTo(24, 4); g.lineTo(5, 2); g.closePath(); g.fill();
}

function lotus(g: Ctx, x: number, y: number, r: number, n = 8) {
  for (let i = 0; i < n; i++) {
    g.save(); g.translate(x, y); g.rotate((i / n) * Math.PI * 2);
    g.beginPath(); g.moveTo(0, -r * 0.2); g.quadraticCurveTo(r * 0.38, -r * 0.6, 0, -r); g.quadraticCurveTo(-r * 0.38, -r * 0.6, 0, -r * 0.2); g.stroke();
    g.restore();
  }
}
function speck(g: Ctx, w: number, h: number, n: number, cols: string[], r: () => number, s = 3, a = 0.15) {
  for (let i = 0; i < n; i++) { g.globalAlpha = r() * a; g.fillStyle = cols[(r() * cols.length) | 0]; const q = 1 + r() * s; g.fillRect(r() * w, r() * h, q, q); }
  g.globalAlpha = 1;
}
function crackLine(g: Ctx, x: number, y: number, len: number, r: () => number) {
  let a = r() * 7; g.beginPath(); g.moveTo(x, y);
  for (let i = 0; i < 6; i++) { a += (r() - 0.5) * 1.3; x += Math.cos(a) * len; y += Math.sin(a) * len; g.lineTo(x, y); }
  g.stroke();
}
function moss(g: Ctx, x: number, y: number, R: number, r: () => number, cols = ['#4e7a45', '#3c6340', '#6b8f4e', '#2f5038']) {
  for (let i = 0; i < 26; i++) {
    const a = r() * 7, q = Math.sqrt(r()) * R;
    g.globalAlpha = 0.12 + r() * 0.3; g.fillStyle = cols[(r() * cols.length) | 0];
    g.beginPath(); g.arc(x + Math.cos(a) * q, y + Math.sin(a) * q, R * (0.08 + r() * 0.2), 0, 7); g.fill();
  }
  g.globalAlpha = 1;
}

export interface MapTextures { floorP: THREE.Texture; floorF: THREE.Texture; topP: THREE.Texture; topF: THREE.Texture }

export function bake(map: TombMap, S = 80): MapTextures {
  const r = rng(map.seed * 7 + 1);
  const wall = (x: number, y: number) => !inside(x, y) || !!map.wall[cell(x, y)];
  const each = (f: (x: number, y: number) => void) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f(x, y); };
  const mk = () => cv(W * S, H * S);

  // --- nền gạch, thời Vua ---
  const [a, ga] = mk();
  each((x, y) => {
    const X = x * S, Y = y * S, axis = x === 6 || (x >= 4 && x <= 8 && y >= 6 && y <= 10);
    const base = axis ? '#e2bd8c' : '#c99a70';
    ga.fillStyle = shade(base, 0.93 + r() * 0.13); ga.fillRect(X, Y, S, S);
    ga.strokeStyle = shade(base, 0.68); ga.lineWidth = 2; ga.strokeRect(X + 1, Y + 1, S - 2, S - 2);
    ga.lineWidth = 1.6; ga.strokeStyle = shade(base, axis ? 0.8 : 0.78);
    if ((x + y) % 2) lotus(ga, X + S / 2, Y + S / 2, S * 0.36);
    else { ga.strokeRect(X + S * 0.16, Y + S * 0.16, S * 0.68, S * 0.68); ga.beginPath(); ga.moveTo(X + S / 2, Y + S * 0.26); ga.lineTo(X + S * 0.74, Y + S / 2); ga.lineTo(X + S / 2, Y + S * 0.74); ga.lineTo(X + S * 0.26, Y + S / 2); ga.closePath(); ga.stroke(); }
  });
  speck(ga, a.width, a.height, 9000, ['#fff0cf', '#7a4524', '#e9c08d'], r, 3, 0.16);
  ga.save(); ga.translate(6.5 * S, 8.5 * S); drum(ga, S * 2.32, '#7a4a1c', '#dba955', 2); ga.restore();

  // --- nền, nghìn năm sau ---
  const [b, gb] = mk();
  each((x, y) => {
    const X = x * S, Y = y * S;
    gb.fillStyle = shade('#6d8078', 0.8 + r() * 0.3); gb.fillRect(X, Y, S, S);
    gb.strokeStyle = 'rgba(22,34,32,.75)'; gb.lineWidth = 2.5; gb.strokeRect(X + 1 + r() * 2, Y + 1 + r() * 2, S - 3, S - 3);
    gb.strokeStyle = 'rgba(30,46,42,.35)'; gb.lineWidth = 1.4;
    if ((x + y) % 2 && r() < 0.75) lotus(gb, X + S / 2, Y + S / 2, S * 0.35, 3 + ((r() * 6) | 0));
    gb.strokeStyle = 'rgba(14,22,22,.7)'; gb.lineWidth = 1.5;
    if (r() < 0.55) crackLine(gb, X + r() * S, Y + r() * S, S * 0.16, r);
  });
  gb.save(); gb.translate(6.5 * S, 8.5 * S);
  { const [d, gd] = cv(S * 5, S * 5); gd.translate(S * 2.5, S * 2.5); drum(gd, S * 2.3, '#24453f', '#6fa08e', 2, 1, r); gb.globalAlpha = 0.85; gb.drawImage(d, -S * 2.5, -S * 2.5); }
  gb.restore();
  speck(gb, b.width, b.height, 11000, ['#c7d6c9', '#15211f', '#8aa39a', '#3f5a4c'], r, 4, 0.2);
  each((x, y) => {
    if (wall(x, y)) return;
    const X = x * S, Y = y * S;
    if (wall(x - 1, y) && r() < 0.7) moss(gb, X + 4, Y + r() * S, S * 0.3, r);
    if (wall(x + 1, y) && r() < 0.7) moss(gb, X + S - 4, Y + r() * S, S * 0.3, r);
    if (wall(x, y - 1) && r() < 0.7) moss(gb, X + r() * S, Y + 4, S * 0.3, r);
    if (r() < 0.16) moss(gb, X + r() * S, Y + r() * S, S * 0.36, r);
  });

  // bóng chân tường (cả hai thời) và bóng nắng (chỉ thời Vua)
  for (const g of [ga, gb]) each((x, y) => {
    if (wall(x, y)) return;
    const X = x * S, Y = y * S, d = S * 0.3, k = g === ga ? 'rgba(60,20,8,' : 'rgba(4,12,14,';
    const e = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
      const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, k + '.5)'); gr.addColorStop(1, k + '0)');
      g.fillStyle = gr; g.fillRect(rx, ry, rw, rh);
    };
    if (wall(x - 1, y)) e(X, 0, X + d, 0, X, Y, d, S);
    if (wall(x + 1, y)) e(X + S, 0, X + S - d, 0, X + S - d, Y, d, S);
    if (wall(x, y - 1)) e(0, Y, 0, Y + d, X, Y, S, d);
    if (wall(x, y + 1)) e(0, Y + S, 0, Y + S - d, X, Y + S - d, S, d);
  });
  { const [s, gs] = mk(); gs.fillStyle = '#3a1206';
    each((x, y) => { if (!wall(x, y)) return; for (let i = 0; i <= 12; i++) gs.fillRect(x * S + i * 2.6, y * S - i * 1.1, S, S); });
    ga.globalAlpha = 0.3; ga.drawImage(s, 0, 0); ga.globalAlpha = 1; }

  // --- mặt trên tường, thời Vua: sơn mài đỏ thẫm, chỉ vàng ---
  const [c, gc] = mk();
  gc.fillStyle = '#571a14'; gc.fillRect(0, 0, c.width, c.height);
  speck(gc, c.width, c.height, 7000, ['#8a2f22', '#2c0b08', '#c2643a'], r, 4, 0.22);
  each((x, y) => {
    if (!wall(x, y)) return;
    const X = x * S, Y = y * S;
    gc.fillStyle = 'rgba(231,178,86,.55)'; gc.beginPath(); gc.arc(X + S / 2, Y + S / 2, S * 0.045, 0, 7); gc.fill();
    gc.strokeStyle = 'rgba(231,178,86,.28)'; gc.lineWidth = 1.5;
    gc.beginPath(); gc.moveTo(X + S / 2, Y + S * 0.3); gc.lineTo(X + S * 0.7, Y + S / 2); gc.lineTo(X + S / 2, Y + S * 0.7); gc.lineTo(X + S * 0.3, Y + S / 2); gc.closePath(); gc.stroke();
  });
  const trim = (g: Ctx, off: number, w: number, col: string) => {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'square';
    each((x, y) => {
      if (!wall(x, y)) return;
      const X = x * S, Y = y * S, L = !wall(x - 1, y), R = !wall(x + 1, y), T = !wall(x, y - 1), B = !wall(x, y + 1);
      const x0 = X + (L ? off : 0), x1 = X + S - (R ? off : 0), y0 = Y + (T ? off : 0), y1 = Y + S - (B ? off : 0);
      g.beginPath();
      if (T) { g.moveTo(x0, y0); g.lineTo(x1, y0); }
      if (B) { g.moveTo(x0, y1); g.lineTo(x1, y1); }
      if (L) { g.moveTo(x0, y0); g.lineTo(x0, y1); }
      if (R) { g.moveTo(x1, y0); g.lineTo(x1, y1); }
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        if (wall(x + sx, y) && wall(x, y + sy) && !wall(x + sx, y + sy)) {
          const px = sx < 0 ? X : X + S, py = sy < 0 ? Y : Y + S;
          g.moveTo(px, py - sy * off); g.lineTo(px - sx * off, py - sy * off); g.lineTo(px - sx * off, py);
        }
      }
      g.stroke();
    });
  };
  trim(gc, 5, 6, '#e9b95c'); trim(gc, 15, 1.6, 'rgba(233,185,92,.6)');

  // --- mặt trên tường, nghìn năm sau: đá vỡ phủ rêu ---
  const [d, gd] = mk();
  each((x, y) => { gd.fillStyle = shade('#5f7069', 0.72 + r() * 0.3); gd.fillRect(x * S, y * S, S, S); });
  speck(gd, d.width, d.height, 9000, ['#a9bdb0', '#16211f', '#39503f'], r, 5, 0.3);
  trim(gd, 3, 6, 'rgba(178,200,186,.5)'); trim(gd, 12, 1.4, 'rgba(14,24,22,.55)');
  each((x, y) => {
    if (!wall(x, y)) return;
    gd.strokeStyle = 'rgba(12,20,19,.7)'; gd.lineWidth = 1.6;
    if (r() < 0.7) crackLine(gd, (x + r()) * S, (y + r()) * S, S * 0.18, r);
    if (r() < 0.62) moss(gd, (x + r()) * S, (y + r()) * S, S * (0.3 + r() * 0.35), r);
  });
  return { floorP: tex(a), floorF: tex(b), topP: tex(c), topF: tex(d) };
}

export function sideTextures() {
  const S = 160, r = rng(99);
  const [a, g] = cv(S, S);
  const gr = g.createLinearGradient(0, 0, 0, S); gr.addColorStop(0, '#b8402a'); gr.addColorStop(0.75, '#8a2519'); gr.addColorStop(1, '#4a120c');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  speck(g, S, S, 700, ['#d9694a', '#4a120c'], r, 4, 0.25);
  g.fillStyle = '#e9b95c'; g.fillRect(0, 0, S, 7); g.fillRect(0, 36, S, 4); g.fillRect(0, S - 22, S, 4);
  g.strokeStyle = '#e9b95c'; g.lineWidth = 3.4;
  for (let i = 0; i < 5; i++) { const x = i * 32 + 4; g.beginPath(); g.moveTo(x, 31); g.lineTo(x, 13); g.lineTo(x + 24, 13); g.lineTo(x + 24, 26); g.lineTo(x + 9, 26); g.lineTo(x + 9, 20); g.lineTo(x + 16, 20); g.stroke(); }
  g.lineWidth = 2; g.strokeStyle = 'rgba(233,185,92,.75)'; lotus(g, S / 2, 88, 26, 8);
  const [b, h] = cv(S, S);
  h.fillStyle = '#26332f'; h.fillRect(0, 0, S, S);
  for (let row = 0; row < 4; row++) for (let i = -1; i < 3; i++) {
    const x = i * 80 + (row % 2 ? 40 : 0), y = row * 40;
    h.fillStyle = shade('#6d8078', 0.75 + r() * 0.4); h.beginPath(); h.roundRect(x + 2, y + 2, 76, 36, 5); h.fill();
  }
  speck(h, S, S, 1200, ['#b9ccbf', '#101a19'], r, 4, 0.3);
  h.strokeStyle = 'rgba(8,14,14,.8)'; h.lineWidth = 2; for (let i = 0; i < 4; i++) crackLine(h, r() * S, r() * S, 15, r);
  for (let i = 0; i < 7; i++) moss(h, r() * S, S - r() * 34, 26, r);
  for (let i = 0; i < 4; i++) moss(h, r() * S, r() * 16, 18, r);
  return { sideP: tex(a, true), sideF: tex(b, true) };
}

export function glowTex() {
  const [c, g] = cv(128, 128);
  const q = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.25, 'rgba(255,255,255,.45)'); q.addColorStop(0.6, 'rgba(255,255,255,.1)'); q.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = q; g.fillRect(0, 0, 128, 128);
  return tex(c, false, false);
}
/** Mũi tên khắc kèm bông sen, chỉ lên trên (bắc). Trắng trên nền trong. */
export function arrowTex() {
  const [c, g] = cv(256, 256);
  g.strokeStyle = g.fillStyle = '#fff'; g.lineJoin = 'round'; g.lineCap = 'round';
  g.lineWidth = 7; g.strokeRect(22, 22, 212, 212); g.lineWidth = 2.5; g.strokeRect(34, 34, 188, 188);
  g.beginPath(); g.moveTo(128, 48); g.lineTo(186, 112); g.lineTo(150, 112); g.lineTo(150, 150); g.lineTo(106, 150); g.lineTo(106, 112); g.lineTo(70, 112); g.closePath(); g.fill();
  g.lineWidth = 6; g.save(); g.translate(128, 206);
  for (const a of [-1.15, -0.6, 0, 0.6, 1.15]) { g.save(); g.rotate(a); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(13, -22, 0, -42); g.quadraticCurveTo(-13, -22, 0, 0); g.fill(); g.restore(); }
  g.restore();
  return tex(c);
}
export function crackTex() {
  const [c, g] = cv(256, 256), r = rng(21);
  g.strokeStyle = '#fff'; g.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    let a = (i / 9) * 6.28 + r() * 0.5, x = 128, y = 128; g.lineWidth = 7;
    for (let k = 0; k < 6; k++) { g.lineWidth = 7 - k; g.beginPath(); g.moveTo(x, y); a += (r() - 0.5) * 1.1; x += Math.cos(a) * 21; y += Math.sin(a) * 21; g.lineTo(x, y); g.stroke(); if (r() < 0.5) { g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a + 1.1) * 20, y + Math.sin(a + 1.1) * 20); g.stroke(); } }
  }
  return tex(c);
}
export function drumTexture(size = 512, ink = '#7a4a1c', fill = '#dba955') {
  const [c, g] = cv(size, size); g.translate(size / 2, size / 2); drum(g, size / 2 - 2, ink, fill, size / 230); return c;
}
