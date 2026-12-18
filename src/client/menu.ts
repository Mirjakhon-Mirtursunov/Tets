import { COLORS, FACTIONS, houses, spec } from '../catalog'
import type { Faction } from '../model'
import type { Room } from '../protocol'
import { MAPS, makeMap } from '../sim/maps'
import { settings } from './audio'
import { $, art, button as btn, esc, icon, modal } from './ui'

export function home() {
  $('#app').innerHTML = `<div class="home">
   <div class="sparks">${Array.from({ length: 30 }, (_, i) => `<i style="left:${(i * 31) % 99}%;--s:${7 + (i % 11)}s;animation-delay:-${(i * 9) % 17}s"></i>`).join('')}</div>
   <header class="tools">${btn('sound', '', settings.sound ? 'Volume2' : 'VolumeX', 'square', 'Toggle sound effects')}${btn('full', '', document.fullscreenElement ? 'Minimize' : 'Maximize', 'square', 'Fullscreen')}</header>
   <div class="mainmenu">
    <div class="emblem"><span></span><img alt="" src="/crown.svg"><span></span></div>
    <h1>Crownfall</h1>
    <div class="subtitle">War of the Four Houses</div>
    <nav>
     ${btn('solo', 'Skirmish', 'Swords', 'major primary')}
     ${btn('multi', 'Multiplayer', 'UsersRound', 'major')}
     <div class="rule"><i></i></div>
     <div class="extras">${btn('guide', 'How to play', 'BookOpen', 'plain')}<div></div>${btn('options', 'Settings', 'Settings', 'plain')}</div>
    </nav>
   </div>
   <footer><span id="connection"></span><span>v1.0.0</span></footer>
 </div>`
}

export function multiplayer(code = '') {
  modal(
    'Multiplayer',
    `<p>Host a private battle or enter a friend’s room code.</p>
    <label>Commander name<input id="name" maxlength="24" autocomplete="off" placeholder="Your name" value="${esc(localStorage.playerName ?? '')}"></label>
    ${btn('host', 'Create private room', 'Crown', 'major primary')}
    <div class="rule">or</div>
    <div class="join"><input id="code" maxlength="6" aria-label="Room code" value="${esc(code)}" autocomplete="off" placeholder="Room code">${btn('join', 'Join room', 'Shield', 'major')}</div>`,
  )
  $<HTMLInputElement>(localStorage.playerName ? '#code' : '#name').focus()
}

const modes = { ffa: 'Free-for-all', teams: 'Team battle', coop: 'Co-op vs AI' }
function options(values: string[], chosen: string, labels: string[] = values) {
  return values
    .map((v, i) => `<option value="${v}" ${v === chosen ? 'selected' : ''}>${labels[i]}</option>`)
    .join('')
}
function mapPreview(r: Room) {
  const canvas = $<HTMLCanvasElement>('#preview'),
    ctx = canvas.getContext('2d')!
  const { tiles, size, spawns } = makeMap({ map: r.map, players: r.seats })
  canvas.width = canvas.height = size * 4
  const palette = { grass: '#778961', rock: '#625e55', sand: '#be9d67', water: '#26556a', bridge: '#c4824d' }
  tiles.forEach((t, i) => {
    ctx.fillStyle = palette[t]
    ctx.fillRect((i % size) * 4, Math.floor(i / size) * 4, 4, 4)
  })
  for (const seat of r.seats) {
    const { x, y } = spawns[seat.id]
    ctx.fillStyle = COLORS[seat.id]
    ctx.strokeStyle = '#fff4c6'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(4 * x + 2, 4 * y + 2, size * 0.115, 0, 2 * Math.PI)
    ctx.fill()
    ctx.stroke()
  }
}

export function lobby(r: Room, id: number) {
  const host = r.host === id,
    me = r.seats.find((s) => s.id === id)!,
    f = me.faction
  const map = MAPS.find((m) => m.id === r.map)!
  const canStart =
    r.seats.length >= 2 &&
    new Set(r.seats.map((s) => s.team)).size > 1 &&
    r.seats.every((s) => s.online && s.ready)
  const disable = host ? '' : 'disabled'
  const teamNumbers = Array.from({ length: 8 }, (_, i) => String(i + 1))
  $('#app').innerHTML = `<div class="screen"><section class="panel lobby">
   <header>${btn('leave', 'Back', 'ArrowLeft', 'plain')}<h2>${r.solo ? 'Skirmish' : 'Private Room'}</h2>
   ${r.solo ? btn('guide', 'Guide', 'BookOpen', 'plain') : btn('copy', r.code, 'Copy', 'code', 'Copy invitation')}</header>
   <div class="setup">
    <aside><h3>Choose your house</h3>
     <div class="houses">${FACTIONS.map((k) => `<button data-act="faction:${k}" aria-label="${houses[k].name}" aria-pressed="${f === k}" title="${houses[k].name}">${art(k, 'hero1')}</button>`).join('')}</div>
     <h2 style="color:${houses[f].color}">${houses[f].name}</h2>
     <small>${houses[f].style}</small><p>${houses[f].gift}</p>
     <div class="portraits">${art(f, 'hero1')}${art(f, 'hero2')}<span>${spec(f, 'hero1').name} &amp; ${spec(f, 'hero2').name}<br><small>House heroes</small></span></div>
     <div class="inset"><b>${icon('Sparkles')} ${houses[f].tech}</b><p>${houses[f].benefit}</p></div>
    </aside>
    <section class="seats">
     <div class="mapconfig"><canvas id="preview" title="Starting positions"></canvas>
     <div><label>Battlefield<select id="map" ${disable}>${options(
       MAPS.map((m) => m.id),
       r.map,
       MAPS.map((m) => m.name + ' · ' + m.maxPlayers + ' players'),
     )}</select></label>
     <label>Mode<select id="mode" ${disable}>${options(Object.keys(modes), r.mode, Object.values(modes))}</select></label></div></div>
     <div class="roster"><h3>Players · ${r.seats.length}/${map.maxPlayers}</h3>
     ${host && r.seats.length < map.maxPlayers ? btn('ai', 'Add AI', 'Plus', 'plain') : ''}</div>
     <div class="rosterlist">${r.seats
       .map(
         (s) => `<div class="seat" data-id="${s.id}">
       <span class="dot" style="color:${COLORS[s.id]}"></span><strong title="${esc(s.name)}">${esc(s.name)}${s.id === id ? ' (you)' : ''}</strong>
       ${
         host && s.ai
           ? `<select class="faction" aria-label="AI house">${options(
               FACTIONS,
               s.faction,
               FACTIONS.map((h) => houses[h].name),
             )}</select>`
           : `<span>${houses[s.faction].name}</span>`
       }
       ${
         r.mode === 'teams' && (host || s.id === id)
           ? `<select class="team" aria-label="Team">${options(
               teamNumbers,
               String(s.team),
               teamNumbers.map((t) => 'Team ' + t),
             )}</select>`
           : `<span>${r.mode === 'ffa' ? 'Solo' : 'Team ' + s.team}</span>`
       }
       ${host && s.ai ? `<select class="difficulty" aria-label="Difficulty">${options(['easy', 'normal', 'hard'], s.ai, ['Easy', 'Normal', 'Hard'])}</select>` : `<span class="${s.ready && s.online ? 'ready' : ''}">${!s.online ? 'Offline' : s.ai ? 'AI · ' + s.ai : s.id === r.host ? 'Host' : s.ready ? 'Ready' : 'Waiting'}</span>`}
       ${host && s.id !== id ? btn('kick:' + s.id, '', 'X', 'plain', 'Remove ' + s.name) : ''}
     </div>`,
       )
       .join('')}</div>
    </section>
   </div>
   <div class="bottom"><span>${!host ? 'Ready up when your house is chosen.' : r.seats.length === map.maxPlayers && r.seats.length < 8 ? 'Select a larger map to add players.' : r.mode === 'coop' ? 'Humans fight as one team against the AI.' : r.solo ? 'Destroy every rival headquarters to win.' : 'Share the room code with your friends.'}</span>
     ${host ? btn('start', 'Start battle', 'Swords', 'major primary') : btn('ready', me.ready ? 'Unready' : 'Ready', 'Check', 'major primary')}</div>
  </section></div>`
  if (host) $('button[data-act="start"]').classList.toggle('waiting', !canStart)
  mapPreview(r)
}

export function guide(f: Faction) {
  const name = (k: Parameters<typeof spec>[1]) => spec(f, k).name
  modal(
    'How to play',
    `<div class="guide">
 <section><h3>${icon('Castle')} Build your base</h3>
 <p>Protect your headquarters. Destroy the last completed headquarters of every enemy team to win.</p>
 <p>Your four workers start gathering. Select one with <kbd>W</kbd>, then choose <b>${name('barracks')}</b> and click open ground. Assign extra workers with a right-click to finish faster.</p>
 <p>Train troops there. Build a <b>${name('house')}</b> for 10 more population. Upgrade your headquarters for magic, siege weapons and a second hero at tier 2, then flying units at tier 3.</p>
 <h3>${icon('Crown')} Command heroes</h3>
 <p>Slay ogres for gold and experience. Use <kbd>Q</kbd> to aim a spell, or <kbd>R</kbd> for an ultimate at level 3. Trade equipment at the center merchant. Revive fallen heroes at your headquarters.</p>
 <p>Colored diamonds on the minimap mark unscouted enemy starting positions.</p></section>
 <section><h3>${icon('Swords')} Field controls</h3>
 ${[
   ['Left-click / drag', 'Select one / many'],
   ['Shift + click', 'Change selection'],
   ['Right-click', 'Move, attack, gather or repair'],
   ['A + click', 'Attack along a route'],
   ['P / H / S', 'Patrol, hold or stop'],
   ['Ctrl or ⌘ + 1–9', 'Save a control group'],
   ['1–9 / twice', 'Recall / center group'],
   ['W / F / Space', 'Worker / army / base'],
   ['F1 / F2', 'Focus heroes'],
   ['Arrows / middle drag', 'Pan camera'],
   ['Scroll', 'Zoom'],
   ['Minimap', 'Navigate or right-click to order'],
   ['Esc', 'Cancel targeting or open menu'],
 ]
   .map(([key, value]) => `<div><b>${key}</b><span>${value}</span></div>`)
   .join('')}
 </section></div>`,
    true,
  )
}

export function optionsMenu() {
  modal(
    'Settings',
    Object.entries({ sound: 'Sound effects', music: 'Music', edge: 'Edge scrolling' })
      .map(
        ([key, label]) =>
          `<div class="setting">${label}${btn('toggle:' + key, settings[key as keyof typeof settings] ? 'On' : 'Off', settings[key as keyof typeof settings] ? 'Check' : 'Minus', 'switch')}</div>`,
      )
      .join('') +
      btn('full', document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen', 'Maximize', 'major'),
  )
}
