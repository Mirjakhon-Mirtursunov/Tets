// Shared wire format. Positions are tile centres in a continuous square grid.
// Player IDs are seat indices 0..7. Entity IDs are positive, owner -1 is neutral.
export type Faction = 'vale' | 'forge' | 'tide' | 'veil'
export type MapId = 'crossroads' | 'narrows' | 'basin'
export type Difficulty = 'easy' | 'normal' | 'hard'
export type Point = { x: number; y: number }
export type Participant = { id: number; name: string; faction: Faction; team: number; ai?: Difficulty }
export type MatchConfig = { map: MapId; players: Participant[] }
export type Building = 'hall' | 'house' | 'barracks' | 'spire' | 'tower' | 'workshop'
export type Unit = 'worker' | 'melee' | 'ranged' | 'mage' | 'siege' | 'flyer' | 'hero1' | 'hero2'
export type Kind = Unit | Building | 'mine' | 'tree' | 'monster' | 'merchant'
export type Tech = 'tier' | 'arms' | 'armor' | 'unique'
export type Item = 'blade' | 'heart' | 'orb' | 'potion'
export type Task = { kind: Unit | Tech; remaining: number; total: number }
export type Stats = {
  kills: number
  losses: number
  gold: number
  timber: number
  trained: number
  razed: number
}
export interface Player extends Participant {
  gold: number
  timber: number
  pop: number
  cap: number
  tier: number
  tech: Tech[]
  defeated: boolean
  stats: Stats
  fallen: Unit[]
}
export type Hero = {
  level: number
  xp: number
  next: number
  mana: number
  maxMana: number
  skillCD: number
  ultCD: number
  items: Item[]
}
export interface Entity extends Point {
  id: number
  owner: number
  kind: Kind
  hp: number
  maxHp: number
  order?: string
  target?: number
  destination?: Point
  queue?: Task[]
  // Fraction complete when under construction, absent when built.
  progress?: number
  hero?: Hero
  amount?: number
  buff?: number
  debuff?: number
}
export type Terrain = 'grass' | 'water' | 'rock' | 'sand' | 'bridge'
export type Board = { id: MapId; size: number; tiles: Terrain[]; spawns: Point[] }
export type Effect = Point & {
  type: 'hit' | 'shot' | 'spell' | 'heal' | 'death' | 'build' | 'level' | 'siege'
  from?: Point
  owner: number
}
export interface View {
  tick: number
  me: number
  players: Player[]
  entities: Entity[]
  board: Board
  fog: number[]
  effects: Effect[]
  finished: boolean
  winner?: number // winning team
}
export type Action =
  'move' | 'attack' | 'patrol' | 'hold' | 'stop' | 'gather' | 'repair' | 'skill' | 'ultimate' | 'smart'
export type Command =
  | { type: Action; ids: number[]; pos?: Point; target?: number }
  | { type: 'build'; ids: number[]; kind: Building; pos: Point }
  | { type: 'train'; id: number; kind: Unit }
  | { type: 'research'; id: number; tech: Tech }
  | { type: 'cancel'; id: number }
  | { type: 'buy' | 'sell' | 'use'; id: number; item: Item }
  | { type: 'surrender' }
