import {config} from './config.js';
import {createGateway} from './server.js';

const cfg = config();
const gateway = createGateway(cfg);
gateway.http.on('error', () => {
  console.error('Gateway listener failed');
  process.exitCode = 1;
  void gateway.close();
});
gateway.http.listen(cfg.port, cfg.host, () => {
  console.log(JSON.stringify({event:'listening', address:gateway.http.address()}));
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void gateway.close().then(() => console.log(JSON.stringify({event:'shutdown', ...gateway.metrics(),
      rssBytes: process.memoryUsage.rss(), cpuMicros: process.cpuUsage()})));
  });
}
