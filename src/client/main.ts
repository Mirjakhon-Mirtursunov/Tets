import { listenViews } from '../protocol'
import './menu.css'
import './battle.css'
import { io, type Socket } from 'socket.io-client'
import type { Faction, MapId, View, Difficulty } from '../model'
import type { ClientEvents, ServerEvents, Room, Session, Mode } from '../protocol'
import type { Battle } from './battle'
import { $, button as btn, closeModal, modal, modalOpen, notice } from './ui'
import { guide, home, lobby, multiplayer, optionsMenu } from './menu'
import { settings, sound, toggle, unlock } from './audio'

const net: Socket<ServerEvents, ClientEvents> = io({ autoConnect: false })
let session: Session | undefined, room: Room | undefined, view: View | undefined, battle: Battle | undefined
let loading = false,
  inMenu = false,
  modalPage = ''
let faction: Faction = 'vale'
let invited = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? ''
if (invited) history.replaceState({}, '', location.pathname)
try {
  session = JSON.parse(sessionStorage.seat)
} catch {
  session = undefined
}
function status() {
  const el = $('#connection')
  if (el) {
    el.textContent = net.connected ? 'Connected' : 'Connecting…'
    el.classList.toggle('online', net.connected)
  }
  document.body.classList.toggle('offline', !net.connected && !!room)
}
function menu() {
  home()
  status()
  if (invited && !session) {
    multiplayer(invited)
    invited = ''
  }
}
function teardown() {
  battle?.destroy()
  battle = undefined
  view = undefined
  inMenu = false
  modalPage = ''
  closeModal()
  $('#tip').replaceChildren()
}
async function startField() {
  if (loading || battle) return
  loading = true
  try {
    const { Battle } = await import('./battle')
    if (!room || room.phase === 'lobby' || !view) return
    battle = new Battle(view, (cmd) => {
      if (net.connected && !room?.paused) net.emit('order', cmd)
      else notice(room?.paused ? 'Resume to issue orders.' : 'Reconnecting…')
    })
    battle.update(view, room)
    if (room.paused) gameMenu()
  } catch (e) {
    console.error(e)
    notice('Battlefield failed to load. Refresh to reconnect.')
  } finally {
    loading = false
  }
}
net.on('connect', () => {
  status()
  if (session) net.emit('resume', session)
})
net.on('disconnect', () => {
  status()
  if (room) notice('Reconnecting to your seat…')
})
net.on('problem', (msg) => {
  sound('alert')
  notice(msg)
  if (room?.phase === 'lobby') lobby(room, session!.id)
})
net.on('session', (s) => {
  session = s
  sessionStorage.seat = JSON.stringify(s)
  invited = ''
})
net.on('left', (reason) => {
  delete sessionStorage.seat
  session = undefined
  room = undefined
  teardown()
  menu()
  if (reason) notice(reason)
})
net.on('room', (next) => {
  const last = room
  room = next
  if (!session) return
  const me = room.seats.find((s) => s.id === session!.id)
  if (!me) return
  faction = me.faction
  if (!room.solo) localStorage.playerName = me.name
  if (room.phase === 'lobby') {
    if (last?.phase !== 'lobby') teardown()
    lobby(room, session.id)
  } else {
    if (last?.phase === 'lobby') {
      closeModal()
      $('#app').innerHTML = '<div class="screen"><h2 class="panel">Mustering your forces…</h2></div>'
    }
    if (battle && view) battle.room = next
    if (room.paused && !modalOpen() && battle) gameMenu()
    if (last?.phase === 'playing' && next.phase === 'finished') {
      closeModal()
      inMenu = false
    }
    if (last)
      for (const s of room.seats) {
        if (last.seats.find((x) => x.id === s.id)?.online !== s.online)
          notice(s.name + (s.online ? ' reconnected.' : ' disconnected.'))
      }
  }
})
listenViews(net, (v) => {
  view = v
  if (!battle) void startField()
  else if (room) battle.update(v, room)
})
function gameMenu() {
  if (!room || !view) return
  if (view.finished) {
    battle?.results()
    return
  }
  inMenu = true
  modalPage = 'menu'
  if (room.solo && !room.paused) net.emit('pause', true)
  const lost = view.players.find((p) => p.id === view!.me)?.defeated
  modal(
    room.solo ? 'Paused' : 'Battle menu',
    btn('resume', 'Resume', 'Play', 'major primary') +
      btn('score', 'Players', 'UsersRound', 'major') +
      btn('guide', 'How to play', 'BookOpen', 'major') +
      btn('options', 'Settings', 'Settings', 'major') +
      (lost
        ? btn('leave', 'Leave battle', 'ArrowLeft', 'plain')
        : btn('concede', 'Surrender', 'Flag', 'plain')) +
      (room.solo ? '' : '<p>Battle continues while this menu is open.</p>'),
  )
}
function resume() {
  if (room?.solo && room.phase === 'playing' && inMenu) net.emit('pause', false)
  inMenu = false
  modalPage = ''
  closeModal()
}
function close() {
  if (inMenu && modalPage !== 'menu' && !view?.finished) gameMenu()
  else resume()
}
function identity() {
  const name = $<HTMLInputElement>('#name').value.trim()
  if (!name) {
    notice('Enter a commander name.')
    $('#name').focus()
    return
  }
  return { name, faction }
}
async function action(act: string) {
  const [k, val] = act.split(':')
  const id = session?.id ?? -1
  if (
    !net.connected &&
    !['sound', 'full', 'guide', 'options', 'toggle', 'close', 'menu', 'resume', 'score', 'multi'].includes(k)
  ) {
    notice('Waiting for the game server…')
    return
  }
  switch (k) {
    case 'solo':
      net.emit('create', { name: localStorage.playerName || 'Commander', faction, solo: true })
      break
    case 'multi':
      multiplayer()
      break
    case 'host':
    case 'join': {
      const who = identity()
      if (!who) return
      if (k === 'host') net.emit('create', { ...who, solo: false })
      else net.emit('join', { ...who, code: $<HTMLInputElement>('#code').value })
      break
    }
    case 'ai':
      net.emit('addAI', 'normal')
      break
    case 'kick':
      net.emit('kick', +val)
      break
    case 'ready':
      net.emit('ready', !room?.seats.find((s) => s.id === id)?.ready)
      break
    case 'faction':
      net.emit('configure', { id, faction: val as Faction })
      break
    case 'start':
      net.emit('start')
      break
    case 'copy':
      try {
        const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
        await navigator.clipboard.writeText(local ? room!.code : location.origin + '/?room=' + room!.code)
        notice(local ? 'Code copied. Friends need the server’s network address.' : 'Invite link copied.')
      } catch {
        notice('Share room code ' + room!.code)
      }
      break
    case 'leave':
      net.emit('leave')
      break
    case 'close':
      close()
      break
    case 'menu':
      gameMenu()
      break
    case 'resume':
      resume()
      break
    case 'guide':
      if (room?.solo && room.phase === 'playing' && !inMenu) {
        inMenu = true
        net.emit('pause', true)
      }
      modalPage = 'guide'
      guide(faction)
      break
    case 'options':
      modalPage = 'options'
      optionsMenu()
      break
    case 'toggle':
      toggle(val as keyof typeof settings)
      battle?.field.edgePan(settings.edge)
      optionsMenu()
      if (!room) menu()
      break
    case 'sound':
      toggle('sound')
      menu()
      break
    case 'full':
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await document.documentElement.requestFullscreen()
      } catch {
        notice('Fullscreen unavailable in this browser.')
      }
      break
    case 'score':
      modalPage = 'score'
      battle?.results()
      break
    case 'concede':
      modalPage = 'concede'
      modal(
        'Surrender?',
        '<p>Your forces will withdraw and your buildings will fall.</p>' +
          btn('surrender', 'Surrender', 'Flag', 'major') +
          btn('close', 'Go back', 'ArrowLeft', 'plain'),
      )
      break
    case 'surrender':
      closeModal()
      inMenu = false
      net.emit('surrender')
      break
    case 'rematch':
      net.emit('rematch')
      break
    default:
      battle?.action(k, val)
  }
}
document.addEventListener('fullscreenchange', () => {
  if (!room) menu()
  if (modalPage === 'options' && modalOpen()) optionsMenu()
})
document.addEventListener('pointerdown', unlock)
document.addEventListener('click', (e) => {
  const b = (e.target as Element)?.closest<HTMLButtonElement>('button[data-act]')
  if (!b) return
  sound('click')
  void action(b.dataset.act!)
})
document.addEventListener('change', (e) => {
  const input = e.target as HTMLSelectElement
  if (!(input instanceof HTMLSelectElement)) return
  const id = Number(input.closest<HTMLElement>('[data-id]')?.dataset.id)
  if (input.id === 'mode') net.emit('setup', { mode: input.value as Mode })
  else if (input.id === 'map') net.emit('setup', { map: input.value as MapId })
  else if (input.className === 'difficulty')
    net.emit('configure', { id, difficulty: input.value as Difficulty })
  else if (input.className === 'team') net.emit('configure', { id, team: +input.value })
  else if (input.className === 'faction') net.emit('configure', { id, faction: input.value as Faction })
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (modalOpen()) close()
    else if (battle && !battle.cancel()) gameMenu()
    else if (room?.phase === 'lobby') void action('leave')
    return
  }
  if (e.target instanceof HTMLInputElement) {
    if (e.key === 'Enter') void action($<HTMLInputElement>('#code')?.value ? 'join' : 'host')
    return
  }
  if (!modalOpen() && battle && !e.repeat) battle.key(e)
})
menu()
net.connect()
