/** Optional loopback benchmark. See HOSTING.md for invocation and scope. */
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo, Socket as TcpSocket } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { io, type Socket } from 'socket.io-client'
import { FACTIONS, isBuilding } from '../src/catalog'
import type { MatchConfig, View } from '../src/model'
import { listenViews, type ClientEvents, type Room, type ServerEvents } from '../src/protocol'
import { attachMatches } from '../src/server/matches'
import { Game } from '../src/sim/game'

class Crowded extends Game {
  constructor(config: MatchConfig) {
    super(config)
    // Deliberately bypass recruitment to drive 408 mobile units at once.
    for (const p of this.players) {
      for (let i = 0; i < 44; i++) {
        const spot = this.free(this.board.spawns[p.id], 12)
        if (!spot) throw new Error('Could not seed benchmark army')
        this.spawn(p.id, i % 2 ? 'ranged' : 'melee', spot)
      }
      this.population(p)
    }
    this.reveal()
  }
}

interface Client {
  socket: Socket<ServerEvents, ClientEvents>
  room?: Room
  view?: View
  frames: number
  gaps: number
  first: number
  last: number
}

const stress = process.argv.includes('--stress')
const http = createServer()
const server = attachMatches(http, undefined, stress ? Crowded : Game)
const connections: TcpSocket[] = []
const party: Client[] = []
const errors: string[] = []
http.on('connection', (socket) => connections.push(socket))
http.listen(0, '127.0.0.1')
await once(http, 'listening')
const url = 'http://127.0.0.1:' + (http.address() as AddressInfo).port

async function until(condition: () => unknown) {
  const end = Date.now() + 5000
  while (!condition()) {
    if (errors.length) throw new Error(errors.join(', '))
    if (Date.now() > end) throw new Error('Connection deadline exceeded')
    await delay(10)
  }
}

async function connect(i: number) {
  const socket: Client['socket'] = io(url, {
    forceNew: true,
    transports: ['websocket'],
    reconnection: false,
  })
  const p: Client = { socket, first: 0, last: 0, frames: 0, gaps: 0 }
  party.push(p)
  socket.on('room', (r) => {
    p.room = r
  })
  socket.on('problem', (reason) => errors.push(reason))
  socket.on('connect_error', (error) => errors.push(error.message))
  listenViews(socket, (v) => {
    p.last = performance.now()
    if (!p.view) {
      p.first = p.last
      const ids = v.entities.filter((e) => e.owner === v.me && !isBuilding(e.kind)).map((e) => e.id)
      socket.emit('order', { type: 'attack', ids, pos: { x: 37, y: 37 } })
    } else {
      p.gaps += Math.max(0, v.tick - p.view.tick - 1)
    }
    p.frames++
    p.view = v
  })
  const identity = { name: 'Tester ' + i, faction: FACTIONS[i % FACTIONS.length] }
  if (i === 0) socket.emit('create', { ...identity, solo: false, mode: 'teams' })
  else socket.emit('join', { ...identity, code: party[0].room!.code })
  await until(() => p.room)
}

try {
  for (let i = 0; i < 8; i++) await connect(i)
  const host = party[0]
  for (const p of party.slice(1)) p.socket.emit('ready', true)
  await until(() => host.room?.seats.length === 8 && host.room.seats.every((s) => s.ready))
  const bytes = () => connections.reduce((total, s) => total + s.bytesWritten, 0)
  const startBytes = bytes(),
    start = performance.now()
  let previousBytes = startBytes,
    previous = start
  host.socket.emit('start')
  console.log(stress ? 'Crowded battlefield' : 'Opening armies')
  for (let i = 0; i < 4; i++) {
    await delay(3200)
    const now = performance.now(),
      count = bytes()
    console.log(
      'tick',
      host.view?.tick,
      'visible to host',
      host.view?.entities.length,
      'aggregate kB/s',
      ((count - previousBytes) / (now - previous)).toFixed(1),
    )
    previous = now
    previousBytes = count
  }
  console.log('Mean server kB/s', ((previousBytes - startBytes) / (previous - start)).toFixed(1))
  console.table(
    party.map((p) => ({
      seat: p.view?.me,
      views: p.frames,
      skipped: p.gaps,
      'updates/s': (((p.frames - 1) * 1000) / (p.last - p.first)).toFixed(2),
    })),
  )
  if (errors.length) throw new Error(errors.join(', '))
  if (party.some((p) => p.frames < 2)) throw new Error('A seat did not receive updates')
} finally {
  for (const p of party) p.socket.disconnect()
  await server.close()
}
