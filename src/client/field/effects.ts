import { COLORS } from '../../catalog'
import type { Effect, Point } from '../../model'
import { type Brush, bloom, clamp, line, oval, ring, tau, toWorld } from './draw'

export interface Flash extends Effect {
  born: number
}
export interface Mark extends Point {
  born: number
  hostile: boolean
}

export function mark(c: Brush, m: Mark, time: number) {
  const p = (time - m.born) / 650
  if (p < 0 || p >= 1) return
  const color = m.hostile ? '#ff8060' : '#c6ff7c'
  const { x, y } = toWorld(m)
  c.globalAlpha = 1 - p
  ring(c, color, 2, x, y, 12 + 30 * p, 6 + 15 * p)
  for (const s of [-1, 1]) {
    const d = s * (40 - 32 * p)
    line(c, color, 3, x + d, y - 8, x + d * 0.7, y, x + d, y + 8)
  }
  c.globalAlpha = 1
}

const spans = { hit: 290, shot: 375, spell: 850, heal: 700, death: 790, build: 900, level: 1350, siege: 630 }
export function effect(c: Brush, e: Flash, time: number) {
  const p = clamp((time - e.born) / spans[e.type], 0, 1)
  if (p === 1) return false
  const { x, y } = toWorld(e)
  const color = COLORS[e.owner] ?? '#ffae61'
  const siege = e.type === 'siege'
  const beam = e.type === 'shot' || e.type === 'spell' || e.type === 'heal' || siege
  const heal = e.type === 'heal'
  const magic = e.type === 'spell' || heal
  const gold = e.type === 'level' || e.type === 'build'
  const lift = e.type === 'level' ? 118 : 66
  const tone = heal
    ? '#7ff7c0'
    : magic
      ? '#ca97ff'
      : gold
        ? '#ffe379'
        : siege
          ? '#ff7d3a'
          : e.type === 'death'
            ? '#ff7257'
            : '#fff1a2'
  if (e.from && beam) {
    const arc = siege ? 95 : magic ? 45 : 16
    const from = toWorld(e.from)
    const flight = magic ? 0.27 : 0.6
    const f = clamp(p / flight, 0, 1)
    const u = from.x + (x - from.x) * f,
      v = from.y + (y - from.y) * f - Math.sin(f * Math.PI) * arc - 26
    if (f < 1) {
      const g = Math.max(0, f - 0.16)
      const a = from.x + (x - from.x) * g,
        b = from.y + (y - from.y) * g - Math.sin(g * Math.PI) * arc - 26
      line(c, tone, magic ? 3 : 2, a, b, u, v)
      bloom(c, u, v, siege ? 21 : 16, magic ? tone : color)
      oval(c, '#fff3c2', u, v, siege ? 6 : 3, siege ? 6 : 3)
      return true
    }
  }
  c.save()
  c.globalAlpha = Math.min(1, 1.3 - p * 1.3)
  if (magic || gold || siege) {
    const r = (magic && e.from ? 145 : gold ? 67 : 48) * Math.sqrt(p)
    ring(c, tone, 2.4, x, y, r, r * 0.5)
    bloom(c, x, y - 18, r * 0.83 + 16, tone + '66')
    if (heal) {
      const v = y - 20 - 60 * p
      line(c, tone, 4, x - 7, v, x + 7, v)
      line(c, tone, 4, x, v - 7, x, v + 7)
    }
  }
  if (e.type === 'hit') {
    const d = Math.sin(p * Math.PI) * 22
    line(c, '#fff8db', 3, x - d, y + d - 20, x + d, y - d - 20)
  }
  const n = magic || gold || siege ? 16 : 7
  for (let i = 0; i < n; i++) {
    const angle = i * 2.4 + e.x
    const r = ((i % 3) + 1) * (magic || gold ? 17 : 11) * p
    const u = x + Math.cos(angle) * r
    const v = y - 18 + Math.sin(angle) * r * 0.57 - (gold || magic ? p * lift : Math.sin(p * Math.PI) * 21)
    const d = (1 - p) * 4
    oval(c, tone, u, v, d * 0.55, d, (angle + time * 0.02) % tau)
    if (magic || gold) bloom(c, u, v, 5, tone + '99')
  }
  c.restore()
  return true
}
