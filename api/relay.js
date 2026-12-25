import { upgradeWebSocket } from '@vercel/functions';
import { join } from './_rooms.js';

export function GET(request) {
  const room = new URL(request.url, 'http://x').searchParams.get('r') ?? '';
  if ((request.headers.get('upgrade') ?? '').toLowerCase() !== 'websocket') {
    return new Response('Thiên Thu relay', { status: 200 });
  }
  return upgradeWebSocket((ws) => join(room, ws), { maxPayload: 64 * 1024 });
}
