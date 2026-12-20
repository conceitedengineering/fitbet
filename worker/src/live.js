import { DurableObject } from 'cloudflare:workers';
import { relay } from './relay.js';

/**
 * One room per debt. The person paying (host) and the person owed (viewer)
 * each hold a WebSocket here. The room only passes WebRTC setup messages and
 * rep counts between them; the video itself goes peer to peer.
 * Uses the WebSocket Hibernation API, so an idle room costs nothing.
 */
export class LiveRoom extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/notify') {
      const { event, data } = await request.json();
      for (const ws of this.ctx.getWebSockets()) send(ws, event, data);
      return new Response('ok');
    }
    const role = url.searchParams.get('role');
    if (!['host', 'viewer'].includes(role)) return new Response('Bad role', { status: 400 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [role]);
    const other = role === 'host' ? 'viewer' : 'host';
    send(server, 'hello', { role });
    send(server, 'peer', { role: other, online: this.ctx.getWebSockets(other).length > 0 });
    for (const ws of this.ctx.getWebSockets(other)) send(ws, 'peer', { role, online: true });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    const [role] = this.ctx.getTags(ws);
    const out = relay(role, message);
    if (!out) return;
    for (const peer of this.ctx.getWebSockets(out.to)) send(peer, 'signal', out.signal);
  }

  async webSocketClose(ws) {
    this.left(ws);
  }

  async webSocketError(ws) {
    this.left(ws);
  }

  left(ws) {
    const [role] = this.ctx.getTags(ws);
    const other = role === 'host' ? 'viewer' : 'host';
    const stillHere = this.ctx.getWebSockets(role).filter((s) => s !== ws).length > 0;
    for (const peer of this.ctx.getWebSockets(other)) send(peer, 'peer', { role, online: stillHere });
  }
}

function send(ws, event, data) {
  try {
    ws.send(JSON.stringify({ event, data }));
  } catch {
    // The socket already closed.
  }
}
