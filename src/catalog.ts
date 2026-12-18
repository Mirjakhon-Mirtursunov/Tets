import type { Building, Faction, Item, Kind, Tech, Unit } from './model'

export const COLORS = ['#60b4ff', '#ff625b', '#50dd96', '#ffbb46', '#c090ff', '#ff8fcc', '#38d9e6', '#d5e64b']
export const FACTIONS: Faction[] = ['vale', 'forge', 'tide', 'veil']
export const BUILDINGS: Building[] = ['hall', 'house', 'barracks', 'spire', 'tower', 'workshop']
export const UNITS: Unit[] = ['worker', 'melee', 'ranged', 'mage', 'siege', 'flyer', 'hero1', 'hero2']
export const TECHS: Tech[] = ['tier', 'arms', 'armor', 'unique']
export const ITEMS: Item[] = ['blade', 'heart', 'orb', 'potion']
export const isBuilding = (k: Kind): k is Building => (BUILDINGS as Kind[]).includes(k)
export const isHero = (k: Kind) => k === 'hero1' || k === 'hero2'
export const trainAt: Record<Building, Unit[]> = {
  hall: ['worker', 'hero1', 'hero2'],
  barracks: ['melee', 'ranged'],
  spire: ['mage'],
  workshop: ['siege', 'flyer'],
  tower: [],
  house: [],
}
export const researchAt: Record<Building, Tech[]> = {
  hall: ['tier'],
  barracks: ['arms', 'armor'],
  spire: ['unique'],
  workshop: [],
  tower: [],
  house: [],
}

export const houses = {
  vale: {
    name: 'Verdant Court',
    color: '#85d496',
    gift: 'Harvest 50% more timber. Longbows deal extra damage.',
    style: 'Forestry & archery',
    tech: 'Boughsight',
    benefit: 'Archers gain 2 attack range.',
    names: [
      'Oakheart',
      'Treehouse',
      'Hunting Lodge',
      'Moonwell',
      'Briar Post',
      'Timber Yard',
      'Forager',
      'Thorn Guard',
      'Longbow',
      'Herbalist',
      'Briar Engine',
      'Sunwing',
      'Rowan',
      'Elowen',
    ],
  },
  forge: {
    name: 'Ember Pact',
    color: '#f89854',
    gift: 'Mine 30% more gold. Sturdier buildings and infantry.',
    style: 'Fortification & siege',
    tech: 'Blast Furnace',
    benefit: 'Siege engines deal double damage.',
    names: [
      'Brass Keep',
      'Hearth',
      'Anvil Hall',
      'Coal Shrine',
      'Iron Watch',
      'Foundry',
      'Prospector',
      'Ironbound',
      'Boltshot',
      'Flamekeeper',
      'Ram Cannon',
      'Brasswing',
      'Brann',
      'Ivara',
    ],
  },
  tide: {
    name: 'Tideborn',
    color: '#64d4e9',
    gift: 'Heroes recover 3 extra mana per second. Stronger mages.',
    style: 'Restoration & sorcery',
    tech: 'Deep Current',
    benefit: 'Mages restore twice as much health.',
    names: [
      'Pearl Citadel',
      'Boathouse',
      'Coral Court',
      'Tide Shrine',
      'Waveguard',
      'Shipyard',
      'Diver',
      'Reef Knight',
      'Harpooner',
      'Tidecaller',
      'Breaker',
      'Stormray',
      'Neris',
      'Orun',
    ],
  },
  veil: {
    name: 'Umbral Host',
    color: '#c8a0ff',
    gift: 'All troops move 15% faster. Deadlier fliers.',
    style: 'Raiding & life drain',
    tech: 'Night Feast',
    benefit: 'Attackers restore 15 health per hit.',
    names: [
      'Hollow Crown',
      'Crypt',
      'Black Sanctum',
      'Darkstar',
      'Dusk Eye',
      'Soul Forge',
      'Thrall',
      'Shadeguard',
      'Nightshot',
      'Oracle',
      'Bone Thrower',
      'Fellwing',
      'Veyr',
      'Sable',
    ],
  },
}

export interface Spec {
  name: string
  gold: number
  timber: number
  time: number
  tier: number
  hp: number
  armor: number
  damage: number
  range: number
  interval: number
  speed: number
  sight: number
  radius: number
  pop: number
  cap: number
}
// Times in ticks. Radius is used for navigation and interaction distances.
const base = (
  gold: number,
  timber: number,
  seconds: number,
  tier: number,
  hp: number,
  armor = 0,
  damage = 0,
  range = 0,
  interval = 10,
  speed = 0,
  sight = 8,
  radius = 0.32,
  pop = 0,
  cap = 0,
) => ({
  gold,
  timber,
  time: seconds * 10,
  tier,
  hp,
  armor,
  damage,
  range,
  interval,
  speed,
  sight,
  radius,
  pop,
  cap,
})
const stats = {
  hall: base(340, 180, 23, 1, 1800, 5, 0, 0, 10, 0, 11, 1.42, 0, 18),
  house: base(65, 45, 7, 1, 480, 1, 0, 0, 10, 0, 6, 0.5, 0, 10),
  barracks: base(155, 70, 12, 1, 950, 3, 0, 0, 10, 0, 8, 1.42),
  spire: base(150, 105, 13, 2, 750, 2, 0, 0, 10, 0, 9, 0.5),
  tower: base(130, 85, 12, 1, 640, 3, 29, 6, 11, 0, 10, 0.5),
  workshop: base(190, 130, 16, 2, 940, 3, 0, 0, 10, 0, 8, 1.42),
  worker: base(55, 0, 5, 1, 105, 0, 7, 1, 12, 2.3, 7, 0.27, 1),
  melee: base(85, 0, 7, 1, 235, 3, 21, 1, 10, 2.5, 8, 0.32, 2),
  ranged: base(100, 25, 8, 1, 132, 0, 18, 5, 12, 2.4, 9, 0.29, 2),
  mage: base(125, 45, 10, 2, 148, 1, 22, 4.5, 14, 2.2, 9, 0.29, 3),
  siege: base(165, 95, 14, 2, 255, 2, 52, 7, 24, 1.6, 9, 0.44, 4),
  flyer: base(190, 75, 15, 3, 230, 2, 29, 4, 10, 3.55, 10, 0.34, 4),
  hero1: base(210, 40, 15, 1, 565, 2, 34, 1.2, 10, 2.65, 10, 0.37, 4),
  hero2: base(235, 65, 16, 2, 385, 1, 32, 5, 12, 2.55, 10, 0.34, 4),
  mine: base(0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1.42),
  tree: base(0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0.5),
  monster: base(0, 0, 0, 1, 420, 2, 26, 1.2, 13, 1.9, 6, 0.4),
  merchant: base(0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0.5),
}
const neutralNames = {
  mine: 'Gold Mine',
  tree: 'Timber',
  monster: 'Wild Ogre',
  merchant: 'Wandering Merchant',
}
const order: Kind[] = [...BUILDINGS, ...UNITS]
const table = new Map<string, Spec>()
for (const f of FACTIONS) {
  for (const k of Object.keys(stats) as Kind[]) {
    const s = {
      ...stats[k],
      name: houses[f].names[order.indexOf(k)] ?? neutralNames[k as keyof typeof neutralNames],
    }
    if (s.speed && k !== 'monster' && f === 'veil') s.speed *= 1.15
    if (f === 'forge' && (k === 'melee' || isBuilding(k))) s.hp = Math.round(s.hp * 1.2)
    if (f === 'vale' && k === 'ranged') s.damage += 5
    if (f === 'tide' && k === 'mage') {
      s.damage += 6
      s.hp += 40
    }
    if (f === 'veil' && k === 'flyer') s.damage += 8
    table.set(f + k, s)
  }
}
export function spec(f: Faction, k: Kind): Spec {
  return table.get(f + k)!
}

export function tech(f: Faction, k: Tech, tier: number) {
  switch (k) {
    case 'tier':
      return {
        name: 'Tier ' + (tier + 1),
        description:
          tier === 1 ? 'Unlock mages, siege engines, a second hero and research.' : 'Unlock flying units.',
        gold: tier === 1 ? 220 : 340,
        timber: tier === 1 ? 120 : 210,
        time: tier === 1 ? 180 : 240,
        tier: 1,
      }
    case 'arms':
      return {
        name: 'Keen Edges',
        description: 'Increase attack damage by 25%.',
        gold: 155,
        timber: 80,
        time: 150,
        tier: 2,
      }
    case 'armor':
      return {
        name: 'Tempered Mail',
        description: 'Increase armor by 3.',
        gold: 155,
        timber: 80,
        time: 150,
        tier: 2,
      }
    case 'unique':
      return {
        name: houses[f].tech,
        description: houses[f].benefit,
        gold: 200,
        timber: 130,
        time: 170,
        tier: 2,
      }
  }
}
export function item(k: Item) {
  return {
    blade: { name: 'Oathblade', description: '+12 attack damage.', gold: 170 },
    heart: { name: 'Heartstone', description: 'Restore 3 health per second.', gold: 130 },
    orb: { name: 'Moon Orb', description: 'Restore 2 mana per second.', gold: 100 },
    potion: { name: 'Elixir', description: 'Use to recover 200 health.', gold: 55 },
  }[k]
}

type Spell = 'damage' | 'heal' | 'buff' | 'debuff'
const spells: Record<Faction, [string, Spell][]> = {
  vale: [
    ['Thorn Volley', 'damage'],
    ['Wild Bloom', 'heal'],
    ['Mending Dew', 'heal'],
    ['Huntress Call', 'buff'],
  ],
  forge: [
    ['War Cry', 'buff'],
    ['Meteor Fall', 'damage'],
    ['Cinder Burst', 'damage'],
    ['Ashen Curse', 'debuff'],
  ],
  tide: [
    ['Calm Waters', 'heal'],
    ['Maelstrom', 'damage'],
    ['Undertow', 'debuff'],
    ['Fountain of Life', 'heal'],
  ],
  veil: [
    ['Shadow Bind', 'debuff'],
    ['Midnight Hunt', 'buff'],
    ['Soul Rend', 'damage'],
    ['Eclipse', 'damage'],
  ],
}
export function ability(f: Faction, k: Kind, ult: boolean) {
  const [name, effect] = spells[f][(k === 'hero2' ? 2 : 0) + (ult ? 1 : 0)]
  const power = effect === 'heal' ? (ult ? 285 : 115) : effect === 'damage' ? (ult ? 200 : 76) : 50
  const description = {
    heal: 'Restore ' + power + ' health to allies.',
    damage: 'Deal ' + power + ' damage to enemies.',
    buff: 'Allies deal 50% more damage for 10s.',
    debuff: 'Enemies deal 50% less damage for 10s.',
  }[effect]
  return {
    name,
    description,
    mana: ult ? 75 : 30,
    cd: ult ? 400 : 100,
    effect,
    power,
    radius: ult ? 4.5 : 3,
    range: 7,
  }
}
