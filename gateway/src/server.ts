import {createServer} from 'node:http';
import {createConnection, type Socket} from 'node:net';
import {performance} from 'node:perf_hooks';
import {WebSocket, WebSocketServer} from 'ws';
import type {Config} from './config.js';
import {FrameReader, requestFrame} from './framing.js';

type RoutePhase = 'CONNECTING' | 'CONNECTED' | 'CLOSING' | 'CLOSED';
type CloseStats = {
  phase: 'CONNECTING' | 'CONNECTED';
  code: number;
  reason: string;
  observedCode: number;
  observedReason: string;
  transportError: boolean;
  count: number;
};

export function createGateway(cfg: Config, dial = createConnection) {
  const metrics = {activeWS: 0, activeTCP: 0, transportErrors: 0, overloads: 0, peakBuffered: 0,
    bufferedBytes: 0, peakRouteBuffered: 0, requestFrames: 0, eventFrames: 0, requestBytes: 0, eventBytes: 0};
  const routes = new Set<{close: () => void; heartbeat: () => void; buffered: () => number; done: Promise<void>}>();
  const closes = new Map<string, CloseStats>();
  let stopping = false;
  const http = createServer({requestTimeout: 10000, headersTimeout: 5000}, (req, res) => {
    const health = req.method === 'GET' && req.url === '/health';
    res.writeHead(health ? (stopping ? 503 : 200) : 404,
      {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
    res.end(JSON.stringify(health ? {gateway: stopping ? 'stopping' : 'ok', upstream: 'not-probed'} : {error: 'not-found'}));
  });
  http.maxConnections = cfg.maxConnections + 32;
  const wss = new WebSocketServer({noServer: true, maxPayload: cfg.maxPayload, perMessageDeflate: false});
  const recorded = () => {
    metrics.bufferedBytes = [...routes].reduce((total, route) => total + route.buffered(), 0);
    metrics.peakBuffered = Math.max(metrics.peakBuffered, metrics.bufferedBytes);
  };
  const heart = setInterval(() => { for (const route of routes) route.heartbeat(); }, cfg.heartbeatMs);
  heart.unref();

  http.on('upgrade', (req, socket, head) => {
    const status = req.url !== '/ws' ? '404 Not Found' :
      !req.headers.origin || !cfg.origins.has(req.headers.origin) ? '403 Forbidden' :
      stopping || routes.size >= cfg.maxConnections ? '503 Service Unavailable' : undefined;
    if (status) {
      socket.on('error', () => socket.destroy());
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      return;
    }
    wss.handleUpgrade(req, socket, head, attach);
  });

  function attach(ws: WebSocket) {
    const tcp: Socket = dial({host: cfg.tcpHost, port: cfg.tcpPort});
    tcp.setNoDelay(true);
    const reader = new FrameReader();
    let state: RoutePhase = 'CONNECTING';
    let wsClosed = false, tcpClosed = false, pong = true, connected = false, sawUpstream = false;
    let remaining = cfg.requestsPerSecond, last = performance.now();
    let force: NodeJS.Timeout | undefined;
    let cause: Omit<CloseStats, 'observedCode' | 'observedReason' | 'count'>;
    let observedCode = 1006;
    let observedReason = 'NONE';
    let resolveDone!: () => void;
    const done = new Promise<void>(resolve => { resolveDone = resolve; });
    const pending = () => tcp.writableLength + ws.bufferedAmount;
    function meter() {
      metrics.peakRouteBuffered = Math.max(metrics.peakRouteBuffered, pending());
      recorded();
    }
    function finish() {
      if (!wsClosed || !tcpClosed || state === 'CLOSED') return;
      clearTimeout(force);
      state = 'CLOSED';
      const key = JSON.stringify([cause.phase, cause.code, cause.reason, observedCode, observedReason]);
      const previous = closes.get(key);
      if (previous) previous.count++;
      else closes.set(key, {...cause, observedCode, observedReason, count: 1});
      routes.delete(route);
      recorded();
      resolveDone();
    }
    function close(code: number, reason: string, transportError = code === 1011 || code === 1013 || code === 4001) {
      if (state === 'CLOSING' || state === 'CLOSED') return;
      cause = {phase: state, code, reason, transportError};
      state = 'CLOSING';
      clearTimeout(connectTimer);
      if (transportError) metrics.transportErrors++;
      tcp.destroy();
      if (!wsClosed) {
        ws.close(code, reason);
        ws.resume();
        force = setTimeout(() => ws.terminate(), 1000);
        force.unref();
      }
    }
    function upstreamClose(reason: string) {
      // ws may already be replying to a peer's close frame. Preserve that
      // cause even if TCP EOF or a pending write callback arrives first.
      if (ws.readyState !== WebSocket.OPEN) { tcp.destroy(); return; }
      close(1011, reason);
    }
    function overload() {
      metrics.overloads++;
      close(1013, 'GATEWAY_BACKPRESSURE');
    }
    const route = {
      close: () => close(1001, 'GATEWAY_SHUTDOWN'),
      heartbeat() {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (!pong) return close(4001, 'GATEWAY_HEARTBEAT_TIMEOUT');
        pong = false;
        ws.ping(undefined, undefined, error => {
          if (error && ws.readyState === WebSocket.OPEN) close(1011, 'GATEWAY_WS_ERROR');
        });
      },
      buffered: pending, done
    };
    routes.add(route);
    metrics.activeWS++;
    const connectTimer = setTimeout(() => close(1011, 'UPSTREAM_CONNECT_TIMEOUT'), cfg.connectMs);
    tcp.on('connect', () => {
      if (state !== 'CONNECTING') return;
      clearTimeout(connectTimer);
      connected = true;
      state = 'CONNECTED';
      metrics.activeTCP++;
    });
    tcp.on('drain', () => { if (state === 'CONNECTED') ws.resume(); meter(); });
    tcp.on('error', () => upstreamClose(connected ? 'UPSTREAM_SOCKET_ERROR' : 'UPSTREAM_CONNECT_FAILED'));
    tcp.on('end', () => {
      try { reader.end(); } catch { upstreamClose('UPSTREAM_TRUNCATED_FRAME'); return; }
      upstreamClose(sawUpstream ? 'UPSTREAM_CLOSED' : 'UPSTREAM_CLOSED_OR_FULL');
    });
    tcp.on('close', () => {
      if (connected) metrics.activeTCP--;
      tcpClosed = true;
      upstreamClose('UPSTREAM_CLOSED');
      finish();
    });
    tcp.on('data', (chunk: Buffer) => {
      if (state !== 'CONNECTED') return;
      try {
        reader.push(chunk, frame => {
          if (ws.readyState !== WebSocket.OPEN) { tcp.destroy(); return false; }
          if (pending() + frame.length + 10 > cfg.queueBytes) { overload(); return false; }
          sawUpstream = true;
          metrics.eventFrames++;
          metrics.eventBytes += frame.length + 1;
          ws.send(frame, {binary: false}, error => {
            if (error && ws.readyState === WebSocket.OPEN) close(1011, 'GATEWAY_WS_ERROR');
            else if (state === 'CONNECTED' && ws.bufferedAmount < cfg.queueBytes / 4) tcp.resume();
            meter();
          });
          if (ws.bufferedAmount >= cfg.queueBytes / 2) tcp.pause();
          meter();
          return true;
        });
      } catch { close(1011, 'UPSTREAM_INVALID_FRAME'); }
    });
    ws.on('pong', () => { pong = true; });
    ws.on('message', (data, binary) => {
      if (state !== 'CONNECTING' && state !== 'CONNECTED') return;
      if (binary) { close(1003, 'TEXT_REQUIRED'); return; }
      const now = performance.now();
      remaining = Math.min(cfg.requestsPerSecond, remaining + (now - last) * cfg.requestsPerSecond / 1000);
      last = now;
      if (remaining < 1) { close(1008, 'GATEWAY_RATE_LIMIT'); return; }
      remaining--;
      let frame: Buffer;
      try { frame = requestFrame(data as Buffer); } catch { close(1007, 'INVALID_JSON_FRAME'); return; }
      if (pending() + frame.length > cfg.queueBytes) { overload(); return; }
      metrics.requestFrames++;
      metrics.requestBytes += frame.length;
      if (!tcp.write(frame)) ws.pause();
      meter();
    });
    ws.on('error', (error: NodeJS.ErrnoException) => {
      // ws sets a protocol close code for malformed frames and excessive payloads.
      if (error.code?.startsWith('WS_ERR_')) {
        const code = error.code === 'WS_ERR_INVALID_UTF8' ? 1007 :
          error.code === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH' ||
          error.code === 'WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH' ? 1009 : 1002;
        close(code, 'CLIENT_WS_PROTOCOL_ERROR', false);
      } else if (ws.readyState === WebSocket.OPEN) close(1011, 'GATEWAY_WS_ERROR');
    });
    ws.on('close', (code, reason) => {
      wsClosed = true;
      observedCode = code;
      // Peer-provided reason strings are arbitrary and can contain secrets.
      if (reason.length) observedReason = cause?.reason === reason.toString() ? cause.reason : 'PEER_REASON';
      metrics.activeWS--;
      close(code, code === 1006 ? 'CLIENT_ABNORMAL_CLOSE' : 'CLIENT_CLOSED', code === 1006);
      finish();
    });
  }

  let shutdown: Promise<void> | undefined;
  return {
    http, metrics: () => ({...metrics, activeRoutes: routes.size,
      closes: [...closes.values()].map(entry => ({...entry}))}), close() {
      if (shutdown) return shutdown;
      stopping = true;
      clearInterval(heart);
      const open = [...routes];
      for (const route of open) route.close();
      shutdown = Promise.all([
        new Promise<void>(resolve => http.close(() => resolve())),
        new Promise<void>(resolve => wss.close(() => resolve())),
        ...open.map(route => route.done)
      ]).then(() => undefined);
      return shutdown;
    }
  };
}
