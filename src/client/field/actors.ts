import type { Building, Entity, Faction, Kind, Point, View } from '../../model'
import { BUILDINGS, COLORS, UNITS, ability, houses, isBuilding, spec } from '../../catalog'
import { type Brush, bloom, canvas, clamp, line, oval, poly, ring, rng, shade, toWorld } from './draw'
import { Scenery } from './scenery'

const sizes: Record<Kind, number> = {
  hall: 202,
  house: 98,
  tower: 124,
  barracks: 178,
  workshop: 171,
  spire: 128,
  hero1: 77,
  hero2: 74,
  melee: 57,
  ranged: 54,
  siege: 81,
  worker: 47,
  mage: 59,
  flyer: 83,
  merchant: 116,
  tree: 117,
  mine: 162,
  monster: 89,
}
const order: Kind[] = [...BUILDINGS, ...UNITS, 'monster', 'merchant', 'mine', 'tree']
type Sprite = { img: HTMLCanvasElement; w: number; h: number }
export interface Actor extends Point {
  e: Entity
  f: Faction
  art: Sprite
  flip: boolean
  from: Point
  to: Point
  moving: boolean
  lift: number
  strike?: { time: number; direction: number }
}

// The faction sheets reserve saturated royal blue for cloth, shields and
// roof tiles. Keep their painted shadows and highlights when swapping the
// accent at runtime. This works for duplicate factions on opposing teams.
function livery(p: Uint8ClampedArray, owner: number) {
  if (owner <= 0) return
  const ink = COLORS[owner]
  const channels = [1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16))
  const low = Math.min(...channels),
    span = Math.max(...channels) - low
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i],
      g = p[i + 1],
      b = p[i + 2]
    if (!p[i + 3] || b < g + 14 || b < r + 22 || g < r - 9) continue
    const mix = clamp((b - r - 20) / 49, 0, 1) * clamp((b - g - 12) / 37, 0, 1)
    const bright = (r + b) * 0.5
    for (let j = 0; j < 3; j++) {
      const tint = bright + ((channels[j] - low) / span - 0.5) * (b - r)
      p[i + j] += mix * (tint - p[i + j])
    }
  }
}

/** Trim the transparent margins once per sheet, using the same source
 * cells as the portrait UI. Cache the result across frames. */
export class Atlas {
  private sprites = new Map<string, Sprite>()
  constructor(
    private images: Map<Faction, HTMLImageElement>,
    private scenery: Scenery,
  ) {}
  get(f: Faction, k: Kind, owner: number) {
    const key = f + k + owner
    const prev = this.sprites.get(key)
    if (prev) return prev
    const sheet = this.images.get(f)
    const img = canvas(256, 256)
    const c = img.getContext('2d', { willReadFrequently: true })!
    const idx = order.indexOf(k)
    if (sheet) {
      const cw = sheet.width / 6,
        ch = sheet.height / 3
      c.drawImage(sheet, (idx % 6) * cw, Math.floor(idx / 6) * ch, cw, ch, 0, 0, 256, 256)
    } else if (k === 'merchant' || k === 'mine' || k === 'tree' || k === 'monster') {
      c.drawImage(this.scenery.sprite(k, 0), 48, 48)
    } else {
      // Includes an identifiable fallback in case a client loses an asset.
      poly(c, houses[f].color, 128, 22, 217, 92, 186, 209, 128, 245, 70, 209, 39, 92)
      c.font = 'bold 72px Georgia'
      c.textAlign = 'center'
      c.fillStyle = '#182033'
      c.fillText(spec(f, k).name.slice(0, 2), 128, 155)
    }
    const frame = c.getImageData(0, 0, 256, 256),
      pixels = frame.data
    if (owner > 0) {
      livery(pixels, owner)
      c.putImageData(frame, 0, 0)
    }
    let left = 255,
      right = 0,
      top = 255,
      bottom = 0
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        if (pixels[(y * 256 + x) * 4 + 3] < 38) continue
        if (x < left) left = x
        if (y < top) top = y
        if (y > bottom) bottom = y
        if (x > right) right = x
      }
    if (right < left || bottom < top) {
      left = top = 0
      right = bottom = 255
    }
    const width = right - left + 1,
      height = bottom - top + 1
    const ratio = sizes[k] / Math.max(width, height)
    const scale = Math.min(1, ratio * 1.9)
    const out = canvas(Math.ceil(width * scale), Math.ceil(height * scale))
    const d = out.getContext('2d')!
    d.imageSmoothingQuality = 'high'
    d.drawImage(img, left, top, width, height, 0, 0, out.width, out.height)
    const sprite = { img: out, w: width * ratio, h: height * ratio }
    this.sprites.set(key, sprite)
    return sprite
  }
}

// A rock and gravel plinth integrates upright architecture with the terrain.
export function foundation() {
  const img = canvas(224, 124),
    c = img.getContext('2d')!,
    rand = rng(13907)
  shade(c, 112, 65, 112, 57)
  c.translate(112, 62)
  oval(c, '#5b5342', 0, 0, 87, 42)
  for (let i = 0; i < 150; i++) {
    const x = rand() * 162 - 81,
      y = rand() * 74 - 37
    if ((x * x) / 6561 + (y * y) / 1369 > 1) continue
    oval(c, i % 2 ? '#a48960' : '#847456', x, y, 6, 3)
  }
  for (let i = 0; i < 36; i++) {
    const t = (i * Math.PI) / 18
    const x = Math.cos(t) * 85,
      y = Math.sin(t) * 42
    const a = Math.atan2(Math.cos(t) * 0.5, -Math.sin(t))
    oval(c, '#413840', x, y + 1, 8, 5, a)
    oval(c, '#928f7a', x, y - 1, 7, 4, a)
    oval(c, '#bfb59b', x - 1, y - 3, 6, 2, a)
  }
  return img
}

export function actor(e: Entity, f: Faction, atlas: Atlas, prev?: Actor): Actor {
  const to = toWorld(e)
  const from = prev ? { x: prev.x, y: prev.y } : to
  const moving = Math.hypot(to.x - from.x, to.y - from.y) > 0.8
  const flip = Math.abs(to.x - from.x) > 0.6 ? to.x < from.x : (prev?.flip ?? false)
  let art = atlas.get(f, e.kind, e.owner)
  if (e.kind === 'tree') {
    const scale = 0.68 + ((e.id * 43) % 37) / 100
    art = { img: art.img, w: art.w * scale, h: art.h * scale }
  }
  return { e, f, art, flip, moving, from, to, x: from.x, y: from.y, lift: 0, strike: prev?.strike }
}

export function advance(a: Actor, t: number, time: number) {
  a.x = a.from.x + (a.to.x - a.from.x) * t
  a.y = a.from.y + (a.to.y - a.from.y) * t
  const phase = time * 0.004 + a.e.id
  a.lift =
    a.e.kind === 'flyer' ? 32 + Math.sin(phase * 1.3) * 5 : a.moving ? Math.abs(Math.sin(phase * 3.6)) * 4 : 0
}

export function radius(a: Actor) {
  if (a.e.kind === 'mine') return 77
  if (isBuilding(a.e.kind)) return spec(a.f, a.e.kind).radius > 1 ? 91 : 44
  return a.e.hero ? 27 : a.e.kind === 'siege' || a.e.owner === -1 ? 29 : 18
}
function flag(c: Brush, x: number, y: number, color: string, t: number) {
  const wave = Math.sin(t * 0.005) * 2
  line(c, '#1c1d22', 3, x, y, x, y + 45)
  line(c, '#dfb468', 1.4, x - 1, y, x - 1, y + 45)
  poly(c, '#332e32', x, y - 1, x + 25, y + wave + 5, x + 20, y + 10, x + 25, y + wave + 18, x, y + 15)
  poly(c, color, x, y, x + 23, y + wave + 5, x + 17, y + 10, x + 23, y + wave + 17, x, y + 14)
  line(c, '#fff9df9c', 1, x, y + 1, x + 22, y + wave + 5)
  oval(c, '#ffdf90', x, y - 1, 2.5, 2.5)
}

export function under(
  c: Brush,
  a: Actor,
  bed: HTMLCanvasElement,
  time: number,
  sel: boolean,
  hover: boolean,
) {
  const { x, y, e } = a
  const r = radius(a)
  const color = COLORS[e.owner] ?? '#ffe084'
  if (isBuilding(e.kind)) {
    c.drawImage(bed, x - r * 1.24, y - r * 0.69, r * 2.48, r * 1.38)
  } else if (e.kind === 'tree') {
    shade(c, x + 3, y - 4, a.art.w * 0.53, a.art.w * 0.23)
  } else if (e.kind === 'mine') {
    shade(c, x + 4, y - 8, 98, 38)
  } else {
    shade(c, x + 3, y, r * 1.6, r * 0.69)
  }
  if (e.hero) {
    bloom(c, x, y - 14, 48, houses[a.f].color + '70')
    ring(c, '#ffd877', 1.4, x, y, r + 2 + Math.sin(time * 0.005), r * 0.51 + 2)
  }
  if (sel || hover) {
    const ink = sel ? '#b4ff86' : '#fff4c6'
    oval(c, sel ? '#9dfa784f' : '#fff4c633', x, y, r + 4, (r + 4) * 0.5)
    ring(c, '#152121bd', 4, x, y, r + 4, (r + 4) * 0.5)
    ring(c, ink, 2.3, x, y, r + 4, (r + 4) * 0.5)
  } else if (e.owner >= 0 && !isBuilding(e.kind)) {
    ring(c, color, 1.25, x, y, r, r * 0.5)
  }
}

export function paintActor(c: Brush, a: Actor, time: number, hover: boolean, ghost = false) {
  const { e, art, x, y } = a
  const t = time * 0.004 + e.id
  const w = art.w,
    h = art.h
  const building = isBuilding(e.kind)
  const live = (e.owner >= 0 && !building) || e.kind === 'monster'
  const tree = e.kind === 'tree'
  const work = e.order === 'gather' || e.order === 'build' || e.order === 'repair'
  const strike = a.strike
    ? Math.sin(Math.PI * clamp((time - a.strike.time) / 270, 0, 1)) * a.strike.direction
    : 0
  const swing = work && !a.moving ? Math.sin(t * 2.8) * 0.15 : 0
  const bob = live && !a.moving ? 1 + 0.018 * Math.sin(t) : 1
  c.save()
  c.translate(x, y - a.lift)
  if (live && strike) {
    c.translate(strike * 8, 0)
    c.rotate(strike * 0.19)
  }
  if ((live && a.flip) || (tree && e.id % 2 === 1)) c.scale(-1, 1)
  if (tree) c.transform(1, 0, Math.sin(t * 0.48) * 0.015, 1, 0, 0)
  if (live) c.rotate(swing + (a.moving ? 0.048 * Math.sin(t * 3.6) : 0))
  const rise = e.progress === undefined ? 1 : 0.28 + 0.72 * e.progress
  const foot = building ? Math.min(26, h * 0.15) : tree ? 13 : e.kind === 'mine' ? 24 : 5
  c.globalAlpha = ghost ? 0.74 : e.progress === undefined ? 1 : 0.62 + e.progress * 0.38
  if (hover) {
    c.shadowBlur = 9
    c.shadowColor = '#fff9a0'
  }
  c.drawImage(art.img, -w / 2, foot - h * bob * rise, w, h * bob * rise)
  c.restore()
  if (ghost) return
  if (building) {
    const r = radius(a)
    flag(c, x + r * 0.64, y - 47, COLORS[e.owner], time + e.id * 10)
    if (e.progress !== undefined) {
      const half = r * 0.74
      for (let i = -1; i <= 1; i++) line(c, '#553424', 5, x + i * half, y + 12, x + i * half, y - 38)
      line(c, '#ad7a47', 4, x - half - 5, y - 15, x + half + 5, y - 15)
      line(c, '#eebf7e', 2, x - half, y + 7, x, y - 31, x + half, y + 7)
    } else {
      if (e.kind === 'hall' || e.kind === 'workshop') {
        for (let i = 0; i < 6; i++) {
          const f = (t * 0.2 + i / 6) % 1
          c.globalAlpha = (1 - f) * 0.18
          oval(c, '#e4ddc5', x + w * 0.22 + f * 21, y - h * 0.62 - f * 72, 3 + 12 * f, 4 + 11 * f)
        }
        c.globalAlpha = 1
      }
      if (e.hp < e.maxHp * 0.4) {
        for (let i = 0; i < 4; i++)
          bloom(c, x + Math.sin(i * 7) * w * 0.3, y - 20 - i * 10, 18 + 5 * Math.sin(t * 4 + i), '#ff6f14da')
      }
    }
  }
  if (e.kind === 'mine') {
    const u = x + Math.sin(e.id + t * 0.36) * w * 0.32,
      v = y - h * 0.57 + Math.cos(t * 0.68) * h * 0.2
    const d = 3 + 2 * Math.cos(t * 1.73)
    bloom(c, u, v, 11, '#ffbe30d7')
    line(c, '#fffce0', 1.7, u - d, v, u + d, v)
    line(c, '#fff9bf', 1.7, u, v - d * 1.4, u, v + d * 1.4)
  }
  if (e.kind === 'merchant') {
    bloom(c, x, y - h - 13, 23, '#e89e2da5')
    c.textAlign = 'center'
    c.font = 'bold 22px Georgia'
    c.fillStyle = '#ffed8a'
    c.fillText('¤', x, y - h - 7 + Math.sin(t) * 2)
  }
  if (e.buff || e.debuff) {
    const color = e.buff ? '#ffce72' : '#d982ff'
    for (let i = 0; i < 6; i++) {
      const u = (t * 0.47 + i * 0.17) % 1
      bloom(c, x + Math.sin(i * 4 + t) * 19, y - u * 45, 6, color)
    }
  }
}

/** Unit bars use a dark keyline, owner colour, and a second strip for
 * mana or the first queued task. Only show bars in the unobscured layer. */
export function status(c: Brush, a: Actor, selected: boolean, hover: boolean) {
  const { e, art } = a
  if (e.owner < 0 && e.kind !== 'monster') return
  const b = isBuilding(e.kind)
  const task = e.queue?.[0]
  if (b && !task && !selected && !hover && e.hp >= e.maxHp && e.progress === undefined) return
  const w = b ? 82 : e.hero ? 52 : 36
  const x = Math.round(a.x - w * 0.5),
    y = Math.round(a.y - a.lift - art.h * (b ? 0.86 : 1)) - 8
  const color = COLORS[e.owner] ?? '#ff8743'
  const secondary = e.hero
    ? e.hero.mana / e.hero.maxMana
    : (e.progress ?? (task ? 1 - task.remaining / task.total : undefined))
  c.fillStyle = '#111824'
  c.fillRect(x - 1, y - 1, w + 2, secondary === undefined ? 6 : 10)
  c.fillStyle = e.hp < e.maxHp * 0.25 ? '#ff5145' : color
  c.fillRect(x, y, w * clamp(e.hp / e.maxHp, 0, 1), 4)
  c.fillStyle = '#fff6d870'
  c.fillRect(x, y, w * clamp(e.hp / e.maxHp, 0, 1), 1)
  if (secondary !== undefined) {
    c.fillStyle = e.hero ? '#5479f9' : '#efcf78'
    c.fillRect(x, y + 5, w * clamp(secondary, 0, 1), 3)
  }
  if (e.hero) {
    oval(c, '#152031', x - 5, y + 3, 8, 8)
    ring(c, '#ecca79', 1, x - 5, y + 3, 8, 8)
    c.fillStyle = '#ffe6a0'
    c.textAlign = 'center'
    c.font = 'bold 11px Georgia'
    c.fillText(String(e.hero.level), x - 5, y + 7)
  }
}

function snapped(point: Point) {
  return { x: Math.round(point.x), y: Math.round(point.y) }
}

export function placement(view: View, kind: Building, point: Point) {
  const p = snapped(point)
  const r = Math.floor(spec('vale', kind).radius)
  const { tiles, size } = view.board
  for (let i = -r; i <= r; i++)
    for (let j = -r; j <= r; j++) {
      const x = p.x + i,
        y = p.y + j,
        idx = x + y * size
      if (
        x < 0 ||
        y < 0 ||
        x >= size ||
        y >= size ||
        view.fog[idx] !== 2 ||
        (tiles[idx] !== 'grass' && tiles[idx] !== 'sand')
      )
        return false
      for (const e of view.entities) {
        if (e.kind === 'flyer') continue
        const radius = Math.floor(spec('vale', e.kind).radius)
        if (Math.abs(x - Math.round(e.x)) <= radius && Math.abs(y - Math.round(e.y)) <= radius) return false
      }
    }
  return true
}

export function cursor(c: Brush, mode: string, pos: Point, view: View, atlas: Atlas, hero?: Actor) {
  const f = view.players.find((p) => p.id === view.me)!.faction
  if (isBuilding(mode as Kind)) {
    const kind = mode as Building
    const p = snapped(pos)
    const { x, y } = toWorld(p)
    const valid = placement(view, kind, p)
    const u = spec(f, kind).radius > 1 ? 144 : 48
    const outline = [x, y - u / 2, x + u, y, x, y + u / 2, x - u, y, x, y - u / 2]
    poly(c, valid ? '#5de6a870' : '#f6554b99', ...outline)
    line(c, valid ? '#beffcc' : '#ff8b7c', 2, ...outline)
    const a = atlas.get(f, kind, view.me)
    c.globalAlpha = 0.58
    c.drawImage(a.img, x - a.w / 2, y - a.h * 0.85, a.w, a.h)
    c.globalAlpha = 1
    return
  }
  const { x, y } = toWorld(pos)
  if ((mode === 'skill' || mode === 'ultimate') && hero) {
    const { range, radius } = ability(f, hero.e.kind, mode === 'ultimate')
    const ok = Math.hypot(hero.e.x - pos.x, hero.e.y - pos.y) <= range
    const r = radius * 48 * Math.SQRT2
    ring(c, '#bda3ff', 1.6, hero.x, hero.y, range * 48 * Math.SQRT2, range * 24 * Math.SQRT2)
    oval(c, ok ? '#ae78fc55' : '#ff694655', x, y, r, r / 2)
    ring(c, ok ? '#e0c0ff' : '#ff8c6e', 2, x, y, r, r / 2)
    return
  }
  ring(c, mode === 'attack' ? '#ff8952' : '#fff4c0', 2.2, x, y, 22, 11)
}
