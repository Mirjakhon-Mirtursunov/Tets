import type { Socket } from 'socket.io-client'
import type { Command, Difficulty, Faction, MapId, Participant, View } from './model'

/** Only the holder receives a Session. Never include the token in a Room. */
export interface Session {
  code: string
  id: number
  token: string
}

export type Mode = 'ffa' | 'teams' | 'coop'

export interface Seat extends Participant {
  online: boolean
  ready: boolean
}

export interface Room {
  code: string
  host: number
  solo: boolean
  map: MapId
  mode: Mode
  seats: Seat[]
  phase: 'lobby' | 'playing' | 'finished'
  paused: boolean
}

export interface Identity {
  name: string
  faction: Faction
}

export interface Setup {
  map?: MapId
  mode?: Mode
}

export interface Create extends Identity, Setup {
  solo: boolean
  difficulty?: Difficulty
}

export interface Configure {
  id: number
  team?: number
  faction?: Faction
  difficulty?: Difficulty
}

/** No player id travels with orders. The server derives it from the connection. */
export interface ClientEvents {
  create: (request: Create) => void
  join: (request: Identity & { code: string }) => void
  resume: (session: Session) => void
  setup: (changes: Setup) => void
  configure: (changes: Configure) => void
  addAI: (difficulty: Difficulty) => void
  kick: (id: number) => void
  ready: (ready: boolean) => void
  start: () => void
  order: (order: Command) => void
  pause: (paused: boolean) => void
  surrender: () => void
  rematch: () => void
  leave: () => void
}

export interface ServerEvents {
  session: (session: Session) => void
  room: (room: Room) => void
  state: (state: View) => void
  frame: (state: Frame) => void
  problem: (reason: string) => void
  /** Empty on voluntary exit, otherwise a message about losing this seat. */
  left: (reason: string) => void
}

/** The board is immutable throughout a match. Start, resume and finish packets
 * include it. Every intervening packet carries a full replacement for all
 * dynamic fields, so dropping one cannot corrupt later views. */
export type Frame = Omit<View, 'board'>

export function listenViews(socket: Socket<ServerEvents, ClientEvents>, receive: (view: View) => void) {
  let board: View['board'] | undefined
  function state(v: View) {
    board = v.board
    receive(v)
  }
  function frame(v: Frame) {
    if (board) receive({ ...v, board })
  }
  function reset() {
    board = undefined
  }
  socket.on('state', state)
  socket.on('frame', frame)
  socket.on('left', reset)
  return () => {
    socket.off('state', state)
    socket.off('frame', frame)
    socket.off('left', reset)
    reset()
  }
}
