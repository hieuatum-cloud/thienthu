import { defineConfig, type Plugin } from 'vite';
import { WebSocketServer } from 'ws';
import type { Server } from 'node:http';
// @ts-ignore
import { join } from './api/_rooms.js';

/** Khi chạy ở máy (npm run dev / preview), dựng sẵn trạm chuyển tiếp giống hàm api/relay trên Vercel. */
const relay = (): Plugin => {
  const attach = (server: Server | null) => {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
    server?.on('upgrade', (req, socket, head) => {
      const u = new URL(req.url ?? '/', 'http://x');
      if (u.pathname !== '/api/relay') return;
      wss.handleUpgrade(req, socket, head, (ws) => join(u.searchParams.get('r') ?? '', ws));
    });
  };
  return {
    name: 'thien-thu-relay',
    configureServer: (s) => attach(s.httpServer as Server | null),
    configurePreviewServer: (s) => attach(s.httpServer as Server | null),
  };
};

export default defineConfig({
  plugins: [relay()],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
