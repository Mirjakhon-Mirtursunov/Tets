/** Terrain + occupied static footprints. One node represents the centre of a tile.
 * Mobile units share routes and separate locally, so an army can queue at a pass. */
type Point = { x: number; y: number }
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const directions = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
]

/** A* with a binary heap. Reuse the grid arrays across all searches in a match. */
export class Navigation {
  readonly size: number
  readonly blocked: Uint8Array
  private readonly score: Float32Array
  private readonly from: Int32Array
  private readonly closed: Uint8Array
  private readonly heap: number[] = []
  private readonly cost: number[] = []

  constructor(size: number) {
    this.size = size
    this.blocked = new Uint8Array(size * size)
    this.score = new Float32Array(size * size)
    this.from = new Int32Array(size * size)
    this.closed = new Uint8Array(size * size)
  }

  open(x: number, y: number): boolean {
    const i = Math.round(x),
      j = Math.round(y)
    return i >= 0 && j >= 0 && i < this.size && j < this.size && !this.blocked[j * this.size + i]
  }

  private add(index: number, priority: number) {
    const { heap, cost } = this
    let i = heap.length
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (cost[parent] <= priority) break
      heap[i] = heap[parent]
      cost[i] = cost[parent]
      i = parent
    }
    heap[i] = index
    cost[i] = priority
  }

  private pop() {
    const { heap, cost } = this
    const index = heap[0],
      last = heap.pop()!,
      priority = cost.pop()!
    if (heap.length) {
      let i = 0
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1
        if (child + 1 < heap.length && cost[child + 1] < cost[child]) child++
        if (cost[child] >= priority) break
        heap[i] = heap[child]
        cost[i] = cost[child]
        i = child
      }
      heap[i] = last
      cost[i] = priority
    }
    return index
  }

  /** Return steps in reverse order, suitable for pop(). When a destination is
   * blocked or disconnected, approach its closest reachable tile. */
  route(start: Point, target: Point, radius = 0.5): Point[] {
    const { size, blocked, score, from, closed } = this
    const source = Math.round(start.x) + Math.round(start.y) * size
    const tx = target.x,
      ty = target.y
    const result: Point[] = []
    let closest = source,
      best = Infinity
    this.heap.length = this.cost.length = 0
    score.fill(Infinity)
    closed.fill(0)
    score[source] = 0
    this.add(source, 0)

    while (this.heap.length) {
      const index = this.pop()
      if (closed[index]) continue
      closed[index] = 1
      const x = index % size,
        y = Math.floor(index / size)
      const d2 = (x - tx) ** 2 + (y - ty) ** 2
      if (d2 < best) {
        best = d2
        closest = index
        if (best <= radius * radius) break
      }
      for (let k = 0; k < directions.length; k++) {
        const [dx, dy] = directions[k]
        const i = x + dx,
          j = y + dy
        if (i < 0 || j < 0 || i >= size || j >= size) continue
        const next = j * size + i
        if (blocked[next] || closed[next]) continue
        // A diagonal cannot slip between two occupied corners.
        if (k >= 4 && (blocked[index + dx] || blocked[index + dy * size])) continue
        const value = score[index] + (k >= 4 ? Math.SQRT2 : 1)
        if (value >= score[next] - 1e-5) continue
        from[next] = index
        score[next] = value
        const a = Math.abs(i - tx),
          b = Math.abs(j - ty)
        this.add(next, value + Math.max(a, b) + (Math.SQRT2 - 1) * Math.min(a, b))
      }
    }
    for (let i = closest; i !== source; i = from[i]) result.push({ x: i % size, y: Math.floor(i / size) })
    return result
  }
}
