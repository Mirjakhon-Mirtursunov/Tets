/** Small seeded atlases keep each stand of trees distinct without redrawing
 * thousands of brush strokes every frame. All scenery uses a common sun
 * direction (upper left) and sits on the origin of the tile. */
import { type Brush, type Random, bloom, canvas, line, oval, poly, ramp, rng, shade, tau } from './draw'
import type { MapId } from '../../model'

const cedar = ['#1b3841', '#214442', '#2a5948', '#35724e', '#569658', '#88b961', '#c7da82']
const juniper = ['#1c3441', '#22414b', '#275956', '#337369', '#4c9381', '#7fb794', '#b2dab4']
const alder = ['#213b37', '#2b513c', '#3d6741', '#568447', '#7ea44b', '#a7c05d', '#e2df88']
const copper = ['#492b31', '#643536', '#8f4732', '#ba5d2b', '#d78430', '#f9ad44', '#ffe088']
const stone = ['#293242', '#394353', '#495864', '#657478', '#86918a', '#a2aa98', '#cccab5']
const ore = ['#582c2a', '#774326', '#995426', '#d88820', '#ffb82e', '#ffda59', '#fff6bc']

function crown(c: Brush, rand: Random, x: number, y: number, r: number, p: string[]) {
  // Progressively denser illuminated foliage over a dark silhouette.
  oval(c, p[0], x, y, r, r * 0.92)
  for (let j = 0; j < 21; j++) {
    const a = j * 2.4,
      d = Math.sqrt(rand()) * 0.88 * r
    const u = x + Math.sin(a) * d,
      v = y + Math.cos(a) * d
    const s = r * (0.22 + rand() * 0.35)
    const b = Math.max(1, Math.min(4, Math.round(2.4 - ((v - y) * 1.7) / r - ((u - x) * 0.7) / r)))
    oval(c, p[b - 1], u, v, s, s * 0.87)
    for (let i = 0; i < 16; i++) {
      const angle = i * 2.4
      const dx = s * Math.sin(angle) * rand(),
        dy = s * (-0.25 + Math.cos(angle) * 0.76 * rand())
      const hi = dy < -0.4 * s && dx < 0.22 * s && rand() > 0.55
      oval(
        c,
        p[b + (hi ? 2 : dy < 0 ? 1 : 0)],
        u + dx,
        v + dy,
        s * (0.14 + rand() * 0.4),
        s * 0.19,
        angle * 0.5,
      )
    }
  }
}

function needles(c: Brush, rand: Random, y: number, r: number, p: string[]) {
  for (let i = 0; i < 16; i++) {
    const a = (i / 15) * Math.PI * 1.4 - 0.2 * Math.PI
    const x = r * Math.cos(a) * (0.78 + rand() * 0.34)
    const v = y + r * (Math.sin(a) * 0.42 + 0.25 * rand())
    const side = x < 0 ? 1 : -1
    const b = Math.round(2.5 - x / r)
    poly(c, p[0], 0, y - 1.45 * r, x, v, x * 0.65, v - 1, x * 0.57, v + 2, 0, v + 1)
    for (let j = 0; j < 9; j++) {
      const t = rand()
      const u = x * t,
        h = v * t + (y - r * 1.55) * (1 - t)
      const w = r * (0.12 + rand() * 0.24)
      poly(c, p[b], u, h - w, u + side * w, h + w * 0.6, u - side * w * 0.4, h + w * 0.84)
      poly(c, p[b + 1], u, h - w, u + side * w * 0.48, h - w * 0.07, u - side * w * 0.68, h + w * 0.39)
      if (rand() > 0.68) line(c, p[b + 2], 1.5, u, h - w * 0.88, u - side * w * 0.61, h + w * 0.2)
    }
  }
}
function tree(c: Brush, rand: Random, id: MapId, index: number) {
  const tall = index % 4 !== 0
  const pal = tall
    ? id === 'narrows' || index % 5 === 1
      ? juniper
      : cedar
    : id === 'basin' || index % 12 === 0
      ? copper
      : alder
  const s = 0.69 + rand() * 0.34
  c.scale(s, s)
  shade(c, 9, 2, 41, 16)
  for (let i = 0; i < 6; i++) {
    const x = rand() * 36 - 18
    poly(c, '#332530', -6, -21, x, rand() * 8 - 3, 6, -3)
    line(c, '#845133', 1.6, -5, -15, x, 3)
  }
  poly(c, '#34272a', -6, -3, -2, -72, 6, -1)
  poly(c, '#a97544', -5, -3, -2, -48, -1, -3)
  if (tall) {
    for (let i = 0; i < 5; i++) needles(c, rand, -21 - 16 * i, 33 - 4.4 * i, pal)
  } else {
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4
      crown(c, rand, Math.sin(a) * 19, -43 + Math.cos(a) * 15, 16 + rand() * 8, pal)
    }
    crown(c, rand, -4, -74, 22, pal)
  }
}

function crag(c: Brush, rand: Random, x: number, y: number, w: number, h: number, p = stone) {
  c.save()
  c.translate(x, y)
  c.scale(w, h)
  const a = rand() * 0.65 - 0.32
  const b = 0.22 + rand() * 0.28
  poly(c, p[0], -1, -0.11, -0.66, -0.69, a, -1, 0.65, -0.64, 1, -0.13, 0.49, 0.06, -0.59, 0.03)
  poly(c, p[1], a, -1, 0.65, -0.64, 0.9, -0.23, 0.41, -0.08)
  poly(c, p[2], a, -1, 0.41, -0.08, 0.08, -0.01, -0.36, -0.13)
  poly(c, p[3], a, -1, -0.36, -0.13, -0.91, -0.19, -0.66, -0.69)
  poly(c, p[4], a, -1, 0.65, -0.64, 0.2, -0.53, -0.66, -0.69)
  poly(c, p[5], a, -1, a + b, -0.77, -0.32, -0.69, -0.66, -0.69)
  poly(c, p[6], a, -1, a + b, -0.77, a, -0.92, -0.68, -0.66)
  poly(c, p[4], -0.66, -0.69, -0.94, -0.18, -0.54, -0.63)
  c.restore()
}

function rocks(c: Brush, rand: Random) {
  shade(c, 8, 0, 56, 28)
  crag(c, rand, -12, -6, 30, 35 + rand() * 19)
  crag(c, rand, 13, -7, 25, 50 + rand() * 36)
  for (let i = 0; i < 10; i++) {
    const x = rand() * 78 - 39
    crag(c, rand, x, 14 - Math.abs(x) * 0.31, 6 + rand() * 11, 8 + rand() * 19)
  }
  for (let i = 0; i < 60; i++) {
    const x = rand() * 70 - 35,
      y = rand() * 6 + 14 - Math.abs(x) * 0.35
    line(c, alder[1 + Math.floor(rand() * 4)], 1.6, x, y, x + rand() * 6 - 3, y - rand() * 11)
  }
}

function mine(c: Brush, rand: Random) {
  shade(c, 8, 2, 78, 35)
  crag(c, rand, -26, -4, 37, 54)
  crag(c, rand, 10, -7, 42, 77)
  crag(c, rand, 36, 0, 24, 41)
  for (let i = 0; i < 27; i++) {
    const x = rand() * 78 - 39
    crag(
      c,
      rand,
      x,
      Math.abs(x) * 0.6 - 36 + rand() * 9,
      6 + rand() * 6,
      6 + rand() * 19,
      i % 4 ? ore : stone,
    )
  }
  // A timbered entrance, lit rail tracks and loose gold.
  poly(c, '#151726', -29, -3, -19, -36, 18, -40, 27, -11, 18, 1, -19, 6)
  for (const s of [-1, 1]) {
    line(c, '#462c28', 10, s * 22, 2, s * 18, -37)
    line(c, '#936136', 6, s * 22 - 1, 1, s * 18 - 1, -37)
    line(c, '#dc9742', 1.5, s * 22 - 4, 1, s * 18 - 3, -37)
    for (let i = 0; i < 8; i++) {
      const x = s * (25 + rand() * 25)
      crag(c, rand, x, 21 - Math.abs(x) * 0.26, 6 + rand() * 9, 7 + rand() * 14, i % 2 ? ore : stone)
    }
  }
  line(c, '#492823', 11, -28, -32, 28, -40)
  line(c, '#b27439', 6, -28, -34, 28, -42)
  line(c, '#f6c571', 2, -28, -37, 28, -45)
  for (let i = 0; i < 5; i++) line(c, '#633d2e', 4, -15 - i * 0.6, 1 + i * 5, 12 + i * 3, -2 + i * 4)
  for (const s of [-1, 1]) {
    line(c, '#342c28', 4, s * 7, -4, s * 13 + 6, 20)
    line(c, '#c0b7a1', 1.6, s * 7 - 1, -4, s * 13 + 5, 20)
  }
  bloom(c, -21, -20, 18, '#ff9b15e8')
  oval(c, '#fff098', -21, -20, 3, 4)
}

function merchant(c: Brush) {
  shade(c, 5, 1, 78, 32)
  // Indigo pavilion, canvas panels, brass tassels and a silk pennant.
  poly(c, '#45233b', -46, 4, -44, -49, 0, -91, 39, -45, 46, 1, 8, 14)
  poly(c, '#211932', -31, 8, 0, -66, 33, 6, 6, 15)
  for (const s of [-1, 1]) {
    line(c, '#432b34', 6, s * 46, 4, s * 46, -49)
    line(c, '#e2a74d', 2, s * 46 - 1, 1, s * 46 - 1, -47)
  }
  for (let i = 0; i < 10; i++) {
    const x = -56 + 11.2 * i,
      y = -39 - Math.abs(i - 4.5) * 1.6
    poly(c, i % 2 ? '#844e86' : '#eab964', 0, -90, x, y, x + 11.3, y)
    poly(c, i % 2 ? '#af749a' : '#ffe7a3', 0, -90, x, y, x + 4, y)
    poly(c, i % 2 ? '#4c315a' : '#9b543e', x, y, x + 5.6, y + 10, x + 11.3, y)
    oval(c, '#ffe4a5', x + 5.6, y + 10, 2, 2)
  }
  line(c, '#face79', 3, 0, -89, 0, -114)
  poly(c, '#d1424d', 0, -112, 29, -109, 21, -104, 30, -98, 0, -99)
  oval(c, '#fff4bf', 0, -114, 3, 3)
  poly(c, '#75412c', -34, 11, -34, -5, 11, -1, 12, 18)
  poly(c, '#4c2e32', 12, 18, 11, -1, 39, -7, 39, 10)
  poly(c, '#c38349', -34, -5, -14, -13, 39, -7, 11, -1)
  for (let i = 0; i < 9; i++) {
    const x = i * 7 - 27,
      y = -9 + Math.sin(i) * 2
    line(c, '#d4b680', 3, x, y - 11, x, y)
    oval(c, ['#4eebd9', '#e35969', '#ffbc39'][i % 3], x, y - 3, 3.4, 4.5)
    oval(c, '#ffffffad', x - 1, y - 5, 1, 2)
  }
  for (const s of [-1, 1]) {
    bloom(c, s * 46, -25, 24, '#ffb330da')
    oval(c, '#fff8bd', s * 46, -25, 4, 7)
  }
}

function monster(c: Brush, rand: Random) {
  shade(c, 4, 0, 45, 16)
  for (const s of [-1, 1]) {
    crag(c, rand, s * 13, 0, 12, 25)
    crag(c, rand, s * 31, -9, 13, 25)
    crag(c, rand, s * 26, -26, 15, 28)
    poly(c, '#672e36', s * 35, -35, s * 46, -66, s * 24, -48)
    poly(c, '#ff8040', s * 35, -35, s * 46, -66, s * 31, -46)
  }
  crag(c, rand, 0, -14, 25, 42)
  crag(c, rand, 0, -36, 15, 28)
  poly(c, '#261627', -11, -53, 0, -49, 11, -53, 8, -43, -8, -43)
  for (const s of [-1, 1]) {
    bloom(c, s * 5, -47, 12, '#ff4d12e0')
    line(c, '#ffe86a', 2, s * 2, -46, s * 8, -49)
  }
  bloom(c, 0, -27, 16, '#ff4d12e0')
  poly(c, '#ffcb4e', 0, -35, 5, -29, 0, -20, -5, -29)
}

export type Prop = 'mine' | 'merchant' | 'tree' | 'monster' | 'rock'
export class Scenery {
  private atlas = new Map<string, HTMLCanvasElement>()
  constructor(private id: MapId) {}
  sprite(kind: Prop, seed: number) {
    const index = seed % (kind === 'tree' ? 24 : kind === 'rock' ? 12 : 1)
    const key = kind + index
    const prev = this.atlas.get(key)
    if (prev) return prev
    const rand = rng(91741231 + 179821 * index)
    const pic = canvas(160, 160)
    const c = pic.getContext('2d')!
    c.translate(80, 127)
    if (kind === 'tree') tree(c, rand, this.id, index)
    if (kind === 'rock') rocks(c, rand)
    if (kind === 'mine') mine(c, rand)
    if (kind === 'merchant') merchant(c)
    if (kind === 'monster') monster(c, rand)
    this.atlas.set(key, pic)
    return pic
  }
}
