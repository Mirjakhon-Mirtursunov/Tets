import type { Board, MapId, MatchConfig, Point, Terrain } from '../model'
import { distance } from './navigation'

export const MAPS: { id: MapId; name: string; size: number; maxPlayers: number }[] = [
  { id: 'crossroads', name: 'Amber Vale', size: 48, maxPlayers: 2 },
  { id: 'narrows', name: 'Sunken Ford', size: 60, maxPlayers: 4 },
  { id: 'basin', name: 'The Broken Crown', size: 76, maxPlayers: 8 },
]

/** Generate an identical battlefield for every match of the same configuration.
 * Keep allies in adjacent seats on the perimeter. Spawn indices follow player
 * IDs, including games started with gaps in the original lobby. */
export function makeMap(config: MatchConfig) {
  const id = config.map
  const { size } = MAPS.find((m) => m.id === id)!
  const mid = (size - 1) / 2
  const players = [...config.players].sort((a, b) => a.team - b.team)
  const spawns: Point[] = Array.from({ length: 1 + Math.max(...players.map((p) => p.id)) }, () => ({
    x: 0,
    y: 0,
  }))
  const starts = players.map((p, i) => {
    const t = Math.PI * (1.25 + (2 * i) / players.length)
    const dx = Math.cos(t),
      dy = Math.sin(t)
    const r = (mid - 9) / Math.max(Math.abs(dx), Math.abs(dy))
    return (spawns[p.id] = { x: Math.round(mid + dx * r), y: Math.round(mid + dy * r) })
  })
  const tiles: Terrain[] = []
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = x - mid,
        b = y - mid
      const radius = Math.hypot(a, b)
      let tile: Terrain = 'grass'
      const causeway = (width: number) =>
        Math.min(Math.abs(a), Math.abs(b)) < width || Math.abs(Math.abs(a) - Math.abs(b)) < width
      if (id === 'crossroads') {
        // A winding ravine with three routes between bases.
        const d = a + b + Math.sin((a - b) / 3) * 1.8
        if (Math.abs(d) < 3.3) tile = Math.abs(a) < 3 || Math.abs(Math.abs(a) - 15) < 2.4 ? 'bridge' : 'water'
      } else if (id === 'narrows') {
        // Twin rivers divide the arena into three strips.
        if (Math.abs(Math.abs(a) - 9 - 1.6 * Math.cos(b / 4)) < 2.25)
          tile = Math.abs(b) < 3 || Math.abs(Math.abs(b) - 14) < 2.3 ? 'bridge' : 'water'
        if (Math.abs(a) < 2.7 && Math.abs(Math.abs(b) - 9) < 3) tile = 'rock'
      } else {
        // An inner island, eight approaches and defensive crags.
        if (Math.abs(radius - 16 - 1.3 * Math.cos(6 * Math.atan2(b, a))) < 2.4)
          tile = causeway(2.7) ? 'bridge' : 'water'
        if (Math.abs(radius - 9) < 2 && !causeway(3.2)) tile = 'rock'
      }
      if (tile === 'grass' && radius > 5 && Math.sin(x / 2.4) * Math.cos(y / 3.3) > 0.83) tile = 'rock'
      if (tile === 'grass' && (causeway(1.2) || radius < 3)) tile = 'sand'
      if (starts.some((p) => distance(p, { x, y }) <= 8.5) || radius < 4.5)
        tile = radius < 4.5 ? 'sand' : 'grass'
      tiles.push(tile)
    }
  }
  const board: Board = { id, size, tiles, spawns }
  return board
}
