/**
 * Ba đường nối chạy song song, đường nào sống thì dùng:
 *  1. rtc   – hai máy nối thẳng với nhau (WebRTC), nhanh nhất
 *  2. site  – hàm WebSocket /api/relay trên chính trang này
 *  3. mqtt  – các trạm MQTT công cộng (hoặc trạm riêng qua biến môi trường)
 * Gói tin qua trạm trung gian được mã hóa AES-GCM bằng khóa sinh từ mã phòng.
 */
export type Msg = { k: string; [x: string]: any };
type Name = 'site' | `mqtt${number}`;
interface Relay { name: Name; up: boolean; heard: number; send(d: Uint8Array<ArrayBuffer>): void; close(): void }

const env = import.meta.env;
const MQTT: string[] = (env.VITE_MQTT_URLS as string | undefined)?.split(',').map((s) => s.trim()).filter(Boolean) ?? [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
const ICE: RTCConfiguration = {
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }],
};

const enc = new TextEncoder(), dec = new TextDecoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export class Net {
  iid: string;
  onMsg: (m: Msg) => void = () => {};
  relays: Relay[] = [];
  private key: CryptoKey | null = null;
  private topic = '';
  private seq = 0;
  private seen = new Map<string, Set<number>>();
  private closed = false;
  private pc: RTCPeerConnection | null = null;
  private rel: RTCDataChannel | null = null;
  private fast: RTCDataChannel | null = null;
  private peer = '';
  private rtcTry = 0;
  private rtcAt = 0;
  private cands: RTCIceCandidateInit[] = [];
  noRtc = false;

  constructor(iid: string) { this.iid = iid; }

  get rtc() { return this.rel?.readyState === 'open'; }
  get relayUp() { return this.relays.filter((r) => r.up).length; }
  get via(): string {
    if (this.rtc) return 'rtc';
    const r = this.bestRelay();
    return r ? r.name : '';
  }

  async open(room: string) {
    if (crypto.subtle) {
      this.topic = hex(await crypto.subtle.digest('SHA-256', enc.encode('thien-thu/phong/' + room))).slice(0, 32);
      const raw = await crypto.subtle.digest('SHA-256', enc.encode('thien-thu/khoa/' + room));
      this.key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    } else {
      this.topic = [...room].map((c) => c.charCodeAt(0).toString(16)).join('').padEnd(32, '0').slice(0, 32);
    }
    if (this.closed) return;
    this.openSite();
    if (MQTT[0] !== 'off') this.openMqtt().catch(() => {});
  }

  private openSite() {
    const r: Relay = { name: 'site', up: false, heard: 0, send: () => {}, close: () => {} };
    this.relays.push(r);
    let fails = 0;
    const connect = () => {
      if (this.closed) return;
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/relay?r=${this.topic}`);
      ws.binaryType = 'arraybuffer';
      r.send = (d) => { if (ws.readyState === 1) ws.send(d); };
      r.close = () => ws.close();
      ws.onopen = () => { r.up = true; fails = 0; };
      ws.onmessage = (e) => this.fromRelay(r, new Uint8Array(e.data));
      ws.onclose = () => { r.up = false; fails++; setTimeout(connect, Math.min(15000, 600 * 1.7 ** fails)); };
    };
    connect();
  }

  private async openMqtt() {
    const { connect } = (await import('mqtt')).default;
    if (this.closed) return;
    MQTT.forEach((url, i) => {
      const r: Relay = { name: `mqtt${i}`, up: false, heard: 0, send: () => {}, close: () => {} };
      this.relays.push(r);
      const base = `thienthu/${this.topic}`;
      const c = connect(url, {
        clientId: 'tt' + this.iid + i, keepalive: 20, reconnectPeriod: 4000, connectTimeout: 9000, clean: true,
        username: env.VITE_MQTT_USERNAME, password: env.VITE_MQTT_PASSWORD, resubscribe: true,
      });
      c.on('connect', () => c.subscribe(`${base}/+`, (e) => { if (!e) r.up = true; }));
      c.on('close', () => { r.up = false; });
      c.on('error', () => {});
      c.on('message', (t: string, p: Uint8Array) => { if (!t.endsWith(this.iid)) this.fromRelay(r, new Uint8Array(p)); });
      r.send = (d) => { if (c.connected) c.publish(`${base}/${this.iid}`, d as any, { qos: 0 }); };
      r.close = () => c.end(true);
    });
  }

  private async fromRelay(r: Relay, d: Uint8Array<ArrayBuffer>) {
    try {
      let raw: ArrayBuffer | Uint8Array = d;
      if (this.key) raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.slice(0, 12) }, this.key, d.slice(12));
      r.heard = performance.now();
      this.take(JSON.parse(dec.decode(raw)));
    } catch { /* gói lạ trên kênh công cộng: bỏ qua */ }
  }

  private take(m: Msg) {
    if (this.closed || m.f === this.iid) return;
    let s = this.seen.get(m.f);
    if (!s) this.seen.set(m.f, (s = new Set()));
    if (s.has(m.q)) return;
    s.add(m.q);
    if (s.size > 600) for (const q of s) { s.delete(q); if (s.size <= 400) break; }
    if (m.k === 'sig') { if (m.to === this.iid) this.onSig(m).catch(() => {}); return; }
    this.onMsg(m);
  }

  private bestRelay() {
    let b: Relay | null = null;
    for (const r of this.relays) if (r.up && performance.now() - r.heard < 4000 && (!b || r.heard > b.heard + 400)) b = r;
    return b;
  }

  /** mode: 'fast' gói vị trí, mất cũng được; 'sure' gói cần tới; 'all' gửi mọi đường (nhịp tim, chào hỏi) */
  async send(m: Msg, mode: 'fast' | 'sure' | 'all' = 'sure') {
    const s = JSON.stringify({ ...m, f: this.iid, q: ++this.seq });
    if (this.rtc) {
      const ch = mode === 'fast' && this.fast?.readyState === 'open' ? this.fast : this.rel!;
      try { if (ch.bufferedAmount < 1 << 18) ch.send(s); } catch { /* kênh vừa đóng */ }
      if (mode !== 'all') return;
    }
    const best = mode === 'all' ? null : this.bestRelay();
    const to = best ? [best] : this.relays.filter((r) => r.up);
    if (!to.length) return;
    let d = enc.encode(s) as Uint8Array<ArrayBuffer>;
    if (this.key) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, d));
      d = new Uint8Array(12 + ct.length); d.set(iv); d.set(ct, 12);
    }
    for (const r of to) r.send(d);
  }

  /** Gọi đều đặn khi biết đối thủ đang có mặt: tự dựng (lại) đường nối thẳng. */
  keepRtc(peer: string) {
    if (this.noRtc || typeof RTCPeerConnection === 'undefined') return;
    const now = performance.now();
    if (peer !== this.peer) { this.dropRtc(); this.peer = peer; this.rtcTry = 0; this.rtcAt = 0; }
    if (this.rtc || this.iid > peer) return;
    const wait = this.rtcTry < 4 ? 9000 : 30000;
    if (this.pc && now - this.rtcAt < wait) return;
    if (!this.pc && this.rtcAt && now - this.rtcAt < 1500) return;
    this.rtcTry++; this.rtcAt = now;
    this.offer().catch(() => {});
  }

  private dropRtc() {
    this.rel = this.fast = null; this.cands = [];
    const p = this.pc; this.pc = null;
    if (p) { p.onicecandidate = p.ondatachannel = p.onconnectionstatechange = null; p.close(); }
  }

  private make(id: string) {
    this.dropRtc();
    const pc = new RTCPeerConnection(ICE);
    this.pc = pc;
    (pc as any).tid = id;
    pc.onicecandidate = (e) => { if (e.candidate) this.send({ k: 'sig', to: this.peer, id, c: e.candidate.toJSON() }, 'all'); };
    pc.onconnectionstatechange = () => {
      if (pc === this.pc && (pc.connectionState === 'failed' || pc.connectionState === 'closed')) this.dropRtc();
    };
    return pc;
  }
  private hook(ch: RTCDataChannel) {
    if (ch.label === 'rel') this.rel = ch; else this.fast = ch;
    ch.onmessage = (e) => { try { this.take(JSON.parse(e.data)); } catch { /* bỏ qua */ } };
    ch.onclose = () => { if (this.rel === ch) this.dropRtc(); };
  }

  private async offer() {
    const id = Math.random().toString(36).slice(2, 8);
    const pc = this.make(id);
    this.hook(pc.createDataChannel('rel'));
    this.hook(pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
    await pc.setLocalDescription(await pc.createOffer());
    this.send({ k: 'sig', to: this.peer, id, d: pc.localDescription!.toJSON() }, 'all');
  }

  private async onSig(m: Msg) {
    if (this.noRtc || typeof RTCPeerConnection === 'undefined') return;
    if (m.d?.type === 'offer') {
      this.peer = m.f;
      const pc = this.make(m.id);
      pc.ondatachannel = (e) => this.hook(e.channel);
      await pc.setRemoteDescription(m.d);
      await pc.setLocalDescription(await pc.createAnswer());
      this.send({ k: 'sig', to: m.f, id: m.id, d: pc.localDescription!.toJSON() }, 'all');
      for (const c of this.cands.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      return;
    }
    const pc = this.pc;
    if (m.c && (!pc || (pc as any).tid !== m.id || !pc.remoteDescription)) { if (!pc || (pc as any).tid === m.id) this.cands.push(m.c); return; }
    if (!pc || (pc as any).tid !== m.id) return;
    if (m.d) {
      await pc.setRemoteDescription(m.d);
      for (const c of this.cands.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    } else if (m.c) await pc.addIceCandidate(m.c).catch(() => {});
  }

  close() {
    this.closed = true;
    this.dropRtc();
    // chừa một nhịp để gói "tạm biệt" kịp bay đi
    setTimeout(() => this.relays.forEach((r) => r.close()), 250);
  }
}
