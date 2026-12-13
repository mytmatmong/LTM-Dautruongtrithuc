import { connect } from 'node:net'
import { createRequire } from 'node:module'

const [mode, host, port, origin] = process.argv.slice(2)
const request = JSON.stringify({ type: 'JOIN_LOBBY' })
function verify(raw) {
  const reply = JSON.parse(raw)
  if (reply.type !== 'JOIN_LOBBY_RESULT' || reply.error?.code !== 'UNAUTHORIZED') {
    throw new Error('Expected business response JOIN_LOBBY_RESULT/UNAUTHORIZED')
  }
}

if (mode === 'tcp') {
  await new Promise((resolve, reject) => {
    let data = ''
    const socket = connect(Number(port), host)
    socket.setTimeout(3000)
    socket.on('connect', () => socket.write(request + '\n'))
    socket.on('error', reject)
    socket.on('timeout', () => socket.destroy(new Error('C Server TCP timeout')))
    socket.on('close', () => reject(new Error('C Server closed before sending JSON-LF')))
    socket.on('data', chunk => {
      data += chunk.toString('utf8')
      if (!data.includes('\n') && data.length <= 65535) return
      try {
        if (!data.includes('\n')) throw new Error('Missing LF framing')
        verify(data.split('\n')[0])
        resolve()
      } catch (error) {
        reject(error)
      } finally {
        socket.end()
      }
    })
  })
} else if (mode === 'ws') {
  const require = createRequire(new URL('../gateway/package.json', import.meta.url))
  const WebSocket = require('ws')
  await new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://' + host + ':' + port + '/ws', { origin, handshakeTimeout: 3000 })
    let verified = false
    const timeout = setTimeout(() => socket.terminate(), 4500)
    socket.on('open', () => socket.send(request))
    socket.on('error', reject)
    socket.on('close', (code, reason) => {
      clearTimeout(timeout)
      if (verified && code === 1000) resolve()
      else reject(new Error('WS closed before business response or clean shutdown (' + code + ' ' + reason + ')'))
    })
    socket.once('message', raw => {
      try {
        verify(raw.toString('utf8'))
        verified = true
        socket.close(1000)
      } catch (error) {
        socket.terminate()
        reject(error)
      }
    })
  })
} else {
  throw new Error('Expected tcp or ws')
}
console.log(mode + ': JOIN_LOBBY_RESULT/UNAUTHORIZED')
