import * as THREE from 'three';
import { W, H, N, cell, cx, cy, inside, TOOLS, CHU, GO, CAY, NUOC, RAN, DA, TORCH_R, DARK_R, ARM } from '../game/rules.ts';
import type { TombMap } from '../game/map.ts';
import { activeBuild, derive, riverCells, type Half, type Build, type World, type Ev } from '../game/sim.ts';
import { U, mat, stampMat, waterMat, riftMat, ghostMat } from './shader.ts';
import { bake, sideTextures, glowTex, arrowTex, crackTex, type MapTextures } from './textures.ts';
import * as M from './models.ts';

THREE.ColorManagement.enabled = false;
const WALL = 0.86;
const wx = (x: number) => x - W / 2, wz = (y: number) => y - H / 2;
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

export type Mode = 'title' | 'king' | 'thief' | 'survey' | 'recap';
export interface Insets { t: number; r: number; b: number; l: number }
export interface Hover { c: number; k: number; ok: boolean }
export interface Extra { hover?: Hover | null; trail?: { x: number; y: number }[]; now: number; ghost?: { x: number; y: number; r: number } | null }

interface Obj { b: Build; g: THREE.Group; past: THREE.Object3D[]; fut: THREE.Object3D[]; rift: THREE.Mesh; amt: number; grow: number; dead: boolean; mats: THREE.ShaderMaterial[]; giant: boolean; disp: THREE.BufferGeometry[] }

class Particles {
  n = 420; i = 0;
  pos = new Float32Array(420 * 3); vel = new Float32Array(420 * 3); col = new Float32Array(420 * 4); life = new Float32Array(420); max = new Float32Array(420); siz = new Float32Array(420); grav = new Float32Array(420); base = new Float32Array(420 * 3);
  pts: THREE.Points;
  constructor(map: THREE.Texture) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aC', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('aS', new THREE.BufferAttribute(this.siz, 1));
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { tM: { value: map }, uPx: { value: 600 } },
      vertexShader: 'attribute vec4 aC; attribute float aS; uniform float uPx; varying vec4 vC; void main(){ vC=aC; vec4 p=modelViewMatrix*vec4(position,1.); gl_PointSize=min(90.,aS*uPx/-p.z); gl_Position=projectionMatrix*p; }',
      fragmentShader: 'uniform sampler2D tM; varying vec4 vC; void main(){ float a=texture2D(tM,gl_PointCoord).a*vC.a; gl_FragColor=vec4(vC.rgb*a,a); }',
    }));
    this.pts.frustumCulled = false; this.pts.renderOrder = 9;
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color, s: number, life: number, grav = 0) {
    const i = this.i; this.i = (i + 1) % this.n;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.base.set([c.r, c.g, c.b], i * 3);
    this.siz[i] = s; this.life[i] = this.max[i] = life; this.grav[i] = grav;
  }
  burst(x: number, y: number, z: number, n: number, hex: string, sp: number, s = 0.12, life = 1, grav = 1.5) {
    const c = new THREE.Color(hex);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, q = sp * (0.3 + Math.random() * 0.7); this.add(x + Math.cos(a) * 0.25, y + Math.random() * 0.4, z + Math.sin(a) * 0.25, Math.cos(a) * q, Math.random() * sp, Math.sin(a) * q, c, s * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.6), grav); }
  }
  tick(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt; this.vel[i * 3 + 1] -= this.grav[i] * dt;
      for (let k = 0; k < 3; k++) { this.vel[i * 3 + k] *= 1 - 1.4 * dt; this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt; this.col[i * 4 + k] = this.base[i * 3 + k]; }
      if (this.pos[i * 3 + 1] < 0.03) this.pos[i * 3 + 1] = 0.03;
      const t = Math.max(0, this.life[i] / this.max[i]); this.col[i * 4 + 3] = Math.min(1, t * 1.6) * Math.min(1, (1 - t) * 8);
    }
    const g = this.pts.geometry; for (const k of ['position', 'aC', 'aS']) g.attributes[k].needsUpdate = true;
  }
}

export class View {
  r: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(32, 1, 0.5, 80);
  mode: Mode = 'title';
  map: TombMap | null = null;
  private root = new THREE.Group();
  private tx: MapTextures | null = null;
  private side = sideTextures();
  private glow = glowTex(); private arrow = arrowTex(); private crack = crackTex();
  private objs = new Map<number, Obj>();
  private relics: { g: THREE.Group; item: THREE.Mesh; halo: THREE.Sprite; amt: number }[] = [];
  private tops!: THREE.InstancedMesh; private sides!: THREE.InstancedMesh; private wallIdx = new Int16Array(N);
  private sink = new Float32Array(N); private rub = new Map<number, THREE.Mesh>(); private marks = new Map<number, THREE.Mesh>();
  private thief = new THREE.Group(); private body: THREE.Mesh; private ghost: THREE.Mesh; private flame: THREE.Sprite; private flame2: THREE.Sprite; private motes: THREE.Sprite[] = []; private ring: THREE.Mesh;
  private snakes = new Map<number, { x: number; y: number; tr: number[]; m: number }>(); private snakeM: THREE.InstancedMesh; private eyes: THREE.Sprite[] = [];
  private hov = new THREE.Group(); private hovCells: THREE.Mesh[] = [];
  private trail: THREE.Mesh; private fx: Particles;
  private vc = document.createElement('canvas'); private vg: CanvasRenderingContext2D; private vt: THREE.CanvasTexture;
  private ins: Insets = { t: 0, r: 0, b: 0, l: 0 };
  private vw = 1; private vh = 1;
  private tp = { x: 6.5, y: H - 0.5, a: -Math.PI / 2, bob: 0 };
  private lr = 0; private bub = 0; private gb = 0; private shake = 0; private sweepT = 0;
  private camP = new THREE.Vector3(0, 20, 10); private camT = new THREE.Vector3(); private camInit = false; private survey = 1;
  private slow = 0; private dpr = 1; private frames = 0;
  private ray = new THREE.Raycaster(); private lamps: THREE.Sprite[] = [];
  world: World | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.r.setPixelRatio(this.dpr);
    this.r.setClearColor('#050708');
    this.vc.width = W * 14; this.vc.height = H * 14;
    this.vg = this.vc.getContext('2d')!;
    this.vt = new THREE.CanvasTexture(this.vc); this.vt.flipY = false; this.vt.generateMipmaps = false; this.vt.minFilter = THREE.LinearFilter; this.vt.colorSpace = THREE.NoColorSpace;
    U.uVis.value = this.vt;
    this.scene.add(this.root);

    const tg = M.thiefModel();
    this.body = new THREE.Mesh(tg, mat({ keep: 1, form: 2 }));
    this.ghost = new THREE.Mesh(tg, ghostMat()); this.ghost.renderOrder = 6;
    this.flame = this.sprite('#ffb35a', 1.3); this.flame2 = this.sprite('#fff0c0', 0.45);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.47, 40, 1), new THREE.MeshBasicMaterial({ color: '#ffd37a', transparent: true, depthTest: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.renderOrder = 8; this.ring.visible = false;
    this.thief.add(this.body, this.ghost, this.flame, this.flame2);
    for (let i = 0; i < 6; i++) { const s = this.sprite(TOOLS[i].color, 0.42); this.motes.push(s); this.scene.add(s); }
    this.scene.add(this.thief, this.ring);

    const sg = M.paint(new THREE.IcosahedronGeometry(1, 1), '#ffffff');
    this.snakeM = new THREE.InstancedMesh(sg, mat({ keep: 1, form: 2, inst: true }), 14 * 6);
    this.snakeM.geometry.setAttribute('aSink', new THREE.InstancedBufferAttribute(new Float32Array(84), 1));
    this.snakeM.frustumCulled = false; this.scene.add(this.snakeM);
    { const c = this.snakeM.geometry.attributes.aCol as THREE.BufferAttribute; for (let i = 0; i < c.count; i++) { const k = ((i / 3) | 0) % 3 ? 1 : 0.55; c.setXYZ(i, 0.62 * k, 0.42 * k, 0.85 * k); } }
    for (let i = 0; i < 12; i++) { const s = this.sprite('#ffe066', 0.13); s.visible = false; this.eyes.push(s); this.scene.add(s); }

    const hg = new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2);
    for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.4, depthTest: false })); m.renderOrder = 7; m.visible = false; this.hovCells.push(m); this.hov.add(m); }
    this.scene.add(this.hov);
    this.trail = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#b8fff4', transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }));
    this.trail.frustumCulled = false; this.trail.renderOrder = 8; this.trail.visible = false; this.scene.add(this.trail);
    this.fx = new Particles(this.glow); this.scene.add(this.fx.pts);
  }

  private sprite(col: string, s: number) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    m.scale.setScalar(s); m.renderOrder = 8; return m;
  }

  setMap(map: TombMap) {
    if (this.map === map) return;
    this.map = map;
    for (const o of this.objs.values()) this.kill(o);
    this.objs.clear(); this.snakes.clear(); this.rub.clear(); this.marks.clear(); this.relics = []; this.lamps = [];
    this.root.traverse((o: any) => { if (o.isInstancedMesh) o.dispose(); o.geometry?.dispose(); });
    this.root.clear();
    if (this.tx) for (const t of Object.values(this.tx)) t.dispose();
    const mobile = Math.min(innerWidth, innerHeight) < 700;
    const tx = (this.tx = bake(map, mobile ? 72 : 88));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2), mat({ maps: [tx.floorP, tx.floorF], planar: true, mem: 1 }));
    this.root.add(floor);

    let n = 0; this.wallIdx.fill(-1); this.sink.fill(0);
    for (let c = 0; c < N; c++) if (map.wall[c]) this.wallIdx[c] = n++;
    const topG = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), sideG = M.join([0, 1, 2, 3].map((i) => new THREE.PlaneGeometry(1, WALL).toNonIndexed().translate(0, 0, 0.5).rotateY((i * Math.PI) / 2)));
    { const uv = sideG.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); }
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, y: number) => {
      const im = new THREE.InstancedMesh(g, m, n); im.frustumCulled = false;
      g.setAttribute('aSink', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));
      const mm = new THREE.Matrix4();
      for (let c = 0; c < N; c++) if (this.wallIdx[c] >= 0) im.setMatrixAt(this.wallIdx[c], mm.makeTranslation(wx(cx(c) + 0.5), y, wz(cy(c) + 0.5)));
      this.root.add(im); return im;
    };
    this.tops = mk(topG, mat({ maps: [tx.topP, tx.topF], planar: true, inst: true, mem: 1.15 }), WALL);
    this.sides = mk(sideG, mat({ maps: [this.side.sideP, this.side.sideF], inst: true, mem: 0.8 }), WALL / 2);

    // đất quanh lăng, tối dần ra ngoài
    const R = 9, e: THREE.BufferGeometry[] = [];
    const quad = (x0: number, z0: number, x1: number, z1: number, x2: number, z2: number, x3: number, z3: number) => {
      const g = new THREE.BufferGeometry(), y = WALL;
      g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y, z0, x1, y, z1, x2, y, z2, x0, y, z0, x2, y, z2, x3, y, z3], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([0, 1, 0]).flat(), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(12), 2));
      const a = [0.2, 0.1, 0.07], z = [0.02, 0.012, 0.012]; g.setAttribute('aCol', new THREE.Float32BufferAttribute([z, a, a, z, a, z].flat(), 3)); e.push(g);
    };
    const X = W / 2, Z = H / 2;
    quad(-X - R, -Z - R, -X, -Z, X, -Z, X + R, -Z - R); quad(X + R, Z + R, X, Z, -X, Z, -X - R, Z + R);
    quad(-X - R, Z + R, -X, Z, -X, -Z, -X - R, -Z - R); quad(X + R, -Z - R, X, -Z, X, Z, X + R, Z + R);
    const em = mat({ mem: 0.5, keep: 1 }); em.side = THREE.DoubleSide; this.root.add(new THREE.Mesh(M.join(e), em));

    for (const old of [false, true]) { const g = new THREE.Mesh(M.gateModel(old), mat({ form: old ? 2 : 1, mem: 1 })); g.position.set(0, 0, wz(H - 0.5)); this.root.add(g); }
    { const g = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.glow, color: '#ffcf7a', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })); g.position.set(0, 0.02, wz(H - 0.4)); this.root.add(g); }

    const lampP = M.lamp(false), lampF = M.lamp(true);
    for (const [x, y] of [[3, 5], [9, 5], [3, 11], [9, 11], [4, 0], [8, 0], [0, 4], [12, 4], [0, 12], [12, 12]]) {
      if (!map.wall[cell(x, y)]) continue;
      for (const [g, f] of [[lampP, 1], [lampF, 2]] as const) { const m = new THREE.Mesh(g, mat({ form: f, mem: 1 })); m.position.set(wx(x + 0.5), WALL, wz(y + 0.5)); this.root.add(m); }
      const s = this.sprite('#ffb04a', 1.5); s.position.set(wx(x + 0.5), WALL + 0.3, wz(y + 0.5)); this.root.add(s); this.lamps.push(s);
    }
    const ped = M.pedestal();
    map.relic.forEach((c, k) => {
      const g = new THREE.Group(); g.position.set(wx(cx(c) + 0.5), 0, wz(cy(c) + 0.5));
      g.add(new THREE.Mesh(ped, mat({ mem: 1 })));
      const item = new THREE.Mesh(M.relicModel(k), mat({ keep: 1, mem: 2.5, glow: 0.35 })); item.position.y = 0.66;
      const halo = this.sprite(TOOLS[k].color, 1.5); halo.position.y = 0.62;
      g.add(item, halo); this.root.add(g); this.relics.push({ g, item, halo, amt: 1 });
    });
    this.camInit = false;
  }

  private make(b: Build, giant: boolean): Obj {
    const g = new THREE.Group(); g.position.set(wx(cx(b.c) + 0.5), 0, wz(cy(b.c) + 0.5));
    const past: THREE.Object3D[] = [], fut: THREE.Object3D[] = [], mats: THREE.ShaderMaterial[] = [], disp: THREE.BufferGeometry[] = [];
    const add = (geo: THREE.BufferGeometry, m: THREE.ShaderMaterial, to: THREE.Object3D[]) => { const o = new THREE.Mesh(geo, m); mats.push(m); disp.push(geo); to.push(o); g.add(o); return o; };
    const flat = (s: number) => new THREE.PlaneGeometry(s, s).rotateX(-Math.PI / 2);
    if (b.k === CHU) {
      const rot = -(b.d ?? 0) * (Math.PI / 2);
      const p = add(flat(0.86), stampMat(this.arrow, b.lie ? '#ff4a36' : '#1f8f5c', 1, 0), past), f = add(flat(0.86), stampMat(this.arrow, '#ffcf8a', 2, 1), fut);
      p.rotation.y = f.rotation.y = rot; p.position.y = f.position.y = 0.02;
    } else if (b.k === GO) {
      add(M.planks(), mat({ form: 1, keep: 1 }), past);
      add(flat(0.96), stampMat(this.crack, '#0c0806', 2, 1, 2.7), fut).position.y = 0.012;
    } else if (b.k === CAY) {
      add(M.sapling(), mat({ form: 1, keep: 1, sway: true }), past);
      add(M.ancientTree(b.i, giant), mat({ form: 2, keep: 0.75, sway: true, mem: 0.5 }), fut);
    } else if (b.k === RAN) {
      add(M.basket(), mat({ form: 1, keep: 1 }), past); add(M.nest(), mat({ form: 2, keep: 0.8 }), fut);
    } else if (b.k === DA) {
      add(M.stoneBlock(false), mat({ form: 1, keep: 1 }), past); add(M.stoneBlock(true), mat({ form: 2, keep: 0.25, mem: 0.5 }), fut);
    } else if (b.k === NUOC) {
      const cs = b.cs!, a = cs[0], z = cs[cs.length - 1], vert = cx(a) === cx(z), n = cs.length;
      const m = waterMat(); m.uniforms.uLen.value = n;
      const o = add(new THREE.PlaneGeometry(1, n).rotateX(-Math.PI / 2), m, past);
      if (!vert) o.rotation.y = Math.PI / 2;
      o.position.set((cx(a) + cx(z)) / 2 - cx(b.c), 0.025, (cy(a) + cy(z)) / 2 - cy(b.c));
      fut.push(o);
    }
    const rift = new THREE.Mesh(flat(1.5), riftMat(this.crack)); rift.position.y = 0.05; rift.renderOrder = 5; g.add(rift); mats.push(rift.material as THREE.ShaderMaterial); disp.push(rift.geometry);
    this.root.add(g);
    return { b, g, past, fut, rift, amt: 0, grow: 0, dead: false, mats, giant, disp };
  }
  private kill(o: Obj) { this.root.remove(o.g); o.mats.forEach((m) => m.dispose()); o.disp.forEach((d) => d.dispose()); }

  setInsets(i: Insets) { this.ins = i; }
  resize(w: number, h: number) {
    this.vw = w; this.vh = h; this.r.setPixelRatio(this.dpr); this.r.setSize(w, h, false);
    (this.fx.pts.material as THREE.ShaderMaterial).uniforms.uPx.value = (h * this.dpr) / (2 * Math.tan((this.cam.fov * Math.PI) / 360));
  }

  /** Hiệu ứng theo sự kiện từ mô phỏng. */
  event(e: Ev) {
    const x = wx(e.x ?? 0), z = wz(e.y ?? 0), king = this.mode === 'king';
    if (e.k === 'build' && king) this.fx.burst(x, 0.1, z, 16, '#ffcf6b', 1.5, 0.14, 0.8, 0.5);
    if (e.k === 'arm' && king) this.fx.burst(x, 0.2, z, 10, '#8ff5ea', 1, 0.16, 0.9, -0.6);
    if (e.k === 'crumble') { this.fx.burst(x, 0.1, z, 26, '#a98a5c', 2, 0.2, 0.9, 5); this.shake = Math.max(this.shake, 0.25); }
    if (e.k === 'down') { this.fx.burst(x, 0.3, z, 40, e.a === RAN ? '#c98bf0' : '#ff9a55', 2.6, 0.2, 1.2, 3); this.shake = 0.5; }
    if (e.k === 'rise') this.fx.burst(x, 0.2, z, 24, '#ffd98c', 1.2, 0.18, 1.2, -1);
    if (e.k === 'bank') { for (let i = 0; i < 3; i++) this.fx.burst(x, 0.3 + i * 0.3, z, 26, '#ffdf7a', 2.6, 0.2, 1.6, 0.6); U.uFlash.value = 1; }
    if (e.k === 'splash') this.fx.burst(x, 0.1, z, 22, '#8fdcf0', 1.7, 0.13, 0.7, 6);
    if (e.k === 'erase') { U.uFlash.value = 0.8; this.shake = 0.35; const c = TOOLS[e.a!].color; for (const o of this.objs.values()) if (o.b.k === e.a) this.fx.burst(o.g.position.x, 0.4, o.g.position.z, 30, c, 1.6, 0.2, 1.8, -0.5); this.fx.burst(x, 0.6, z, 40, c, 3, 0.22, 1.4, 0.4); }
    if (e.k === 'read') this.fx.burst(x, 0.1, z, 14, king ? (e.a ? '#ff5a44' : '#7dffb0') : '#ffd9a0', 0.8, 0.13, 1.1, -0.8);
    if (e.k === 'last') this.shake = 0.9;
  }

  private sync(h: Half, world: World, extra: Extra, dt: number) {
    const live = new Set<number>();
    for (const b of h.b) {
      live.add(b.i);
      const giant = world.giant.has(b.i);
      let o = this.objs.get(b.i);
      if (o && b.k === CAY && b.on && o.giant !== giant && o.b.on) { this.kill(o); this.objs.delete(b.i); o = undefined; }
      if (!o) this.objs.set(b.i, (o = this.make(b, giant)));
      o.b = b; o.dead = false; o.giant = giant;
    }
    for (const [i, o] of this.objs) {
      if (!live.has(i)) o.dead = true;
      const on = !o.dead && activeBuild(h, o.b);
      o.amt = Math.max(0, Math.min(1, o.amt + (on ? dt * 3 : -dt * 1.6)));
      o.grow = o.b.on ? Math.min(1, o.grow + dt * 3.2) : 0;
      if (o.dead && o.amt <= 0) { this.kill(o); this.objs.delete(i); continue; }
      const e = 1 - (1 - o.amt) ** 3, k = o.grow < 1 ? o.grow * (2.2 - 1.2 * o.grow) : 1;
      const flat = o.b.k === CHU || o.b.k === GO || o.b.k === NUOC;
      if (o.b.k !== NUOC) {
        for (const p of o.past) p.scale.setScalar(on ? Math.max(0.001, e * (1 + Math.sin(Math.min(1, o.amt) * Math.PI) * 0.25)) : 1);
        for (const f of o.fut) { f.scale.set(1, flat ? 1 : Math.max(0.001, k), 1); f.visible = o.grow > 0; }
      }
      const late = o.b.rd !== undefined ? Math.max(0, Math.min(1, (8 - (extra.now - o.b.rd)) / 2)) : 1;
      for (const m of o.mats) if (m.uniforms.uFade) m.uniforms.uFade.value = Math.min(late, on ? (flat && o.b.k === NUOC && this.mode === 'thief' ? o.grow : 1) : o.amt);
      const t = Math.max(0, Math.min(1, (extra.now - o.b.t) / ARM));
      o.rift.visible = on && !o.b.on;
      (o.rift.material as THREE.ShaderMaterial).uniforms.uP.value = t;
    }
    // tường bị rễ phá
    let ch = false;
    for (let c = 0; c < N; c++) {
      const i = this.wallIdx[c]; if (i < 0) continue;
      const to = world.crack[c]; if (this.sink[c] === to) continue;
      this.sink[c] = Math.abs(this.sink[c] - to) < 0.01 ? to : damp(this.sink[c], to, 7, dt); ch = true;
      (this.tops.geometry.attributes.aSink as THREE.InstancedBufferAttribute).setX(i, this.sink[c]); (this.sides.geometry.attributes.aSink as THREE.InstancedBufferAttribute).setX(i, this.sink[c]);
      if (to && !this.rub.has(c)) {
        const m = new THREE.Mesh(M.rubble(c), mat({ form: 2 })); m.position.set(wx(cx(c) + 0.5), 0, wz(cy(c) + 0.5)); this.root.add(m); this.rub.set(c, m);
        const k = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2), stampMat(this.crack, '#7dffa6', 1, 0)); k.position.set(m.position.x, WALL + 0.01, m.position.z); this.root.add(k); this.marks.set(c, k);
      }
      const m = this.rub.get(c); if (m) { m.visible = this.sink[c] > 0.05; m.scale.y = Math.max(0.01, this.sink[c]); }
      const k = this.marks.get(c); if (k) (k.material as THREE.ShaderMaterial).uniforms.uFade.value = this.sink[c];
    }
    if (ch) { this.tops.geometry.attributes.aSink.needsUpdate = true; this.sides.geometry.attributes.aSink.needsUpdate = true; }

    const T = U.uTime.value;
    this.relics.forEach((q, i) => {
      q.amt = damp(q.amt, h.a[i] === 0 ? 1 : 0, 6, dt);
      q.item.scale.setScalar(Math.max(0.001, q.amt)); q.item.rotation.y = T * 0.9 + i; q.item.position.y = 0.66 + Math.sin(T * 1.8 + i) * 0.045;
      const dig = h.th.di === i ? 0.5 + 0.5 * Math.sin(T * 16) : 0;
      if (h.th.di === i) q.item.position.x = Math.sin(T * 47) * 0.02; else q.item.position.x = 0;
      (q.halo.material as THREE.SpriteMaterial).opacity = q.amt * (0.34 + 0.08 * Math.sin(T * 2 + i) + dig * 0.5); q.halo.scale.setScalar(1.3 + dig * 0.7);
    });
  }

  private drawSnakes(h: Half, dt: number, show: boolean) {
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    let n = 0, e = 0;
    const live = new Set<number>(), dark = this.mode === 'thief';
    if (show && h.a[RAN] === 0) for (const k of h.s) {
      live.add(k.i);
      let o = this.snakes.get(k.i);
      if (!o) this.snakes.set(k.i, (o = { x: k.x, y: k.y, tr: [k.x, k.y], m: 0 }));
      const j = Math.hypot(k.x - o.x, k.y - o.y) > 2;
      o.x = j ? k.x : damp(o.x, k.x, 14, dt); o.y = j ? k.y : damp(o.y, k.y, 14, dt); o.m = k.m;
      const t = o.tr; if (Math.hypot(t[0] - o.x, t[1] - o.y) > 0.05) { t.unshift(o.x, o.y); if (t.length > 60) t.length = 60; }
      const up = Math.min(1, Math.max(0, 1.2 - k.w));
      let seg = 0, ax = o.x, ay = o.y, need = 0.11, ti = 0;
      const put = (x: number, y: number, dx: number, dy: number) => {
        const w = Math.sin(seg * 0.9 - U.uTime.value * 9) * 0.05 * (seg ? 1 : 0), z = (seg === 0 ? 0.105 : 0.088 * (1 - (seg / 14) ** 2) + 0.014) * up;
        p.set(wx(x - dy * w), 0.08 * up, wz(y + dx * w)); s.set(z, z * 0.85, z); mm.compose(p, q, s); this.snakeM.setMatrixAt(n++, mm); seg++;
      };
      const hx = t.length > 3 ? t[0] - t[2] : 1, hy = t.length > 3 ? t[1] - t[3] : 0, hl = Math.hypot(hx, hy) || 1;
      put(ax, ay, hx / hl, hy / hl);
      while (seg < 14 && ti + 1 < t.length) {
        const dx = t[ti] - ax, dy = t[ti + 1] - ay, d = Math.hypot(dx, dy);
        if (d < need) { need -= d; ax = t[ti]; ay = t[ti + 1]; ti += 2; continue; }
        ax += (dx / d) * need; ay += (dy / d) * need; need = 0.11; put(ax, ay, dx / d, dy / d);
      }
      for (const sd of [-1, 1]) {
        const v = this.eyes[e++]; if (!v) continue;
        const near = dark ? Math.max(0, Math.min(1, (4.6 - Math.hypot(o.x - this.tp.x, o.y - this.tp.y)) / 1.4)) : 1;
        v.visible = near > 0 && up > 0.6; v.position.set(wx(o.x + (hx / hl) * 0.09 - (hy / hl) * 0.055 * sd), 0.2, wz(o.y + (hy / hl) * 0.09 + (hx / hl) * 0.055 * sd));
        (v.material as THREE.SpriteMaterial).color.set(o.m === 1 ? '#ff5a3a' : '#ffe066'); (v.material as THREE.SpriteMaterial).opacity = near;
      }
    }
    for (const k of this.snakes.keys()) if (!live.has(k)) this.snakes.delete(k);
    for (; e < this.eyes.length; e++) this.eyes[e].visible = false;
    this.snakeM.count = n; this.snakeM.instanceMatrix.needsUpdate = true;
  }

  /** Vẽ vùng nhìn thấy: R = ánh đuốc (bị tường chặn), B = ánh sáng riêng của cổ vật và cửa mộ. */
  private light(x: number, y: number, R: number, k: number, solid: Uint8Array, h: Half) {
    const g = this.vg, S = 14;
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, W * S, H * S);
    if (R > 0.05) {
      const n = 240; g.beginPath();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
        let d = 0, hit = R;
        const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1; let gx = Math.floor(x), gy = Math.floor(y);
        const ix = Math.abs(1 / (dx || 1e-9)), iy = Math.abs(1 / (dy || 1e-9));
        let mx = (dx > 0 ? gx + 1 - x : x - gx) * ix, my = (dy > 0 ? gy + 1 - y : y - gy) * iy;
        while (d < R) {
          if (mx < my) { d = mx; mx += ix; gx += sx; } else { d = my; my += iy; gy += sy; }
          if (!inside(gx, gy) || solid[cell(gx, gy)]) { hit = Math.min(R, d + 0.75); break; }
        }
        g.lineTo((x + dx * hit) * S, (y + dy * hit) * S);
      }
      g.closePath();
      const q = g.createRadialGradient(x * S, y * S, 0, x * S, y * S, R * S), c = (v: number) => `rgb(${Math.round(v * k * 255)},0,0)`;
      q.addColorStop(0, c(1)); q.addColorStop(0.28, c(0.93)); q.addColorStop(0.55, c(0.66)); q.addColorStop(0.8, c(0.3)); q.addColorStop(0.93, c(0.08)); q.addColorStop(1, 'rgb(0,0,0)');
      g.fillStyle = q; g.fill();
    }
    g.globalCompositeOperation = 'lighter';
    const spot = (px: number, py: number, r: number, v: number) => { const q = g.createRadialGradient(px * S, py * S, 0, px * S, py * S, r * S); q.addColorStop(0, `rgb(0,0,${Math.round(v * 255)})`); q.addColorStop(1, 'rgb(0,0,0)'); g.fillStyle = q; g.fillRect((px - r) * S, (py - r) * S, 2 * r * S, 2 * r * S); };
    this.map!.relic.forEach((c, i) => { if (h.a[i] === 0) spot(cx(c) + 0.5, cy(c) + 0.5, 1.1, 0.5); });
    spot(6.5, H - 0.6, 1.7, 0.6);
    this.vt.needsUpdate = true;
  }

  private safe() {
    const { t, r, b, l } = this.ins, w = Math.max(80, this.vw - l - r), h = Math.max(80, this.vh - t - b);
    return { w, h, ox: (l + w / 2) / this.vw * 2 - 1, oy: 1 - (t + h / 2) / this.vh * 2, sx: w / this.vw, sy: h / this.vh };
  }
  private project(aspect: number, ox = 0, oy = 0) {
    this.cam.aspect = aspect; this.cam.updateProjectionMatrix();
    const e = this.cam.projectionMatrix.elements; e[8] = -ox; e[9] = -oy;
    this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
  }
  /** Khoảng cách để cả lăng vừa khung nhìn an toàn. */
  private fit(pitch: number, aspect: number, sx: number, sy: number, pad = 0.35) {
    const f = Math.tan((this.cam.fov * Math.PI) / 360), s = Math.sin(pitch), c = Math.cos(pitch);
    let lo = 5, hi = 90;
    for (let i = 0; i < 24; i++) {
      const D = (lo + hi) / 2; let ok = true, y0 = 9, y1 = -9;
      for (const z of [-H / 2 + 0.1 - pad, H / 2 + pad]) for (const y of [0, WALL]) {
        const up = y * c - z * s, dep = D - (y * s + z * c), X = (W / 2 - 0.35 + pad) / (dep * f * aspect), Y = up / (dep * f);
        if (X > sx) ok = false; y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
      }
      if (y1 - y0 > 2 * sy) ok = false;
      this.fitMid = (y0 + y1) / 2;
      if (ok) hi = D; else lo = D;
    }
    return hi;
  }
  private fitMid = 0;

  private aim(dt: number, th: Half['th'] | null) {
    const a = this.vw / this.vh, s = this.safe();
    let pitch = 1.31, tx = 0, tz = 0, D: number, ox = s.ox, oy = s.oy, k = 5;
    if (this.mode === 'title') {
      const T = U.uTime.value * 0.12; pitch = 0.92 + Math.sin(T * 0.7) * 0.06; D = a < 1 ? 19 : 15;
      const yaw = Math.sin(T) * 0.5; tx = Math.sin(T * 0.8) * 1.2; tz = Math.cos(T * 0.6) * 1.5; ox = 0; oy = a < 1 ? 0.12 : 0;
      const p = new THREE.Vector3(tx + Math.sin(yaw) * Math.cos(pitch) * D, Math.sin(pitch) * D, tz + Math.cos(yaw) * Math.cos(pitch) * D);
      this.camP.copy(p); this.camT.set(tx, 0, tz);
    } else {
      const z = this.mode === 'survey' ? 1 : 0;
      this.survey = this.mode === 'thief' || this.mode === 'survey' ? damp(this.survey, z, 2.2, dt) : 1;
      D = this.fit(pitch, a, s.sx, s.sy); oy += -this.fitMid;
      if (this.mode === 'thief' || this.mode === 'survey') {
        const p2 = 1.03, f = Math.tan((this.cam.fov * Math.PI) / 360), half = a < 1 ? 3.7 : 4.5, D2 = Math.max(half / (f * a * s.sx), half * 0.98 / (f * s.sy)), e = this.survey, hh = (D2 * f * s.sy) / Math.sin(p2);
        const q = e * e * (3 - 2 * e);
        const lim = Math.max(0, W / 2 + 0.6 - D2 * f * a * s.sx), lx = Math.max(-lim, Math.min(lim, wx(this.tp.x))), top = Math.min(0, hh - H / 2 - 1.2), bot = Math.max(0, H / 2 + (a < 1 ? 2.6 : 1.4) - hh), lz = Math.max(top, Math.min(bot, wz(this.tp.y)));
        tx = lx * (1 - q); tz = lz * (1 - q); pitch = p2 + (pitch - p2) * q; D = D2 + (D - D2) * q; oy = s.oy + (oy - s.oy) * q; k = 6;
      }
      const p = new THREE.Vector3(tx, Math.sin(pitch) * D, tz + Math.cos(pitch) * D);
      if (!this.camInit) { this.camP.copy(p); this.camT.set(tx, 0, tz); this.camInit = true; }
      else { this.camP.lerp(p, 1 - Math.exp(-k * dt)); this.camT.lerp(new THREE.Vector3(tx, 0, tz), 1 - Math.exp(-k * dt)); }
    }
    this.cam.position.copy(this.camP);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt); const q = this.shake * 0.22; this.cam.position.x += (Math.random() - 0.5) * q; this.cam.position.z += (Math.random() - 0.5) * q; }
    this.cam.lookAt(this.camT); this.cam.updateMatrixWorld();
    this.project(a, ox, oy);
  }

  pick(px: number, py: number): number {
    if (!this.map) return -1;
    const v = new THREE.Vector2((px / this.vw) * 2 - 1, 1 - (py / this.vh) * 2);
    this.ray.setFromCamera(v, this.cam);
    const o = this.ray.ray.origin, d = this.ray.ray.direction, t = -o.y / d.y, x = o.x + d.x * t + W / 2, y = o.z + d.z * t + H / 2;
    let best = -1, bd = 0.95;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = Math.floor(x) + i, gy = Math.floor(y) + j; if (!inside(gx, gy) || this.map.wall[cell(gx, gy)]) continue;
      const q = Math.hypot(Math.max(0, Math.abs(x - gx - 0.5) - 0.5), Math.max(0, Math.abs(y - gy - 0.5) - 0.5));
      if (q < bd) { bd = q; best = cell(gx, gy); }
    }
    return best;
  }
  screen(x: number, y: number, h = 0.5) {
    const v = new THREE.Vector3(wx(x), h, wz(y)).project(this.cam);
    return { x: ((v.x + 1) / 2) * this.vw, y: ((1 - v.y) / 2) * this.vh, behind: v.z > 1 };
  }

  render(dt: number, h: Half, mode: Mode, extra: Extra) {
    if (!this.map) return;
    if (mode !== this.mode) { const thiefish = (m: Mode) => m === 'thief' || m === 'survey'; if (!(thiefish(mode) && thiefish(this.mode))) this.camInit = false; this.mode = mode; if (mode === 'survey') this.survey = 1; }
    const T = (U.uTime.value = (U.uTime.value + dt) % 1000);
    const world = (this.world = derive(this.map, h, false));
    // Lúc Vua xem bản đồ, mọi thứ hiện ngay; Kẻ Trộm chỉ thấy khi lịch sử đã đổi.
    const shown = mode === 'king' ? derive(this.map, h, true) : world;
    this.sync(h, shown, extra, dt);
    const th = h.th, thiefy = mode === 'thief' || mode === 'survey';

    const jump = Math.hypot(th.x - this.tp.x, th.y - this.tp.y) > 2.5;
    if (extra.ghost) { this.tp.x = extra.ghost.x; this.tp.y = extra.ghost.y; }
    else { this.tp.x = jump ? th.x : damp(this.tp.x, th.x, thiefy ? 30 : 12, dt); this.tp.y = jump ? th.y : damp(this.tp.y, th.y, thiefy ? 30 : 12, dt); }
    let da = th.a - this.tp.a; da = Math.atan2(Math.sin(da), Math.cos(da)); this.tp.a += da * (1 - Math.exp(-14 * dt));
    if (th.mv && th.down <= 0) this.tp.bob += dt * 11;

    const down = th.down > 0;
    const X = wx(this.tp.x), Z = wz(this.tp.y);
    this.thief.position.set(X, Math.abs(Math.sin(this.tp.bob)) * 0.05, Z); this.thief.rotation.set(0, -this.tp.a, Math.sin(this.tp.bob) * 0.06);
    const showT = mode !== 'title' && mode !== 'recap' && !down && (thiefy ? mode === 'thief' || this.survey < 0.6 : th.torch || th.di >= 0);
    this.gb = damp(this.gb, showT && mode === 'king' ? 1 : 0, 7, dt);
    this.body.visible = thiefy ? showT : mode === 'recap' ? !!extra.ghost : mode === 'king' && this.gb > 0.3; this.ghost.visible = mode === 'king' && this.gb > 0.02;
    (this.ghost.material as THREE.ShaderMaterial).uniforms.uOp.value = this.gb * 0.4;
    (this.body.material as THREE.ShaderMaterial).uniforms.uForm.value = mode === 'recap' ? 0 : 2;
    this.thief.scale.setScalar(mode === 'recap' ? 1.8 : thiefy ? (th.inv > 0 && Math.sin(T * 30) > 0 ? 0.92 : 1) : 1.35);
    const fl = 0.9 + 0.1 * Math.sin(T * 23) + 0.06 * Math.sin(T * 41);
    for (const [s, k] of [[this.flame, 1.25], [this.flame2, 0.42]] as const) { s.visible = th.torch && (this.body.visible || this.ghost.visible); s.position.set(0.24, 0.72, 0.21); s.scale.setScalar(k * fl * (thiefy ? 1 : 0.75)); (s.material as THREE.SpriteMaterial).opacity = thiefy ? 1 : this.gb * 0.45; (s.material as THREE.SpriteMaterial).color.set(thiefy ? (s === this.flame ? '#ff9b3d' : '#fff0c0') : s === this.flame ? '#ffb35a' : '#fff0c0'); }
    if (th.torch && thiefy && showT && Math.random() < dt * 14) this.fx.add(X + 0.1, 0.75, Z, (Math.random() - 0.5) * 0.3, 0.7, (Math.random() - 0.5) * 0.3, new THREE.Color('#ffa347'), 0.07, 0.8, -0.3);
    let mi = 0;
    h.a.forEach((s, i) => { const m = this.motes[i]; m.visible = s === 1 && (this.body.visible || this.ghost.visible); if (!m.visible) return; const a = T * 2.4 + mi++ * 1.05; m.position.set(X + Math.cos(a) * 0.42, 0.55 + Math.sin(T * 3 + i) * 0.08, Z + Math.sin(a) * 0.42); });
    this.ring.visible = th.di >= 0 && (thiefy || mode === 'king') && !down;
    if (this.ring.visible) { this.ring.position.set(X, 0.9, Z); const g = this.ring.geometry as THREE.RingGeometry; g.dispose(); this.ring.geometry = new THREE.RingGeometry(0.42, 0.52, 40, 1, Math.PI / 2, -Math.max(0.02, th.dp) * Math.PI * 2); }

    // ánh sáng & thời đại
    const R = mode === 'thief' ? (down ? 0.2 : th.torch ? TORCH_R * (0.97 + 0.03 * fl) : DARK_R) : 0;
    this.lr = damp(this.lr, R, th.torch ? 9 : 5, dt);
    U.uLp.value.set(X, 1.15, Z);
    this.bub = damp(this.bub, th.gl > 0 && thiefy ? 8.5 * Math.min(1, th.gl / 0.45) : 0, th.gl > 0 ? 5 : 9, dt);
    U.uSweep.value.set(0, 0); U.uFlash.value = Math.max(0, U.uFlash.value - dt * 1.6);
    if (thiefy) {
      U.uAge.value = 1; U.uBub.value.set(X, Z, this.bub < 0.05 ? 0 : this.bub, 0);
      const sv = mode === 'survey' ? this.survey : Math.max(0, this.survey - 0.15);
      U.uAmbF.value.setRGB(0.012 + 0.42 * sv, 0.02 + 0.55 * sv, 0.026 + 0.55 * sv); U.uMem.value = 0.2;
      if (th.torch) U.uTorch.value.setRGB(2.15, 1.42, 0.8); else U.uTorch.value.setRGB(0.5, 0.78, 0.98);
      U.uAmbP.value.setRGB(0.68, 0.54, 0.42);
    } else if (mode === 'king') {
      U.uAge.value = 0; U.uBub.value.set(X, Z, this.gb * 1.35, 1); U.uAmbF.value.setRGB(0.62, 0.86, 0.86); U.uMem.value = 0; U.uTorch.value.setRGB(0, 0, 0); U.uAmbP.value.setRGB(0.6, 0.54, 0.5);
    } else { U.uBub.value.set(0, 0, 0, 0); U.uAmbF.value.setRGB(0.6, 0.8, 0.78); U.uMem.value = 0; U.uTorch.value.setRGB(0, 0, 0); U.uAmbP.value.setRGB(0.66, 0.52, 0.42); }
    if (mode === 'title') { this.sweepT += dt; U.uSweep.value.set(1, Math.sin(this.sweepT * 0.32) * 7.5); }
    this.light(this.tp.x, this.tp.y, this.lr, 1, world.solid, h);
    const past = mode === 'title' ? 0.25 : U.uAge.value === 0 ? 0.5 : thiefy && this.bub > 3 ? 0.5 : 0;
    for (const s of this.lamps) { const sm = s.material as THREE.SpriteMaterial; sm.opacity = damp(sm.opacity, past * (0.9 + 0.1 * Math.sin(T * 9 + s.position.x * 5)), 6, dt); s.visible = sm.opacity > 0.01; }
    if (thiefy && Math.random() < dt * 5) this.fx.add(X + (Math.random() - 0.5) * 7, 0.3 + Math.random(), Z + (Math.random() - 0.5) * 7, 0.05, 0.05, 0.05, new THREE.Color(th.torch ? '#6b4a28' : '#23404a'), 0.06, 3.5);

    this.drawSnakes(h, dt, mode === 'thief' || mode === 'king');
    if (mode === 'king') { (this.snakeM.material as THREE.ShaderMaterial).uniforms.uForm.value = 0; } else (this.snakeM.material as THREE.ShaderMaterial).uniforms.uForm.value = 2;

    // ô đang chọn
    const hv = mode === 'king' ? extra.hover : null;
    this.hovCells.forEach((m) => (m.visible = false));
    if (hv && hv.c >= 0) {
      const col = hv.ok ? TOOLS[hv.k].color : '#ff2d1f', list = hv.k === NUOC && hv.ok ? riverCells(this.map, h, hv.c) : [hv.c];
      const put = (c: number, i: number, q: string, op: number, y = 0.06) => { const m = this.hovCells[i]; if (!m) return; m.visible = true; m.position.set(wx(cx(c) + 0.5), y, wz(cy(c) + 0.5)); (m.material as THREE.MeshBasicMaterial).color.set(q); (m.material as THREE.MeshBasicMaterial).opacity = op; };
      list.forEach((c, i) => put(c, i, col, c === hv.c ? 0.75 : 0.45));
      if (hv.k === CAY && hv.ok) { let i = 1; for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { const x = cx(hv.c) + dx, y = cy(hv.c) + dy; if (x > 0 && y > 0 && x < W - 1 && y < H - 1 && this.map.wall[cell(x, y)]) put(cell(x, y), i++, '#7dffa6', 0.5, WALL + 0.03); } }
    }
    this.trail.visible = !!extra.trail && extra.trail.length > 1;
    if (this.trail.visible) {
      const p = extra.trail!, a: number[] = [];
      for (let i = 1; i < p.length; i++) {
        const u = p[i - 1], v = p[i], dx = v.x - u.x, dy = v.y - u.y, d = Math.hypot(dx, dy); if (d < 0.02 || d > 2.5) continue;
        const w = 0.02 + 0.07 * (i / p.length), nx = (-dy / d) * w, ny = (dx / d) * w;
        const q = [[u.x + nx, u.y + ny], [u.x - nx, u.y - ny], [v.x - nx, v.y - ny], [v.x + nx, v.y + ny]].map(([x, y]) => [wx(x), 0.5, wz(y)]);
        for (const k of [0, 1, 2, 0, 2, 3]) a.push(...q[k]);
      }
      this.trail.geometry.dispose(); this.trail.geometry = new THREE.BufferGeometry(); this.trail.geometry.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
    }

    this.fx.tick(dt);
    if (mode === 'recap') this.split();
    else { this.aim(dt, th); this.r.setScissorTest(false); this.r.setViewport(0, 0, this.vw, this.vh); this.r.render(this.scene, this.cam); }
    this.quality(dt);
  }

  /** Hai thời đại cạnh nhau: trái (hoặc trên) là quá khứ, còn lại là tương lai. */
  private split() {
    const { t, r, b, l } = this.ins, w = this.vw - l - r, h = this.vh - t - b, wide = w / h > (2 * W) / H * 0.62;
    this.r.setScissorTest(false); this.r.setViewport(0, 0, this.vw, this.vh); this.r.clear();
    this.r.setScissorTest(true); this.r.autoClear = true;
    for (let i = 0; i < 2; i++) {
      const cw = wide ? w / 2 : w, ch = wide ? h : h / 2, x = l + (wide ? i * cw : 0), y = this.vh - t - (wide ? ch : (i + 1) * ch);
      const pitch = 1.31, D = this.fit(pitch, cw / ch, 1, 1, 0.15);
      this.cam.position.set(0, Math.sin(pitch) * D, Math.cos(pitch) * D); this.cam.lookAt(0, 0, 0); this.cam.updateMatrixWorld(); this.project(cw / ch, 0, -this.fitMid);
      U.uAge.value = i; this.r.setViewport(x, y, cw, ch); this.r.setScissor(x, y, cw, ch); this.r.render(this.scene, this.cam);
    }
    this.r.setScissorTest(false); this.camInit = false;
  }

  /** Máy yếu thì giảm độ nét thay vì giật hình. */
  private quality(dt: number) {
    if (++this.frames < 90) return;
    this.slow = this.slow * 0.95 + (dt > 0.024 ? 1 : 0) * 0.05;
    if (this.slow > 0.6 && this.dpr > 1.01) { this.dpr = Math.max(1, this.dpr - 0.34); this.slow = 0; this.frames = 0; this.resize(this.vw, this.vh); }
  }
}
