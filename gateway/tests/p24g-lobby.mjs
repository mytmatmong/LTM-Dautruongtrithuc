import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {performance} from 'node:perf_hooks';
import {createConnection} from 'node:net';
import WebSocket from 'ws';
import {config} from '../dist/config.js';
import {FrameReader} from '../dist/framing.js';
import {createGateway} from '../dist/server.js';

const size = Number(process.argv[2]);
const admission = process.argv[3] ?? 'burst';
assert([2, 10, 25, 50, 75, 100].includes(size));
assert(['burst', 'batch', 'tcp'].includes(admission));
const origin = 'http://127.0.0.1:5173';
const cfg = config({...process.env, GATEWAY_HOST: '127.0.0.1', GATEWAY_PORT: '0', ALLOWED_ORIGINS: origin});
const readyTiming = process.env.ARENA_QA_READY_SPLIT === '1';
const crossings = new Map();
let attachingPeer;
const gateway = admission === 'tcp' ? null : createGateway(cfg, options => {
  const socket = createConnection(options);
  if (readyTiming) {
    assert(Number.isInteger(attachingPeer));
    const trace = {};
    crossings.set(attachingPeer, trace);
    const write = socket.write;
    socket.write = function (chunk, ...args) {
      if (Buffer.isBuffer(chunk) && chunk.includes('"type":"SET_READY"')) trace.tcpWrite = performance.now();
      return write.call(this, chunk, ...args);
    };
    const traceReader = new FrameReader();
    socket.on('data', chunk => traceReader.push(chunk, frame => {
      if (frame.includes('"type":"SET_READY_RESULT"')) trace.tcpRead = performance.now();
      return true;
    }));
  }
  socket.once('connect', () => process.env.ARENA_QA_TRANSPORT === '1' &&
    console.log(JSON.stringify({event: 'upstream_connected', timestamp: new Date().toISOString(),
      localPort: socket.localPort})));
  return socket;
});
if (gateway) {
  if (readyTiming) gateway.http.prependListener('upgrade', req => {
    attachingPeer = Number(req.headers['x-arena-qa-peer']);
  });
  gateway.http.listen(0, '127.0.0.1');
  await once(gateway.http, 'listening');
}

const pauses = new Set();
const peers = [];
const peak = new Map();
let phase = 'auth';
const stats = values => {
  values = [...values].sort((a, b) => a - b);
  return Object.fromEntries([['p50', .5], ['p95', .95], ['p99', .99], ['max', 1]]
    .map(([name, p]) => [name, +values[Math.ceil(values.length * p) - 1].toFixed(2)]));
};

async function saw(check, ms = 10000) {
  const deadline = performance.now() + ms;
  while (!check()) {
    assert(performance.now() < deadline, phase + ' did not converge');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

async function batches(items, count, action) {
  for (let i = 0; i < items.length; i += count)
    await Promise.all(items.slice(i, i + count).map(action));
}

async function connect(index) {
  const ws = gateway ? new WebSocket('ws://127.0.0.1:' + gateway.http.address().port + '/ws',
    {origin, headers: readyTiming ? {'x-arena-qa-peer': String(index)} : undefined}) : null;
  const tcp = ws ? null : createConnection(cfg.tcpPort, cfg.tcpHost);
  const socket = ws ?? tcp;
  let pending, buffered = Buffer.alloc(0);
  const peer = {index, count: 0, bytes: 0, roster: null, rosterAt: null, closed: false};
  const close = new Promise(resolve => socket.once('close', resolve));
  peers.push(peer);
  peer.drain = async () => {
    if (ws) ws.close(1000);
    else tcp.end();
    await close;
  };
  socket.on('close', (code, reason) => {
    peer.closed = true;
    if (phase !== 'cleanup') {
      pauses.add(index);
      console.log(JSON.stringify({event: 'unexpected_close', index, phase, code,
        reason: /^UPSTREAM_[A-Z_]+$/.test(reason?.toString() ?? '') ? reason.toString() : undefined}));
    }
    pending?.reject(new Error('Transport closed during ' + phase));
  });
  socket.on('error', error => pending?.reject(new Error('Socket error ' + error.code)));
  function receive(raw) {
    const event = JSON.parse(raw.toString('utf8'));
    if (event.type === 'LOBBY_UPDATED') {
      peer.count++;
      peer.bytes += raw.length + 1;
      peer.roster = event;
      peer.rosterAt = performance.now();
    }
    if (pending?.type === event.type) {
      const {resolve, started} = pending;
      pending = undefined;
      resolve({event, latency: performance.now() - started});
    }
  }
  if (ws) ws.on('message', receive);
  else tcp.on('data', chunk => {
    buffered = Buffer.concat([buffered, chunk]);
    let newline;
    while ((newline = buffered.indexOf(10)) >= 0) {
      receive(buffered.subarray(0, newline));
      buffered = buffered.subarray(newline + 1);
    }
    assert(buffered.length <= 65535);
  });
  await once(socket, ws ? 'open' : 'connect');
  peer.request = async (type, fields = {}) => {
    assert(!pending && !peer.closed, phase + ' route ' + index);
    let timer;
    try {
      const reply = new Promise((resolve, reject) => {
        pending = {type: type + '_RESULT', resolve, reject, started: performance.now()};
        if (readyTiming && gateway && type === 'SET_READY')
          crossings.get(index).clientSend = pending.started;
        timer = setTimeout(() => reject(new Error(type + ' timed out')), 10000);
      });
      const frame = JSON.stringify({type, ...fields});
      if (ws) ws.send(frame);
      else tcp.write(frame + '\n');
      const result = await reply;
      assert.equal(result.event.status, 'ok', type + ' status');
      if (readyTiming && gateway && type === 'SET_READY')
        crossings.get(index).clientRead = crossings.get(index).clientSend + result.latency;
      peak.set(type, [...(peak.get(type) ?? []), result.latency]);
      return result;
    } finally {
      clearTimeout(timer);
      pending = undefined;
    }
  };
  const auth = {username: 'g24_' + randomBytes(10).toString('hex'),
    password: randomBytes(12).toString('hex')};
  await peer.request('REGISTER', auth);
  await peer.request('LOGIN', auth);
}

try {
  await batches(Array.from({length: size}, (_, i) => i), 12, connect);
  phase = 'join';
  await batches(peers, admission === 'batch' ? 12 : size, peer => peer.request('JOIN_LOBBY'));
  await saw(() => peers.every(peer => peer.roster?.player_count === size));
  assert(peers.every(peer => new Set(peer.roster.players.map(player => player.player_number)).size === size));
  phase = 'ready';
  const frames = peers.reduce((sum, peer) => sum + peer.count, 0);
  const bytes = peers.reduce((sum, peer) => sum + peer.bytes, 0);
  const began = performance.now();
  await Promise.all(peers.map(peer => peer.request('SET_READY', {ready: true})));
  await saw(() => peers.every(peer => peer.roster?.player_count === size &&
    peer.roster.players.every(player => player.ready)));
  assert.equal(pauses.size, 0);
  console.log(JSON.stringify({event: 'result', size, admission, join: stats(peak.get('JOIN_LOBBY')),
    ready: stats(peak.get('SET_READY')), convergence: +(Math.max(...peers.map(peer => peer.rosterAt)) - began).toFixed(2),
    rosterFrames: peers.reduce((sum, peer) => sum + peer.count, 0) - frames,
    rosterBytes: peers.reduce((sum, peer) => sum + peer.bytes, 0) - bytes}));
  if (gateway && readyTiming) {
    const routes = [...crossings.values()];
    assert.equal(routes.length, size);
    for (const trace of routes)
      assert(trace.clientSend <= trace.tcpWrite && trace.tcpWrite <= trace.tcpRead && trace.tcpRead <= trace.clientRead);
    console.log(JSON.stringify({event: 'ready-split',
      clientToGatewayTcpMs: stats(routes.map(x => x.tcpWrite - x.clientSend)),
      tcpIncludingServerMs: stats(routes.map(x => x.tcpRead - x.tcpWrite)),
      gatewayTcpToClientMs: stats(routes.map(x => x.clientRead - x.tcpRead))}));
  }
} catch (error) {
  console.error(JSON.stringify({event: 'failure', phase, message: error.message}));
  process.exitCode = 1;
} finally {
  phase = 'cleanup';
  await Promise.allSettled(peers.map(peer => peer.drain()));
  if (gateway) {
    await gateway.close();
    const report = gateway.metrics();
    console.log(JSON.stringify({event: 'shutdown', ...report}));
    for (const counter of ['transportErrors', 'activeRoutes', 'activeTCP', 'activeWS', 'bufferedBytes'])
      assert.equal(report[counter], 0, counter);
  }
}
