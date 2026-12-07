import process from 'node:process'
import { config } from '../../../gateway/dist/config.js'
import { createGateway } from '../../../gateway/dist/server.js'

const cfg = config()
const gateway = createGateway(cfg)
gateway.http.on('error', () => { process.exitCode = 1; process.disconnect() })
gateway.http.listen(cfg.port, cfg.host, () => process.send({ event: 'ready' }))
process.on('message', async command => {
  if (command === 'metrics') process.send({ event: command, ...gateway.metrics() })
  if (command === 'shutdown') {
    await gateway.close()
    process.send({ event: command, ...gateway.metrics() }, () => process.disconnect())
  }
})
