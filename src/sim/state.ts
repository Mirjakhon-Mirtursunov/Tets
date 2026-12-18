import type { Board, Effect, Entity, Hero, Kind, MatchConfig, Player, Point, Unit, View } from '../model'
import { isBuilding, isHero, spec } from '../catalog'
import { makeMap } from './maps'
import { distance, Navigation } from './navigation'

export const HZ = 10
export const at = (p: Point): Point => ({ x: p.x, y: p.y })
export const resource = (e: Entity) => e.kind === 'mine' || e.kind === 'tree'
export const mobile = (e: Entity) => e.owner >= 0 && !isBuilding(e.kind)
export const airborne = (e: Entity) => e.kind === 'flyer'

/** Internal state never included in snapshots. Orders may be interrupted by
 * auto-acquired combat without losing a unit's destination or patrol route. */
export interface Memory {
  cooldown: number
  home: Point
  path?: Point[]
  pathTo?: Point
  recalculate?: number
  enemy?: number
  work: number
  source?: number
  harvest?: 'gold' | 'timber'
  cargo?: { type: 'gold' | 'timber'; amount: number }
  resume?: number
  lastHit?: number
  shots?: number
}

export class State {
  readonly board: Board
  readonly players: Player[]
  readonly entities = new Map<number, Entity>()
  readonly memory = new Map<number, Memory>()
  readonly saved = new Map<string, Hero>()
  readonly seats = new Map<number, Player>()
  readonly fog = new Map<number, number[]>()
  readonly nav: Navigation
  readonly effects: Effect[] = []
  tick = 0
  finished = false
  winner?: number
  private serial = 0
  private readonly terrain: Uint8Array
  private readonly footprints = new Map<number, number[]>()

  constructor(config: MatchConfig) {
    this.board = makeMap(config)
    this.nav = new Navigation(this.board.size)
    this.terrain = Uint8Array.from(this.board.tiles, (t) => Number(t === 'rock' || t === 'water'))
    this.nav.blocked.set(this.terrain)
    this.players = config.players.map((p) => ({
      ...p,
      gold: 420,
      timber: 240,
      pop: 0,
      cap: 0,
      tier: 1,
      tech: [],
      defeated: false,
      fallen: [],
      stats: { gold: 0, timber: 0, kills: 0, losses: 0, trained: 0, razed: 0 },
    }))
    for (const p of this.players) {
      this.seats.set(p.id, p)
      if (!this.fog.has(p.team)) this.fog.set(p.team, Array(this.terrain.length).fill(0))
    }
  }

  info(e: Entity) {
    return spec(this.seats.get(e.owner)?.faction ?? 'vale', e.kind)
  }

  allied(a: number, b: number) {
    return a === b || (a >= 0 && b >= 0 && this.seats.get(a)?.team === this.seats.get(b)?.team)
  }

  valid(pt?: Point): pt is Point {
    return (
      !!pt &&
      Number.isFinite(pt.x) &&
      Number.isFinite(pt.y) &&
      pt.x >= 0 &&
      pt.x <= this.board.size - 1 &&
      pt.y >= 0 &&
      pt.y <= this.board.size - 1
    )
  }

  /** Footprints are discrete so a gap on the board always matches a pathfinding gap. */
  cells(point: Point, radius: number) {
    const cells: number[] = []
    const r = Math.floor(radius)
    const { size } = this.board
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        if (i * i + j * j > radius * radius) continue
        const x = Math.round(point.x) + i,
          y = Math.round(point.y) + j
        cells.push(x < 0 || y < 0 || x >= size || y >= size ? -1 : y * size + x)
      }
    return cells
  }

  nearest(point: Point, test: (e: Entity) => boolean, range = Infinity) {
    let best: Entity | undefined
    let bestDistance = range * range
    for (const other of this.entities.values()) {
      const d = (point.x - other.x) ** 2 + (point.y - other.y) ** 2
      if (d <= bestDistance && test(other)) {
        best = other
        bestDistance = d
      }
    }
    return best
  }

  /** Search outward for a free spawn point, keeping blocked recruitment queued. */
  free(point: Point, radius = 5) {
    for (let r = 0; r <= radius; r++) {
      for (let i = -r; i <= r; i++)
        for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue
          const pos = { x: Math.round(point.x) + i, y: Math.round(point.y) + j }
          if (this.nav.open(pos.x, pos.y) && !this.nearest(pos, () => true, 0.74)) return pos
        }
    }
  }

  spawn(owner: number, kind: Kind, point: Point): Entity {
    const p = this.seats.get(owner)
    const s = spec(p?.faction ?? 'vale', kind)
    const e: Entity = { id: ++this.serial, owner, kind, ...at(point), hp: s.hp, maxHp: s.hp }
    if (isBuilding(kind)) e.queue = []
    if (kind === 'mine') e.amount = 16000
    if (kind === 'tree') e.amount = 420
    if (isHero(kind) && p) {
      const key = owner + ':' + kind
      e.hero = this.saved.get(key) ?? {
        level: 1,
        xp: 0,
        next: 100,
        mana: 120,
        maxMana: 120,
        skillCD: 0,
        ultCD: 0,
        items: [],
      }
      this.saved.delete(key)
      p.fallen = p.fallen.filter((k) => k !== kind)
      e.hp = e.maxHp = s.hp + (e.hero.level - 1) * 70
      e.hero.mana = e.hero.maxMana
    }
    if (isBuilding(kind) || resource(e) || kind === 'merchant') {
      const cells = this.cells(point, s.radius)
      for (const i of cells) this.nav.blocked[i] = 1
      this.footprints.set(e.id, cells)
    }
    this.entities.set(e.id, e)
    this.memory.set(e.id, { home: at(e), cooldown: 0, work: 0 })
    return e
  }

  remove(e: Entity) {
    this.entities.delete(e.id)
    this.memory.delete(e.id)
    for (const i of this.footprints.get(e.id) ?? []) this.nav.blocked[i] = this.terrain[i]
    this.footprints.delete(e.id)
  }

  effect(type: Effect['type'], to: Point, owner: number, from?: Point) {
    this.effects.push({ type, owner, ...at(to), from: from && at(from) })
  }

  order(e: Entity, order?: string, target?: number, destination?: Point) {
    const m = this.memory.get(e.id)!
    m.path = m.pathTo = m.enemy = m.resume = undefined
    m.work = 0
    e.order = order
    e.target = target
    e.destination = destination && at(destination)
    if (order === 'gather') {
      m.source = target
      m.harvest = this.entities.get(target!)?.kind === 'mine' ? 'gold' : 'timber'
    }
    if (e.kind !== 'monster') m.home = at(e)
  }

  population(p: Player) {
    let pop = 0,
      cap = 0
    for (const e of this.entities.values()) {
      if (e.owner !== p.id) continue
      const s = this.info(e)
      pop += s.pop
      if (e.progress === undefined) cap += s.cap
      for (const t of e.queue ?? [])
        if (t.kind !== 'arms' && t.kind !== 'armor' && t.kind !== 'tier' && t.kind !== 'unique')
          pop += spec(p.faction, t.kind).pop
    }
    p.pop = pop
    p.cap = Math.min(100, cap)
  }

  reveal() {
    const { size } = this.board
    for (const fog of this.fog.values()) for (let i = 0; i < fog.length; i++) if (fog[i] === 2) fog[i] = 1
    for (const e of this.entities.values()) {
      if (e.owner < 0) continue
      const owner = this.seats.get(e.owner)!
      const fog = this.fog.get(owner.team)!
      const keenSight = e.kind === 'tower' && owner.faction === 'vale' ? 4 : 0
      const r = e.progress !== undefined ? 2 : this.info(e).sight + keenSight
      const x = Math.round(e.x),
        y = Math.round(e.y)
      for (let j = Math.max(0, y - Math.floor(r)); j <= Math.min(size - 1, y + r); j++) {
        const span = Math.floor(Math.sqrt(r * r - (j - y) ** 2))
        fog.fill(2, j * size + Math.max(0, x - span), j * size + Math.min(size, x + span + 1))
      }
    }
  }

  vision(p: Player, point: Point) {
    return this.fog.get(p.team)![Math.round(point.x) + Math.round(point.y) * this.board.size]
  }

  view(id: number): View {
    const p = this.seats.get(id)!
    const full = this.finished
    const fog = this.fog.get(p.team)!
    const entities: Entity[] = []
    for (const e of this.entities.values()) {
      const visible = this.vision(p, e)
      if (full || this.allied(id, e.owner)) entities.push(e)
      else if (visible === 2 || (visible && (resource(e) || e.kind === 'merchant'))) {
        // The renderer uses visible activities for work animations. Keep
        // production plans, hidden targets and destinations private.
        const { queue, target, destination, ...publicInfo } = e
        entities.push(publicInfo)
      }
    }
    return {
      board: this.board,
      tick: this.tick,
      me: id,
      finished: this.finished,
      winner: this.winner,
      fog: full ? fog.map(() => 2) : fog.slice(),
      entities,
      effects: this.effects.filter(
        (e) => full || (this.vision(p, e) === 2 && (!e.from || this.vision(p, e.from) === 2)),
      ),
      players: this.players.map((q) =>
        full || this.allied(id, q.id)
          ? q
          : {
              ...q,
              gold: 0,
              timber: 0,
              tech: [],
              tier: 0,
              pop: 0,
              cap: 0,
              fallen: [],
              stats: { kills: 0, losses: 0, trained: 0, razed: 0, gold: 0, timber: 0 },
            },
      ),
    }
  }

  defeat(p: Player) {
    p.defeated = true
    for (const e of this.entities.values()) if (e.owner === p.id) this.remove(e)
    this.population(p)
    const teams = new Set(this.players.filter((q) => !q.defeated).map((q) => q.team))
    if (teams.size <= 1) {
      this.finished = true
      this.winner = [...teams][0]
    }
  }

  /** Lethal damage resolves once. Nearby heroes share credit, even when
   * the last hit came from another allied squad. */
  kill(victim: Entity, attacker: Entity) {
    if (!this.entities.has(victim.id)) return
    const owner = this.seats.get(victim.owner)
    const killer = this.seats.get(attacker.owner)
    if (owner) {
      owner.stats.losses++
      if (victim.hero) {
        owner.fallen.push(victim.kind as Unit)
        this.saved.set(owner.id + ':' + victim.kind, victim.hero)
      }
    }
    this.effect('death', victim, victim.owner)
    this.remove(victim)
    if (killer) {
      if (isBuilding(victim.kind)) killer.stats.razed++
      else killer.stats.kills++
      if (victim.kind === 'monster') {
        killer.gold += 110
        killer.stats.gold += 110
      }
      const xp = victim.hero ? 120 : victim.kind === 'monster' ? 75 : isBuilding(victim.kind) ? 55 : 35
      for (const e of this.entities.values()) {
        const h = e.hero
        if (!h || !this.allied(killer.id, e.owner) || distance(e, victim) > 10 || h.level >= 10) continue
        h.xp += xp
        if (h.xp >= h.next) {
          h.xp -= h.next
          h.next += 45
          h.level++
          h.maxMana += 20
          h.mana = Math.min(h.maxMana, h.mana + 50)
          e.maxHp += 70
          e.hp = Math.min(e.maxHp, e.hp + 170)
          this.effect('level', e, e.owner)
        }
      }
    }
    if (owner) {
      this.population(owner)
      if (
        victim.kind === 'hall' &&
        !this.nearest(victim, (e) => e.owner === owner.id && e.kind === 'hall' && e.progress === undefined)
      )
        this.defeat(owner)
    }
  }
}
