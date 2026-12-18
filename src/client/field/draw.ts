// Tile centers are integers in simulation space. Painting and picking use exact inverses.
export type Point = { x: number; y: number }
export const toWorld = ({ x, y }: Point): Point => ({ x: (x - y) * 48, y: (x + y) * 24 })
export const toTile = ({ x, y }: Point): Point => ({ x: x / 96 + y / 48, y: y / 48 - x / 96 })
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi))
export const tau = Math.PI * 2
export type Brush = CanvasRenderingContext2D
export type Ink = string | CanvasGradient
export type Random = () => number

export function canvas(w: number, h: number) {
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  return out
}

export function rng(seed: number): Random {
  let s = seed | 0 || 1337
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

export function path(c: Brush, coords: number[]) {
  c.beginPath()
  c.moveTo(coords[0], coords[1])
  for (let i = 2; i < coords.length; i += 2) c.lineTo(coords[i], coords[i + 1])
}
export function poly(c: Brush, color: Ink, ...coords: number[]) {
  path(c, coords)
  c.closePath()
  c.fillStyle = color
  c.fill()
}
export function line(c: Brush, color: Ink, width: number, ...coords: number[]) {
  path(c, coords)
  c.lineWidth = width
  c.strokeStyle = color
  c.stroke()
}
export function oval(c: Brush, color: Ink, x: number, y: number, rx: number, ry: number, rot = 0) {
  c.beginPath()
  c.ellipse(x, y, rx, ry, rot, 0, tau)
  c.fillStyle = color
  c.fill()
}
export function ring(c: Brush, color: Ink, width: number, x: number, y: number, rx: number, ry: number) {
  c.beginPath()
  c.ellipse(x, y, rx, ry, 0, 0, tau)
  c.lineWidth = width
  c.strokeStyle = color
  c.stroke()
}
export function bloom(c: Brush, x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, color)
  g.addColorStop(1, color.slice(0, 7) + '00')
  c.fillStyle = g
  c.fillRect(x - r, y - r, r * 2, r * 2)
}
export function shade(c: Brush, x: number, y: number, w: number, h: number) {
  c.save()
  c.translate(x, y)
  c.scale(1, h / w)
  const g = c.createRadialGradient(0, 0, 0, 0, 0, w)
  g.addColorStop(0, '#14152be3')
  g.addColorStop(0.48, '#10152999')
  g.addColorStop(1, '#13202a00')
  c.fillStyle = g
  c.fillRect(-w, -w, w * 2, w * 2)
  c.restore()
}
export function ramp(c: Brush, top: number, bottom: number, ...colors: string[]) {
  const g = c.createLinearGradient(0, top, 0, bottom)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  return g
}
