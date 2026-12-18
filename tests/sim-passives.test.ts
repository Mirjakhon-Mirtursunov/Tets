import { describe, expect, it } from 'vitest'
import type { Faction } from '../src/model'
import { Game } from '../src/sim/game'

/** Empty the starting field so all damage and healing comes from test subjects. */
function arena(faction: Faction) {
  const g = new Game({
    map: 'narrows',
    players: [
      { id: 0, team: 1, faction, name: 'A' },
      { id: 1, team: 2, faction: 'forge', name: 'Enemy' },
      { id: 2, team: 1, faction: 'vale', name: 'Ally' },
    ],
  })
  for (const e of g.entities.values()) if (e.kind !== 'hall') g.remove(e)
  g.reveal()
  return g
}

function run(g: Game, ticks: number) {
  g.reveal()
  for (let i = 0; i < ticks; i++) g.step()
}

describe('Verdant Court', () => {
  it('extends vision only for a completed Briar Post', () => {
    const g = arena('vale')
    const tower = g.spawn(0, 'tower', { x: 13, y: 10 })
    tower.progress = 0.9
    g.reveal()
    expect(g.vision(g.players[0], { x: 27, y: 10 })).toBe(0)
    tower.progress = undefined
    g.reveal()
    expect(g.vision(g.players[0], { x: 27, y: 10 })).toBe(2)
    expect(g.vision(g.players[0], { x: 28, y: 10 })).toBe(0)
  })

  it('fires a second arrow every third shot, subject to range and alliance', () => {
    const g = arena('vale')
    const archer = g.spawn(0, 'ranged', { x: 12, y: 10 })
    const target = g.spawn(1, 'worker', { x: 16, y: 10 })
    const extra = g.spawn(1, 'worker', { x: 16, y: 12 })
    const friend = g.spawn(2, 'worker', { x: 16, y: 11 })
    const far = g.spawn(1, 'worker', { x: 18, y: 10 })
    g.reveal()
    expect(g.command(0, { type: 'attack', ids: [archer.id], target: target.id })).toBeUndefined()
    run(g, 24)
    expect(extra.hp).toBe(extra.maxHp)
    run(g, 1)
    expect(extra.hp).toBe(extra.maxHp - 12)
    expect(friend.hp).toBe(friend.maxHp)
    expect(far.hp).toBe(far.maxHp)
    expect(g.effects.filter((e) => e.type === 'shot')).toHaveLength(2)
  })
})

describe('Ember Pact', () => {
  it('waits for eight safe seconds before repairing Brass Keep damage', () => {
    const g = arena('forge')
    const hall = [...g.entities.values()].find((e) => e.owner === 0)!
    const attacker = g.spawn(1, 'ranged', { x: hall.x + 4, y: hall.y })
    run(g, 1)
    const damaged = hall.hp
    expect(damaged).toBeLessThan(hall.maxHp)
    g.remove(attacker)
    run(g, 79)
    expect(hall.hp).toBe(damaged)
    run(g, 10)
    expect(hall.hp).toBe(damaged + 4)
    run(g, 50)
    expect(hall.hp).toBe(hall.maxHp)
  })

  it('splashes ground enemies, excluding the structure multiplier, fliers and allies', () => {
    const g = arena('forge')
    const cannon = g.spawn(0, 'siege', { x: 12, y: 10 })
    const house = g.spawn(1, 'house', { x: 16, y: 10 })
    const infantry = g.spawn(1, 'worker', { x: 16, y: 11 })
    const flyer = g.spawn(1, 'flyer', { x: 15, y: 10 })
    g.order(flyer, 'move', undefined, { x: 18, y: 10 })
    const ally = g.spawn(2, 'worker', { x: 15, y: 11 })
    g.reveal()
    expect(g.command(0, { type: 'attack', ids: [cannon.id], target: house.id })).toBeUndefined()
    run(g, 1)
    expect(house.hp).toBe(house.maxHp - 103)
    expect(infantry.hp).toBe(infantry.maxHp - 18)
    expect(flyer.hp).toBe(flyer.maxHp)
    expect(ally.hp).toBe(ally.maxHp)
  })
})

describe('Tideborn', () => {
  it('shares a single Tide Shrine aura with allied heroes only', () => {
    const g = arena('tide')
    g.spawn(0, 'spire', { x: 13, y: 10 })
    g.spawn(0, 'spire', { x: 13, y: 11 })
    const ally = g.spawn(2, 'hero1', { x: 14, y: 10 })
    const enemy = g.spawn(1, 'hero1', { x: 15, y: 10 })
    const own = g.spawn(0, 'hero1', { x: 14, y: 11 })
    ally.hero!.mana = enemy.hero!.mana = own.hero!.mana = 0
    run(g, 10)
    expect(own.hero!.mana).toBe(8)
    expect(ally.hero!.mana).toBe(5)
    expect(enemy.hero!.mana).toBe(1)
  })

  it('chains healing to the two most wounded neighbors of the main target', () => {
    const g = arena('tide')
    g.spawn(0, 'mage', { x: 12, y: 10 })
    const troops = [0, 1, 2, 3].map((i) => g.spawn(2, 'worker', { x: 14, y: 10 + i }))
    troops.forEach((t, i) => (t.hp = t.maxHp - (90 - i * 15)))
    const before = troops.map((t) => t.hp)
    run(g, 1)
    expect(troops.map((t, i) => t.hp - before[i])).toEqual([30, 15, 15, 0])
  })
})

describe('Umbral Host', () => {
  it('weakens the tower target without shortening an existing curse', () => {
    const g = arena('veil')
    const tower = g.spawn(0, 'tower', { x: 12, y: 10 })
    const target = g.spawn(1, 'worker', { x: 13, y: 11 })
    run(g, 1)
    expect(target.debuff).toBe(29)
    target.debuff = 70
    run(g, 11)
    expect(target.debuff).toBe(59)
    g.remove(tower)
    run(g, 59)
    expect(target.debuff).toBe(0)
  })

  it('drains hero mana on each Fellwing hit and never overdraws', () => {
    const g = arena('veil')
    g.spawn(0, 'flyer', { x: 12, y: 10 })
    const hero = g.spawn(1, 'hero1', { x: 14, y: 11 })
    run(g, 1)
    expect(hero.hero!.mana).toBe(hero.hero!.maxMana - 8)
    hero.hero!.mana = 2
    run(g, 10)
    expect(hero.hero!.mana).toBe(0)
  })
})
