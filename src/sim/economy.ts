import { isBuilding, spec, TECHS } from '../catalog'
import type { Entity, Player, Tech, Unit } from '../model'
import { walk } from './motion'
import { distance } from './navigation'
import { HZ, State } from './state'

/** Cost and supply were reserved by issue(). Units wait inside their building
 * if surrounded. This never discards a paid task or produces duplicate units. */
export function produce(g: State, e: Entity, p: Player) {
  const task = e.queue?.[0]
  if (!task || e.progress !== undefined) return
  task.remaining = Math.max(0, task.remaining - 1)
  if (task.remaining > 0) return
  if (task.kind === 'tier') p.tier++
  else if (TECHS.includes(task.kind as Tech)) p.tech.push(task.kind as Tech)
  else {
    const pos = g.free(e)
    if (!pos) return
    g.spawn(p.id, task.kind as Unit, pos)
    p.stats.trained++
  }
  e.queue!.shift()
  g.population(p)
  g.effect('build', e, e.owner)
}

function resume(g: State, w: Entity, target?: number) {
  if (target && g.entities.has(target)) g.order(w, 'gather', target)
  else g.order(w)
}

function nextSource(g: State, w: Entity, p: Player, type: 'gold' | 'timber') {
  const k = type === 'gold' ? 'mine' : 'tree'
  const other = g.nearest(w, (e) => e.kind === k && g.vision(p, e) > 0)
  resume(g, w, other?.id)
}

/** Workers physically return their loads. Gathering bonuses apply only when
 * a new load is harvested, not when a worker is retasked or changes halls. */
export function labor(g: State, w: Entity, p: Player) {
  const m = g.memory.get(w.id)!
  let t = g.entities.get(w.target!)
  if (w.order === 'return' || (w.order === 'gather' && m.cargo)) {
    if (w.order !== 'return' || !t) {
      t = g.nearest(w, (e) => e.owner === p.id && e.kind === 'hall' && e.progress === undefined)
      if (!t) {
        g.order(w)
        return
      }
      g.order(w, 'return', t.id)
    }
    if (!m.cargo) {
      g.order(w)
      return
    }
    if (!walk(g, w, t, g.info(t).radius + 1)) return
    if (distance(w, t) > g.info(t).radius + 1.1) {
      g.order(w)
      return
    }
    const { amount, type } = m.cargo
    m.cargo = undefined
    p[type] += amount
    p.stats[type] += amount
    if (m.source && g.entities.has(m.source)) resume(g, w, m.source)
    else nextSource(g, w, p, type)
    return
  }
  if (!t) {
    if (w.order === 'gather') nextSource(g, w, p, m.harvest ?? 'timber')
    else resume(g, w, m.resume)
    return
  }
  const reach = g.info(t).radius + 1
  if (!walk(g, w, t, reach)) return
  if (distance(w, t) > reach + 0.1) {
    g.order(w)
    return
  }
  if (w.order === 'gather') {
    if (++m.work < HZ * 2) return
    const gold = t.kind === 'mine'
    const bonus = gold ? (p.faction === 'forge' ? 1.3 : 1) : p.faction === 'vale' ? 1.5 : 1
    const amount = Math.min(t.amount!, gold ? 15 : 12)
    t.amount! -= amount
    m.cargo = { type: gold ? 'gold' : 'timber', amount: Math.floor(amount * bonus) }
    if (!t.amount) g.remove(t)
    return
  }
  if (!isBuilding(t.kind)) {
    g.order(w)
    return
  }
  if (t.progress !== undefined) {
    // More builders speed construction. Damage taken during work is preserved.
    const time = spec(g.seats.get(t.owner)!.faction, t.kind).time
    const before = Math.round(t.progress * time)
    t.progress = (before + 1) / time
    const lifeAt = (n: number) => Math.ceil(t!.maxHp * (0.1 + (0.9 * n) / time))
    t.hp = Math.min(t.maxHp, t.hp + lifeAt(before + 1) - lifeAt(before))
    if (t.progress >= 1) {
      t.progress = undefined
      g.population(g.seats.get(t.owner)!)
      g.effect('build', t, t.owner)
      resume(g, w, m.resume)
    }
  } else if (t.hp >= t.maxHp || w.order === 'build') resume(g, w, m.resume)
  else if (++m.work >= HZ / 2) {
    if (p.timber < 1) {
      g.order(w)
      return
    }
    p.timber--
    t.hp = Math.min(t.maxHp, t.hp + 24)
    m.work = 0
    g.effect('build', t, t.owner)
  }
}
