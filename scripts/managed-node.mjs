import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [service, stopFile] = process.argv.slice(2)
if (!stopFile) throw new Error('Managed service requires an owned stop file')
const root = process.cwd()
let close

if (service === 'gateway') {
  const { config } = await import(pathToFileURL(join(root, 'dist/config.js')))
  const { createGateway } = await import(pathToFileURL(join(root, 'dist/server.js')))
  const settings = config()
  const gateway = createGateway(settings)
  await new Promise((resolve, reject) => {
    gateway.http.once('error', reject)
    gateway.http.listen(settings.port, settings.host, resolve)
  })
  close = async () => {
    await gateway.close()
    console.log(JSON.stringify({ event: 'shutdown', ...gateway.metrics() }))
  }
} else if (service === 'development' || service === 'frontend') {
  const require = createRequire(join(root, 'package.json'))
  const viteEntry = require.resolve('vite')
  const vite = await import(pathToFileURL(viteEntry))
  const address = { host: '127.0.0.1', port: Number(process.env.ARENA_FRONTEND_PORT), strictPort: true }
  if (service === 'development') {
    const dev = await vite.createServer({ root, server: address })
    await dev.listen()
    close = () => dev.close()
  } else {
    const preview = await vite.preview({ root, preview: address })
    close = () => preview.close()
  }
} else {
  throw new Error('Unknown service')
}
console.log(JSON.stringify({ event: 'running', service, pid: process.pid }))
const waiter = setInterval(async () => {
  if (!existsSync(stopFile)) return
  clearInterval(waiter)
  await close()
  console.log(JSON.stringify({ event: 'stopped', service }))
}, 200)
