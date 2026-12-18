import type { Faction, Entity, Item, Kind, Player, Tech, Unit, View } from '../model'
import {
  ability,
  BUILDINGS,
  COLORS,
  isBuilding,
  isHero,
  item,
  ITEMS,
  researchAt,
  spec,
  tech,
  TECHS,
  trainAt,
} from '../catalog'
import { art, button as btn, esc, icon, type Icon } from './ui'

const gear: Record<Item, Icon> = { potion: 'FlaskConical', heart: 'Heart', orb: 'Gem', blade: 'Sword' }
const upgrades: Record<Tech, Icon> = {
  tier: 'ArrowUpCircle',
  armor: 'Shield',
  arms: 'Swords',
  unique: 'Sparkles',
}
const roles: Record<Kind, string> = {
  worker: 'Worker',
  melee: 'Infantry',
  ranged: 'Ranged',
  mage: 'Healer',
  siege: 'Siege',
  flyer: 'Flying',
  hero1: 'Champion',
  hero2: 'Sorcerer',
  hall: 'Headquarters',
  house: 'Housing',
  barracks: 'Barracks',
  spire: 'Arcane',
  workshop: 'Workshop',
  tower: 'Defense',
  mine: 'Gold',
  tree: 'Timber',
  monster: 'Neutral camp',
  merchant: 'Trade',
}
const descriptions: Record<Kind, string> = {
  worker: 'Gathers gold and timber. Builds and repairs structures.',
  melee: 'Armored front line. Attacks ground targets.',
  ranged: 'Attacks ground and flying enemies.',
  mage: 'Automatically heals injured allies and attacks from range.',
  siege: 'Long range. Double damage to structures.',
  flyer: 'Crosses rivers and mountains. Immune to melee attacks.',
  hero1: 'Vanguard hero. Passive armor bonus of 4.',
  hero2: 'Caster hero. Passively restores 2 extra mana per second.',
  hall: 'Trains workers, summons fallen heroes and unlocks new tiers. Adds 18 population.',
  house: 'Provides 10 extra population.',
  barracks: 'Trains infantry and ranged troops. Researches weapons and armor.',
  spire: 'Trains healers and unlocks house research.',
  workshop: 'Produces siege engines and flying units.',
  tower: 'Fires on nearby enemy troops and structures.',
  mine: 'Right-click with a worker to mine gold.',
  tree: 'Right-click with a worker to gather timber.',
  monster: 'Defeat for 110 gold and hero experience.',
  merchant: 'Move a hero within 4 tiles and open their shop.',
}
const specialties: Record<Faction, Partial<Record<Kind, string>>> = {
  vale: {
    tower: 'Sees 14 tiles, four farther than other towers.',
    ranged: 'Every third arrow hits a nearby second target for half damage.',
  },
  forge: {
    hall: 'Repairs 4 health per second after 8 seconds without damage.',
    siege: 'Deals 35% splash damage to ground troops within 2 tiles.',
  },
  tide: {
    spire: 'Restores 4 mana per second to allied heroes within 6 tiles.',
    mage: 'Also heals up to two nearby allies for half the usual amount.',
  },
  veil: {
    tower: 'Halves the target troop’s attack damage for 3 seconds.',
    flyer: 'Drains 8 mana from enemy heroes per hit.',
  },
}
function details(f: Faction, k: Kind) {
  return descriptions[k] + (specialties[f][k] ? ' ' + specialties[f][k] : '')
}
export const bar = (value: number, max: number, style = '') =>
  `<div class="meter ${style}"><i style="width:${Math.min(100, Math.max(0, (value / max) * 100))}%"></i></div>`
export const groupByKind = (es: Entity[]) =>
  [...new Set(es.map((e) => e.kind))].map((k) => es.filter((e) => e.kind === k))
export function sideHero(p: Player, e: Entity) {
  const h = e.hero!
  return `<button data-act="focus:${e.id}" title="${spec(p.faction, e.kind).name} · ${e.kind === 'hero1' ? 'F1' : 'F2'}">${art(p.faction, e.kind)}<b>${h.level}</b>${bar(e.hp, e.maxHp)}${bar(h.mana, h.maxMana, 'mana')}</button>`
}
function costs(s: { gold: number; timber: number; time: number; pop?: number }) {
  return `<div class="cost">${icon('Coins')} ${s.gold} ${s.timber ? icon('Trees') + ' ' + s.timber : ''} ${s.pop ? icon('UsersRound') + ' ' + s.pop : ''} ${icon('Clock')} ${s.time / 10}s</div>`
}
function tile(
  action: string,
  label: string,
  graphic: string,
  detail: string,
  key = '',
  locked = '',
  extra = '',
) {
  const tip = `<b>${label}</b>${detail}${locked ? '<em>' + locked + '</em>' : ''}`
  return `<button class="tile ${locked ? 'locked' : ''}" aria-label="${esc(label)}" data-act="${action}" data-tip="${esc(tip)}" ${locked ? 'aria-disabled="true"' : ''}>
  ${graphic}<span>${label}</span>${key ? '<kbd>' + key + '</kbd>' : ''}${extra}</button>`
}
const orders: [string, string, Icon, string, string][] = [
  ['move', 'Move', 'Footprints', 'Move without engaging enemies.', 'M'],
  ['attack', 'Attack', 'Swords', 'Attack an enemy, or attack-move by clicking the ground.', 'A'],
  ['patrol', 'Patrol', 'Repeat', 'Guard the route between here and a point.', 'P'],
  ['hold', 'Hold', 'ShieldCheck', 'Keep position and fight in range.', 'H'],
  ['stop', 'Stop', 'Hand', 'Cancel current orders. Troops defend themselves.', 'S'],
]
function lock(p: Player, s: { tier: number; gold: number; timber: number; pop?: number }) {
  return p.tier < s.tier
    ? 'Requires tier ' + s.tier
    : s.pop && p.pop + s.pop > p.cap
      ? 'Build more housing'
      : s.gold > p.gold
        ? 'Need ' + (s.gold - p.gold) + ' more gold'
        : s.timber > p.timber
          ? 'Need ' + (s.timber - p.timber) + ' more timber'
          : ''
}
export function nearShop(v: View, e: Entity) {
  return v.entities.some((t) => t.kind === 'merchant' && Math.hypot(e.x - t.x, e.y - t.y) <= 4)
}
export function commands(v: View, p: Player, es: Entity[], shop: boolean) {
  const e = es[0],
    f = p.faction
  if (!e || e.owner !== v.me || v.finished) return ''
  const k = e.kind
  if (isBuilding(k)) {
    if (e.progress !== undefined)
      return tile('cancel', 'Cancel', icon('X'), 'Abandon construction and refund 75% of the cost.')
    const busy = (t: Tech | Unit) =>
      v.entities.some((u) => u.owner === p.id && (u.kind === t || u.queue?.some((q) => q.kind === t)))
    const tasks = trainAt[k].map((u) => {
      const s = spec(f, u),
        dead = p.fallen.includes(u)
      const reason = isHero(u) && busy(u) ? 'Already summoned or queued' : lock(p, s)
      return tile(
        'train:' + u,
        (dead ? 'Revive ' : '') + s.name,
        art(f, u),
        costs(s) + roles[u] + ' · ' + details(f, u),
        '',
        reason,
      )
    })
    for (const t of researchAt[k]) {
      if ((t === 'tier' && p.tier === 3) || p.tech.includes(t)) continue
      const s = tech(f, t, p.tier)
      tasks.push(
        tile(
          'research:' + t,
          s.name,
          icon(upgrades[t]),
          costs(s) + s.description,
          '',
          busy(t) ? 'Already queued' : lock(p, s),
        ),
      )
    }
    if (e.queue?.length)
      tasks.push(tile('cancel', 'Cancel', icon('X'), 'Remove the last order and refund its cost.'))
    return tasks.join('')
  }
  const actions = orders.map(([a, label, glyph, desc, key]) =>
    tile('order:' + a, label, icon(glyph), desc, key),
  )
  if (e.hero && shop) {
    const forSale = ITEMS.map((i) => {
      const s = item(i)
      return tile(
        'buy:' + i,
        s.name,
        icon(gear[i]),
        `<div class="cost">${icon('Coins')} ${s.gold}</div>` + s.description,
        '',
        !nearShop(v, e)
          ? 'Move within 4 tiles of a merchant'
          : e.hero!.items.length >= 4
            ? 'Inventory full'
            : s.gold > p.gold
              ? 'Not enough gold'
              : '',
      )
    })
    return forSale.join('') + tile('shop', 'Back', icon('ArrowLeft'), 'Return to hero commands.')
  }
  if (es.some((t) => t.kind === 'worker') && !e.hero) {
    actions.push(
      tile(
        'order:repair',
        'Repair',
        icon('Hammer'),
        'Select an unfinished or damaged allied building. Repairs cost 1 timber per 24 health.',
      ),
    )
    for (const b of BUILDINGS) {
      const s = spec(f, b)
      actions.push(
        tile('build:' + b, s.name, art(f, b), costs(s) + roles[b] + ' · ' + details(f, b), '', lock(p, s)),
      )
    }
  } else if (e.hero) {
    const h = e.hero
    actions.push(tile('shop', 'Shop', icon('Store'), 'Buy items at the merchant in the center of the map.'))
    for (const ult of [false, true]) {
      const s = ability(f, e.kind, ult),
        cd = ult ? h.ultCD : h.skillCD
      const reason =
        ult && h.level < 3
          ? 'Requires level 3'
          : cd
            ? 'Cooling down'
            : h.mana < s.mana
              ? 'Not enough mana'
              : ''
      actions.push(
        tile(
          'order:' + (ult ? 'ultimate' : 'skill'),
          s.name,
          icon(({ damage: 'Flame', heal: 'Heart', buff: 'Zap', debuff: 'WandSparkles' } as const)[s.effect]),
          `<div class="cost">${s.mana} mana · ${s.cd / 10}s cooldown</div>${s.description} Aim at the ground.`,
          ult ? 'R' : 'Q',
          reason,
          cd ? `<strong>${Math.ceil(cd / 10)}s</strong>` : '',
        ),
      )
    }
  }
  return actions.join('')
}

export function describe(e: Entity, p: Player | undefined, es: Entity[], v: View, shop = false) {
  const f = p?.faction ?? 'vale',
    k = e.kind,
    h = e.hero,
    s = spec(f, k),
    own = e.owner === v.me
  const amount = e.amount !== undefined
  const progress = e.progress
  const t = e.queue?.[0]
  let extra = ''
  if (h) {
    extra = `<div class="hero-meta"><span>${h.level === 10 ? 'Max level' : h.xp + ' / ' + h.next + ' XP'}</span>${bar(h.xp, h.next, 'xp')}</div>
    <div class="items">${[0, 1, 2, 3]
      .map((i) => {
        const key = h.items[i]
        if (!key) return '<i title="Empty equipment slot"></i>'
        const g = item(key)
        if (shop && own && nearShop(v, e)) {
          const offer = esc(
            '<b>' + g.name + '</b>' + g.description + '<br>Sell for ' + Math.floor(g.gold / 2) + ' gold',
          )
          return `<button data-act="sell:${key}" aria-label="Sell ${g.name}" data-tip="${offer}">${icon(gear[key])}</button>`
        }
        const help = esc('<b>' + g.name + '</b>' + g.description)
        return key === 'potion' && own
          ? `<button data-act="potion" aria-label="Use elixir" data-tip="${help}">${icon(gear[key])}</button>`
          : `<i data-tip="${help}">${icon(gear[key])}</i>`
      })
      .join(
        '',
      )}<span data-tip="${esc('<b>Passive</b>' + descriptions[k])}">${icon('Sparkles')} ${k === 'hero1' ? '+4 armor' : '+2 mana/s'}</span></div>`
  } else if (progress !== undefined) {
    extra = `<p>Building · ${Math.floor(progress * 100)}%</p>${bar(progress, 1, 'xp')}`
  } else if (t && p) {
    const name = (kind: Tech | Unit) =>
      TECHS.includes(kind as Tech) ? tech(f, kind as Tech, p.tier).name : spec(f, kind as Unit).name
    extra = `<div class="progress">${name(t.kind)} · ${t.remaining ? Math.ceil(t.remaining / 10) + 's' : 'Free the exit'}<small>Queue ${e.queue!.length}/5</small></div>${bar(t.total - t.remaining, t.total, 'xp')}
   <div class="queued">${e
     .queue!.slice(1)
     .map((q) => name(q.kind))
     .join(' · ')}</div>`
  } else extra = '<p>' + (specialties[f][k] ?? descriptions[k]) + '</p>'
  const atk = s.damage + (h ? (h.level - 1) * 5 + h.items.filter((i) => i === 'blade').length * 12 : 0)
  const armor = s.armor + (k === 'hero1' ? 4 : 0) + (p?.tech.includes('armor') && !isBuilding(k) ? 3 : 0)
  const power = Math.round(
    atk *
      (e.buff ? 1.5 : 1) *
      (e.debuff ? 0.5 : 1) *
      (p?.tech.includes('arms') && !isBuilding(k) ? 1.25 : 1) *
      (p?.faction === 'forge' && k === 'siege' && p.tech.includes('unique') ? 2 : 1),
  )
  const stats = `<span class="combat">${power ? icon('Sword') + ' ' + power : ''} ${icon('Shield')} ${armor}</span>`
  const group =
    es.length > 1
      ? `<div class="squad">${groupByKind(es)
          .map(
            (group) =>
              `<button data-act="only:${group[0].kind}" title="Select ${spec(f, group[0].kind).name}">${art(f, group[0].kind)}<b>${group.length}</b></button>`,
          )
          .join('')}</div>`
      : ''
  return `<div class="portrait"><div>${art(f, k)}</div>
   ${amount ? '<span>' + e.amount + ' left</span>' : k === 'merchant' ? '' : bar(e.hp, e.maxHp) + `<span>${Math.ceil(e.hp)} / ${e.maxHp}</span>`}
   ${h ? bar(h.mana, h.maxMana, 'mana') + `<span>${h.mana} / ${h.maxMana}</span>` : ''}</div>
   <div class="desc">
    <small>${roles[k]}${h ? ' · Lv ' + h.level : ''}${es.length > 1 ? ' · ' + es.length + ' selected' : e.order ? ' · ' + e.order : ''}</small>
    <div class="unit-name"><b>${s.name}</b>${p || k === 'monster' ? stats : ''}</div>
    ${p && !own ? `<span style="color:${COLORS[p.id]}">${esc(p.name)}</span>` : ''}
    ${extra}
   </div>${group}`
}
export function layout() {
  return `<div id="field"></div>
 <div class="hud">
  <section class="top">
   <div>${btn('menu', 'Menu', 'Menu', 'plain', 'Battle menu (Esc)')}${btn('score', '', 'UsersRound', 'plain', 'Players and statistics')}</div>
   <div id="resources"></div>
   <div>${icon('Clock')}<span id="time"></span>${btn('guide', '', 'CircleHelp', 'plain', 'How to play')}</div>
  </section>
  <aside id="heroes"></aside><div id="groups"></div>
  <div id="hint"></div>
  <div id="dock">
    <div class="mapbox"><canvas id="mini" aria-label="Minimap"></canvas>
      ${btn('zoom:1', '', 'Plus', 'square', 'Zoom in')}${btn('zoom:-1', '', 'Minus', 'square', 'Zoom out')}</div>
    <div class="console">
      <div class="shortcuts">${btn('base', 'Base', 'Castle', 'plain', 'Headquarters (Space)')}${btn('worker', 'Worker', 'Pickaxe', 'plain', 'Cycle workers (W)')}${btn('army', 'Army', 'Swords', 'plain', 'Select army (F)')}</div>
      <section id="info"></section>
    </div>
    <section id="palette"></section>
  </div>
 </div>`
}
