import type { Board, Point, Terrain } from '../../model'
import { type Brush, canvas, clamp, line, oval, path, poly, ring, rng, toWorld } from './draw'

const CHUNK = 512
const MARGIN = 6
const noiseData = Float32Array.from({ length: 65536 }, rng(54073))
function noise(x: number, y: number) {
  const u = Math.floor(x),
    v = Math.floor(y)
  const a = u & 255,
    b = (u + 1) & 255,
    m = (v & 255) << 8,
    n = ((v + 1) & 255) << 8
  const f = x - u,
    g = y - v
  return (
    (noiseData[a + m] * (1 - f) + noiseData[b + m] * f) * (1 - g) +
    (noiseData[a + n] * (1 - f) + noiseData[b + n] * f) * g
  )
}

const biome = {
  crossroads: [102, 135, 62],
  narrows: [76, 122, 84],
  basin: [133, 132, 65],
}

// One repeat of the engraved chart margin. Tick marks align with the
// simulation grid and make the limit of traversable terrain unambiguous.
const UNIT = Math.hypot(48, 24)
const repeat = 8 * UNIT
function engraving(edge?: 'start' | 'end', fraction = 1) {
  const img = canvas(430, 160),
    c = img.getContext('2d')!
  const wash = c.createLinearGradient(0, 0, 0, 160)
  wash.addColorStop(0, '#0e192b00')
  wash.addColorStop(1, '#29404a8c')
  c.fillStyle = wash
  c.fillRect(0, 0, 430, 160)
  for (let j = 0; j < 10; j++) {
    const pts: number[] = []
    for (let x = 0; x <= 430; x += 2) {
      const a = (x / 430) * Math.PI * 2
      const t =
        112 -
        j * 9 +
        Math.sin(a + j * 0.12) * 21 +
        Math.cos(a * 3 - j * 0.2) * 6 +
        Math.sin(a * 7 + 0.3 * j) * 2.8
      pts.push(x, t)
    }
    line(c, '#9eb1ac21', 1, ...pts)
  }
  if (edge) {
    const x = edge === 'start' ? 0 : 430 * fraction
    const fade = c.createLinearGradient(x, 0, x + (edge === 'start' ? 108 : -108), 0)
    fade.addColorStop(0, '#00000000')
    fade.addColorStop(1, '#000000ff')
    c.globalCompositeOperation = 'destination-in'
    c.fillStyle = fade
    c.fillRect(0, 0, 430, 160)
    c.globalCompositeOperation = 'source-over'
  }
  line(c, '#c29a6055', 1, 0, 145, 430, 145)
  line(c, '#e4cb89a8', 1.6, 0, 157, 430, 157)
  line(c, '#1d2330', 2, 0, 159, 430, 159)
  for (let i = 0; i < 32; i++) {
    const x = (430 * (i + 0.5)) / 32
    line(c, '#d5b47292', 1, x, 156, x, 152)
    if (i % 4 === 0) line(c, '#d5b47292', 1.6, x - 6.5, 156, x - 6.5, 146)
  }
  for (const x of [107.5, 322.5]) {
    poly(c, '#1e3039', x - 15, 151, x, 140, x + 15, 151, x, 158)
    line(c, '#dec086cc', 1.4, x - 24, 151, x - 14, 151, x, 142, x + 14, 151, x + 24, 151)
    poly(c, '#d4b16f', x - 6, 151, x, 147, x + 6, 151, x, 155)
  }
  return img
}

function compass(c: Brush, p: Point) {
  c.save()
  c.translate(p.x, p.y)
  oval(c, '#081b26', 0, 0, 19, 19)
  ring(c, '#b3945a', 1.5, 0, 0, 17, 17)
  ring(c, '#745e3e', 1, 0, 0, 12, 12)
  for (let i = 0; i < 8; i++) {
    const y = i % 2 ? -12 : -25
    poly(c, '#886840', 0, 0, 5, -4, 0, y)
    poly(c, '#d8b77c', 0, 0, -5, -4, 0, y)
    c.rotate(Math.PI / 4)
  }
  oval(c, '#12222a', 0, 0, 3, 3)
  oval(c, '#f7dc9a', 0, 0, 1.6, 1.6)
  c.restore()
}

function deck(c: Brush, x: number, y: number, flip: boolean) {
  c.save()
  c.transform(48, 24 * (flip ? -1 : 1), -48, 24 * (flip ? -1 : 1), x, y)
  c.fillStyle = '#372839'
  c.fillRect(-0.51, -0.51, 1.02, 1.02)
  const rand = rng(y * 19927 + x)
  for (let i = 0; i < 5; i++) {
    const a = -0.495 + i * 0.2
    c.fillStyle = ['#996345', '#98613d', '#b88155', '#aa7246'][Math.floor(rand() * 4)]
    c.fillRect(a, -0.5, 0.184, 1)
    c.fillStyle = '#e8bd80'
    c.fillRect(a, -0.5, 0.02, 1)
    for (let j = 0; j < 4; j++)
      line(c, '#42271b55', 0.013, a + 0.04 * j, 0.48, a + 0.04 * j + 0.02, -rand() * 0.5)
    for (const side of [-1, 1]) oval(c, '#392c2e', a + 0.08, side * 0.4, 0.028, 0.028)
  }
  c.restore()
}

/** Cache painterly terrain in world-space chunks. Every noise lookup is in
 * absolute coordinates so rebuilding a discarded chunk is deterministic. */
export class Land {
  private chunks = new Map<number, HTMLCanvasElement>()
  private margin = engraving()
  private start = engraving('start')
  private end: HTMLCanvasElement
  private known = new Set<number>()
  private mask: HTMLCanvasElement
  private mist: ImageData
  private fog: number[] = []
  private wet: Float32Array
  private dry: Float32Array
  private stone: Float32Array
  private bridges: Point[] = []
  readonly rocks: Point[] = []
  constructor(private board: Board) {
    const { size, tiles, spawns } = board
    this.end = engraving('end', (size % 8 || 8) / 8)
    const n = size + MARGIN * 2
    this.mask = canvas(n, n)
    this.mist = this.mask.getContext('2d')!.createImageData(n, n)
    for (let i = 0; i < n * n; i++) {
      const x = i % n,
        y = Math.floor(i / n)
      const cloud =
        noise((x - y) / 7, (x + y) / 5) * 0.6 +
        noise((x - y) / 2, (x + y) / 2) * 0.23 +
        noise(x / 14, y / 14) * 0.5
      const weight = clamp(Math.min(x, y, n - x - 1, n - y - 1) / MARGIN, 0, 1)
      this.mist.data[4 * i] = 9 + weight * (cloud * 12 - 6)
      this.mist.data[4 * i + 1] = 17 + weight * (cloud * 20 - 9)
      this.mist.data[4 * i + 2] = 30 + weight * (cloud * 27 - 11)
      this.mist.data[4 * i + 3] = 255
    }
    this.wet = Float32Array.from(tiles, (t) => +(t === 'water' || t === 'bridge'))
    this.dry = Float32Array.from(tiles, (t) => +(t === 'sand'))
    this.stone = Float32Array.from(tiles, (t) => +(t === 'rock'))
    for (let i = 0; i < tiles.length; i++) {
      const x = i % size,
        y = Math.floor(i / size)
      if (tiles[i] === 'bridge') this.bridges.push(toWorld({ x, y }))
      if (tiles[i] === 'rock') this.rocks.push({ x, y })
      for (const p of spawns) {
        if (!p.x && !p.y) continue
        const dx = x - p.x,
          dy = y - p.y
        // Lighter worn ground immediately around each stronghold.
        const worn = clamp(1.45 - Math.hypot(dx, dy) * 0.3, 0, 1)
        this.dry[i] = Math.max(this.dry[i], worn * (0.86 + 0.14 * Math.cos(dx * dy)))
      }
    }
  }

  setFog(fog: number[]) {
    if (fog.length === this.fog.length && !fog.some((value, i) => this.fog[i] !== value)) return
    this.fog = fog.slice()
    const ctx = this.mask.getContext('2d')!
    const n = this.board.size
    this.known.clear()
    for (let i = 0; i < fog.length; i++) {
      const x = i % n,
        y = Math.floor(i / n),
        v = fog[i]
      const at = x + MARGIN + (y + MARGIN) * this.mask.width
      this.mist.data[4 * at + 3] = v === 2 ? 0 : v === 1 ? 161 : 255
      if (v === 0) continue
      // Entirely hidden chunks can be skipped when scouting on the map.
      // Include all four corners of the bilinear fog sample.
      const p = toWorld({ x, y })
      for (const u of [p.x - 98, p.x + 98])
        for (const v of [p.y - 50, p.y + 50])
          this.known.add(Math.floor(u / CHUNK) + Math.floor(v / CHUNK) * 256)
    }
    ctx.putImageData(this.mist, 0, 0)
  }

  paintFog(c: Brush) {
    c.save()
    c.transform(48, 24, -48, 24, 0, 0)
    c.imageSmoothingEnabled = true
    c.drawImage(this.mask, -MARGIN - 0.5, -MARGIN - 0.5)
    c.restore()
  }

  border(c: Brush, left: number, top: number, right: number, bottom: number) {
    const n = this.board.size
    const corners = [
      { x: 0, y: -24 },
      { x: n * 48, y: n * 24 - 24 },
      { x: 0, y: n * 48 - 24 },
      { x: -n * 48, y: n * 24 - 24 },
    ]
    for (let edge = 0; edge < 4; edge++) {
      const a = corners[edge],
        b = corners[(edge + 1) % 4]
      const dx = (b.x - a.x) / n,
        dy = (b.y - a.y) / n
      c.save()
      c.translate(a.x, a.y)
      c.rotate(Math.atan2(dy, dx))
      for (let k = 0; k < n; k += 8) {
        const x = a.x + dx * (k + 4),
          y = a.y + dy * (k + 4)
        if (x < left - 290 || x > right + 290 || y < top - 258 || y > bottom + 258) continue
        const fraction = Math.min(1, (n - k) / 8)
        const part = k === 0 ? this.start : k + 8 >= n ? this.end : this.margin
        c.drawImage(part, 0, 0, 430 * fraction, 160, k * UNIT, -160, repeat * fraction, 160)
      }
      c.restore()
    }
    for (const p of corners)
      if (p.x > left - 25 && p.x < right + 25 && p.y > top - 25 && p.y < bottom + 25) compass(c, p)
  }

  paint(c: Brush, left: number, top: number, right: number, bottom: number, time: number) {
    c.save()
    const n = this.board.size
    path(c, [0, -24, n * 48, n * 24 - 24, 0, n * 48 - 24, -n * 48, n * 24 - 24])
    c.clip()
    const required = Math.ceil((right - left) / CHUNK + 2) * Math.ceil((bottom - top) / CHUNK + 2)
    for (let y = Math.floor(top / CHUNK); y * CHUNK <= bottom; y++) {
      for (let x = Math.floor(left / CHUNK); x * CHUNK <= right; x++) {
        const key = x + y * 256
        if (!this.known.has(key)) continue
        const p = this.chunks.get(key) ?? this.generate(x * CHUNK, y * CHUNK)
        this.chunks.delete(key)
        this.chunks.set(key, p)
        if (this.chunks.size > Math.max(36, required)) {
          this.chunks.delete(this.chunks.keys().next().value!)
        }
        // Draw padded chunks so non-integral zoom never opens a seam.
        c.drawImage(p, x * CHUNK, y * CHUNK)
      }
    }

    for (const { x, y } of this.bridges) {
      if (x + 50 > left && x - 50 < right && y + 25 > top && y - 25 < bottom)
        deck(c, x, y, this.board.id === 'crossroads')
    }
    const rand = rng(7823)
    for (let i = 0; i < n * n; i++) {
      if (this.board.tiles[i] !== 'water' || this.fog[i] === 0) continue
      const p = toWorld({ x: i % n, y: Math.floor(i / n) })
      const t = time * 0.002 + i * 6.13
      const x = p.x + rand() * 36 - 18 + Math.sin(t) * 5
      const y = p.y + rand() * 20 - 10
      if (x < left - 20 || x > right + 20 || y < top || y > bottom) continue
      oval(c, '#b9f5e96b', x, y, 5 + Math.cos(t) * 5, 0.85)
      oval(c, '#d5fff0a6', x + 8, y + 3, 2 + Math.sin(t) * 2, 0.6)
    }
    c.restore()
  }

  private generate(ox: number, oy: number) {
    const w = CHUNK + 2
    const pic = canvas(w, w),
      c = pic.getContext('2d')!
    const half = canvas(w / 2, w / 2),
      h = half.getContext('2d')!
    const img = h.createImageData(w / 2, w / 2)
    const { id, size } = this.board
    const [baseR, baseG, baseB] = biome[id]
    const rand = rng((ox * 2741 + oy) * 11 + 334901)
    for (let k = 0, y = oy; y < oy + w; y += 2) {
      for (let x = ox; x < ox + w; x += 2, k += 4) {
        const tiny = noise(x / 8, y / 5) - 0.5
        const mid = noise(x / 47, y / 26) - 0.5
        const big = noise(x / 172, y / 112) - 0.5
        const rough = mid * 0.34 + tiny * 0.17
        const u = clamp(x / 96 + y / 48 + rough, 0, size - 1.001)
        const v = clamp(y / 48 - x / 96 + rough, 0, size - 1.001)
        const ix = Math.floor(u),
          iy = Math.floor(v)
        const i = ix + iy * size
        const f = u - ix,
          g = v - iy
        const interp = (m: Float32Array) =>
          ((1 - f) * m[i] + f * m[i + 1]) * (1 - g) + ((1 - f) * m[i + size] + f * m[i + size + 1]) * g
        const wet = interp(this.wet)
        const light = tiny * 23 + mid * 22 + big * 46 + (rand() - 0.5) * 14
        let r, gc, b
        if (wet > 0.46) {
          const ripples = noise(x / 22, y / 3) - 0.5
          const depth = clamp((wet - 0.49) * 2.4 + mid * 0.3, 0, 1)
          const foam = wet < 0.52 ? 70 : ripples > 0.32 ? 24 : 0
          r = 54 - depth * 30 + foam + light * 0.45
          gc = 158 - depth * 65 + foam + light * 0.7 + ripples * 19
          b = 157 - depth * 33 + foam + light * 0.7 + ripples * 15
        } else {
          const sand = clamp(
            (Math.max(interp(this.dry), wet * 1.9) - 0.25 + tiny * 0.4 + mid * 0.3) * 1.6,
            0,
            1,
          )
          const rocky = interp(this.stone)
          r = baseR + (162 - baseR) * sand + light + mid * 12 - rocky * 48
          gc = baseG + (128 - baseG) * sand + light * 0.84 - rocky * 63
          b = baseB + (83 - baseB) * sand + light * 0.4 - mid * 14 + rocky * 5
          if (wet > 0.38) {
            r *= 0.62
            gc *= 0.66
            b *= 0.85
          }
        }
        img.data[k] = r
        img.data[k + 1] = gc
        img.data[k + 2] = b
        img.data[k + 3] = 255
      }
    }
    h.putImageData(img, 0, 0)
    c.drawImage(half, 0, 0, w, w)
    for (let i = 0; i < 4400; i++) {
      const x = rand() * w,
        y = rand() * w
      const k = (Math.floor(x / 2) + (Math.floor(y / 2) * w) / 2) * 4
      const sand = img.data[k] > img.data[k + 1],
        water = img.data[k + 2] > img.data[k + 1]
      if (water) continue
      if (i > 550) {
        c.fillStyle = rand() > 0.45 ? '#fcf4b32e' : '#091f242f'
        c.fillRect(x, y, rand() * 3 + 1, 1.2)
      } else if (sand || i % 13 === 1) {
        const size = 1 + rand() * 2.6
        oval(c, '#29282965', x, y, size * 1.36, size * 0.6)
        oval(c, '#d3c48e75', x - 0.6, y - 1, size, size * 0.51)
      } else {
        const s = rand() * 5 + 2
        oval(c, '#24371f4f', x + 2, y, s, s * 0.4)
        for (let j = 0; j < 5; j++) {
          const u = rand() * s * 1.9 - s
          line(c, j % 2 ? '#d5e48285' : '#2b501c98', 1.25, x + u * 0.25, y, x + u + 1, y - rand() * s - 1)
        }
        if (i % 21 === 0) {
          const color = i % 2 ? '#ffe989' : '#eaddff'
          for (let j = 0; j < 5; j++) oval(c, color, x + rand() * 10 - 5, y - rand() * 6 - 1, 1.2, 0.9)
        }
      }
    }
    return pic
  }
}

const swatches: Record<Terrain, string> = {
  grass: '#698a59',
  water: '#2d718b',
  rock: '#887f73',
  sand: '#b8a46a',
  bridge: '#91624d',
}
export function terrainColor(t: Terrain) {
  return swatches[t]
}
