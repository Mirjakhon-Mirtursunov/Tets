import {
  BUILDINGS,
  ITEMS,
  TECHS,
  UNITS,
  ability,
  isBuilding,
  isHero,
  item,
  researchAt,
  spec,
  tech,
  trainAt,
} from '../catalog'
import type { Action, Building, Command, Entity, Player, Point, Tech, Unit } from '../model'
import { distance } from './navigation'
import { mobile, resource, State } from './state'

const actions: Action[] = [
  'move',
  'attack',
  'patrol',
  'hold',
  'stop',
  'gather',
  'repair',
  'skill',
  'ultimate',
  'smart',
]
const invalid = 'Invalid order'
const funds = 'Insufficient gold or timber'
const locked = 'Upgrade your headquarters first'
const invalidTarget = 'Choose a visible target'
const owns = (p: Player, e?: Entity): e is Entity => !!e && e.owner === p.id
const cost = (p: Player, k: Unit | Tech) =>
  TECHS.includes(k as Tech) ? tech(p.faction, k as Tech, p.tier) : spec(p.faction, k as Unit)

function pay(p: Player, s: { gold: number; timber: number }) {
  if (p.gold < s.gold || p.timber < s.timber) return false
  p.gold -= s.gold
  p.timber -= s.timber
  return true
}

export function canPlace(g: State, p: Player, kind: Building, point: Point) {
  const cells = g.cells(point, spec(p.faction, kind).radius)
  if (
    cells.some(
      (i) => i < 0 || g.fog.get(p.team)![i] !== 2 || g.nav.blocked[i] || g.board.tiles[i] === 'bridge',
    )
  )
    return false
  for (const e of g.entities.values())
    if (e.kind !== 'flyer' && cells.includes(Math.round(e.x) + Math.round(e.y) * g.board.size)) return false
  return true
}

function produce(g: State, p: Player, e: Entity, c: Extract<Command, { type: 'train' | 'research' }>) {
  if (!isBuilding(e.kind) || !e.queue || e.progress !== undefined) return 'Choose a completed building'
  if (e.queue.length >= 5) return 'Queue is full'
  const kind = c.type === 'train' ? c.kind : c.tech
  if (c.type === 'train') {
    if (!UNITS.includes(c.kind) || !trainAt[e.kind].includes(c.kind)) return invalid
    if (p.pop + spec(p.faction, c.kind).pop > p.cap) return 'Population limit reached'
  } else {
    if (!TECHS.includes(c.tech) || !researchAt[e.kind].includes(c.tech)) return invalid
    if (p.tech.includes(c.tech) || (c.tech === 'tier' && p.tier >= 3)) return 'Already researched'
  }
  const s = cost(p, kind)
  if (p.tier < s.tier) return locked
  if (c.type === 'research' || isHero(kind as Unit)) {
    for (const other of g.entities.values()) {
      if (other.owner === p.id && (other.kind === kind || other.queue?.some((task) => task.kind === kind)))
        return 'Already active or queued'
    }
  }
  if (!pay(p, s)) return funds
  e.queue.push({ kind, remaining: s.time, total: s.time })
  g.population(p)
}

/** All orders (including bot orders) pass through this boundary. Never trust
 * ownership, team, target visibility, costs, build times or positions from UI. */
export function issue(g: State, id: number, c: Command): string | undefined {
  const p = g.seats.get(id)
  if (!p || p.defeated || g.finished) return 'Match over'
  if (!c || typeof c !== 'object' || typeof c.type !== 'string') return invalid
  if (c.type === 'surrender') {
    g.defeat(p)
    return
  }
  if (
    c.type === 'train' ||
    c.type === 'research' ||
    c.type === 'cancel' ||
    c.type === 'buy' ||
    c.type === 'sell' ||
    c.type === 'use'
  ) {
    const e = g.entities.get(c.id)
    if (!owns(p, e)) return invalid
    if (c.type === 'train' || c.type === 'research') return produce(g, p, e, c)
    if (c.type === 'cancel') {
      if (e.progress !== undefined) {
        const s = g.info(e)
        p.gold += Math.floor(s.gold * 0.75)
        p.timber += Math.floor(s.timber * 0.75)
        g.remove(e)
      } else {
        const t = e.queue?.pop()
        if (!t) return 'Queue is empty'
        const s = cost(p, t.kind)
        p.gold += s.gold
        p.timber += s.timber
      }
      g.population(p)
      return
    }
    const h = e.hero
    if (!h || !ITEMS.includes(c.item)) return invalid
    if (c.type === 'buy' || c.type === 'sell') {
      if (!g.nearest(e, (t) => t.kind === 'merchant', 4)) return 'Move your hero closer to a merchant'
      if (c.type === 'sell') {
        const slot = h.items.indexOf(c.item)
        if (slot < 0) return 'Item no longer equipped'
        h.items.splice(slot, 1)
        p.gold += Math.floor(item(c.item).gold / 2)
        return
      }
      if (h.items.length >= 4) return 'Inventory full'
      const s = item(c.item)
      if (p.gold < s.gold) return funds
      p.gold -= s.gold
      h.items.push(c.item)
    } else {
      if (c.item !== 'potion' || !h.items.includes('potion')) return 'Only elixirs can be consumed'
      if (e.hp >= e.maxHp) return 'Already at full health'
      h.items.splice(h.items.indexOf('potion'), 1)
      e.hp = Math.min(e.maxHp, e.hp + 200)
      g.effect('heal', e, id)
    }
    return
  }
  if (!('ids' in c) || !Array.isArray(c.ids) || !c.ids.length || c.ids.length > 100) return invalid
  const selected: Entity[] = []
  for (const uid of new Set(c.ids)) {
    const e = g.entities.get(uid)
    if (!owns(p, e)) return invalid
    if (mobile(e)) selected.push(e)
  }
  if (!selected.length) return 'Select your units'
  if (c.type === 'build') {
    if (!BUILDINGS.includes(c.kind) || !g.valid(c.pos)) return invalid
    const workers = selected.filter((e) => e.kind === 'worker')
    if (!workers.length) return 'Select a worker'
    const pos = { x: Math.round(c.pos.x), y: Math.round(c.pos.y) }
    const s = spec(p.faction, c.kind)
    if (s.tier > p.tier) return locked
    if (!canPlace(g, p, c.kind, pos)) return 'Choose clear ground in sight'
    if (!pay(p, s)) return funds
    const build = g.spawn(id, c.kind, pos)
    build.progress = 0
    build.hp = Math.ceil(s.hp / 10)
    for (const w of workers) {
      const m = g.memory.get(w.id)!
      const previous = w.order === 'gather' || w.order === 'return' ? m.source : m.resume
      g.order(w, 'build', build.id)
      m.resume = previous
    }
    return
  }
  if (!actions.includes(c.type)) return invalid
  if (c.pos !== undefined && !g.valid(c.pos)) return invalid
  const t = c.target === undefined ? undefined : g.entities.get(c.target)
  if (c.target !== undefined && (!t || (g.vision(p, t) !== 2 && !(resource(t) && g.vision(p, t) === 1))))
    return invalidTarget
  const pos = c.pos ?? t
  const hostile = t && !g.allied(id, t.owner) && (t.owner >= 0 || t.kind === 'monster')
  const repair =
    t && g.allied(id, t.owner) && isBuilding(t.kind) && (t.hp < t.maxHp || t.progress !== undefined)
  if (c.type === 'skill' || c.type === 'ultimate') {
    if (!pos) return invalidTarget
    const hero = selected.find((e) => e.hero)
    if (!hero?.hero) return 'Select a hero'
    const ult = c.type === 'ultimate',
      h = hero.hero
    if (ult && h.level < 3) return 'Ultimate requires level 3'
    if (ult ? h.ultCD : h.skillCD) return 'Ability is cooling down'
    if (h.mana < ability(p.faction, hero.kind, ult).mana) return 'Insufficient mana'
    g.order(hero, c.type, undefined, pos)
    return
  }
  if (c.type === 'hold' || c.type === 'stop') {
    for (const e of selected) g.order(e, c.type === 'hold' ? 'hold' : undefined)
    return
  }
  if (!pos) return invalidTarget
  if (c.type === 'gather' && (!t || !resource(t))) return 'Choose a mine or tree'
  if (c.type === 'repair' && !repair) return 'Choose a damaged allied building'
  if (c.type === 'attack' && t && !hostile) return 'Choose an enemy'
  let accepted = 0
  const count = selected.length,
    side = Math.ceil(Math.sqrt(count))
  // Keep the lead unit at the clicked point. Spread the rest in a small formation.
  selected.sort((a, b) => distance(a, pos) - distance(b, pos))
  for (let i = 0; i < count; i++) {
    const e = selected[i]
    if ((c.type === 'repair' || c.type === 'gather') && e.kind !== 'worker') continue
    if ((c.type === 'smart' || c.type === 'gather') && t && resource(t) && e.kind === 'worker')
      g.order(e, 'gather', t.id)
    else if ((c.type === 'smart' || c.type === 'repair') && t && repair && e.kind === 'worker')
      g.order(e, t.progress !== undefined ? 'build' : 'repair', t.id)
    else if ((c.type === 'attack' || c.type === 'smart') && t && hostile) {
      if (t.kind === 'flyer' && g.info(e).range < 2) continue
      g.order(e, 'attack', t.id, t)
    } else {
      const slot = {
        x: pos.x + (i % side) - Math.floor(side / 2),
        y: pos.y + Math.floor(i / side) - Math.floor(side / 2),
      }
      const goal = i && g.valid(slot) && g.nav.open(slot.x, slot.y) ? slot : pos
      g.order(e, c.type === 'smart' ? 'move' : c.type, undefined, goal)
    }
    accepted++
  }
  if (!accepted) return t?.kind === 'flyer' ? 'Only ranged units can attack flyers' : 'Select a worker'
}
