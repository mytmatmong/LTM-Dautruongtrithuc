import { ArenaSocket, socketUrl } from './client'

const value = import.meta.env.VITE_WS_URL as string | undefined
function client() {
  try {
    return new ArenaSocket(socketUrl(value))
  } catch {
    return new ArenaSocket('VITE_WS_URL không hợp lệ', () => { throw new Error('Invalid Gateway URL') })
  }
}
export const arenaSocket = client()
