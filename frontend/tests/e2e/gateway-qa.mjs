import process from 'node:process'
import { createInterface } from 'node:readline'
import { config } from '../../../gateway/dist/config.js'
import { createGateway } from '../../../gateway/dist/server.js'

const cfg = config()
const gateway = createGateway(cfg)
const input = process.send ? undefined : createInterface({ input: process.stdin })
const report = (message, cb) => {
  if (process.send) process.send(message, cb)
  else process.stdout.write(JSON.stringify(message) + '\n', cb)
}
const closeControl = () => {
  if (process.connected) process.disconnect()
  input?.close()
  process.stdin.pause()
}
let closing
function shutdown() {
  closing ??= (async () => {
    await gateway.close()
    report(measure('shutdown'), closeControl)
  })()
  return closing
}
const measure = event => ({ event, ...gateway.metrics(), gatewayPid: process.pid,
  rssBytes: process.memoryUsage().rss, cpuMicros: process.cpuUsage() })
gateway.http.on('error', () => { process.exitCode = 1; closeControl() })
gateway.http.listen(cfg.port, cfg.host, () => report(measure('ready')))
function command(value) {
  if (value === 'metrics') report(measure('metrics'))
  if (value === 'shutdown') void shutdown()
}
process.on('message', command)
input?.on('line', command)
input?.on('close', () => {
  if (gateway.http.listening && !closing) void shutdown()
})
