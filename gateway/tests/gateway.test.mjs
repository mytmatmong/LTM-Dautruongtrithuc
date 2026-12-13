import assert from 'node:assert/strict';
import {once} from 'node:events';
import net from 'node:net';
import {test} from 'node:test';
import {WebSocket} from 'ws';
import {config} from '../dist/config.js';
import {FrameReader, requestFrame} from '../dist/framing.js';
import {createGateway} from '../dist/server.js';

const origin = 'http://localhost:5173';
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
async function setup(t, handler = () => {}, overrides = {}, dial) {
  const peers = new Set();
  const mock = net.createServer(peer => {
    peers.add(peer);
    peer.on('error', () => {});
    peer.on('close', () => peers.delete(peer));
    handler(peer);
  });
  const tcpPort = await listen(mock);
  const gateway = createGateway({...config({}), tcpPort, ...overrides}, dial);
  const port = await listen(gateway.http);
  t.after(async () => {
    await gateway.close();
    for (const peer of peers) peer.destroy();
    await new Promise(resolve => mock.close(resolve));
    assert.equal(gateway.metrics().activeWS, 0);
    assert.equal(gateway.metrics().activeTCP, 0);
    assert.equal(gateway.metrics().activeRoutes, 0);
    assert.equal(gateway.metrics().bufferedBytes, 0);
  });
  return {gateway, port, url: `ws://127.0.0.1:${port}/ws`};
}
function client(url, opts = {}) {
  const ws = new WebSocket(url, {origin, ...opts});
  ws.on('error', () => {});
  return ws;
}

test('config defaults and invalid host, Origin, ports and limits', () => {
  assert.equal(config({}).host, '127.0.0.1');
  for (const env of [{TCP_PORT:'0'}, {GATEWAY_PORT:'1e2'}, {WS_MAX_PAYLOAD:'65536'},
    {TCP_HOST:'http://localhost'}, {ALLOWED_ORIGINS:'*'}, {ALLOWED_ORIGINS:'https://x/path'}, {QUEUE_BYTES:'1'}])
    assert.throws(() => config(env));
});

test('byte framing covers fragmented UTF-8, coalesced frames and exact limit', () => {
  const seen = [];
  const reader = new FrameReader();
  const input = Buffer.from('{"type":"PUSH","text":"Đấu trường"}\n{"type":"NEXT"}\n');
  const deliver = b => { seen.push(b.toString()); return true; };
  for (const byte of input.subarray(0, 26)) reader.push(Buffer.of(byte), deliver);
  reader.push(input.subarray(26), deliver);
  reader.end();
  assert.deepEqual(seen, ['{"type":"PUSH","text":"Đấu trường"}','{"type":"NEXT"}']);
  const base = '{"type":"X"}';
  const maximum = Buffer.from(base.padEnd(65535));
  assert.equal(requestFrame(maximum).length, 65536);
  reader.push(requestFrame(maximum), deliver);
  assert.equal(seen.at(-1).length, 65535);
  assert.throws(() => requestFrame(Buffer.alloc(65536)));
  assert.throws(() => reader.push(Buffer.alloc(65536), deliver));
  assert.throws(() => new FrameReader().push(Buffer.from('oops\n'), deliver));
  assert.throws(() => requestFrame(Buffer.from([0xff])));
  assert.throws(() => requestFrame(Buffer.from('{"type":"X"}\n')));
  reader.push(Buffer.from(base), deliver);
  assert.throws(() => reader.end());
});

test('health uses no TCP slot; checked Origin and ordered transparent two-way bridge', {timeout:5000}, async t => {
  const raw = '{"type":"LOGIN","id":9007199254740993}';
  const upstream = Buffer.from('{"type":"PUSH","name":"Đấu"}\n{"type":"LOGIN_RESULT"}\n');
  const {gateway, port, url} = await setup(t, peer => {
    peer.on('data', bytes => {
      assert.equal(bytes.toString(), raw + '\n');
      const at = upstream.indexOf(Buffer.from('Đ')) + 1;
      peer.write(upstream.subarray(0,at));
      setImmediate(() => peer.write(upstream.subarray(at)));
    });
  });
  assert.deepEqual(await (await fetch(`http://127.0.0.1:${port}/health`)).json(),
    {gateway:'ok', upstream:'not-probed'});
  assert.equal(gateway.metrics().activeTCP, 0);
  const blocked = client(url, {origin:'http://invalid.example'});
  const [, rejection] = await once(blocked, 'unexpected-response');
  assert.equal(rejection.statusCode, 403);
  rejection.resume();
  const ws = client(url);
  const messages = [];
  const received = new Promise(resolve => ws.on('message',(data,binary) => {
    assert.equal(binary,false);
    messages.push(data.toString());
    if (messages.length === 2) resolve();
  }));
  await once(ws,'open');
  ws.send(raw);
  await received;
  assert.deepEqual(messages, ['{"type":"PUSH","name":"Đấu"}','{"type":"LOGIN_RESULT"}']);
  assert.equal(gateway.metrics().activeTCP, 1);
  await gateway.close();
  await gateway.close();
});

test('message validation, payload limit, retry-free connect timeout and refused', {timeout:5000}, async t => {
  const {url} = await setup(t, undefined, {maxPayload:32});
  for (const [message, expected] of [['bad',1007],['x'.repeat(33),1009],[Buffer.from('x'),1003]]) {
    const ws = client(url);
    await once(ws,'open');
    const closed = once(ws,'close');
    ws.send(message);
    assert.equal((await closed)[0],expected);
  }
  const sleeping = await setup(t, undefined, {connectMs:25}, () => new net.Socket());
  const ws = client(sleeping.url);
  const [code, reason] = await once(ws,'close');
  assert.equal(code,1011);
  assert.equal(reason.toString(),'UPSTREAM_CONNECT_TIMEOUT');
  const unused = net.createServer();
  const port = await listen(unused);
  await new Promise(resolve => unused.close(resolve));
  const refused = await setup(t, undefined, {tcpPort:port});
  const result = await once(client(refused.url),'close');
  assert.equal(result[0],1011);
  assert.equal(result[1].toString(),'UPSTREAM_CONNECT_FAILED');
  await refused.gateway.close();
  assert.deepEqual(refused.gateway.metrics().closes, [{phase:'CONNECTING', code:1011,
    reason:'UPSTREAM_CONNECT_FAILED', observedCode:1011, observedReason:'UPSTREAM_CONNECT_FAILED',
    transportError:true, count:1}]);
});

test('bounded route closes on oversized enqueue and keeps a second route alive', {timeout:5000}, async t => {
  const large = '{"type":"X"}'.padEnd(65535) + '\n';
  const {url, gateway} = await setup(t, peer => peer.once('data', chunk => {
    peer.write(chunk.includes('LARGE') ? large : '{"type":"OK"}\n');
  }), {queueBytes:65536});
  const slow = client(url);
  await once(slow,'open');
  const closed = once(slow,'close');
  slow.send('{"type":"LARGE"}');
  const [code, reason] = await closed;
  assert.equal(code,1013);
  assert.equal(reason.toString(),'GATEWAY_BACKPRESSURE');
  const other = client(url);
  await once(other,'open');
  const response = once(other,'message');
  other.send('{"type":"SMALL"}');
  assert.equal((await response)[0].toString(),'{"type":"OK"}');
  assert.equal(gateway.metrics().overloads,1);
});

test('upstream EOF mid-frame, admission and heartbeat cleanup', {timeout:5000}, async t => {
  const broken = await setup(t, peer => peer.end('{"type":'));
  const [code,reason] = await once(client(broken.url),'close');
  assert.equal(code,1011);
  assert.equal(reason.toString(),'UPSTREAM_TRUNCATED_FRAME');
  const capped = await setup(t, undefined, {maxConnections:1, heartbeatMs:100});
  const first = client(capped.url,{autoPong:false});
  const ending = once(first,'close');
  await once(first,'open');
  const next = client(capped.url);
  const [,reject] = await once(next,'unexpected-response');
  assert.equal(reject.statusCode,503);
  reject.resume();
  assert.equal((await ending)[0],4001);
});

test('paused WebSocket reader resumes ordered events while another route responds', {timeout:5000}, async t => {
  const lines = ['FIRST','SECOND','THIRD'].map(type => JSON.stringify({type, text:'Đ'.repeat(8192)}));
  const {url} = await setup(t, peer => peer.once('data', chunk => {
    peer.write(chunk.includes('PAUSE') ? lines.join('\n') + '\n' : '{"type":"OK"}\n');
  }));
  const paused = client(url);
  const other = client(url);
  const reads = [];
  const all = new Promise(resolve => paused.on('message', data => {
    reads.push(data.toString());
    if (reads.length === lines.length) resolve();
  }));
  await Promise.all([once(paused,'open'), once(other,'open')]);
  paused.pause();
  paused.send('{"type":"PAUSE"}');
  const immediate = once(other,'message');
  other.send('{"type":"ECHO"}');
  assert.equal((await immediate)[0].toString(),'{"type":"OK"}');
  assert.deepEqual(reads,[]);
  paused.resume();
  await all;
  assert.deepEqual(reads,lines);
});

test('retains one cause per route, redacts peer reasons and drains repeated shutdown', {timeout:5000}, async t => {
  const {gateway, url} = await setup(t);
  const normal = client(url);
  const aborted = client(url);
  const stopped = client(url);
  await Promise.all([normal, aborted, stopped].map(ws => once(ws,'open')));
  const closed = once(normal,'close');
  normal.close(1000, 'private peer text');
  await closed;
  aborted.terminate();
  for (let i = 0; i < 100 && gateway.metrics().activeRoutes !== 1; i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(gateway.metrics().activeRoutes, 1);
  const first = gateway.close();
  assert.equal(gateway.close(), first);
  await first;
  const m = gateway.metrics();
  assert.equal(m.transportErrors, 1);
  assert.deepEqual(m.closes.sort((a,b) => a.code - b.code)
    .map(({code,reason,observedReason,count}) => [code,reason,observedReason,count]), [
    [1000,'CLIENT_CLOSED','PEER_REASON',1], [1001,'GATEWAY_SHUTDOWN','GATEWAY_SHUTDOWN',1],
    [1006,'CLIENT_ABNORMAL_CLOSE','NONE',1]
  ]);
  assert.equal(JSON.stringify(m).includes('private peer text'), false);
});
