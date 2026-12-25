import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../game/map.ts';

type G = THREE.BufferGeometry;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function paint(g: G, hex: string, jit = 0, r = Math.random): G {
  const o = g.index ? g.toNonIndexed() : g;
  o.computeVertexNormals();
  for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'uv'].includes(k)) o.deleteAttribute(k);
  const n = o.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    const k = 1 + (r() - 0.5) * jit;
    for (let j = 0; j < 3 && i + j < n; j++) { a[(i + j) * 3] = c.r * k; a[(i + j) * 3 + 1] = c.g * k; a[(i + j) * 3 + 2] = c.b * k; }
  }
  o.setAttribute('aCol', new THREE.BufferAttribute(a, 3));
  return o;
}
export const join = (l: G[]) => mergeGeometries(l, false)!;
const at = (g: G, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  return g.translate(x, y, z);
};
const box = (w: number, h: number, d: number, col: string, x = 0, y = 0, z = 0, ry = 0, jit = 0.08) => paint(at(new THREE.BoxGeometry(w, h, d), x, y, z, 0, ry), col, jit);
const cyl = (a: number, b: number, h: number, n: number, col: string, x = 0, y = 0, z = 0, jit = 0.08) => paint(at(new THREE.CylinderGeometry(a, b, h, n), x, y, z), col, jit);
const cone = (r: number, h: number, n: number, col: string, x = 0, y = 0, z = 0, jit = 0.08) => paint(at(new THREE.ConeGeometry(r, h, n), x, y, z), col, jit);
const ball = (r: number, col: string, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, d = 1, jit = 0.15) => paint(at(new THREE.IcosahedronGeometry(r, d).scale(sx, sy, sz), x, y, z), col, jit);

/** Ống thuôn dọc theo một đường: dùng cho rễ, thân cây. */
function tube(pts: THREE.Vector3[], r0: number, r1: number, sides: number, col: string, r: () => number, seg = 7): G {
  const c = new THREE.CatmullRomCurve3(pts), pos: number[] = [], idx: number[] = [], uv: number[] = [];
  const fr = c.computeFrenetFrames(seg, false);
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, p = c.getPointAt(t), q = r0 + (r1 - r0) * t ** 0.8;
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2, k = q * (0.86 + r() * 0.28);
      const v = p.clone().addScaledVector(fr.normals[i], Math.cos(a) * k).addScaledVector(fr.binormals[i], Math.sin(a) * k);
      pos.push(v.x, v.y, v.z); uv.push(t, j / sides);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < sides; j++) {
    const a = i * sides + j, b = i * sides + ((j + 1) % sides), d = a + sides, e = b + sides;
    idx.push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return paint(g, col, 0.22, r);
}

export function sapling(): G {
  const r = rng(3), l: G[] = [ball(0.24, '#6b4326', 0, 0.02, 0, 1, 0.35, 1), tube([V(0, 0, 0), V(0.02, 0.2, 0), V(-0.02, 0.42, 0.02)], 0.035, 0.02, 5, '#8a6a3c', r, 4)];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, y = 0.2 + i * 0.035;
    l.push(ball(0.12, i % 2 ? '#6cc24e' : '#8fdb63', Math.cos(a) * 0.15, y, Math.sin(a) * 0.15, 1, 0.35, 0.62));
  }
  return join(l);
}
export function ancientTree(seed: number, giant: boolean): G {
  const r = rng(seed * 13 + 5), l: G[] = [], k = giant ? 1.5 : 1;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.28 + r() * 0.6, q = 0.17 * k;
    l.push(tube([V(Math.cos(a) * q * 1.5, 0, Math.sin(a) * q * 1.5), V(Math.cos(a + 0.9) * q * 0.8, 0.45, Math.sin(a + 0.9) * q * 0.8), V(Math.cos(a + 1.9) * q * 0.7, 0.95, Math.sin(a + 1.9) * q * 0.7), V(Math.cos(a + 2.6) * q * 1.7, 1.35, Math.sin(a + 2.6) * q * 1.7)], 0.16 * k, 0.05, 6, i % 2 ? '#a58a68' : '#8f7657', r));
  }
  const n = giant ? 15 : 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.28 + r() * 0.35, R = (giant ? 1.45 : 0.98) * (0.8 + r() * 0.3), w = a + (r() - 0.5) * 0.9;
    const climb = r() < 0.45 ? 0.86 : 0.06;
    l.push(tube([V(Math.cos(a) * 0.16 * k, 0.5 + r() * 0.3, Math.sin(a) * 0.16 * k), V(Math.cos(a) * 0.42, 0.2 + climb * 0.6, Math.sin(a) * 0.42), V(Math.cos((a + w) / 2) * R * 0.75, climb, Math.sin((a + w) / 2) * R * 0.75), V(Math.cos(w) * R, climb * 0.55, Math.sin(w) * R)], 0.085 * k, 0.015, 5, r() < 0.5 ? '#9c8261' : '#86704f', r));
  }
  const m = giant ? 22 : 11;
  for (let i = 0; i < m; i++) {
    const a = r() * 6.28, R = Math.sqrt(r()) * (giant ? 0.95 : 0.52);
    l.push(ball(0.13 + r() * 0.12, ['#4f8f45', '#3d7a42', '#76ad4c', '#2f6338'][(r() * 4) | 0], Math.cos(a) * R, 1.18 + r() * 0.35 - R * 0.25, Math.sin(a) * R, 1, 0.6, 1));
  }
  return join(l);
}
export function rubble(seed: number): G {
  const r = rng(seed + 77), l: G[] = [];
  for (let i = 0; i < 13; i++) {
    const s = 0.08 + r() * 0.16;
    l.push(paint(at(new THREE.BoxGeometry(s * 1.4, s, s), (r() - 0.5) * 0.85, s * 0.35, (r() - 0.5) * 0.85, r(), r() * 6, r()), r() < 0.6 ? '#8a9a90' : '#6c7d74', 0.2, r));
  }
  return join(l);
}
export function stoneBlock(old: boolean): G {
  const a = old ? '#a7b3ae' : '#e6e0d2', b = old ? '#84928c' : '#c9bfa8', g = old ? '#7f9187' : '#e0a93f';
  const l = [box(0.96, 0.9, 0.96, a, 0, 0.45), box(1, 0.13, 1, b, 0, 0.07), box(1, 0.11, 1, b, 0, 0.9)];
  l.push(cyl(0.3, 0.3, 0.05, 20, g, 0, 0.97), cyl(0.2, 0.2, 0.07, 4, b, 0, 0.98));
  for (const [x, z, ry] of [[0, 0.49, 0], [0, -0.49, 0], [0.49, 0, 1.57], [-0.49, 0, 1.57]] as const) l.push(box(0.46, 0.46, 0.03, g, x, 0.48, z, ry), box(0.3, 0.3, 0.05, b, x, 0.48, z, ry));
  return join(l);
}
export function planks(): G {
  const l: G[] = [];
  for (let i = 0; i < 4; i++) l.push(box(0.2, 0.05, 0.9, i % 2 ? '#e2b06a' : '#cf9750', -0.345 + i * 0.23, 0.04, 0));
  for (const z of [-0.3, 0.3]) l.push(box(0.92, 0.03, 0.07, '#a86f35', 0, 0.075, z));
  for (const x of [-0.345, -0.115, 0.115, 0.345]) for (const z of [-0.3, 0.3]) l.push(cyl(0.018, 0.018, 0.02, 6, '#5b3513', x, 0.095, z));
  return join(l);
}
export function basket(): G {
  const l = [cyl(0.36, 0.28, 0.2, 14, '#c78f4a', 0, 0.1), cyl(0.3, 0.3, 0.02, 14, '#4a2b18', 0, 0.2)];
  for (let j = 0; j < 2; j++) for (let i = 0; i < 13; i++) {
    const a = i * 0.5 + j * 3.1, R = 0.2 - i * 0.008;
    l.push(ball(0.052 - i * 0.0015, j ? '#a46be0' : '#59b36b', Math.cos(a) * R, 0.23 + i * 0.012, Math.sin(a) * R));
  }
  return join(l);
}
export function nest(): G {
  const r = rng(44), l = [cyl(0.42, 0.46, 0.03, 16, '#10100f', 0, 0.02, 0, 0)];
  for (let i = 0; i < 15; i++) { const a = (i / 15) * 6.28; l.push(paint(at(new THREE.DodecahedronGeometry(0.08 + r() * 0.06), Math.cos(a) * 0.43, 0.05, Math.sin(a) * 0.43, r(), r()), '#8d9c93', 0.2, r)); }
  for (let i = 0; i < 4; i++) l.push(ball(0.06, '#e8e2cd', (r() - 0.5) * 0.36, 0.06, (r() - 0.5) * 0.36, 1, 1.3, 1));
  l.push(box(0.3, 0.03, 0.035, '#ddd6bf', 0.12, 0.06, -0.12, 0.7), box(0.24, 0.03, 0.035, '#ddd6bf', -0.16, 0.06, 0.14, -0.5));
  return join(l);
}
export function pedestal(): G {
  const l = [cyl(0.34, 0.4, 0.09, 16, '#c7a05a', 0, 0.045), cyl(0.22, 0.27, 0.2, 12, '#e7c98a', 0, 0.18), cyl(0.27, 0.24, 0.05, 16, '#c7a05a', 0, 0.33)];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.28;
    const g = new THREE.SphereGeometry(0.1, 5, 4).scale(0.62, 1, 0.3);
    l.push(paint(at(at(g, 0, 0, 0, 0.75), 0, 0, 0, 0, Math.PI / 2 - a).translate(Math.cos(a) * 0.27, 0.23, Math.sin(a) * 0.27), i % 2 ? '#e88a86' : '#f3b0a2', 0.1));
  }
  return join(l);
}
/** Sáu cổ vật, mỗi món ứng với một công cụ của Vua. */
export function relicModel(k: number): G {
  if (k === 0) return join([box(0.34, 0.07, 0.24, '#2b2d38'), cyl(0.085, 0.085, 0.02, 14, '#0c0d14', 0.03, 0.04), cyl(0.016, 0.03, 0.36, 7, '#c0392b', -0.12, 0.12, 0.02), cone(0.032, 0.08, 7, '#14141a', -0.12, -0.08, 0.02)]);
  if (k === 1) {
    const s = new THREE.Shape(); s.moveTo(-0.05, 0.1); s.lineTo(0.05, 0.1); s.quadraticCurveTo(0.07, -0.02, 0.2, -0.1); s.quadraticCurveTo(0, -0.2, -0.2, -0.1); s.quadraticCurveTo(-0.07, -0.02, -0.05, 0.1);
    return join([paint(new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 }).translate(0, 0, -0.025), '#d59a3a', 0.1), cyl(0.028, 0.028, 0.34, 7, '#7a4a22', 0, 0.14)]);
  }
  if (k === 2) {
    const r = rng(8), l = [tube([V(0, -0.2, 0), V(0.03, 0, 0), V(-0.04, 0.2, 0)], 0.026, 0.012, 5, '#e6b23c', r, 5)];
    for (let i = 0; i < 9; i++) l.push(ball(0.065, i % 3 ? '#7fe08a' : '#ffd75e', Math.cos(i * 2.2) * 0.12, -0.08 + i * 0.036, Math.sin(i * 2.2) * 0.12, 1.2, 0.4, 0.8));
    return join(l);
  }
  if (k === 3) {
    const p = [[0.001, -0.17], [0.09, -0.17], [0.16, -0.06], [0.15, 0.04], [0.06, 0.12], [0.055, 0.17], [0.085, 0.2]].map(([x, y]) => new THREE.Vector2(x, y));
    const h = new THREE.TorusGeometry(0.08, 0.017, 6, 12, Math.PI);
    return join([paint(new THREE.LatheGeometry(p, 16), '#4aa9cf', 0.12), paint(at(h.clone(), 0.14, 0.03, 0, 0, 0, -1.5), '#e9e4cf'), paint(at(h, -0.14, 0.03, 0, 0, 0, 1.6), '#e9e4cf'), cyl(0.155, 0.158, 0.022, 16, '#e9e4cf', 0, -0.01)]);
  }
  if (k === 4) {
    const l = [paint(new THREE.TorusGeometry(0.15, 0.042, 8, 22, 5.5), '#b06ef0', 0.18)];
    l.push(ball(0.062, '#d3a4ff', 0.13, -0.125, 0, 1.4, 1, 1), ball(0.014, '#ffe36b', 0.17, -0.1, 0.045), ball(0.014, '#ffe36b', 0.17, -0.1, -0.045));
    return join(l);
  }
  return join([box(0.27, 0.12, 0.27, '#f1f4ea', 0, -0.06), box(0.24, 0.03, 0.24, '#d9b04a', 0, 0.015), ball(0.075, '#dfe9d8', 0, 0.09, 0, 1.4, 1, 0.8), ball(0.04, '#dfe9d8', 0.1, 0.14), cone(0.02, 0.07, 5, '#d9b04a', 0.1, 0.19), cone(0.03, 0.12, 5, '#dfe9d8', -0.12, 0.13)]);
}
/** Kẻ trộm mộ: nón lá, áo tơi, tay cầm đuốc. Mặt hướng +x. */
export function thiefModel(): G {
  const l = [cone(0.23, 0.5, 9, '#4a7396', 0, 0.27, 0, 0.18), cone(0.27, 0.3, 11, '#6d5a3a', 0, 0.36, 0, 0.3), ball(0.095, '#e3b48c', 0.02, 0.52), cone(0.31, 0.2, 18, '#e9cf96', 0, 0.66, 0, 0.1), cone(0.12, 0.08, 14, '#c9a35c', 0, 0.735, 0, 0.1)];
  l.push(cyl(0.312, 0.315, 0.014, 18, '#a9803f', 0, 0.562), ball(0.13, '#7a4d2b', -0.2, 0.34, 0, 0.8, 1, 1), paint(at(new THREE.CylinderGeometry(0.02, 0.026, 0.36, 6), 0.17, 0.48, 0.21, 0, 0, -0.35), '#5d3a1c'));
  return join(l);
}
export function gateModel(old: boolean): G {
  const red = old ? '#87948d' : '#c23a26', gold = old ? '#9aa79f' : '#eab64f', st = old ? '#6f7f77' : '#b9a98c', l: G[] = [];
  for (const s of [-1, 1]) {
    l.push(box(0.42, 0.16, 0.42, st, s * 0.78, 0.08), cyl(0.13, 0.15, 1.02, 12, red, s * 0.78, 0.6), cyl(0.17, 0.15, 0.09, 12, gold, s * 0.78, 1.1), box(0.62, 0.09, 0.5, old ? '#4d5f55' : '#6b2018', s * 0.78, 1.2), box(0.44, 0.08, 0.34, gold, s * 0.78, 1.27));
    for (const q of [-1, 1]) l.push(paint(at(new THREE.ConeGeometry(0.05, 0.22, 5), s * 0.78 + q * 0.31, 1.29, 0.1, 0, 0, -q * 0.9), gold));
    // chó đá canh cửa
    const x = s * 1.5;
    l.push(box(0.4, 0.12, 0.5, st, x, 0.94, -0.02), ball(0.15, st, x, 1.13, -0.05, 0.85, 1.1, 1), ball(0.11, st, x, 1.33, 0.09), cone(0.035, 0.09, 4, st, x - 0.06, 1.44, 0.05), cone(0.035, 0.09, 4, st, x + 0.06, 1.44, 0.05));
  }
  return join(l);
}
/** Cột đèn trên đỉnh tường, cho thời Vua có hơi người. */
export function lamp(old: boolean): G {
  if (old) return join([cyl(0.07, 0.09, 0.09, 8, '#7c8b83', 0, 0.045), cyl(0.03, 0.05, 0.13, 6, '#7c8b83', 0.02, 0.14)]);
  return join([cyl(0.07, 0.1, 0.07, 8, '#d9a441', 0, 0.035), cyl(0.03, 0.03, 0.16, 6, '#7d2a1c', 0, 0.14), cyl(0.11, 0.08, 0.14, 8, '#ffcf6e', 0, 0.28), cone(0.14, 0.09, 8, '#a63020', 0, 0.39)]);
}
