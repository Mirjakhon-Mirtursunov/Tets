import { ability, isBuilding } from '../catalog'
import type { Entity, Player } from '../model'
import { walk } from './motion'
import { distance } from './navigation'
import { airborne, at, HZ, mobile, State } from './state'

const itemCount = (e: Entity, kind: string) => e.hero?.items.filter((k) => k === kind).length ?? 0
const upgraded = (p?: Player) => p?.tech.includes('unique')
const restore = (e: Entity, n: number) => {
  e.hp = Math.min(e.maxHp, e.hp + n)
}

export function timers(g: State, e: Entity) {
  const m = g.memory.get(e.id)!
  if (m.cooldown) m.cooldown--
  if (e.buff) e.buff--
  if (e.debuff) e.debuff--
  if (
    e.kind === 'hall' &&
    e.progress === undefined &&
    e.hp < e.maxHp &&
    g.tick % HZ === 0 &&
    g.tick - (m.lastHit ?? 0) >= 8 * HZ &&
    g.seats.get(e.owner)?.faction === 'forge'
  )
    restore(e, 4)
  const h = e.hero
  if (!h) return
  if (h.skillCD) h.skillCD--
  if (h.ultCD) h.ultCD--
  if (g.tick % HZ === 0) {
    const tide = g.seats.get(e.owner)?.faction === 'tide'
    // Check for one qualifying Tide Shrine, including those built by allies.
    const shrine =
      h.mana < h.maxMana &&
      g.nearest(
        e,
        (t) =>
          t.kind === 'spire' &&
          t.progress === undefined &&
          g.allied(e.owner, t.owner) &&
          g.seats.get(t.owner)?.faction === 'tide',
        6,
      )
    const gain =
      1 + (tide ? 3 : 0) + (shrine ? 4 : 0) + (e.kind === 'hero2' ? 2 : 0) + itemCount(e, 'orb') * 2
    h.mana = Math.min(h.maxMana, h.mana + gain)
    restore(e, 1 + itemCount(e, 'heart') * 3)
  }
}

function hurt(g: State, a: Entity, t: Entity, n: number) {
  if (t.kind === 'hall') g.memory.get(t.id)!.lastHit = g.tick
  t.hp -= n
  if (t.hp <= 0) g.kill(t, a)
}

function cast(g: State, e: Entity, p: Player) {
  const h = e.hero!,
    ult = e.order === 'ultimate',
    pos = e.destination!
  const spell = ability(p.faction, e.kind, ult)
  if (!walk(g, e, pos, spell.range)) return
  g.order(e)
  if (distance(e, pos) > spell.range + 0.05 || h.mana < spell.mana) return
  h.mana -= spell.mana
  if (ult) h.ultCD = spell.cd
  else h.skillCD = spell.cd
  const aid = spell.effect === 'heal' || spell.effect === 'buff'
  g.effect(aid ? 'heal' : 'spell', pos, e.owner, e)
  for (const t of g.entities.values()) {
    if (
      (!mobile(t) && t.kind !== 'monster') ||
      g.allied(e.owner, t.owner) !== aid ||
      distance(t, pos) > spell.radius
    )
      continue
    if (spell.effect === 'heal') restore(t, spell.power)
    else if (spell.effect === 'damage') hurt(g, e, t, spell.power)
    else if (spell.effect === 'buff') t.buff = HZ * 10
    else t.debuff = HZ * 10
    g.effect(aid ? 'heal' : 'spell', t, e.owner)
  }
}

export function reach(g: State, e: Entity, p?: Player) {
  const bonus = p?.faction === 'vale' && upgraded(p) && e.kind === 'ranged'
  return g.info(e).range + (bonus ? 2 : 0)
}

function physicalDamage(g: State, a: Entity, t: Entity, power: number) {
  const victim = g.seats.get(t.owner)
  let armor = g.info(t).armor
  if (t.kind === 'hero1') armor += 4
  if (victim?.tech.includes('armor') && !isBuilding(t.kind)) armor += 3
  hurt(g, a, t, Math.max(1, Math.round(power) - armor))
}

/** Split arrows and blast fragments apply their own armor check. Neither is
 * another attack, so they cannot trigger extra projectiles or drain effects. */
function secondaryHits(g: State, a: Entity, t: Entity, p: Player, power: number) {
  const valid = (e: Entity) =>
    e.id !== t.id && !g.allied(a.owner, e.owner) && (e.owner >= 0 || e.kind === 'monster')
  if (p.faction === 'vale' && a.kind === 'ranged') {
    const m = g.memory.get(a.id)!
    m.shots = ((m.shots ?? 0) + 1) % 3
    if (m.shots !== 0) return
    const range = reach(g, a, p)
    const other = g.nearest(
      t,
      (e) => valid(e) && g.vision(p, e) === 2 && distance(a, e) <= range + g.info(e).radius,
      2.5,
    )
    if (!other) return
    g.effect('shot', other, a.owner, a)
    physicalDamage(g, a, other, power * 0.5)
  } else if (p.faction === 'forge' && a.kind === 'siege') {
    for (const other of g.entities.values()) {
      if (!valid(other) || isBuilding(other.kind) || airborne(other) || distance(t, other) > 2) continue
      g.effect('hit', other, a.owner, t)
      physicalDamage(g, a, other, power * 0.35)
    }
  }
}

function strike(g: State, a: Entity, t: Entity, p?: Player) {
  const s = g.info(a)
  const m = g.memory.get(a.id)!
  if (m.cooldown) return
  m.cooldown = s.interval
  let power = s.damage + (a.hero ? (a.hero.level - 1) * 5 + itemCount(a, 'blade') * 12 : 0)
  if (a.buff) power *= 1.5
  if (a.debuff) power *= 0.5
  if (p?.tech.includes('arms') && !isBuilding(a.kind)) power *= 1.25
  if (a.kind === 'siege' && p?.faction === 'forge' && upgraded(p)) power *= 2
  if (p?.faction === 'veil') {
    if (upgraded(p) && mobile(a)) restore(a, 15)
    if (a.kind === 'tower' && !isBuilding(t.kind)) t.debuff = Math.max(t.debuff ?? 0, 3 * HZ)
    if (a.kind === 'flyer' && t.hero) t.hero.mana = Math.max(0, t.hero.mana - 8)
  }
  g.effect(a.kind === 'siege' ? 'siege' : s.range >= 2 ? 'shot' : 'hit', t, a.owner, a)
  physicalDamage(g, a, t, a.kind === 'siege' && isBuilding(t.kind) ? power * 2 : power)
  if (p && !g.finished && (a.kind === 'siege' || a.kind === 'ranged')) secondaryHits(g, a, t, p, power)
}

function heal(g: State, e: Entity, p: Player) {
  const m = g.memory.get(e.id)!
  if (m.cooldown) return
  // Prefer the most injured nearby ally. Healing and attacking share a cooldown.
  let target: Entity | undefined,
    missing = 0
  for (const t of g.entities.values()) {
    if (
      t.id !== e.id &&
      g.allied(t.owner, e.owner) &&
      mobile(t) &&
      t.maxHp - t.hp > missing &&
      distance(e, t) <= 5
    ) {
      target = t
      missing = t.maxHp - t.hp
    }
  }
  if (target) {
    const amount = p.faction === 'tide' && upgraded(p) ? 60 : 30
    restore(target, amount)
    m.cooldown = 14
    g.effect('heal', target, e.owner, e)
    if (p.faction === 'tide') {
      const adjacent: Entity[] = []
      for (const t of g.entities.values()) {
        if (t === e || t === target || t.hp >= t.maxHp || !mobile(t) || !g.allied(t.owner, e.owner)) continue
        if (distance(target, t) <= 3) adjacent.push(t)
      }
      adjacent.sort((a, b) => b.maxHp - b.hp - (a.maxHp - a.hp))
      for (const ally of adjacent.slice(0, 2)) {
        restore(ally, amount / 2)
        g.effect('heal', ally, e.owner, target)
      }
    }
  }
}

export function combat(g: State, e: Entity, p?: Player) {
  const m = g.memory.get(e.id)!
  if (e.order === 'skill' || e.order === 'ultimate') return cast(g, e, p!)
  const moving = e.order === 'move'
  const fixed = e.order === 'hold' || isBuilding(e.kind)
  const wild = e.kind === 'monster'
  if (!moving && e.kind === 'mage' && !e.target) heal(g, e, p!)
  const range = reach(g, e, p)
  const sight = g.info(e).sight
  const canHit = (t: Entity) =>
    !g.allied(e.owner, t.owner) &&
    (t.owner >= 0 || t.kind === 'monster') &&
    (!airborne(t) || range >= 2) &&
    (!p || g.vision(p, t) === 2) &&
    (!fixed || distance(e, t) <= range + g.info(t).radius) &&
    (!wild || distance(m.home, t) <= 7)
  let enemy: Entity | undefined
  if (e.target) {
    enemy = g.entities.get(e.target)
    if (!enemy || !canHit(enemy)) {
      // Lost line of sight. Pursue the last observed location only.
      e.target = undefined
      enemy = undefined
    } else e.destination = at(enemy)
  } else if (!moving && (e.kind !== 'worker' || e.order)) {
    enemy = g.entities.get(m.enemy!)
    if (
      !enemy ||
      !canHit(enemy) ||
      distance(e, enemy) > sight + 1 ||
      (!e.order && distance(m.home, enemy) > sight + 3)
    ) {
      const within = fixed ? range + 1.5 : Math.min(sight, wild ? 4.5 : 6.5)
      enemy = g.nearest(e, (t) => canHit(t) && (!!e.order || distance(m.home, t) <= sight + 3), within)
      m.enemy = enemy?.id
    }
  }
  if (enemy) {
    const radius = range + g.info(enemy).radius
    if (distance(e, enemy) <= radius) strike(g, e, enemy, p)
    else if (!fixed) walk(g, e, enemy, radius)
    return
  }
  if (fixed) return
  if (!e.destination) {
    if (wild && distance(m.home, e) > 1) walk(g, e, m.home, 0.45)
    return
  }
  if (walk(g, e, e.destination, 0.32)) {
    if (e.order === 'patrol') {
      const start = m.home
      m.home = e.destination
      e.destination = start
      m.path = undefined
    } else g.order(e)
  }
}
