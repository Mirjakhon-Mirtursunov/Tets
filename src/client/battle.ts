import { BUILDINGS, COLORS, houses, isBuilding, spec } from '../catalog'
import type { Action, Building, Command, Entity, Item, Player, Point, Tech, Unit, View } from '../model'
import type { Room } from '../protocol'
import { settings, sound } from './audio'
import { createField, type Field } from './field'
import { commands, describe, layout, nearShop, sideHero } from './hud'
import { $, button as btn, esc, fmt, icon, modal, notice } from './ui'

type Aim = Action | Building
const titles: Partial<Record<Aim, string>> = {
  attack: 'Attack or attack-move',
  move: 'Move',
  patrol: 'Patrol',
  repair: 'Repair',
  skill: 'Cast spell',
  ultimate: 'Cast ultimate',
}

/** Input and presentation only. All mutations wait for authoritative state.
 * Retain DOM nodes when a packet did not change a control, so a fast stream
 * cannot eat a click between pointerdown and pointerup. */
export class Battle {
  field: Field
  room!: Room
  private me!: Player
  private owned: Entity[] = []
  private selected: Entity[] = []
  private byId = new Map<number, Entity>()
  private aim: Aim | null = null
  private groups = new Map<string, number[]>()
  private store = false
  private hovering?: number
  private ended = false
  private lost = false
  private first = true
  private lastAlert = -200
  private recallAt = 0
  private lastGroup = ''
  private written = new Map<string, string>()
  private tooltipEnabled = false

  constructor(
    private v: View,
    private send: (c: Command) => void,
  ) {
    $('#app').innerHTML = layout()
    this.field = createField(
      $('#field'),
      $('#mini'),
      (ids) => this.pick(ids),
      (p, t) => this.issue(p, t),
      (_, id) => {
        this.hovering = id
        this.hint()
      },
      () => this.cancel(),
    )
    this.field.edgePan(settings.edge)
    // The cursor starts where Start battle was. Only show prices after the
    // player has actually moved into the command area.
    $('.hud').addEventListener('pointermove', (e) => {
      if (this.tooltipEnabled) return
      this.tooltipEnabled = true
      const target = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]')
      $('#tip').innerHTML = target?.dataset.tip ?? ''
    })
    $('.hud').addEventListener('pointerover', (e) => {
      if (!this.tooltipEnabled) return
      const target = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]')
      $('#tip').innerHTML = target?.dataset.tip ?? ''
    })
    $('.hud').addEventListener('pointerout', (e) => {
      if ((e.target as HTMLElement).closest('[data-tip]')) $('#tip').replaceChildren()
    })
  }
  private write(selector: string, html: string) {
    if (this.written.get(selector) === html) return
    const element = $(selector)
    element.innerHTML = html
    this.written.set(selector, html)
    if (this.tooltipEnabled && (selector === '#palette' || selector === '#info')) {
      const active = document.querySelector<HTMLElement>('.hud [data-tip]:hover')
      const text = active?.dataset.tip ?? ''
      if ($('#tip').innerHTML !== text) $('#tip').innerHTML = text
    }
  }
  private get ids() {
    return this.selected.map((e) => e.id)
  }
  private find(ids: number[]) {
    return ids.map((id) => this.byId.get(id)).filter((e): e is Entity => !!e)
  }
  update(v: View, r: Room) {
    this.room = r
    this.v = v
    const prior = this.byId
    this.byId = new Map(v.entities.map((e) => [e.id, e]))
    this.me = v.players.find((p) => p.id === v.me)!
    this.owned = v.entities.filter((e) => e.owner === v.me)
    this.field.update(v)
    if (this.first) {
      this.first = false
      this.pick(
        this.owned
          .filter((e) => e.kind === 'hall')
          .slice(0, 1)
          .map((e) => e.id),
      )
    } else {
      this.selected = this.find(this.ids)
      if (!this.selected.length || (this.store && !this.selected[0]?.hero)) this.resetMode()
    }
    if (!v.finished && !this.me.defeated) {
      if (v.effects.some((e) => e.type === 'hit' || e.type === 'shot' || e.type === 'siege')) sound('hit')
      const events = v.effects.filter((e) => e.owner === v.me)
      if (events.some((e) => e.type === 'spell' || e.type === 'heal')) sound('spell')
      if (events.some((e) => e.type === 'level')) {
        sound('level')
        notice('Your hero gained a level!')
      } else if (events.some((e) => e.type === 'build')) sound('build')
      const baseHurt = this.owned.find((e) => isBuilding(e.kind) && e.hp < (prior.get(e.id)?.hp ?? 0))
      if (baseHurt && v.tick - this.lastAlert > 120) {
        this.lastAlert = v.tick
        notice('Your base is under attack! Press Space to return.')
        sound('alert')
      }
      for (const e of prior.values())
        if (e.owner === v.me && e.hero && !this.byId.has(e.id)) {
          notice(spec(this.me.faction, e.kind).name + ' fell. Revive at your headquarters.')
          sound('loss')
        }
    }
    this.write(
      '#resources',
      `<span title="Gold">${icon('Coins')} ${this.me.gold}</span><span title="Timber">${icon('Trees')} ${this.me.timber}</span><span title="Population, including recruits in production">${icon('UsersRound')} ${this.me.pop} / ${this.me.cap}</span><span title="Headquarters tier">${icon('Castle')} Tier ${this.me.tier}</span>`,
    )
    this.write('#time', fmt(v.tick))
    this.write(
      '#heroes',
      this.owned
        .filter((e) => e.hero)
        .map((e) => sideHero(this.me, e))
        .join(''),
    )
    this.write(
      '#groups',
      [...this.groups]
        .map(([key, ids]) => {
          const n = this.find(ids).length
          return n
            ? btn('recall:' + key, key + ' · ' + n, 'Flag', 'square', 'Select control group ' + key)
            : ''
        })
        .join(''),
    )
    this.draw()
    if (v.finished && !this.ended) {
      this.ended = true
      sound(this.me.team === v.winner ? 'win' : 'loss')
      this.results()
    } else if (this.me.defeated && !this.lost && !v.finished) {
      this.lost = true
      sound('loss')
      this.results()
    }
  }

  private hint() {
    const e = this.hovering ? this.byId.get(this.hovering) : undefined
    let text = ''
    if (this.aim)
      text =
        (titles[this.aim] ?? 'Build ' + spec(this.me.faction, this.aim as Building).name) +
        ' · Click a target · Esc to cancel'
    else if (this.store && this.selected[0])
      text = nearShop(this.v, this.selected[0])
        ? 'Select an equipped item to sell it for half price.'
        : 'Move your hero to the merchant at the center of the map.'
    else if (e) {
      const p = this.v.players.find((p) => p.id === e.owner)
      text =
        spec(p?.faction ?? 'vale', e.kind).name +
        (p ? ' · ' + esc(p.name) : '') +
        (e.amount !== undefined
          ? ' · ' + e.amount + ' remaining'
          : e.kind === 'merchant'
            ? ' · Bring a hero here'
            : ` · ${Math.ceil(e.hp)} / ${e.maxHp}`)
    } else if (
      !this.v.finished &&
      !this.me.defeated &&
      this.v.tick < 900 &&
      !this.owned.some((e) => e.kind === 'barracks')
    ) {
      text = this.selected.some((e) => e.kind === 'worker')
        ? 'Choose ' + spec(this.me.faction, 'barracks').name + ' to train an army.'
        : 'Select a worker with <kbd>W</kbd> to build a barracks.'
    } else if (this.v.finished) text = btn('score', 'Match results', 'Crown', 'plain')
    else if (this.me.defeated) text = btn('score', 'Eliminated · Results', 'Flag', 'plain')
    this.write('#hint', text)
  }
  private draw() {
    const e = this.selected[0]
    const p = e && this.v.players.find((p) => p.id === e.owner)
    this.write(
      '#info',
      e
        ? describe(e, p, this.selected, this.v, this.store)
        : '<div class="empty">Select a unit or building<br>Drag to select a squad.</div>',
    )
    const list = commands(this.v, this.me, this.selected, this.store)
    this.write(
      '#palette',
      list ||
        `<div class="empty">${icon('Swords')}<br>${this.v.finished ? 'The battle has ended.' : this.me.defeated ? 'Your army has fallen.' : e ? 'No orders available.' : 'Right-click to issue orders.'}</div>`,
    )
    this.hint()
  }
  private resetMode() {
    this.aim = null
    this.store = false
    this.field.target(null)
  }
  cancel() {
    if (!this.aim && !this.store) return false
    this.resetMode()
    this.draw()
    return true
  }
  private pick(ids: number[], focus = false) {
    this.resetMode()
    this.selected = this.find(ids).sort((a, b) => Number(!!b.hero) - Number(!!a.hero))
    this.field.select(this.ids)
    if (focus && this.selected[0]) this.field.focus(this.selected[0])
    this.draw()
  }
  private issue(pos: Point, target?: number) {
    const mode = this.aim ?? 'smart'
    if (!this.selected.some((e) => e.owner === this.me.id && !isBuilding(e.kind))) {
      notice('Select your troops or a worker first.')
      return
    }
    if (BUILDINGS.includes(mode as Building))
      this.send({ type: 'build', kind: mode as Building, pos, ids: this.ids })
    else {
      const victim = this.byId.get(target ?? -1)
      const canAttack =
        victim &&
        (victim.kind === 'monster' ||
          (victim.owner >= 0 && this.v.players.find((p) => p.id === victim.owner)?.team !== this.me.team))
      const targeted = ['repair', 'smart', 'gather'].includes(mode) || (mode === 'attack' && canAttack)
      this.send({ type: mode as Action, pos, ids: this.ids, target: targeted ? target : undefined })
    }
    this.resetMode()
    this.draw()
    sound('order')
  }
  action(key: string, val = '') {
    const e = this.selected[0]
    if (key === 'zoom') return this.field.zoom(+val)
    if (key === 'focus') return this.pick([+val], true)
    if (key === 'recall') return this.pick(this.groups.get(val) ?? [], true)
    if (key === 'only') return this.pick(this.selected.filter((u) => u.kind === val).map((u) => u.id))
    if (key === 'base' || key === 'hero1' || key === 'hero2' || key === 'worker') {
      const pool = this.owned.filter((u) => u.kind === (key === 'base' ? 'hall' : key))
      if (!pool.length) {
        notice(key === 'worker' ? 'Train a worker at your headquarters.' : 'Unit or building unavailable.')
        return
      }
      const next = pool[(pool.findIndex((u) => u.id === e?.id) + 1) % pool.length]
      return this.pick([next.id], key !== 'worker')
    }
    if (key === 'army') {
      const army = this.owned.filter((u) => u.kind !== 'worker' && !isBuilding(u.kind))
      return this.pick(army.map((u) => u.id))
    }
    if (!e || e.owner !== this.me.id || this.v.finished) return
    const id = e.id
    const tile = $<HTMLElement>(`#palette [data-act="${key}:${val}"], #palette [data-act="${key}"]`)
    if (tile?.classList.contains('locked')) {
      const tip = document.createElement('div')
      tip.innerHTML = tile.dataset.tip!
      notice(tip.querySelector('em')?.textContent ?? 'Unavailable')
      return
    }
    switch (key) {
      case 'train':
        this.send({ type: 'train', id, kind: val as Unit })
        break
      case 'research':
        this.send({ type: 'research', id, tech: val as Tech })
        break
      case 'cancel':
        this.send({ type: 'cancel', id })
        break
      case 'buy':
      case 'sell':
        this.send({ type: key, id, item: val as Item })
        break
      case 'potion':
        this.send({ type: 'use', id, item: 'potion' })
        break
      case 'shop':
        this.store = !this.store
        this.aim = null
        this.field.target(null)
        break
      case 'order':
      case 'build': {
        if (isBuilding(e.kind) || !tile) return
        this.resetMode()
        if (val === 'hold' || val === 'stop') this.send({ type: val, ids: this.ids })
        else {
          this.aim = val as Aim
          this.field.target(this.aim)
        }
        break
      }
    }
    this.draw()
  }
  key(e: KeyboardEvent) {
    const key = e.key.toLowerCase()
    if (/^[1-9]$/.test(key)) {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        const ids = this.selected.filter((u) => u.owner === this.me.id).map((u) => u.id)
        if (ids.length) {
          this.groups.set(key, ids)
          notice('Group ' + key + ' saved.')
        } else this.groups.delete(key)
      } else if (this.groups.has(key)) {
        const now = performance.now()
        this.pick(this.groups.get(key)!, this.lastGroup === key && now - this.recallAt < 420)
        this.lastGroup = key
        this.recallAt = now
      }
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const shortcuts: Record<string, string> = {
      ' ': 'base',
      f1: 'hero1',
      f2: 'hero2',
      w: 'worker',
      f: 'army',
    }
    const orders: Record<string, string> = {
      a: 'attack',
      m: 'move',
      p: 'patrol',
      h: 'hold',
      s: 'stop',
      q: 'skill',
      r: 'ultimate',
    }
    if (shortcuts[key]) {
      e.preventDefault()
      this.action(shortcuts[key])
    }
    if (orders[key]) {
      e.preventDefault()
      this.action('order', orders[key])
    }
  }
  results() {
    const v = this.v
    const title = v.finished
      ? v.winner === this.me.team
        ? 'Victory'
        : 'Defeat'
      : this.me.defeated
        ? 'Eliminated'
        : 'Battle report'
    const rows = v.players
      .map((p) => {
        const seat = this.room.seats.find((s) => s.id === p.id)
        const publicStats = p.team === this.me.team || v.finished
        return `<tr><td><span class="dot" style="color:${COLORS[p.id]}"></span>${esc(p.name)}${p.id === v.me ? ' (you)' : ''}<br><small>${houses[p.faction].name} · ${p.defeated ? 'Out' : p.ai ? 'AI' : seat?.online ? 'Online' : 'Offline'}</small></td>
       <td>${p.team}</td>${[p.stats.kills, p.stats.losses, p.stats.trained, p.stats.razed, p.stats.gold, p.stats.timber].map((n) => '<td>' + (publicStats ? n : '—') + '</td>').join('')}</tr>`
      })
      .join('')
    const buttons =
      (v.finished && this.room.host === v.me
        ? btn('rematch', 'Back to lobby', 'Repeat', 'major primary')
        : '') +
      (v.finished || this.me.defeated
        ? btn('leave', 'Main menu', 'ArrowLeft', 'major')
        : btn('close', 'Return', 'ArrowLeft', 'major'))
    modal(
      title,
      `<p>${fmt(v.tick)} · ${v.finished ? 'Team ' + v.winner + ' prevails.' : 'Enemy statistics appear at the end of battle.'}</p>
      <div class="scores"><table><thead><tr><th>Commander</th><th>Team</th><th>Kills</th><th>Losses</th><th>Trained</th><th>Razed</th><th>Gold</th><th>Timber</th></tr></thead><tbody>${rows}</tbody></table></div><div class="bottom">${buttons}</div>`,
      true,
    )
  }
  destroy() {
    this.field.destroy()
  }
}
