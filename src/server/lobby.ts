import { randomInt } from 'node:crypto'
import { FACTIONS } from '../catalog'
import type { Difficulty, MapId, MatchConfig } from '../model'
import type { Configure, Create, Identity, Mode, Room, Seat, Setup } from '../protocol'
import { MAPS } from '../sim/maps'

const difficulties: Difficulty[] = ['easy', 'normal', 'hard']
const modes: Mode[] = ['ffa', 'teams', 'coop']

export class Rejected extends Error {}

export function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Rejected(reason)
}

export function privateCode() {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  return Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
}

function capacity(id: MapId) {
  const map = MAPS.find((m) => m.id === id)
  check(map, 'Unknown map.')
  return map.maxPlayers
}

function validateIdentity(identity: Identity): Identity {
  check(identity && typeof identity.name === 'string', 'Enter your name.')
  const name = identity.name.trim()
  check(
    name.length && Array.from(name).length <= 24 && !/[<>&"'\p{C}]/u.test(name),
    'Use 1–24 characters without markup or control characters.',
  )
  check(FACTIONS.includes(identity.faction), 'Choose a civilization.')
  return { name, faction: identity.faction }
}

function lobby(room: Room) {
  check(room.phase === 'lobby', 'This match has already started.')
}

export function hostOnly(room: Room, id: number) {
  check(room.host === id, 'Only the host can do that.')
}

function defaultTeam(room: Room, id: number, ai?: Difficulty) {
  if (room.mode === 'ffa') return id + 1
  if (room.mode === 'coop') return ai ? 2 : 1
  const count = (team: number) => room.seats.filter((s) => s.team === team).length
  return count(1) <= count(2) ? 1 : 2
}

export function resetReady(room: Room) {
  for (const seat of room.seats) seat.ready = !!seat.ai || room.host === seat.id
}

/** Allocate a stable seat. Removing somebody must never change another player's id. */
function add(room: Room, identity: Identity, ai?: Difficulty): Seat {
  lobby(room)
  check(room.seats.length < capacity(room.map), 'This map is full. Choose a larger map for more seats.')
  let id = 0
  while (room.seats.some((seat) => seat.id === id)) id++
  const seat: Seat = {
    id,
    ...validateIdentity(identity),
    ai,
    team: defaultTeam(room, id, ai),
    online: true,
    ready: false,
  }
  room.seats.push(seat)
  room.seats.sort((a, b) => a.id - b.id)
  resetReady(room)
  return seat
}

export function joinRoom(room: Room, identity: Identity) {
  check(!room.solo, 'This room is a solo skirmish.')
  return add(room, identity)
}

export function addAI(room: Room, difficulty: Difficulty) {
  check(difficulties.includes(difficulty), 'Unknown difficulty.')
  const used = new Set(room.seats.map((seat) => seat.faction))
  const faction = FACTIONS.find((f) => !used.has(f)) ?? FACTIONS[room.seats.length % FACTIONS.length]
  const names = ['Aster', 'Bryn', 'Corvin', 'Dara', 'Elric', 'Fen', 'Galen', 'Hazel']
  const name = names.find((n) => !room.seats.some((seat) => seat.name === n))
  check(name, 'No seats available.')
  add(room, { faction, name }, difficulty)
}

export function makeRoom(code: string, spec: Create): Room {
  check(spec && typeof spec.solo === 'boolean', 'Choose a game mode.')
  const { map = spec.solo ? 'crossroads' : 'basin', mode = 'ffa' } = spec
  check(modes.includes(mode), 'Unknown game mode.')
  const room: Room = {
    code,
    host: 0,
    solo: spec.solo,
    map,
    mode,
    seats: [],
    phase: 'lobby',
    paused: false,
  }
  add(room, spec)
  if (spec.solo) addAI(room, spec.difficulty ?? 'normal')
  return room
}

export function setup(room: Room, changes: Setup) {
  lobby(room)
  check(changes && (changes.map !== undefined || changes.mode !== undefined), 'Unknown room settings.')
  const { map = room.map, mode = room.mode } = changes
  check(modes.includes(mode), 'Unknown game mode.')
  check(capacity(map) >= room.seats.length, 'Remove some players before switching to this map.')
  if (room.map === map && room.mode === mode) return
  room.map = map
  if (mode !== room.mode) {
    room.mode = mode
    room.seats.forEach((seat, i) => {
      seat.team = mode === 'teams' ? (i % 2) + 1 : defaultTeam(room, seat.id, seat.ai)
    })
  }
  resetReady(room)
}

export function kickable(room: Room, id: number) {
  lobby(room)
  check(id !== room.host, 'Use Leave to exit your own room.')
  const seat = room.seats.find((s) => s.id === id)
  check(seat, 'Seat not found.')
  return seat
}

export function configure(room: Room, actor: number, changes: Configure) {
  lobby(room)
  const seat = room.seats.find((s) => s.id === changes?.id)
  check(seat, 'Seat not found.')
  check(actor === seat.id || actor === room.host, 'Only the host can change other seats.')
  const { faction, difficulty, team } = changes
  check(faction !== undefined || difficulty !== undefined || team !== undefined, 'Unknown seat settings.')
  // Validate the entire request before mutating anything.
  if (faction !== undefined) {
    check(actor === seat.id || seat.ai, 'Each player chooses their own civilization.')
    check(FACTIONS.includes(faction), 'Unknown civilization.')
  }
  if (difficulty !== undefined) {
    check(seat.ai && difficulties.includes(difficulty), 'Choose a valid AI difficulty.')
  }
  if (team !== undefined) {
    check(room.mode === 'teams', 'Select team battles to change alliances.')
    check(Number.isInteger(team) && team >= 1 && team <= 8, 'Choose a team from 1 to 8.')
  }
  if (
    (faction ?? seat.faction) === seat.faction &&
    (team ?? seat.team) === seat.team &&
    (difficulty ?? seat.ai) === seat.ai
  )
    return
  if (faction) seat.faction = faction
  if (difficulty) seat.ai = difficulty
  if (team) seat.team = team
  resetReady(room)
}

export function ready(room: Room, actor: number, value: boolean) {
  lobby(room)
  check(actor !== room.host, 'The host is always ready.')
  check(typeof value === 'boolean', 'Invalid ready value.')
  const seat = room.seats.find((s) => s.id === actor)
  check(seat, 'Seat not found.')
  seat.ready = value
}

export function matchConfig(room: Room): MatchConfig {
  lobby(room)
  check(room.seats.length >= 2, 'Invite a friend or add an AI opponent.')
  check(new Set(room.seats.map((s) => s.team)).size > 1, 'Choose opposing teams or add an AI opponent.')
  check(
    room.seats.every((s) => s.online && s.ready),
    'Wait for all players to connect and ready up.',
  )
  return {
    map: room.map,
    players: room.seats.map(({ id, name, faction, team, ai }) => ({ id, name, faction, team, ai })),
  }
}
