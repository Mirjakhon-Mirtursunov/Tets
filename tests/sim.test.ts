import { describe, expect, it } from 'vitest'
import { ability, FACTIONS, spec } from '../src/catalog'
import type { Command, Faction, Kind, MapId } from '../src/model'
import { Game } from '../src/sim/game'
import { MAPS } from '../src/sim/maps'
import { distance, Navigation } from '../src/sim/navigation'

function makeGame(faction: Faction = 'vale', map: MapId = 'crossroads', n = 2) {
  return new Game({
    map,
    players: Array.from({ length: n }, (_, id) => ({
      id,
      name: 'Player ' + id,
      faction: id ? FACTIONS[id % 4] : faction,
      team: id + 1,
    })),
  })
}
function lookup(g: Game, kind: Kind, owner = 0) {
  const e = [...g.entities.values()].find((e) => e.kind === kind && e.owner === owner)
  if (!e) throw new Error('Missing ' + kind + ' for player ' + owner)
  return e
}
function advance(g: Game, n: number) {
  for (let i = 0; i < n && !g.finished; i++) g.step()
}
function send(g: Game, c: Command) {
  expect(g.command(0, c)).toBeUndefined()
}

describe('command authority and production', () => {
  it('requires a nearby merchant and an owned item for each resale', () => {
    const g = makeGame(),
      p = g.players[0],
      hero = lookup(g, 'hero1')
    const trader = lookup(g, 'merchant', -1)
    const sell = { type: 'sell', id: hero.id, item: 'orb' } as const
    hero.x = trader.x + 1
    hero.y = trader.y
    send(g, { ...sell, type: 'buy' })
    expect(g.command(1, sell)).toBeTruthy()
    hero.x += 5
    expect(g.command(0, sell)).toBeTruthy()
    hero.x -= 5
    send(g, sell)
    expect(g.command(0, sell)).toBeTruthy()
    expect(p.gold).toBe(370)
    expect(hero.hero!.items).toEqual([])
  })
  it('rejects forged identities, invalid types, mixed selections, hidden targets and malformed coordinates atomically', () => {
    const g = makeGame(),
      e = lookup(g, 'worker'),
      hall = lookup(g, 'hall')
    const enemy = lookup(g, 'worker', 1)
    const before = JSON.stringify(g.view(0))
    for (const c of [
      null,
      false,
      {},
      { type: 'toString' },
      { type: 'train', id: hall.id, kind: '__proto__' },
      { type: 'buy', id: lookup(g, 'hero1').id, item: 'constructor' },
      { type: 'research', id: hall.id, tech: ['tier'] },
      { type: 'build', kind: 'tower', ids: [e.id], pos: { x: '4', y: 3 } },
      { type: 'build', kind: 'house', ids: [e.id], pos: hall },
      { type: 'move', ids: [e.id], pos: { x: 3, y: Infinity } },
      { type: 'move', ids: [e.id], pos: { x: -1, y: 5 } },
      { type: 'patrol', ids: [e.id], pos: { x: 8, y: NaN } },
      { type: 'stop', ids: [e.id, enemy.id] },
      { type: 'attack', ids: [e.id], target: enemy.id },
      { type: 'train', id: lookup(g, 'hall', 1).id, kind: 'worker' },
      { type: 'train', id: hall.id, kind: 'mage' },
      { type: 'train', id: hall.id, kind: 'hero1' },
      { type: 'train', id: hall.id, kind: 'hero2' },
      { type: 'cancel', id: e.id },
    ])
      expect(g.command(0, c as Command)).toEqual(expect.any(String))
    expect(g.command(12, { type: 'surrender' })).toBeTruthy()
    expect(JSON.stringify(g.view(0))).toBe(before)
  })

  it('charges at enqueue, reserves population, caps queues and prevents double refunds', () => {
    const g = makeGame(),
      p = g.players[0],
      id = lookup(g, 'hall').id
    const order = { type: 'train', id, kind: 'worker' } as const
    for (let i = 0; i < 5; i++) send(g, order)
    expect([p.gold, p.pop]).toEqual([145, 17])
    expect(g.command(0, order)).toBeTruthy()
    for (let i = 0; i < 5; i++) send(g, { type: 'cancel', id })
    expect(g.command(0, { type: 'cancel', id })).toBeTruthy()
    expect([p.gold, p.pop]).toEqual([420, 12])
    send(g, order)
    advance(g, 50)
    expect([p.stats.trained, p.pop]).toEqual([1, 13])
    p.gold = 0
    expect(g.command(0, order)).toBeTruthy()
    expect(p.gold).toBe(0)
  })

  it('shares the research lock across expansion halls, unlocks training and caps advancement', () => {
    const g = makeGame(),
      p = g.players[0],
      hall = lookup(g, 'hall')
    const extra = g.spawn(0, 'hall', { x: 15, y: 8 })
    const upgrade = { type: 'research', id: hall.id, tech: 'tier' } as const
    send(g, upgrade)
    expect(g.command(0, { ...upgrade, id: extra.id })).toBeTruthy()
    advance(g, 180)
    expect(p.tier).toBe(2)
    send(g, { type: 'train', id: hall.id, kind: 'hero2' })
    expect(g.command(0, { type: 'train', id: extra.id, kind: 'hero2' })).toBeTruthy()
    advance(g, 250)
    expect(lookup(g, 'hero2').hero?.level).toBe(1)
    send(g, upgrade)
    advance(g, 240)
    expect(g.command(0, upgrade)).toBeTruthy()
    expect(p.tier).toBe(3)
  })

  it('requires actual on-site construction, resumes gathering, repairs and cancels partial work', () => {
    const g = makeGame(),
      p = g.players[0],
      w = lookup(g, 'worker'),
      ids = [w.id]
    const pos = { x: 13, y: 8 }
    const build = { type: 'build', ids, kind: 'house', pos } as const
    send(g, build)
    const first = lookup(g, 'house')
    expect(g.command(0, build)).toBeTruthy()
    g.step()
    expect(first.progress).toBe(0)
    send(g, { type: 'cancel', id: first.id })
    expect(p.gold).toBe(420 - 65 + 48)
    expect(g.nav.open(pos.x, pos.y)).toBe(true)
    send(g, build)
    advance(g, 140)
    const house = lookup(g, 'house')
    expect(house.progress).toBeUndefined()
    expect(house.hp).toBe(house.maxHp)
    expect(p.cap).toBe(28)
    expect(['return', 'gather']).toContain(w.order)
    house.hp -= 60
    send(g, { type: 'smart', ids, target: house.id })
    advance(g, 80)
    expect(house.hp).toBe(house.maxHp)
  })

  it('physically gathers, delivers faction bonuses and retires depleted trees', () => {
    const a = makeGame('vale'),
      b = makeGame('forge')
    advance(a, 10)
    expect(a.players[0].stats.gold).toBe(0)
    advance(a, 590)
    advance(b, 600)
    expect(a.players[0].stats.timber).toBeGreaterThan(b.players[0].stats.timber)
    expect(b.players[0].stats.gold).toBeGreaterThan(a.players[0].stats.gold)
    expect(a.players[0].stats.gold).toBeGreaterThan(450)
    advance(a, 100)
    expect([...a.entities.values()].filter((e) => e.kind === 'tree')).toHaveLength(
      [...makeGame().entities.values()].filter((e) => e.kind === 'tree').length - 2,
    )
    advance(a, 500)
    expect(a.players[0].stats.timber).toBeGreaterThan(700)
  })
})

describe('world and navigation', () => {
  it('connects every spawn to enemy bases, guarded mines and the market at every supported seat count', () => {
    for (const map of MAPS)
      for (let n = 2; n <= map.maxPlayers; n++) {
        const g = makeGame('vale', map.id, n)
        const all = [...g.entities.values()]
        expect(all.filter((e) => e.kind === 'monster').length).toBeGreaterThan(0)
        for (const source of all.filter((e) => e.kind === 'hero1')) {
          expect(g.nav.open(source.x, source.y)).toBe(true)
          for (const target of all.filter((e) => ['mine', 'hall', 'merchant', 'monster'].includes(e.kind))) {
            const steps = g.nav.route(source, target, 2.45)
            expect(distance(steps[0] ?? source, target)).toBeLessThanOrEqual(2.45)
            expect(steps.every((p) => g.nav.open(p.x, p.y))).toBe(true)
          }
        }
      }
  })
  it('cannot cut corners and finds a route only once a gap opens', () => {
    const nav = new Navigation(6)
    const from = { x: 0, y: 0 },
      to = { x: 5, y: 5 }
    nav.blocked[1] = nav.blocked[6] = 1
    expect(nav.route(from, to)).toEqual([])
    nav.blocked[6] = 0
    expect(nav.route(from, to).at(-1)).toEqual({ x: 0, y: 1 })
  })
  it('follows a patrol in both directions, holds, then stops and separates overlapping units', () => {
    const g = makeGame(),
      a = lookup(g, 'melee'),
      ids = [a.id]
    const start = { x: a.x, y: a.y },
      target = { x: 15, y: 10 }
    send(g, { type: 'patrol', ids, pos: target })
    advance(g, 12)
    expect(distance(a, target)).toBeLessThan(0.6)
    advance(g, 10)
    expect(distance(a, start)).toBeLessThan(0.8)
    send(g, { type: 'hold', ids })
    expect(a.order).toBe('hold')
    send(g, { type: 'stop', ids })
    const b = g.spawn(0, 'melee', a)
    advance(g, 2)
    expect(a.order).toBeUndefined()
    expect(distance(a, b)).toBeGreaterThan(0.58)
  })
  it('shares explored terrain with allies, removes unseen enemies and masks enemy spending', () => {
    const g = makeGame()
    expect(g.view(0).entities.find((e) => e.owner === 1)).toBeUndefined()
    const enemy = lookup(g, 'hall', 1)
    const scout = g.spawn(0, 'flyer', { x: enemy.x + 3, y: enemy.y })
    g.reveal()
    const visible = g.view(0)
    expect(visible.players[1].gold).toBe(0)
    expect(visible.entities.some((e) => e.id === enemy.id)).toBe(true)
    expect(visible.entities.find((e) => e.id === enemy.id)?.queue).toBeUndefined()
    g.remove(scout)
    g.reveal()
    expect(g.vision(g.players[0], enemy)).toBe(1)
    expect(g.view(0).entities.some((e) => e.id === enemy.id)).toBe(false)
  })
})

describe('combat, progression and victory', () => {
  it('foils remote purchases, equips blades, consumes elixirs once and preserves equipment on revival', () => {
    const g = makeGame(),
      h = lookup(g, 'hero1'),
      merchant = lookup(g, 'merchant', -1)
    const shop = { type: 'buy', id: h.id, item: 'potion' } as const
    expect(g.command(0, shop)).toBeTruthy()
    Object.assign(h, { x: merchant.x - 1, y: merchant.y })
    send(g, shop)
    send(g, { ...shop, item: 'blade' })
    h.hp -= 210
    send(g, { ...shop, type: 'use' })
    expect(h.hp).toBe(h.maxHp - 10)
    expect(g.command(0, { ...shop, type: 'use' })).toBeTruthy()
    h.hero!.level = 3
    g.kill(h, lookup(g, 'hero1', 1))
    expect(g.players[0].fallen).toContain('hero1')
    advance(g, 40)
    send(g, { type: 'train', id: lookup(g, 'hall').id, kind: 'hero1' })
    advance(g, 150)
    const revived = lookup(g, 'hero1')
    expect(revived.id).not.toBe(h.id)
    expect(revived.hero).toMatchObject({ level: 3, items: ['blade'] })
    expect(revived.hp).toBe(revived.maxHp)
    expect(g.players[0].fallen).toHaveLength(0)
  })
  it('earns bounty and experience, targets area spells, checks mana, cooldown and ultimate level', () => {
    const g = makeGame(),
      hero = lookup(g, 'hero1'),
      h = hero.hero!,
      pos = { x: 14, y: 12 }
    const ultimate: Command = { type: 'ultimate', ids: [hero.id], pos }
    expect(g.command(0, ultimate)).toBeTruthy()
    const ogres = Array.from({ length: 4 }, () => g.spawn(-1, 'monster', pos))
    for (const e of ogres) e.hp = 30
    send(g, { ...ultimate, type: 'skill' })
    g.step()
    expect(g.players[0].stats).toMatchObject({ gold: 440, kills: 4 })
    expect(h.level).toBe(3)
    expect(h.skillCD).toBe(ability('vale', 'hero1', false).cd)
    expect(g.command(0, { ...ultimate, type: 'skill' })).toBeTruthy()
    h.mana = 0
    expect(g.command(0, ultimate)).toBeTruthy()
    h.mana = 80
    hero.hp -= 300
    send(g, ultimate)
    g.step()
    expect(h.mana).toBe(5)
    expect(h.ultCD).toBe(400)
    expect(hero.hp).toBe(hero.maxHp - 15)
  })
  it.each(['forge', 'veil'] as const)('applies and expires timed effects for %s', (faction) => {
    const g = makeGame(faction),
      h = lookup(g, 'hero1')
    const t = faction === 'forge' ? h : g.spawn(1, 'melee', { x: 14, y: 12 })
    send(g, { type: 'skill', ids: [h.id], pos: t })
    g.step()
    expect(faction === 'forge' ? t.buff : t.debuff).toBeGreaterThan(90)
    t.owner = 0
    advance(g, 101)
    expect(faction === 'forge' ? t.buff : t.debuff).toBe(0)
  })
  it('applies magical healing, unique tech and a flying unit attack restriction', () => {
    const g = makeGame('tide'),
      a = lookup(g, 'melee')
    g.players[0].tech.push('unique')
    g.spawn(0, 'mage', { x: a.x + 1, y: a.y })
    a.hp -= 100
    g.step()
    expect(a.hp).toBe(a.maxHp - 40)
    const flyer = g.spawn(1, 'flyer', { x: a.x + 2, y: a.y })
    const attack = { type: 'attack', target: flyer.id, ids: [a.id] } as const
    expect(g.command(0, { ...attack, ids: [a.id] })).toBeTruthy()
    const ranged = g.spawn(0, 'ranged', { x: a.x + 1, y: a.y + 2 })
    send(g, { ...attack, ids: [ranged.id] })
    g.step()
    expect(flyer.hp).toBeLessThan(spec('forge', 'flyer').hp)
  })
  it('protects a player with a second HQ until the final hall falls, then freezes the score', () => {
    const g = makeGame(),
      a = lookup(g, 'hero1')
    const extra = g.spawn(1, 'hall', { x: 14, y: 12 })
    g.kill(lookup(g, 'hall', 1), a)
    expect(g.finished).toBe(false)
    extra.hp = 1
    send(g, { type: 'smart', ids: [a.id], target: extra.id })
    advance(g, 25)
    expect(g.finished).toBe(true)
    expect(g.winner).toBe(1)
    const tick = g.tick
    g.step()
    expect(g.tick).toBe(tick)
    expect(g.command(0, { type: 'surrender' })).toBeTruthy()
    expect(g.view(1).players[0].stats.razed).toBe(2)
  })
})

it('supports eight real AI economies to a natural victory while preserving resource and population invariants', () => {
  const levels = ['normal', 'hard', 'easy'] as const
  const g = new Game({
    map: 'basin',
    players: Array.from({ length: 8 }, (_, id) => ({
      id,
      team: id + 1,
      ai: levels[id % 3],
      faction: FACTIONS[id % 4],
      name: 'CPU ' + id,
    })),
  })
  for (let i = 0; i < 12000 && !g.finished; i++) {
    g.step()
    if (i % 100 === 0) {
      for (const p of g.players) {
        expect(Math.min(p.gold, p.timber, p.pop)).toBeGreaterThanOrEqual(0)
        expect(p.cap).toBeLessThanOrEqual(100)
      }
    }
  }
  expect(g.players.every((p) => p.stats.trained > 0 && p.stats.gold > 0 && p.stats.timber > 0)).toBe(true)
  expect(g.players.some((p) => p.stats.razed > 0 && p.tier > 1)).toBe(true)
  expect(g.finished).toBe(true)
  expect(g.players.filter((p) => !p.defeated).map((p) => p.team)).toEqual([g.winner])
}, 30000)

it('searches for an expansion after confirming the original enemy spawn is empty', () => {
  const g = new Game({
    map: 'crossroads',
    players: [
      { id: 0, team: 1, ai: 'hard', name: 'Scout', faction: 'forge' },
      { id: 1, team: 2, name: 'Settler', faction: 'veil' },
    ],
  })
  // Reproduce an endgame with one hidden hall and no other surviving units.
  for (const e of g.entities.values()) if (e.owner === 1) g.remove(e)
  const expansion = g.spawn(1, 'hall', { x: 37, y: 6 })
  g.reveal()
  expect(g.vision(g.players[0], expansion)).toBe(0)
  let startSeen = 0,
    expansionSeen = 0
  while (g.tick < 6000 && !g.finished) {
    g.step()
    if (!startSeen && g.vision(g.players[0], g.board.spawns[1])) startSeen = g.tick
    if (!expansionSeen && g.vision(g.players[0], expansion)) expansionSeen = g.tick
  }
  expect(startSeen).toBeGreaterThan(0)
  expect(expansionSeen).toBeGreaterThan(startSeen)
  expect(g.winner).toBe(1)
}, 10000)
