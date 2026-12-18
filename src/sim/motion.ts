import type { Entity, Point } from '../model'
import { distance } from './navigation'
import { airborne, at, HZ, mobile, State } from './state'

/** Advance by at most one tick's travel. Returns true once the unit has arrived
 * at a stopping radius or the closest accessible tile. Re-plan on new obstacles. */
export function walk(g: State, e: Entity, target: Point, range: number) {
  const m = g.memory.get(e.id)!
  const d = distance(e, target)
  if (d <= range) return true
  const speed = g.info(e).speed / HZ
  if (!speed) return false
  let next: Point = target
  if (!airborne(e)) {
    const old = m.path?.at(-1)
    if (
      !m.path ||
      !m.pathTo ||
      distance(m.pathTo, target) >= 1 ||
      (old && (!g.nav.open(old.x, old.y) || distance(e, old) > 2)) ||
      (m.recalculate ?? 0) <= g.tick
    ) {
      m.pathTo = at(target)
      m.recalculate = g.tick + 30
      let goal = target
      if (range < 0.75 && !g.nav.open(target.x, target.y)) goal = g.free(target) ?? target
      m.path = g.nav.route(e, goal, Math.max(range, 0.71))
    }
    while (m.path.length && distance(e, m.path.at(-1)!) < 0.09) m.path.pop()
    if (m.path.length) next = m.path.at(-1)!
    else if (distance(e, target) > range + 1.1) return true
  }
  const segment = distance(next, e)
  const step = Math.min(segment, speed, d - range + 0.01) / Math.max(0.01, segment)
  const x = e.x + (next.x - e.x) * step,
    y = e.y + (next.y - e.y) * step
  if (airborne(e) || g.nav.open(x, y)) {
    e.x = x
    e.y = y
    if (segment <= speed && m.path?.length) m.path.pop()
  } else {
    // Return to the centre of the current tile after being nudged into a corner.
    if (!m.path?.length) return true
    m.path.push({ x: Math.round(e.x), y: Math.round(e.y) })
  }
  return distance(e, target) <= range
}

/** Resolve local collisions with a one-tile spatial hash. Ground and air units
 * pass above/below each other. Never push ground units into static obstacles. */
export function separate(g: State) {
  const buckets = new Map<number, Entity[]>()
  const stride = g.board.size + 2
  function nudge(e: Entity, dx: number, dy: number) {
    const x = e.x + dx,
      y = e.y + dy
    if (
      x >= 0 &&
      y >= 0 &&
      x <= g.board.size - 1 &&
      y <= g.board.size - 1 &&
      (airborne(e) || g.nav.open(x, y))
    ) {
      e.x = x
      e.y = y
    }
  }
  for (const e of g.entities.values()) {
    if (!mobile(e) && e.kind !== 'monster') continue
    const key = Math.floor(e.x) + Math.floor(e.y) * stride
    const size = g.info(e).radius
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = buckets.get(key + dx + dy * stride)
        if (!bucket) continue
        for (const other of bucket) {
          if (airborne(e) !== airborne(other)) continue
          const radius = size + g.info(other).radius
          const d = distance(e, other)
          if (d >= radius) continue
          const overlap = (radius - d) * 0.5
          const x = d ? ((e.x - other.x) * overlap) / d : overlap
          const y = d ? ((e.y - other.y) * overlap) / d : 0
          nudge(e, x, y)
          nudge(other, -x, -y)
        }
      }
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key)!.push(e)
  }
}
