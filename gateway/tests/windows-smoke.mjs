import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {performance} from 'node:perf_hooks';
import {WebSocket} from 'ws';
import {config} from '../dist/config.js';
import {createGateway} from '../dist/server.js';

const cfg = config();
const gateway = createGateway(cfg);
gateway.http.listen(0, '127.0.0.1');
await once(gateway.http, 'listening');
const ws = new WebSocket(`ws://127.0.0.1:${gateway.http.address().port}/ws`,
  {origin: [...cfg.origins][0]});
ws.on('error', () => {});
const hardDeadline = setTimeout(() => ws.terminate(), 12000);
try {
  await once(ws, 'open');
  async function request(type, response, fields = {}) {
    const message = once(ws,'message');
    ws.send(JSON.stringify({type,...fields}));
    const [data, binary] = await Promise.race([
      message,
      new Promise((_, reject) => ws.once('close', () => reject(new Error('Route closed'))))
    ]);
    assert.equal(binary,false);
    const result = JSON.parse(data.toString());
    assert.equal(result.type,response);
    assert.equal(result.status,'ok');
    return result;
  }
  const credentials = {username:'win_' + randomBytes(6).toString('hex'),
    password:'Fixture-' + randomBytes(16).toString('hex')};
  const begin = performance.now();
  await request('REGISTER','REGISTER_RESULT',credentials);
  const login = await request('LOGIN','LOGIN_RESULT',credentials);
  const session_id = login.session_id;
  assert.ok(session_id);
  await request('GET_LEADERBOARD','LEADERBOARD_RESULT',{session_id});
  await request('LOGOUT','LOGOUT_RESULT',{session_id});
  await gateway.close();
  assert.equal(gateway.metrics().activeWS,0);
  assert.equal(gateway.metrics().activeTCP,0);
  console.log(JSON.stringify({mode:'windows-gateway', ms:performance.now()-begin,
    ...gateway.metrics(), rssBytes:process.memoryUsage.rss(), cpu:process.cpuUsage()}));
} finally {
  clearTimeout(hardDeadline);
  await gateway.close();
}
