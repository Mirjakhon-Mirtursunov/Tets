import { randomBytes } from 'node:crypto'
import type { Server as HttpServer } from 'node:http'
import { Server, type Socket } from 'socket.io'
import type { Command, Point, View } from '../model'
import type { ClientEvents, Frame, Room, Seat, ServerEvents } from '../protocol'
import { Game } from '../sim/game'
import {
  Rejected,
  addAI,
  check,
  configure,
  hostOnly,
  joinRoom,
  kickable,
  makeRoom,
  matchConfig,
  privateCode,
  ready,
  resetReady,
  setup,
} from './lobby'

type Peer = Socket<ClientEvents, ServerEvents, never, { link?: Link }>

/** Kept separate from Room so secrets can never be sent in a room update. */
interface Link {
  match: Match
  seat: Seat
  token: string
  peer?: Peer
  expires?: number
}

interface Match {
  room: Room
  links: Map<number, Link>
  game?: Game
}

function announce(match: Match) {
  for (const { peer } of match.links.values()) peer?.emit('room', match.room)
}

// A thousandth of a tile is subpixel at every zoom level. Keep full precision
// in the simulation and trim only positions in the disposable network copy.
const short = (n: number) => Math.round(n * 1000) / 1000
function point({ x, y }: Point) {
  return { x: short(x), y: short(y) }
}

function frame({ board, ...view }: View): Frame {
  view.entities = view.entities.map((e) => {
    if (Number.isInteger(e.x) && Number.isInteger(e.y) && !e.destination) return e
    return { ...e, ...point(e), destination: e.destination && point(e.destination) }
  })
  view.effects = view.effects.map((e) => ({ ...e, ...point(e), from: e.from && point(e.from) }))
  return view
}

function snapshot(match: Match, reliable: boolean) {
  const game = match.game
  if (!game) return
  for (const { peer, seat } of match.links.values()) {
    if (!peer) continue
    // Full views replace each other. Don't build up a backlog on a slow connection.
    if (reliable) peer.emit('state', game.view(seat.id))
    else if (peer.conn.transport.writable) peer.volatile.emit('frame', frame(game.view(seat.id)))
  }
}

function finishIfNeeded(match: Match) {
  if (!match.game?.finished || match.room.phase !== 'playing') return false
  match.room.phase = 'finished'
  match.room.paused = false
  announce(match)
  snapshot(match, true)
  return true
}

function unbind(link: Link, reason: string) {
  if (!link.peer) return
  delete link.peer.data.link
  link.peer.emit('left', reason)
  delete link.peer
}

function bind(peer: Peer, link: Link) {
  if (link.peer) {
    // A duplicated browser tab can inherit sessionStorage. Once the new tab
    // takes over, no older copy of the credential should evict it again.
    unbind(link, 'Your seat resumed in another window.')
    link.token = randomBytes(24).toString('hex')
  }
  link.peer = peer
  link.seat.online = true
  delete link.expires
  peer.data.link = link
  const { match, seat, token } = link
  peer.emit('session', { code: match.room.code, id: seat.id, token })
  announce(match)
  if (match.game) peer.emit('state', match.game.view(seat.id))
}

function claim(peer: Peer, match: Match, seat: Seat) {
  const link = { match, seat, token: randomBytes(24).toString('hex') }
  match.links.set(seat.id, link)
  bind(peer, link)
}

function defaultOrigin(origin: string | undefined, host: string | undefined) {
  if (!origin) return true // Native clients and same-origin HTTP polling.
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

/** One process owns the matches, connections and fixed-step simulation clock. */
export function attachMatches(http: HttpServer, graceMs = 120_000, Simulation = Game) {
  const io = new Server<ClientEvents, ServerEvents, never, { link?: Link }>(http, {
    serveClient: false,
    maxHttpBufferSize: 16_384,
    perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 6 } },
    allowRequest: (req, done) => done(null, defaultOrigin(req.headers.origin, req.headers.host)),
  })
  const matches = new Map<string, Match>()

  function depart(link: Link, reason = '') {
    const { match, seat } = link
    const { room, links, game } = match
    unbind(link, reason)
    links.delete(seat.id)
    if (!links.size) {
      matches.delete(room.code)
      return
    }
    // Preserve scoreboard slots until a rematch. No replacement during play.
    seat.online = false
    if (room.phase === 'playing') game?.command(seat.id, { type: 'surrender' })
    if (room.phase === 'lobby') room.seats = room.seats.filter((s) => s !== seat)
    if (room.host === seat.id) {
      const others = [...links.values()]
      room.host = (others.find((l) => l.peer) ?? others[0]).seat.id
    }
    if (room.phase === 'lobby') resetReady(room)
    if (!finishIfNeeded(match)) announce(match)
  }

  const timer = setInterval(() => {
    const now = Date.now()
    for (const match of matches.values()) {
      try {
        for (const link of match.links.values()) {
          if (link.expires && link.expires <= now) depart(link)
        }
        const { game, room, links } = match
        if (!game || room.phase !== 'playing' || room.paused || !links.size) continue
        if (![...links.values()].some((l) => l.peer)) continue
        game.step()
        if (!finishIfNeeded(match)) snapshot(match, false)
      } catch (err) {
        // A simulation fault must not take unrelated friends' matches offline.
        console.error('Match stopped', err)
        for (const link of match.links.values()) unbind(link, 'The match stopped due to a server error.')
        matches.delete(match.room.code)
      }
    }
  }, 100)
  timer.unref()
  http.on('close', () => clearInterval(timer))

  io.on('connection', (peer) => {
    let budget = 60
    let last = Date.now()

    function handle<Args extends unknown[]>(fn: (...args: Args) => void) {
      return (...args: Args) => {
        const now = Date.now()
        budget = Math.min(60, budget + (now - last) * 0.03)
        last = now
        if (budget < 1) return
        budget--
        try {
          fn(...args)
        } catch (err) {
          if (err instanceof Rejected) peer.emit('problem', err.message)
          else {
            console.error('Request failed', err)
            peer.emit('problem', 'Could not process the request.')
          }
        }
      }
    }

    function available() {
      check(!peer.data.link, 'Leave your current room first.')
    }

    function member() {
      const link = peer.data.link
      check(link, 'Join a room first.')
      return link
    }

    function hosted() {
      const { match, seat } = member()
      hostOnly(match.room, seat.id)
      return match
    }

    peer.on(
      'create',
      handle((spec) => {
        available()
        check(matches.size < 32, 'The server is full. Please try again later.')
        let code = privateCode()
        while (matches.has(code)) code = privateCode()
        const room = makeRoom(code, spec)
        const match: Match = { room, links: new Map() }
        matches.set(code, match)
        claim(peer, match, room.seats[0])
      }),
    )

    peer.on(
      'join',
      handle((spec) => {
        available()
        const match = typeof spec?.code === 'string' && matches.get(spec.code.trim().toUpperCase())
        check(match, 'Room not found. Check the invite code.')
        claim(peer, match, joinRoom(match.room, spec))
      }),
    )

    peer.on(
      'resume',
      handle((session) => {
        available()
        const link = matches.get(session?.code)?.links.get(session?.id)
        if (!link || link.token !== session?.token || (link.expires && link.expires <= Date.now())) {
          peer.emit('left', 'This seat expired. Join a new room.')
          return
        }
        bind(peer, link)
      }),
    )

    peer.on(
      'setup',
      handle((changes) => {
        const match = hosted()
        setup(match.room, changes)
        announce(match)
      }),
    )

    peer.on(
      'configure',
      handle((changes) => {
        const { match, seat } = member()
        configure(match.room, seat.id, changes)
        announce(match)
      }),
    )

    peer.on(
      'addAI',
      handle((difficulty) => {
        const match = hosted()
        addAI(match.room, difficulty)
        announce(match)
      }),
    )

    peer.on(
      'kick',
      handle((id) => {
        const match = hosted()
        const seat = kickable(match.room, id)
        if (!seat.ai) return depart(match.links.get(id)!, 'The host removed you from the lobby.')
        match.room.seats = match.room.seats.filter((s) => s !== seat)
        resetReady(match.room)
        announce(match)
      }),
    )

    peer.on(
      'ready',
      handle((value) => {
        const { match, seat } = member()
        ready(match.room, seat.id, value)
        announce(match)
      }),
    )

    peer.on(
      'start',
      handle(() => {
        const match = hosted()
        match.game = new Simulation(matchConfig(match.room))
        match.room.phase = 'playing'
        announce(match)
        snapshot(match, true)
      }),
    )

    peer.on(
      'pause',
      handle((paused) => {
        const match = hosted()
        const { room } = match
        check(room.solo && room.phase === 'playing', 'Only solo skirmishes can be paused.')
        check(typeof paused === 'boolean', 'Invalid pause value.')
        room.paused = paused
        announce(match)
      }),
    )

    function execute(order: Command) {
      const { match, seat } = member()
      const { game, room } = match
      check(game && room.phase === 'playing', 'No active match.')
      check(order && typeof order.type === 'string', 'Invalid order.')
      check(!room.paused || order.type === 'surrender', 'Resume the match to issue orders.')
      const reason = game.command(seat.id, order)
      if (reason) throw new Rejected(reason)
      if (!finishIfNeeded(match) && room.paused) {
        // A solo player can surrender while other teams are still fighting.
        room.paused = false
        announce(match)
      }
    }

    peer.on('order', handle(execute))
    peer.on(
      'surrender',
      handle(() => execute({ type: 'surrender' })),
    )

    peer.on(
      'rematch',
      handle(() => {
        const match = hosted()
        const { room, links } = match
        check(room.phase === 'finished', 'Finish the current match first.')
        room.seats = room.seats.filter((s) => s.ai || links.has(s.id))
        room.phase = 'lobby'
        resetReady(room)
        delete match.game
        announce(match)
      }),
    )

    peer.on(
      'leave',
      handle(() => depart(member())),
    )

    peer.on('disconnect', () => {
      const link = peer.data.link
      if (!link) return
      delete peer.data.link
      delete link.peer
      link.expires = Date.now() + graceMs
      link.seat.online = false
      const { room } = link.match
      if (room.solo && room.phase === 'playing') room.paused = true
      announce(link.match)
    })
  })

  return io
}
