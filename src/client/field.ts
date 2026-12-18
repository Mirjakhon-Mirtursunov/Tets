import Phaser from 'phaser'
import { FACTIONS, isBuilding } from '../catalog'
import type { Faction, Point, View } from '../model'
import {
  type Actor,
  Atlas,
  actor,
  advance,
  cursor,
  foundation,
  paintActor,
  radius,
  status,
  under,
} from './field/actors'
import { type Brush, clamp, line, toTile, toWorld } from './field/draw'
import { type Flash, type Mark, effect, mark } from './field/effects'
import { Land } from './field/land'
import { Overview } from './field/overview'
import { Scenery } from './field/scenery'

type PointerCallback = (pos: Point, targetId?: number) => void
type Drag = { start: Point; cam: Point; pan: boolean; touch: boolean; id: number }
interface Hooks {
  onSelect: (ids: number[]) => void
  onOrder: PointerCallback
  onHover: PointerCallback
  onCancel: () => void
}
export interface Field {
  update(view: View): void
  select(ids: number[]): void
  focus(point: Point): void
  zoom(amount: number): void
  target(mode: string | null): void
  edgePan(enabled: boolean): void
  destroy(): void
}

const limit = (p: Point, n: number) => ({ x: clamp(p.x, 0, n - 1), y: clamp(p.y, 0, n - 1) })
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const troop = (a: Actor) => a.e.owner >= 0 && !isBuilding(a.e.kind)
const byDepth = (a: Point, b: Point) => a.y - b.y
const overlayOpen = () => !!document.getElementById('modal')?.childElementCount

/** The scene owns the Phaser camera, resizing, asset lifecycle and clock.
 * Pointer capture is scoped to the field and the overview so dragging or
 * scrolling a HUD element never issues an order. */
export function createField(
  parent: HTMLElement,
  minimap: HTMLCanvasElement,
  onSelect: Hooks['onSelect'],
  onOrder: PointerCallback,
  onHover: PointerCallback,
  onCancel: () => void,
): Field {
  const field = new Session(minimap, { onSelect, onOrder, onHover, onCancel })
  class Battle extends Phaser.Scene {
    preload() {
      for (const faction of FACTIONS) this.load.image(faction, '/art/' + faction + '.webp')
    }
    create() {
      field.mount(this)
      this.add.existing(new Battlefield(this, field))
    }
    update(_time: number, dt: number) {
      field.pan(dt)
    }
  }
  const game = new Phaser.Game({
    type: Phaser.CANVAS,
    parent,
    scene: Battle,
    backgroundColor: '#09111e',
    width: parent.clientWidth || innerWidth,
    height: parent.clientHeight || innerHeight,
    scale: { mode: Phaser.Scale.RESIZE, expandParent: false },
    input: { keyboard: false, touch: false, mouse: false },
    audio: { noAudio: true },
    banner: false,
    autoFocus: false,
    render: { antialias: true, roundPixels: false },
  })
  return {
    update: (v) => field.receive(v),
    select: (ids) => {
      field.selected = new Set(ids)
    },
    focus: (p) => field.focus(p),
    zoom: (amount) => field.zoom(Math.sign(amount) * 0.13),
    target: (mode) => {
      field.mode = mode
    },
    edgePan: (yes) => {
      field.edges = yes
    },
    destroy: () => {
      field.abort.abort()
      game.destroy(true)
    },
  }
}

// A single Phaser display-list object allows terrain, actors and temporary
// effects to share painter ordering without one game object per terrain tile.
class Battlefield extends Phaser.GameObjects.GameObject {
  constructor(
    scene: Phaser.Scene,
    private field: Session,
  ) {
    super(scene, 'Battlefield')
  }
  renderCanvas(
    renderer: Phaser.Renderer.Canvas.CanvasRenderer,
    _self: Battlefield,
    cam: Phaser.Cameras.Scene2D.Camera,
  ) {
    const c = renderer.currentContext
    c.save()
    c.translate(-cam.scrollX, -cam.scrollY)
    this.field.render(c, performance.now())
    c.restore()
  }
}

class Session {
  private cam?: Phaser.Cameras.Scene2D.Camera
  private surface?: HTMLCanvasElement
  private center?: Point
  private scale = 1
  private view?: View
  private lastTick = -1
  private stamp = 0
  private span = 100
  private shown: Actor[] = []
  private actors = new Map<number, Actor>()
  private land?: Land
  private atlas?: Atlas
  private scenery?: Scenery
  private bed = foundation()
  private overview?: Overview
  private cursor?: Point
  private hover?: number
  private press?: Drag
  private previousClick?: { id: number; time: number }
  private keys = new Set<string>()
  private flashes: Flash[] = []
  private marker?: Mark
  private images = new Map<Faction, HTMLImageElement>()
  selected = new Set<number>()
  mode: string | null = null
  edges = false
  abort = new AbortController()
  constructor(
    private mini: HTMLCanvasElement,
    private hooks: Hooks,
  ) {}

  mount(scene: Phaser.Scene) {
    if (this.abort.signal.aborted) return
    this.cam = scene.cameras.main
    this.surface = scene.game.canvas
    this.surface.style.touchAction = 'none'
    this.surface.setAttribute('aria-label', 'Battlefield')
    this.scale = clamp(Math.min(this.cam.width / 1240, this.cam.height / 758), 0.75, 1.42)
    for (const f of FACTIONS) {
      if (scene.textures.exists(f))
        this.images.set(f, scene.textures.get(f).getSourceImage() as HTMLImageElement)
    }
    this.input(this.surface)
    if (this.view) this.receive(this.view)
  }

  receive(view: View) {
    this.view = view
    if (!this.cam) return
    if (!this.land) {
      this.land = new Land(view.board)
      this.scenery = new Scenery(view.board.id)
      this.atlas = new Atlas(this.images, this.scenery)
      this.overview = new Overview(this.mini, view.board.size)
      if (!this.center) this.focus(view.board.spawns[view.me])
    }
    this.land.setFog(view.fog)
    const now = performance.now()
    this.span = clamp((view.tick - this.lastTick) * 100, 60, 240)
    this.stamp = now
    const next = new Map<number, Actor>()
    const factions = new Map(view.players.map((p) => [p.id, p.faction]))
    for (const e of view.entities) {
      const f = factions.get(e.owner) ?? 'vale'
      next.set(e.id, actor(e, f, this.atlas!, this.actors.get(e.id)))
    }
    this.actors = next
    if (this.lastTick !== view.tick) {
      this.flashes.push(...view.effects.map((e) => ({ ...e, born: now })))
      // A background tab may still receive snapshots while animation is suspended.
      if (this.flashes.length > 256) this.flashes = this.flashes.slice(-256)
      for (const e of view.effects) {
        if (!e.from || !['hit', 'shot', 'siege', 'spell'].includes(e.type)) continue
        const from = e.from
        const source = view.entities.find((unit) => unit.owner === e.owner && distance(unit, from) < 0.28)
        if (!source) continue
        const a = next.get(source.id)!
        const direction = Math.sign(toWorld(e).x - a.to.x) || 1
        a.strike = { time: now, direction }
        a.flip = direction < 0
      }
      this.lastTick = view.tick
    }
  }

  focus(pos: Point) {
    const p = toWorld(pos)
    this.center = { x: p.x, y: p.y + 56 / this.scale }
  }
  private world(p: Point) {
    return {
      x: this.center!.x + (p.x - this.cam!.width / 2) / this.scale,
      y: this.center!.y + (p.y - this.cam!.height / 2) / this.scale,
    }
  }
  private point(p: Point) {
    return limit(toTile(this.world(p)), this.view!.board.size)
  }
  zoom(delta: number, anchor?: Point) {
    const old = anchor && this.center && this.cam ? this.world(anchor) : undefined
    this.scale = clamp(this.scale * Math.exp(delta), 0.55, 2.2)
    if (anchor && old) {
      const cur = this.world(anchor)
      this.center!.x += old.x - cur.x
      this.center!.y += old.y - cur.y
    }
  }

  pan(dt: number) {
    if (!this.center || !this.view || !this.cam) return
    if (overlayOpen()) {
      this.keys.clear()
      this.cursor = undefined
      this.press = undefined
    }
    const { width, height } = this.cam
    let x = +this.keys.has('ArrowRight') - +this.keys.has('ArrowLeft')
    let y = +this.keys.has('ArrowDown') - +this.keys.has('ArrowUp')
    const p = this.cursor
    if (p && this.edges && !this.press) {
      x += +(p.x > width - 14) - +(p.x < 14)
      y += +(p.y > height - 14) - +(p.y < 14)
    }
    const speed = (Math.min(dt, 48) * 0.72) / this.scale
    this.center.x += x * speed
    this.center.y += y * speed
    this.center = toWorld(limit(toTile(this.center), this.view.board.size))
    this.cam.setZoom(this.scale).centerOn(this.center.x, this.center.y)
  }

  private hit(p: Point) {
    const world = this.world(p)
    let best = Infinity,
      match: Actor | undefined
    for (const a of this.shown) {
      const w = Math.max(15, a.art.w * 0.48),
        h = a.art.h
      const dx = Math.abs(world.x - a.x)
      const dy = a.y - a.lift - world.y
      const foot = radius(a)
      const d = Math.min(
        Math.hypot(dx / w, (dy - h * 0.39) / (h * 0.62)),
        Math.hypot(dx / foot, dy / (foot * 0.55)),
      )
      if (d > 1.08) continue
      // A tiny unit in front of (or occluded by) a large roof remains pickable.
      const score = d + (troop(a) || a.e.kind === 'monster' ? 0 : 0.64)
      if (score <= best) {
        best = score
        match = a
      }
    }
    return match
  }
  private order(p: Point, target?: Actor) {
    const pos =
      target && (!this.mode || this.mode === 'attack' || this.mode === 'gather' || this.mode === 'repair')
        ? { x: target.e.x, y: target.e.y }
        : p
    this.marker = {
      ...pos,
      born: performance.now(),
      hostile:
        this.mode === 'attack' ||
        !!(
          target &&
          (target.e.kind === 'monster' || (target.e.owner >= 0 && target.e.owner !== this.view!.me))
        ),
    }
    this.hooks.onOrder(pos, target?.e.id)
  }
  private choose(ids: number[], shift: boolean) {
    const own = (id: number) => this.actors.get(id)?.e.owner === this.view!.me
    if (shift && ids.every(own) && Array.from(this.selected).every(own)) {
      const result = new Set(this.selected)
      if (ids.length === 1 && result.has(ids[0])) result.delete(ids[0])
      else for (const id of ids) result.add(id)
      ids = [...result]
    }
    this.selected = new Set(ids)
    this.hooks.onSelect(ids)
  }

  private release(e: PointerEvent, p: Point) {
    const d = this.press
    this.press = undefined
    if (!d || !this.center || d.id !== e.pointerId) return
    const moved = distance(d.start, p) > 5
    if (d.pan && (!d.touch || moved)) return
    if (moved) {
      const a = this.world(d.start),
        b = this.world(p)
      const inside = this.shown.filter(
        (u) =>
          u.e.owner === this.view!.me &&
          troop(u) &&
          u.x >= Math.min(a.x, b.x) &&
          u.x <= Math.max(a.x, b.x) &&
          u.y - u.lift >= Math.min(a.y, b.y) &&
          u.y - u.lift - u.art.h * 0.6 <= Math.max(a.y, b.y),
      )
      this.choose(
        inside.map((u) => u.e.id),
        e.shiftKey,
      )
      return
    }
    const target = this.hit(p)
    const now = performance.now()
    const own = target?.e.owner === this.view!.me
    if (
      this.mode ||
      (d.touch && !own && [...this.selected].some((id) => this.actors.get(id)?.e.owner === this.view!.me))
    ) {
      this.order(this.point(p), target)
      return
    }
    const all =
      target &&
      own &&
      (e.ctrlKey ||
        e.metaKey ||
        (this.previousClick?.id === target.e.id && now - this.previousClick.time < 350))
    this.previousClick = target ? { id: target.e.id, time: now } : undefined
    if (all)
      this.choose(
        this.shown
          .filter((a) => a.e.kind === target.e.kind && a.e.owner === this.view!.me)
          .map((a) => a.e.id),
        e.shiftKey,
      )
    else this.choose(target ? [target.e.id] : [], e.shiftKey)
  }

  private input(el: HTMLCanvasElement) {
    const opt = { signal: this.abort.signal }
    const local = (e: MouseEvent) => {
      const b = el.getBoundingClientRect()
      return {
        x: ((e.clientX - b.left) * el.width) / b.width,
        y: ((e.clientY - b.top) * el.height) / b.height,
      }
    }
    const leave = () => {
      this.cursor = undefined
      this.hover = undefined
      this.hooks.onHover({ x: 0, y: 0 })
    }
    const cancel = () => {
      this.press = undefined
      this.keys.clear()
      leave()
    }
    for (const surface of [el, this.mini])
      surface.addEventListener('contextmenu', (e) => e.preventDefault(), opt)
    el.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.center || !e.isPrimary) return
        e.preventDefault()
        const p = (this.cursor = local(e))
        if (e.button === 2) {
          if (this.mode) this.hooks.onCancel()
          else this.order(this.point(p), this.hit(p))
          return
        }
        el.setPointerCapture(e.pointerId)
        const touch = e.pointerType === 'touch'
        this.press = {
          start: p,
          pan: touch || e.button === 1,
          touch,
          id: e.pointerId,
          cam: { ...this.center },
        }
      },
      opt,
    )
    el.addEventListener(
      'pointermove',
      (e) => {
        if (!this.center || !e.isPrimary) return
        const p = (this.cursor = local(e)),
          d = this.press
        if (d?.pan) {
          this.center = {
            x: d.cam.x + (d.start.x - p.x) / this.scale,
            y: d.cam.y + (d.start.y - p.y) / this.scale,
          }
        }
        this.hover = this.hit(p)?.e.id
        this.hooks.onHover(this.point(p), this.hover)
      },
      opt,
    )
    el.addEventListener(
      'pointerup',
      (e) => {
        if (e.isPrimary) this.release(e, local(e))
      },
      opt,
    )
    el.addEventListener('pointercancel', cancel, opt)
    el.addEventListener('pointerleave', leave, opt)
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        this.zoom(clamp(-e.deltaY * (e.deltaMode ? 0.06 : 0.0016), -0.24, 0.24), local(e))
      },
      { ...opt, passive: false },
    )
    this.mini.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.overview) return
        e.preventDefault()
        const p = this.overview.at(e.clientX, e.clientY)
        if (e.button === 2) {
          if (this.mode) this.hooks.onCancel()
          else this.order(p)
        } else if (this.mode) this.order(p)
        else {
          this.mini.setPointerCapture(e.pointerId)
          this.focus(p)
        }
      },
      opt,
    )
    this.mini.addEventListener(
      'pointermove',
      (e) => {
        if (this.overview && this.mini.hasPointerCapture(e.pointerId) && e.buttons)
          this.focus(this.overview.at(e.clientX, e.clientY))
      },
      opt,
    )
    window.addEventListener(
      'keydown',
      (e) => {
        if (!e.key.startsWith('Arrow') || e.altKey || e.metaKey || e.ctrlKey || overlayOpen()) return
        if ((e.target as HTMLElement)?.matches?.('input,select,textarea,[contenteditable]')) return
        e.preventDefault()
        this.keys.add(e.key)
      },
      opt,
    )
    window.addEventListener('keyup', (e) => this.keys.delete(e.key), opt)
    window.addEventListener('blur', cancel, opt)
  }

  render(c: Brush, time: number) {
    if (!this.view || !this.land || !this.center || !this.cam) return
    const { x, y } = this.center
    const width = this.cam.width / this.scale,
      height = this.cam.height / this.scale
    const left = x - width / 2,
      top = y - height / 2,
      right = left + width,
      bottom = top + height
    this.land.paint(c, left, top, right, bottom, time)
    const visible = (p: Point) =>
      p.x >= left - 128 && p.x <= right + 128 && p.y >= top - 50 && p.y <= bottom + 220
    const t = clamp((time - this.stamp) / this.span, 0, 1)
    this.shown = []
    for (const a of this.actors.values()) {
      advance(a, t, time)
      if (visible(a)) this.shown.push(a)
    }
    this.shown.sort(byDepth)
    const hover = this.cursor && this.hit(this.cursor)
    if (hover?.e.id !== this.hover && this.cursor) {
      this.hover = hover?.e.id
      this.hooks.onHover(this.point(this.cursor), this.hover)
    }
    this.surface!.style.cursor = this.press?.pan
      ? 'grabbing'
      : this.mode
        ? 'crosshair'
        : hover
          ? 'pointer'
          : 'default'
    const scenery = this.scenery!
    const { fog, board } = this.view
    const vision = (p: Point) => fog[Math.round(p.x) + Math.round(p.y) * board.size]
    const rocks = this.land.rocks
      .filter((p) => vision(p) > 0)
      .map(toWorld)
      .filter(visible)
      .sort(byDepth)
    for (const r of rocks)
      c.drawImage(scenery.sprite('rock', Math.abs(r.x / 48 + r.y / 24)), r.x - 80, r.y - 127)
    // Fog follows the ground, not the tops of towers. Paint remembered
    // resources beneath it and visible units above it, even on the map rim.
    const foreground: Actor[] = []
    for (const a of this.shown) {
      if (a.e.owner < 0 && vision(a.e) !== 2) {
        under(c, a, this.bed, time, false, false)
        paintActor(c, a, time, false)
      } else foreground.push(a)
    }
    this.land.paintFog(c)
    this.land.border(c, left, top, right, bottom)
    for (const a of foreground) under(c, a, this.bed, time, this.selected.has(a.e.id), a === hover)
    const behind: Actor[] = []
    const obstructions = foreground.filter((a) => !troop(a))
    for (const a of foreground) {
      paintActor(c, a, time, a === hover)
      if (
        troop(a) &&
        obstructions.some(
          (b) => b.y > a.y && b.y - a.y < b.art.h * 0.8 && Math.abs(b.x - a.x) < b.art.w * 0.45,
        )
      )
        behind.push(a)
    }
    // Ghosted silhouettes keep workers accessible behind tall buildings.
    for (const a of behind) paintActor(c, a, time, a === hover, true)
    const radius = Math.hypot(width, height) * 0.5
    const wash = c.createRadialGradient(x, y - height * 0.13, 0, x, y, radius)
    wash.addColorStop(0, '#ffd4870c')
    wash.addColorStop(0.55, '#395d5e0e')
    wash.addColorStop(1, '#00172c95')
    c.fillStyle = wash
    c.fillRect(left, top, width, height)
    for (const a of this.shown) status(c, a, this.selected.has(a.e.id), a === hover)
    this.flashes = this.flashes.filter((f) => effect(c, f, time))
    if (this.marker) mark(c, this.marker, time)
    if (this.mode && this.cursor) {
      const hero = [...this.selected].map((id) => this.actors.get(id)).find((a) => a?.e.hero)
      cursor(c, this.mode, this.point(this.cursor), this.view, this.atlas!, hero)
    }
    const d = this.press
    if (d && !d.pan && this.cursor && distance(d.start, this.cursor) > 5) {
      const p = this.world(d.start),
        q = this.world(this.cursor)
      c.fillStyle = '#8be6852d'
      c.fillRect(p.x, p.y, q.x - p.x, q.y - p.y)
      line(c, '#d6ffae', 1.5 / this.scale, p.x, p.y, q.x, p.y, q.x, q.y, p.x, q.y, p.x, p.y)
    }
    this.overview!.draw(this.view, this.center, width, height)
  }
}
