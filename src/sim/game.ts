import type { Command, MatchConfig, Point } from '../model'
import { isBuilding } from '../catalog'
import { think } from './ai'
import { combat, timers } from './combat'
import { labor, produce } from './economy'
import { separate } from './motion'
import { distance } from './navigation'
import { issue } from './orders'
import { State } from './state'

export class Game extends State {
  constructor(config: MatchConfig) {
    super(config)
    this.populate()
    this.reveal()
  }

  command(id: number, c: Command): string | undefined {
    return issue(this, id, c)
  }

  step() {
    if (this.finished) return
    this.tick++
    this.effects.length = 0
    for (const p of this.players) if (p.ai && !p.defeated) think(this, p)
    for (const e of this.entities.values()) {
      if (this.finished) break
      if (e.owner < 0 && e.kind !== 'monster') continue
      const p = this.seats.get(e.owner)
      timers(this, e)
      if (isBuilding(e.kind)) {
        produce(this, e, p!)
        if (e.kind !== 'tower' || e.progress !== undefined) continue
      }
      if (e.kind === 'worker' && ['gather', 'return', 'build', 'repair'].includes(e.order ?? ''))
        labor(this, e, p!)
      else combat(this, e, p)
    }
    separate(this)
    this.reveal()
  }

  private populate() {
    const { size, spawns } = this.board
    const mid = Math.floor(size / 2)
    for (const p of this.players) {
      const home = spawns[p.id]
      const dx = home.x < mid ? 1 : -1,
        dy = home.y < mid ? 1 : -1
      const local = (x: number, y: number) => ({ x: home.x + x * dx, y: home.y + y * dy })
      this.spawn(p.id, 'hall', home)
      const mine = this.spawn(-1, 'mine', local(-5, 0))
      const wood = this.spawn(-1, 'tree', local(0, -5))
      for (let i = -3; i <= 3; i++)
        for (let j = -7; j <= -5; j++) {
          if ((i === 0 && j === -5) || (Math.abs(i) === 3 && j !== -6)) continue
          this.spawn(-1, 'tree', local(i, j))
        }
      for (const sign of [-1, 1]) {
        this.order(this.spawn(p.id, 'worker', local(-2, sign)), 'gather', mine.id)
        this.order(this.spawn(p.id, 'worker', local(sign, -2)), 'gather', wood.id)
      }
      this.spawn(p.id, 'melee', local(3, 1))
      this.spawn(p.id, 'melee', local(1, 3))
      this.spawn(p.id, 'hero1', local(3, 3))
      this.population(p)
    }
    this.spawn(-1, 'merchant', { x: mid, y: mid })
    const camp = (goal: Point) => {
      for (let r = 0; r < 8; r++) {
        for (let i = -r; i <= r; i++)
          for (let j = -r; j <= r; j++) {
            if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue
            const pos = { x: goal.x + i, y: goal.y + j }
            if (this.players.some((p) => distance(spawns[p.id], pos) < 14)) continue
            if (
              this.cells(pos, 2.5).some(
                (k) => k < 0 || this.nav.blocked[k] || this.board.tiles[k] === 'bridge',
              )
            )
              continue
            this.spawn(-1, 'mine', pos)
            this.spawn(-1, 'monster', { x: pos.x - 2, y: pos.y - 1 })
            this.spawn(-1, 'monster', { x: pos.x + 2, y: pos.y + 1 })
            return
          }
      }
    }
    if (this.board.id === 'crossroads') {
      camp({ x: mid - 10, y: mid + 5 })
      camp({ x: mid + 10, y: mid - 5 })
    } else {
      for (const s of [-1, 1]) {
        camp({ x: mid + s * 8, y: mid })
        camp({ x: mid, y: mid + s * 8 })
      }
    }
    // Small untamed groves, avoiding the merchant, bases and bridge passages.
    for (let y = 3; y < size - 3; y += 5)
      for (let x = 3; x < size - 3; x += 5) {
        if (Math.sin(x * 11 + y * 3) < 0.2 || this.players.some((p) => distance(spawns[p.id], { x, y }) < 9))
          continue
        if (this.cells({ x, y }, 2).some((k) => this.nav.blocked[k] || this.board.tiles[k] !== 'grass'))
          continue
        for (const [i, j] of [
          [0, 0],
          [0, 1],
          [1, 0],
          [-1, -1],
        ])
          this.spawn(-1, 'tree', { x: x + i, y: y + j })
      }
  }
}
