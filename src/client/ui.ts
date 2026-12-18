import {
  Swords,
  UsersRound,
  BookOpen,
  Settings,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  ArrowLeft,
  X,
  Copy,
  Plus,
  Minus,
  Check,
  Crown,
  Shield,
  Coins,
  Trees,
  Castle,
  Pickaxe,
  Hammer,
  BowArrow,
  Sword,
  Footprints,
  Octagon,
  ShieldCheck,
  Repeat,
  WandSparkles,
  Flame,
  Heart,
  Gem,
  FlaskConical,
  Store,
  ArrowUpCircle,
  Sparkles,
  Clock,
  Menu,
  Pause,
  Play,
  Flag,
  Eye,
  CircleHelp,
  Crosshair,
  Zap,
  UserRound,
  ScrollText,
  Hand,
  Axe,
  Hourglass,
  CircleDot,
  Mountain,
} from 'lucide'
import { BUILDINGS, UNITS, FACTIONS } from '../catalog'
import type { Faction, Kind } from '../model'
export const icons = {
  Swords,
  UsersRound,
  BookOpen,
  Settings,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  ArrowLeft,
  X,
  Copy,
  Plus,
  Minus,
  Check,
  Crown,
  Shield,
  Coins,
  Trees,
  Castle,
  Pickaxe,
  Hammer,
  BowArrow,
  Sword,
  Footprints,
  Octagon,
  ShieldCheck,
  Repeat,
  WandSparkles,
  Flame,
  Heart,
  Gem,
  FlaskConical,
  Store,
  ArrowUpCircle,
  Sparkles,
  Clock,
  Menu,
  Pause,
  Play,
  Flag,
  Eye,
  CircleHelp,
  Crosshair,
  Zap,
  UserRound,
  ScrollText,
  Hand,
  Axe,
  Hourglass,
  CircleDot,
  Mountain,
}
export type Icon = keyof typeof icons
const cache = new Map<Icon, string>()
export function icon(key: Icon) {
  if (!cache.has(key))
    cache.set(
      key,
      '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' +
        icons[key]
          .map(
            ([tag, attrs]) =>
              '<' +
              tag +
              ' ' +
              Object.entries(attrs)
                .map(([a, b]) => a + '="' + b + '"')
                .join(' ') +
              '/>',
          )
          .join('') +
        '</svg>',
    )
  return cache.get(key)!
}
export const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!
export const esc = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
export const fmt = (time: number) =>
  [Math.floor(time / 600), Math.floor(time / 10) % 60].map((n) => String(n).padStart(2, '0')).join(':')

export function button(action: string, label: string, glyph?: Icon, style = '', hint = '') {
  return (
    '<button data-act="' +
    action +
    '" class="' +
    style +
    '" ' +
    (hint ? 'aria-label="' + esc(hint) + '" title="' + esc(hint) + '"' : '') +
    '>' +
    (glyph ? icon(glyph) : '') +
    (label ? '<span>' + label + '</span>' : '') +
    '</button>'
  )
}
const sprites: Kind[] = [...BUILDINGS, ...UNITS, 'monster', 'merchant', 'mine', 'tree']
export const art = (f: Faction, k: Kind) => {
  const i = sprites.indexOf(k),
    h = k === 'hero1' || k === 'hero2'
  const col = h ? FACTIONS.indexOf(f) / 3 : (i % 6) / 5,
    row = h ? +(k === 'hero2') : Math.floor(i / 6) / 2
  return (
    '<i class="art" style="background-image:url(/art/' +
    (h ? 'heroes' : f) +
    '.webp);background-size:' +
    (h ? '400% 200%' : '600% 300%') +
    ';background-position:' +
    100 * col +
    '% ' +
    100 * row +
    '%"></i>'
  )
}
let toast: ReturnType<typeof setTimeout>
export function notice(msg: string) {
  clearTimeout(toast)
  $('#notice').textContent = msg
  toast = setTimeout(() => ($('#notice').textContent = ''), 3300)
}
export function modal(title: string, body: string, wide = false) {
  $('#modal').innerHTML =
    '<div class="shade"><section class="panel dialog ' +
    (wide ? 'wide' : '') +
    '">' +
    button('close', '', 'X', 'square close', 'Close') +
    '<h2>' +
    title +
    '</h2>' +
    body +
    '</section></div>'
}
export const closeModal = () => $('#modal').replaceChildren()
export const modalOpen = () => !!$('#modal').childElementCount
