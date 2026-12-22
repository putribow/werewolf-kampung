// Server: satu "Room" (Durable Object) untuk tiap ruangan.
import { DurableObject } from 'cloudflare:workers';
import * as G from './game.js';

const IDLE = 6 * 3600 * 1000; // ruangan yang didiamkan 6 jam dihapus

export default {
  fetch(req, env) {
    const m = new URL(req.url).pathname.match(/^\/ws\/([A-Z2-9]{6})$/);
    if (!m) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Tidak ada', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Butuh WebSocket', { status: 426 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch() {
    if (this.ctx.getWebSockets().length >= 40) return new Response('Terlalu ramai', { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  opts() { return { now: Date.now(), speed: Number(this.env.SPEED) || 1, rand: G.rules.random }; }
  async load() { this.s ??= await this.ctx.storage.get('s'); return this.s; }

  async webSocketMessage(ws, raw) {
    let m;
    try { if (typeof raw !== 'string' || raw.length > 2000) return; m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    let s = await this.load();
    const o = this.opts();
    const ticked = s ? G.tick(s, o) : false;
    const who = ws.deserializeAttachment() || {};
    try {
      if (m.t === 'join') {
        let p = s?.players.find(q => q.token === m.token);
        if (!p) {
          if (!s && !m.create) throw new Error('Ruangan tidak ditemukan.');
          s ??= G.newRoom();
          p = G.addPlayer(s, m.name);
          this.s = s;
        }
        ws.serializeAttachment({ token: p.token });
        ws.send(JSON.stringify({ t: 'joined', token: p.token }));
      } else {
        const i = s ? s.players.findIndex(q => q.token === who.token) : -1;
        if (i < 0) throw new Error('Kamu belum bergabung.');
        if (m.t === 'chat') {
          if (o.now - (who.last || 0) < 400) throw new Error('Pelan-pelan, jangan spam.');
          ws.serializeAttachment({ ...who, last: o.now });
        }
        // Tuan rumah menutup ruangan (atau keluar): ruangan dihapus untuk semua.
        if (i === 0 && (m.t === 'close' || m.t === 'leave')) return await this.destroy();
        G.command(s, i, m, this.host(), o);
        if (m.t === 'leave') { ws.serializeAttachment({}); ws.send(JSON.stringify({ t: 'left' })); }
      }
    } catch (e) {
      ws.send(JSON.stringify({ t: 'error', text: e.message, joined: !!ws.deserializeAttachment()?.token }));
      if (!ticked) return;
    }
    if (this.s) await this.commit();
  }

  async webSocketClose(ws) { ws.serializeAttachment({}); if (await this.load()) this.send(); }
  async webSocketError(ws) { await this.webSocketClose(ws); }

  async alarm() {
    const s = await this.load();
    if (!s) return;
    if (G.tick(s, this.opts())) return this.commit();
    if (!s.deadline && !this.ctx.getWebSockets().length) { await this.ctx.storage.deleteAll(); this.s = undefined; return; }
    await this.ctx.storage.setAlarm(s.deadline || Date.now() + IDLE);
  }

  online() {
    return new Set(this.ctx.getWebSockets().map(w => w.deserializeAttachment()?.token).filter(Boolean));
  }
  // Tuan rumah = pembuat ruangan, walaupun sedang terputus.
  host() { return 0; }

  async destroy() {
    this.s = undefined;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    for (const w of this.ctx.getWebSockets()) {
      try { w.serializeAttachment({}); w.send(JSON.stringify({ t: 'closed' })); } catch { /* sudah putus */ }
    }
  }

  async commit() {
    await this.ctx.storage.put('s', this.s);
    await this.ctx.storage.setAlarm(this.s.deadline || Date.now() + IDLE);
    this.send();
  }

  send() {
    const on = this.online(), host = this.host(), o = this.opts();
    for (const ws of this.ctx.getWebSockets()) {
      const token = ws.deserializeAttachment()?.token;
      if (!token) continue;
      const i = this.s.players.findIndex(p => p.token === token);
      try {
        if (i < 0) { ws.serializeAttachment({}); ws.send(JSON.stringify({ t: 'left' })); }
        else ws.send(JSON.stringify({ t: 'state', v: G.view(this.s, i, on, host, o) }));
      } catch { /* sambungan sudah putus */ }
    }
  }
}
