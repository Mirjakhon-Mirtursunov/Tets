import type { Entity, Player, Point, Unit, Building } from '../model'
import { ability, isBuilding, spec } from '../catalog'
import { distance } from './navigation'
import { issue, canPlace } from './orders'
import { State } from './state'

/** Different planning frequencies, economy targets and army sizes. No bonus
 * income, map vision or free units. All decisions use the same issue() as users. */
const plans = {
  easy: { period: 50, miners: 3, wood: 2, first: 1100, wave: 550, max: 36, factories: 1 },
  normal: { period: 27, miners: 4, wood: 3, first: 820, wave: 370, max: 58, factories: 1 },
  hard: { period: 16, miners: 6, wood: 3, first: 610, wave: 270, max: 82, factories: 2 },
}

function tactics(g: State, p: Player, army: Entity[]) {
  for (const e of army) {
    const h = e.hero
    if (!h || e.order === 'skill' || e.order === 'ultimate') continue
    if (h.items.length < 2 && p.gold >= 360 && g.nearest(e, (t) => t.kind === 'merchant', 4))
      issue(g, p.id, { type: 'buy', id: e.id, item: h.items.length ? 'heart' : 'blade' })
    const enemy = g.nearest(
      e,
      (t) =>
        !g.allied(p.id, t.owner) &&
        !isBuilding(t.kind) &&
        (t.owner >= 0 || t.kind === 'monster') &&
        g.vision(p, t) === 2,
      7,
    )
    if (!enemy) continue
    for (const ult of [true, false]) {
      if (ult ? h.ultCD || h.level < 3 : h.skillCD) continue
      const s = ability(p.faction, e.kind, ult)
      if (h.mana < s.mana) continue
      let target: Entity | undefined = enemy
      if (s.effect === 'heal')
        target = g.nearest(
          e,
          (t) => g.allied(p.id, t.owner) && !isBuilding(t.kind) && t.hp < t.maxHp * 0.74,
          6,
        )
      if (s.effect === 'buff') target = e
      if (target && !issue(g, p.id, { type: ult ? 'ultimate' : 'skill', ids: [e.id], pos: target })) break
    }
  }
}

interface Strategy {
  halls: Map<number, Point & { owner: number }>
  nextWave: number
  search: number
  route: Point[]
}

const strategies = new WeakMap<Player, Strategy>()

/** Enemy spawn locations appear on the public map. Keep last-seen HQ locations
 * until scouts can confirm a base was destroyed. Search the remaining map
 * when every known stronghold has fallen, including hidden expansions. */
function remember(g: State, p: Player) {
  const size = g.board.size
  const key = (t: Point) => t.x + t.y * size
  let strategy = strategies.get(p)
  if (!strategy) {
    const route: Point[] = [{ x: Math.floor(size / 2), y: Math.floor(size / 2) }]
    // A serpentine sweep covers cleared or previously visited territories too.
    for (let y = 5, row = 0; y < size + 5; y += 10, row++) {
      for (let x = 5; x < size + 5; x += 10) {
        const col = Math.min(size - 2, x)
        route.push({ x: row % 2 ? size - 1 - col : col, y: Math.min(size - 2, y) })
      }
    }
    strategy = { halls: new Map(), nextWave: plans[p.ai!].first, search: 0, route }
    for (const other of g.players) {
      if (g.allied(p.id, other.id)) continue
      const point = g.board.spawns[other.id]
      strategy.halls.set(key(point), { ...point, owner: other.id })
    }
    strategies.set(p, strategy)
  }
  for (const [k, t] of strategy.halls) {
    if (g.seats.get(t.owner)?.defeated || g.vision(p, t) === 2) strategy.halls.delete(k)
  }
  for (const e of g.entities.values()) {
    if (e.kind === 'hall' && !g.allied(p.id, e.owner) && g.vision(p, e) === 2)
      strategy.halls.set(key(e), { x: e.x, y: e.y, owner: e.owner })
  }
  return strategy
}

function scout(g: State, p: Player, squad: Entity[], strategy: Strategy) {
  const { route } = strategy
  const camps = Array.from(g.entities.values()).filter((e) => e.kind === 'mine' && g.vision(p, e) === 1)
  const goals = [...camps, ...route]
  // Dispatch independent detachments to search faster. Retarget on the next wave.
  const n = Math.min(4, Math.ceil(squad.length / 3))
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < goals.length; j++) {
      const pos = goals[strategy.search++ % goals.length]
      if (g.vision(p, pos) === 2) continue
      issue(g, p.id, { type: 'attack', ids: squad.filter((_, k) => k % n === i).map((e) => e.id), pos })
      break
    }
  }
}

function assignWorkers(g: State, p: Player, workers: Entity[]) {
  const plan = plans[p.ai!]
  const active = workers.filter((w) => !w.order || w.order === 'gather' || w.order === 'return')
  let desired = Math.round((active.length * plan.miners) / (plan.miners + plan.wood))
  if (p.gold > p.timber * 3 + 250) desired--
  if (p.timber > p.gold * 1.5 + 250) desired++
  // A lone survivor must collect timber for housing if the cap blocks training.
  desired =
    active.length === 1
      ? Number(p.gold < 65 || p.pop < p.cap || p.timber >= 45)
      : Math.max(1, Math.min(active.length - 1, desired))
  const mining = (w: Entity) => g.memory.get(w.id)?.harvest === 'gold'
  let miners = active.filter((w) => w.order && mining(w)).length
  for (const w of active.sort((a, b) => Number(!!a.order) - Number(!!b.order))) {
    const gold = miners < desired || (miners === desired && !!w.order && mining(w))
    if (w.order === 'return' || (w.order && mining(w) === gold)) continue
    const t = g.nearest(w, (e) => e.kind === (gold ? 'mine' : 'tree') && g.vision(p, e) > 0)
    const before = !!w.order && mining(w)
    if (t && !issue(g, p.id, { type: 'gather', ids: [w.id], target: t.id }))
      miners += Number(gold) - Number(before)
  }
}

function buildPosition(g: State, p: Player, home: Entity, kind: Building) {
  // Face defensive buildings toward the center, leaving access to the mine.
  const middle = g.board.size / 2
  const bearing = Math.atan2(middle - home.y, middle - home.x)
  for (const r of kind === 'tower' ? [7, 6, 5] : [5, 7, 4, 8, 6]) {
    for (let i = 0; i < 18; i++) {
      const a = bearing + (kind === 'tower' ? 0 : 0.85) + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * 0.35
      const pos = { x: Math.round(home.x + Math.cos(a) * r), y: Math.round(home.y + Math.sin(a) * r) }
      if (g.nearest(pos, (t) => isBuilding(t.kind) || t.kind === 'mine' || t.kind === 'tree', 2.7)) continue
      if (canPlace(g, p, kind, pos)) return pos
    }
  }
}

export function think(g: State, p: Player) {
  const plan = plans[p.ai!]
  if ((g.tick + p.id * 3) % plan.period) return
  const id = p.id
  const own = Array.from(g.entities.values()).filter((e) => e.owner === id)
  const bases = own.filter((e) => e.kind === 'hall' && e.progress === undefined)
  const home = bases[0]
  if (!home) return
  const strategy = remember(g, p)
  const army = own.filter((e) => !isBuilding(e.kind) && e.kind !== 'worker')
  const workers = own.filter((e) => e.kind === 'worker')
  const builders = workers.filter((e) => e.order === 'build' || e.order === 'repair')
  const count = (k: Building | Unit) =>
    own.filter((e) => e.kind === k || e.queue?.some((t) => t.kind === k)).length
  const visible = (e: Entity) => g.vision(p, e) === 2
  const queue = (e: Entity, kind: Unit) => issue(g, id, { type: 'train', id: e.id, kind })

  // Respond to lost builders and repair damaged headquarters.
  const idleWorker = () =>
    workers.find((w) => !builders.includes(w) && !w.order) ?? workers.find((w) => !builders.includes(w))
  if (!builders.length) {
    const target =
      own.find((e) => e.progress !== undefined) ?? bases.find((e) => e.hp < e.maxHp * 0.8 && p.timber > 10)
    const w = idleWorker()
    if (target && w && !issue(g, id, { type: 'repair', ids: [w.id], target: target.id })) builders.push(w)
  }

  assignWorkers(g, p, workers)

  if (!home.queue?.length && count('worker') < plan.miners + plan.wood) queue(home, 'worker')
  let saving = false
  if (builders.length < 1) {
    let choice: Building | undefined
    if (p.cap < plan.max && p.cap - p.pop < 5) choice = 'house'
    else if (!count('barracks')) choice = 'barracks'
    else if (!count('tower') && g.tick > 250) choice = 'tower'
    else if (p.tier >= 2 && !count('spire')) choice = 'spire'
    else if (p.tier >= 2 && !count('workshop')) choice = 'workshop'
    else if (p.tier >= 2 && count('barracks') < plan.factories) choice = 'barracks'
    // Secure a second gold deposit after clearing a neutral encampment.
    let expansion: Point | undefined
    if (!choice && p.gold >= 550 && p.tier >= 2 && count('hall') < 2) {
      const mine = g.nearest(
        home,
        (e) =>
          e.kind === 'mine' &&
          visible(e) &&
          distance(home, e) > 12 &&
          !g.nearest(e, (t) => visible(t) && (t.kind === 'monster' || t.kind === 'hall'), 8),
      )
      if (mine) {
        expansion = buildPosition(g, p, mine, 'hall')
        if (expansion) choice = 'hall'
      }
    }
    const w = idleWorker()
    if (choice && w) {
      const pos = expansion ?? buildPosition(g, p, home, choice)
      if (pos && issue(g, id, { type: 'build', ids: [w.id], kind: choice, pos })) saving = true
    }
  }

  if (!home.queue?.length && !saving) {
    if (!count('hero1')) queue(home, 'hero1')
    else if (p.tier >= 2 && !count('hero2')) queue(home, 'hero2')
    else if (p.tier < 3 && g.tick > (p.tier === 1 ? 310 : 1350)) {
      if (issue(g, id, { type: 'research', id: home.id, tech: 'tier' })) saving = true
    }
  }
  if (!saving)
    for (const e of own) {
      if (e.progress !== undefined || !e.queue || e.queue.length) continue
      if (e.kind === 'barracks') {
        if (p.tier >= 2 && p.gold > 220 && !p.tech.includes('arms'))
          issue(g, id, { type: 'research', id: e.id, tech: 'arms' })
        else if (p.tier >= 2 && p.gold > 250 && !p.tech.includes('armor'))
          issue(g, id, { type: 'research', id: e.id, tech: 'armor' })
        else {
          const bias = p.faction === 'vale' ? 2 : 1
          const kind = count('ranged') < count('melee') * bias ? 'ranged' : 'melee'
          if (p.pop + spec(p.faction, kind).pop <= plan.max) queue(e, kind)
        }
      } else if (e.kind === 'spire') {
        if (!p.tech.includes('unique') && count('mage') >= 1)
          issue(g, id, { type: 'research', id: e.id, tech: 'unique' })
        else if (count('mage') < 2) queue(e, 'mage')
      } else if (e.kind === 'workshop') {
        const kind = p.tier === 3 && count('flyer') <= count('siege') ? 'flyer' : 'siege'
        if (count(kind) < 3) queue(e, kind)
      }
    }

  tactics(g, p, army)
  const hostile = (e: Entity) => e.owner >= 0 && !g.allied(id, e.owner) && visible(e)
  const threat = g.nearest(home, hostile, 11)
  const squad = army.filter((e) => e.order !== 'skill' && e.order !== 'ultimate')
  if (!squad.length) return
  const defenders = squad.filter((e) => distance(e, home) <= 22)
  if (threat && defenders.length) {
    issue(g, id, { type: 'attack', ids: defenders.map((e) => e.id), pos: threat })
    return
  }
  // Assist nearby allied bases with idle reserves rather than interrupting a siege.
  const ally = g.nearest(
    home,
    (e) => e.kind === 'hall' && e.id !== home.id && g.allied(id, e.owner) && !!g.nearest(e, hostile, 9),
  )
  const reserves = squad.filter((e) => !e.order && distance(e, home) < 12)
  if (ally && reserves.length) {
    issue(g, id, { type: 'attack', ids: reserves.map((e) => e.id), pos: ally })
    return
  }
  if (g.tick < strategy.nextWave) return
  const target = [...strategy.halls.values()].sort((a, b) => distance(a, home) - distance(b, home))[0]
  if (target) {
    issue(g, id, { type: 'attack', ids: squad.map((e) => e.id), pos: target })
    strategy.nextWave = g.tick + (p.pop >= plan.max - 3 ? Math.floor(plan.wave / 2) : plan.wave)
  } else {
    scout(g, p, squad, strategy)
    strategy.nextWave = g.tick + Math.min(290, plan.wave)
  }
}
