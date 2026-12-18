import type { Entity, Player, Point, Unit, Building } from '../model'
import { ability, isBuilding, spec } from '../catalog'
import { distance } from './navigation'
import { issue, canPlace } from './orders'
import { State } from './state'

/** Different planning frequencies, economy targets and army sizes. No bonus
 * income, map vision or free units. All decisions use the same issue() as users. */
const plans = {
  easy:   { period: 50, miners: 3, wood: 2, first: 1100, wave: 550, max: 36, factories: 1 },
  normal: { period: 27, miners: 4, wood: 3, first: 820, wave: 370, max: 58, factories: 1 },
  hard:   { period: 16, miners: 6, wood: 3, first: 610, wave: 270, max: 82, factories: 2 },
}

function tactics(g: State, p: Player, army: Entity[]) {
  for (const e of army) {
    const h = e.hero
    if (!h || e.order === 'skill' || e.order === 'ultimate') continue
    const enemy = g.nearest(e,t => !g.allied(p.id,t.owner) && (!isBuilding(t.kind) && (t.owner >= 0 || t.kind === 'monster')) && g.vision(p,t) === 2,7)
    if (!enemy) continue
    for (const ult of [true,false]) {
      if (ult ? (h.ultCD || h.level < 3) : h.skillCD) continue
      const s = ability(p.faction,e.kind,ult)
      if (h.mana < s.mana) continue
      let target: Entity | undefined = enemy
      if (s.effect === 'heal') target = g.nearest(e,t => g.allied(p.id,t.owner) && !isBuilding(t.kind) && t.hp < t.maxHp * .74,6)
      if (s.effect === 'buff') target = e
      if (target && !issue(g,p.id,{ type: ult ? 'ultimate':'skill', ids: [e.id], pos:target })) break
    }
  }
}

function buildPosition(g: State, p: Player, home: Entity, kind: Building) {
  // Face defensive buildings toward the center, leaving access to the mine.
  const middle = g.board.size / 2
  const bearing = Math.atan2(middle - home.y,middle - home.x)
  for (const r of kind === 'tower' ? [7,6,5] : [5,7,4,8,6]) {
    for (let i = 0; i < 18; i++) {
      const a = bearing + (kind === 'tower' ? 0 : .85) + Math.ceil(i/2) * (i % 2 ? 1 : -1) * .35
      const pos = { x: Math.round(home.x + Math.cos(a) * r), y: Math.round(home.y + Math.sin(a) * r) }
      if (g.nearest(pos,t => isBuilding(t.kind) || t.kind === 'mine' || t.kind === 'tree',2.7)) continue
      if (canPlace(g,p,kind,pos)) return pos
    }
  }
}

export function think(g: State, p: Player) {
  const plan = plans[p.ai!]
  if ((g.tick + p.id * 3) % plan.period) return
  const id = p.id
  const own = Array.from(g.entities.values()).filter(e => e.owner === id)
  const bases = own.filter(e => e.kind === 'hall' && e.progress === undefined)
  const home = bases[0]
  if (!home) return
  const army = own.filter(e => !isBuilding(e.kind) && e.kind !== 'worker')
  const workers = own.filter(e => e.kind === 'worker')
  const builders = workers.filter(e => e.order === 'build' || e.order === 'repair')
  const count = (k: Building | Unit) => own.filter(e => e.kind === k || e.queue?.some(t => t.kind === k)).length
  const visible = (e: Entity) => g.vision(p,e) === 2
  const queue = (e: Entity, kind: Unit) => issue(g,id,{ type:'train',id:e.id,kind })

  // Respond to lost builders and repair damaged headquarters.
  const idleWorker = () => workers.find(w => !builders.includes(w) && !w.order) ?? workers.find(w => !builders.includes(w))
  if (!builders.length) {
    const target = own.find(e => e.progress !== undefined) ?? bases.find(e => e.hp < e.maxHp * .8)
    const w = idleWorker()
    if (target && w && !issue(g,id,{type:'repair',ids:[w.id],target:target.id})) builders.push(w)
  }

  let miners = workers.filter(w => g.memory.get(w.id)?.harvest === 'gold' && w.order).length
  for (const w of workers) {
    if (w.order) continue
    const gold = miners < plan.miners || p.gold < p.timber / 2
    const t = g.nearest(w,e => e.kind === (gold ? 'mine':'tree') && g.vision(p,e) > 0)
    if (t && !issue(g,id,{type:'gather',ids:[w.id],target:t.id}) && gold) miners++
  }

  if (!home.queue?.length && count('worker') < plan.miners + plan.wood) queue(home,'worker')
  let saving = false
  if (builders.length < 1) {
    let choice: Building | undefined
    if (!count('barracks')) choice = 'barracks'
    else if (p.cap < plan.max && p.cap - p.pop < 5) choice = 'house'
    else if (!count('tower') && g.tick > 250) choice = 'tower'
    else if (p.tier >= 2 && !count('spire')) choice = 'spire'
    else if (p.tier >= 2 && !count('workshop')) choice = 'workshop'
    else if (p.tier >= 2 && count('barracks') < plan.factories) choice = 'barracks'
    // Secure a second gold deposit after clearing a neutral encampment.
    let expansion: Point | undefined
    if (!choice && p.gold >= 550 && p.tier >= 2 && count('hall') < 2) {
      const mine = g.nearest(home,e => e.kind === 'mine' && visible(e) && distance(home,e) > 12 &&
        !g.nearest(e,t => visible(t) && (t.kind === 'monster' || t.kind === 'hall'),8))
      if (mine) {
        expansion = buildPosition(g,p,mine,'hall')
        if (expansion) choice = 'hall'
      }
    }
    const w = idleWorker()
    if (choice && w) {
      const pos = expansion ?? buildPosition(g,p,home,choice)
      if (pos && issue(g,id,{type:'build',ids:[w.id],kind:choice,pos})) saving = true
    }
  }

  if (!home.queue?.length && !saving) {
    if (!count('hero1')) queue(home,'hero1')
    else if (p.tier === 2 && !count('hero2')) queue(home,'hero2')
    else if (p.tier < 3 && g.tick > (p.tier === 1 ? 310 : 1350)) {
      if (issue(g,id,{ type:'research',id:home.id,tech:'tier' })) saving = true
    }
  }
  if (!saving) for (const e of own) {
    if (e.progress !== undefined || !e.queue || e.queue.length) continue
    if (e.kind === 'barracks') {
      if (p.tier >= 2 && p.gold > 220 && !p.tech.includes('arms'))
        issue(g,id,{type:'research',id:e.id,tech:'arms'})
      else if (p.tier >= 2 && p.gold > 250 && !p.tech.includes('armor'))
        issue(g,id,{type:'research',id:e.id,tech:'armor'})
      else {
        const bias = p.faction === 'vale' ? 2 : 1
        const kind = count('ranged') < count('melee') * bias ? 'ranged' : 'melee'
        if (p.pop + spec(p.faction,kind).pop <= plan.max) queue(e,kind)
      }
    } else if (e.kind === 'spire') {
      if (!p.tech.includes('unique') && count('mage') >= 1) issue(g,id,{type:'research',id:e.id,tech:'unique'})
      else if (count('mage') < 2) queue(e,'mage')
    } else if (e.kind === 'workshop') {
      const kind = p.tier === 3 && count('flyer') <= count('siege') ? 'flyer' : 'siege'
      if (count(kind) < 3) queue(e,kind)
    }
  }

  tactics(g,p,army)
  const threat = g.nearest(home,e => e.owner >= 0 && !g.allied(id,e.owner) && visible(e),11)
  const enemyBases = g.players.filter(q => !q.defeated && !g.allied(id,q.id)).map(q => g.board.spawns[q.id])
  const objective = g.nearest(home,e => e.kind === 'hall' && !g.allied(id,e.owner) && visible(e))
    ?? enemyBases.sort((a,b) => distance(a,home)-distance(b,home))[0]
  const wave = g.tick > plan.first && ((g.tick - plan.first) % plan.wave < plan.period || p.pop >= plan.max - 3)
  if (!threat && !wave) return
  const squad = army.filter(e => e.order !== 'skill' && e.order !== 'ultimate' && (!threat || distance(e,home) <= 22))
  if (!squad.length) return
  const target = threat ?? objective
  if (target) issue(g,id,{ type:'attack',ids:squad.map(e=>e.id),pos:target })
}
