import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
// @ts-ignore
import { GET } from '../api/relay.js';

// Dựng lại đúng môi trường mà Vercel trao cho hàm: ngữ cảnh có upgradeWebSocket() trả về req/socket/head.
test('api/relay chuyển gói tin giữa hai người cùng phòng, không lọt sang phòng khác', async () => {
  const S = Symbol.for('@vercel/request-context');
  const srv = http.createServer();
  srv.on('upgrade', (req, socket, head) => {
    (globalThis as any)[S] = { get: () => ({ headers: req.headers, upgradeWebSocket: () => ({ req, socket, head }) }) };
    GET(new Request('http://x' + req.url, { headers: { upgrade: 'websocket' } }));
  });
  await new Promise<void>((r) => srv.listen(0, r));
  const port = (srv.address() as any).port, open = (r: string) => new Promise<WebSocket>((ok, no) => { const w = new WebSocket(`ws://127.0.0.1:${port}/api/relay?r=${r}`); w.on('open', () => ok(w)); w.on('error', no); });
  const a = await open('phongmot1'), b = await open('phongmot1'), c = await open('phonghai2');
  let leak = false; c.on('message', () => (leak = true)); a.on('message', () => (leak = true));
  const got = new Promise<Buffer>((r) => b.on('message', (d) => r(d as Buffer)));
  a.send(Buffer.from([1, 2, 3]));
  assert.deepEqual([...(await got)], [1, 2, 3]);
  await new Promise((r) => setTimeout(r, 80)); assert.equal(leak, false);
  const bad = new WebSocket(`ws://127.0.0.1:${port}/api/relay?r=x`); assert.equal(await new Promise((r) => bad.on('close', r)), 1008);
  const plain = await GET(new Request('http://x/api/relay')); assert.equal(plain.status, 200);
  for (const w of [a, b, c]) w.terminate(); srv.close();
});
