import { describe, expect, it } from 'vitest'
import {
  addAI, configure, joinRoom, makeRoom, matchConfig, ready, setup,
} from '../src/server/lobby'

const identity = { name: 'Archer', faction: 'vale' } as const
const create = () => makeRoom('ABC123', { ...identity, solo: false })

describe('room configuration', () => {
  it('resets guest readiness and assigns alliances for all three modes', () => {
    const room = create()
    joinRoom(room, { ...identity, name: 'Oracle' })
    addAI(room, 'normal')
    addAI(room, 'easy')
    const teams = () => room.seats.map(s => s.team)
    expect(teams()).toEqual([1, 2, 3, 4])
    setup(room, { mode: 'teams', map: 'narrows' })
    expect(teams()).toEqual([1, 2, 1, 2])
    configure(room, 0, { id: 1, team: 1 })
    configure(room, 1, { id: 1, faction: 'veil' })
    expect(teams()).toEqual([1, 1, 1, 2])
    expect(() => matchConfig(room)).toThrow(/ready/)
    ready(room, 1, true)
    expect(matchConfig(room).players[1]).toMatchObject({ faction: 'veil', team: 1 })
    setup(room, { mode: 'coop' })
    expect(teams()).toEqual([1, 1, 2, 2])
    expect(room.seats.map(s => s.ready)).toEqual([true, false, true, true])
    expect(() => configure(room, 1, { id: 1, team: 2 })).toThrow()
    configure(room, 0, { id: 2, difficulty: 'hard', faction: 'forge' })
    expect(room.seats[2]).toMatchObject({ ai: 'hard', faction: 'forge' })
    setup(room, { mode: 'ffa' })
    expect(teams()).toEqual([1, 2, 3, 4])
  })

  it('rejects invalid maps, seats and settings atomically', () => {
    const room = create()
    joinRoom(room, identity)
    addAI(room, 'hard')
    setup(room, { mode: 'teams' })
    ready(room, 1, true)
    const before = structuredClone(room)
    expect(() => setup(room, { mode: 'coop', map: 'crossroads' })).toThrow()
    expect(() => configure(room, 1, { id: 2, team: 1 })).toThrow()
    expect(() => configure(room, 0, { id: 1, faction: 'tide' })).toThrow()
    expect(() => configure(room, 0, { id: 2, team: 9, faction: 'tide' })).toThrow()
    expect(() => configure(room, 0, { id: 2, team: 1.4 })).toThrow()
    expect(() => configure(room, 1, { id: 1, difficulty: 'easy' })).toThrow()
    expect(() => setup(room, { map: '__proto__' } as never)).toThrow()
    expect(() => joinRoom(room, { ...identity, name: '<script>' })).toThrow()
    expect(() => joinRoom(room, { ...identity, name: 8 } as never)).toThrow()
    expect(() => addAI(room, 'constructor' as never)).toThrow()
    expect(room).toEqual(before)
  })

  it('requires an opponent and keeps bot slots within map capacity', () => {
    const room = makeRoom('ABC123', { ...identity, solo: true, difficulty: 'hard' })
    expect(room.map).toBe('crossroads')
    expect(room.seats[1].ai).toBe('hard')
    expect(() => joinRoom(room, identity)).toThrow(/solo/)
    expect(() => addAI(room, 'normal')).toThrow(/full/)
    setup(room, { mode: 'teams' })
    configure(room, 0, { id: 1, team: 1 })
    expect(() => matchConfig(room)).toThrow(/opposing/)
    setup(room, { map: 'basin', mode: 'coop' })
    for (let i = 0; i < 6; i++) addAI(room, 'easy')
    expect(matchConfig(room).players).toHaveLength(8)
    expect(() => addAI(room, 'easy')).toThrow(/full/)
  })
})
