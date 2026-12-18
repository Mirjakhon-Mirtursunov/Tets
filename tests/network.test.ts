import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { io, type Socket } from 'socket.io-client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spec } from '../src/catalog'
import type { View } from '../src/model'
import type { ClientEvents, Room, ServerEvents, Session } from '../src/protocol'
import { listenViews } from '../src/protocol'
import { attachMatches } from '../src/server/matches'

type Client = Socket<ServerEvents, ClientEvents>
const identity = { name: 'Orion', faction: 'forge' } as const
const wait = (condition: () => unknown) =>
  vi.waitFor(() => expect(condition()).toBeTruthy(), { interval: 10, timeout: 4000 })

/** Actual network connections with independent Socket.IO engines and credentials. */
class Guest {
  session?: Session
  room?: Room
  view?: View
  errors: string[] = []
  exits: string[] = []
  ticks: number[] = []

  constructor(readonly socket: Client) {
    socket.on('session', (s) => {
      this.session = s
    })
    socket.on('room', (r) => {
      this.room = r
    })
    listenViews(socket, (s) => {
      this.view = s
      this.ticks.push(s.tick)
    })
    socket.on('problem', (reason) => this.errors.push(reason))
    socket.on('left', (reason) => this.exits.push(reason))
  }

  async create(solo = false) {
    this.socket.emit('create', { ...identity, solo })
    await wait(() => this.room)
    return this.room!.code
  }

  async join(code: string, name = 'Gale') {
    this.socket.emit('join', { ...identity, code, name })
    await wait(() => this.room)
  }

  async problem(emit: () => void, reason?: RegExp) {
    const count = this.errors.length
    emit()
    await wait(() => this.errors.length > count)
    if (reason) expect(this.errors[count]).toMatch(reason)
  }
}

const dispose: Array<() => void | Promise<void>> = []
afterEach(async () => {
  for (const close of dispose.splice(0).reverse()) await close()
})

async function server(grace?: number) {
  const http = createServer()
  const matches = attachMatches(http, grace)
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  dispose.push(async () => {
    await matches.close()
  })
  const url = 'http://127.0.0.1:' + (http.address() as AddressInfo).port
  return async (polling = false) => {
    const socket: Client = io(url, {
      transports: [polling ? 'polling' : 'websocket'],
      forceNew: true,
      reconnection: false,
    })
    dispose.push(() => {
      socket.disconnect()
    })
    const guest = new Guest(socket)
    await wait(() => socket.connected)
    return guest
  }
}

describe('private matches over Socket.IO', () => {
  it('enforces host privileges, readiness and map limits, revoking kicked seats', async () => {
    const connect = await server()
    const [host, guest, other] = await Promise.all([connect(), connect(), connect()])
    const code = await host.create()
    await guest.join(code.toLowerCase())
    expect(JSON.stringify(guest.room)).not.toContain('token')
    await host.problem(() => host.socket.emit('start'), /ready/)
    await guest.problem(() => guest.socket.emit('start'), /host/)
    await guest.problem(() => guest.socket.emit('setup', { mode: 'coop' }), /host/)
    await guest.problem(() => guest.socket.emit('kick', 0), /host/)
    await guest.problem(() => guest.socket.emit('configure', { id: 0, team: 1 }), /host/)
    await guest.problem(() => guest.socket.emit('addAI', 'easy'), /host/)
    await guest.problem(() => guest.socket.emit('create', { ...identity, solo: true }))
    host.socket.emit('setup', { map: 'crossroads' })
    await wait(() => guest.room?.map === 'crossroads')
    await other.problem(() => other.socket.emit('join', { ...identity, code }), /full/)
    host.socket.emit('kick', guest.session!.id)
    await wait(() => guest.exits.length)
    guest.socket.emit('resume', guest.session!)
    await wait(() => guest.exits.length === 2)
    await other.join(code)
    expect(other.session!.id).toBe(guest.session!.id)
    expect(other.session!.token).not.toBe(guest.session!.token)
    host.socket.emit('leave')
    await wait(() => other.room?.host === other.session!.id)
    other.socket.emit('addAI', 'normal')
    await wait(() => other.room?.seats[0].ai === 'normal')
  })

  it('isolates a solo match, auto-pauses on disconnect, resumes and returns to the lobby', async () => {
    const connect = await server()
    const [host, other] = await Promise.all([connect(), connect(true)])
    const code = await host.create(true)
    await other.problem(() => other.socket.emit('join', { ...identity, code }), /solo/)
    host.socket.emit('start')
    await wait(() => host.view?.tick)
    host.socket.disconnect()
    await delay(80)
    other.socket.emit('resume', host.session!)
    await wait(() => other.view && other.room?.paused)
    const tick = other.view!.tick
    await other.problem(() => other.socket.emit('order', { type: 'stop', ids: [1] }), /Resume/)
    await delay(250)
    expect(other.view!.tick).toBe(tick)
    other.socket.emit('pause', false)
    await wait(() => other.view!.tick > tick)
    other.socket.emit('pause', true)
    other.socket.emit('surrender')
    await wait(() => other.room?.phase === 'finished' && other.view?.finished)
    expect(other.view!.winner).toBe(2)
    other.socket.emit('rematch')
    await wait(() => other.room?.phase === 'lobby')
    other.socket.emit('setup', { map: 'narrows' })
    other.socket.emit('addAI', 'hard')
    await wait(() => other.room?.seats.length === 3)
    other.socket.emit('start')
    await wait(() => !other.view!.finished && other.view!.tick > 0)
    expect(other.view!.board.id).toBe('narrows')
    expect(other.view!.fog).toHaveLength(other.view!.board.size ** 2)
    other.socket.emit('pause', true)
    other.socket.emit('surrender')
    await wait(() => !other.room!.paused && other.view!.players[0].defeated)
    expect(other.view!.finished).toBe(false)
    other.socket.emit('leave')
    await wait(() => other.exits.length)
    expect(other.exits[0]).toBe('')
  })

  it('forfeits an expired connection and transfers host privileges', async () => {
    const connect = await server(150)
    const [host, guest, replacement] = await Promise.all([connect(), connect(), connect()])
    await guest.join(await host.create())
    guest.socket.emit('ready', true)
    await wait(() => host.room?.seats[1]?.ready)
    host.socket.emit('start')
    await wait(() => host.view)
    host.socket.disconnect()
    await wait(() => guest.room?.seats[0]?.online === false)
    await wait(() => guest.view?.finished)
    expect(guest.view!.winner).toBe(2)
    expect(guest.room!.host).toBe(1)
    replacement.socket.emit('resume', host.session!)
    await wait(() => replacement.exits.length)
    guest.socket.emit('rematch')
    await wait(() => guest.room?.seats.length === 1)
  })

  it('shares co-op vision but keeps control of allied armies separate', async () => {
    const connect = await server()
    const [host, ally] = await Promise.all([connect(), connect()])
    const code = await host.create()
    host.socket.emit('setup', { map: 'narrows', mode: 'coop' })
    host.socket.emit('addAI', 'hard')
    await wait(() => host.room?.seats[1]?.ai === 'hard')
    await ally.join(code)
    expect(ally.session!.id).toBe(2)
    ally.socket.emit('ready', true)
    await wait(() => host.room?.seats[2]?.ready)
    host.socket.emit('start')
    await wait(() => ally.view?.tick)
    const halls = ally.view!.entities.filter((e) => e.kind === 'hall')
    expect(halls.map((e) => e.owner)).toEqual([0, 2])
    expect(ally.view!.players.map((p) => p.team)).toEqual([1, 2, 1])
    await ally.problem(() =>
      ally.socket.emit('order', {
        type: 'train',
        id: halls[0].id,
        kind: 'worker',
      }),
    )
    const workers = ally.view!.entities.filter((e) => e.kind === 'worker')
    await ally.problem(() =>
      ally.socket.emit('order', {
        type: 'hold',
        ids: workers.map((w) => w.id),
      }),
    )
    host.socket.emit('surrender')
    await wait(() => ally.view?.players[0].defeated)
    expect(ally.view!.finished).toBe(false)
    ally.socket.emit('surrender')
    await wait(() => host.view?.finished)
    expect(host.view!.winner).toBe(2)
  })

  it('accepts only one connected controller per seat, even after a fast page reload', async () => {
    const connect = await server()
    const [first, next] = await Promise.all([connect(), connect()])
    await first.create(true)
    next.socket.emit('resume', first.session!)
    await wait(() => next.room && first.exits.length)
    expect(next.session!.token).not.toBe(first.session!.token)
    first.socket.emit('resume', first.session!)
    await wait(() => first.exits.length === 2)
    expect(next.exits).toEqual([])
    await first.problem(() => first.socket.emit('start'), /Join/)
    next.socket.emit('start')
    await wait(() => next.view?.tick)
    expect(first.view).toBeUndefined()
    await first.problem(() => first.socket.emit('surrender'), /Join/)
    expect(next.view!.finished).toBe(false)
  })

  it('charges the server price and allows a paid queue entry to be refunded only once', async () => {
    const connect = await server()
    const host = await connect()
    await host.create(true)
    host.socket.emit('start')
    await wait(() => host.view)
    const id = host.view!.entities.find((e) => e.kind === 'hall')!.id
    const queued = () => host.view!.entities.find((e) => e.id === id)!.queue!.length
    // Workers can deliver resources during the test. Factor out those deposits.
    const ledger = () => {
      const p = host.view!.players.find((p) => p.id === host.view!.me)!
      return { gold: p.gold - p.stats.gold, timber: p.timber - p.stats.timber }
    }
    const before = ledger()
    const cost = spec(identity.faction, 'worker')
    host.socket.emit('order', {
      type: 'train',
      id,
      kind: 'worker',
      gold: -1000,
      timber: -500,
      time: 0,
      owner: 1,
    } as never)
    await wait(() => queued() === 1)
    expect(ledger()).toEqual({ gold: before.gold - cost.gold, timber: before.timber - cost.timber })
    host.socket.emit('order', { type: 'cancel', id })
    await host.problem(() => host.socket.emit('order', { type: 'cancel', id }), /empty/)
    await wait(() => queued() === 0)
    expect(ledger()).toEqual(before)
  })

  it('runs eight human armies, filters views and checks command authority after reconnection', async () => {
    const connect = await server()
    const party = await Promise.all(Array.from({ length: 8 }, () => connect()))
    const [host, guest] = party
    const code = await host.create()
    await Promise.all(party.slice(1).map((p, i) => p.join(code, 'Knight ' + i)))
    expect(new Set(party.map((p) => p.session!.token)).size).toBe(8)
    const spare = await connect()
    await spare.problem(() => spare.socket.emit('join', { ...identity, code }), /full/)
    for (const p of party.slice(1)) p.socket.emit('ready', true)
    await wait(() => host.room?.seats.length === 8 && host.room.seats.every((s) => s.ready))
    host.socket.emit('start')
    await wait(() => party.every((p) => p.ticks.length >= 4))
    for (const p of party) {
      const view = p.view!
      expect(view.me).toBe(p.session!.id)
      expect(view.players).toHaveLength(8)
      expect(view.board.id).toBe('basin')
      expect(view.players.filter((q) => q.gold > 0).map((q) => q.id)).toEqual([view.me])
      expect(view.entities.filter((e) => e.kind === 'hall').map((e) => e.owner)).toEqual([view.me])
      expect(p.ticks.every((tick, i) => !i || tick > p.ticks[i - 1])).toBe(true)
    }
    await host.problem(() => host.socket.emit('kick', 1), /started/)
    await host.problem(() => host.socket.emit('pause', true), /solo/)
    await spare.problem(() => spare.socket.emit('join', { ...identity, code }), /started/)
    spare.socket.emit('resume', { ...host.session!, token: guest.session!.token })
    await wait(() => spare.exits.length)
    const hall = host.view!.entities.find((e) => e.kind === 'hall')!.id
    await guest.problem(() => guest.socket.emit('order', { type: 'train', id: hall, kind: 'worker' }))
    await host.problem(() =>
      host.socket.emit('order', { type: 'train', id: hall, kind: '__proto__' } as never),
    )
    await host.problem(() => host.socket.emit('order', null as never))
    guest.socket.disconnect()
    await wait(() => host.room?.seats.some((s) => !s.online))
    spare.socket.emit('resume', guest.session!)
    await wait(() => spare.view)
    expect(spare.view!.me).toBe(guest.session!.id)
    expect(spare.view!.tick).toBeGreaterThanOrEqual(guest.view!.tick)
    await spare.problem(() => spare.socket.emit('order', { type: 'train', id: hall, kind: 'worker' }))
    party[1] = spare
    for (const p of party) {
      const id = p.view!.entities.find((e) => e.kind === 'hall')!.id
      p.socket.emit('order', { type: 'train', id, kind: 'worker' })
    }
    await wait(() => party.every((p) => p.view!.entities.find((e) => e.kind === 'hall')?.queue?.length === 1))
    for (const p of party.slice(1)) p.socket.emit('surrender')
    await wait(() => party.every((p) => p.view?.finished))
    expect(party.every((p) => p.view!.winner === 1)).toBe(true)
    expect(host.view!.players.filter((p) => p.defeated)).toHaveLength(7)
  }, 12000)
})
