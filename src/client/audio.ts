// Small procedural score. The audio graph is created only after a user gesture.
type Tone = 'click' | 'order' | 'spell' | 'hit' | 'build' | 'level' | 'alert' | 'win' | 'loss'
export const settings = {
  sound: localStorage.sound !== 'off',
  music: localStorage.music === 'on',
  edge: localStorage.edge === 'on',
}
let ctx: AudioContext | undefined,
  bus: GainNode,
  beat = 0,
  lastHit = 0
function note(
  hz: number,
  seconds: number,
  volume: number,
  delay = 0,
  end = hz,
  type: OscillatorType = 'sine',
  music = false,
) {
  if (!ctx) return
  const o = ctx.createOscillator(),
    gain = ctx.createGain(),
    start = ctx.currentTime + delay
  o.type = type
  o.frequency.setValueAtTime(hz, start)
  o.frequency.exponentialRampToValueAtTime(end, start + seconds)
  gain.gain.setValueAtTime(0, start)
  gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.15, seconds * 0.08))
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds)
  o.connect(gain).connect(music ? bus : ctx.destination)
  o.start(start)
  o.stop(start + seconds + 0.01)
}
function phrase() {
  if (!ctx || !settings.music || ctx.state !== 'running') return
  const line = [
    0, 7, 12, 14, 15, 14, 10, 7, -5, 2, 7, 10, 14, 10, 7, 2, -4, 3, 7, 8, 10, 7, 3, 7, -2, 5, 10, 14, 17, 14,
    10, 5,
  ]
  const pitch = 146.83 * 2 ** (line[beat] / 12)
  if (beat % 8 === 0) {
    note(pitch / 2, 6, 0.08, 0, pitch / 2, 'triangle', true)
    note(pitch * 0.75, 5, 0.035, 0, pitch * 0.75, 'sine', true)
  }
  note(pitch, 2.4, 0.049, 0, pitch, 'triangle', true)
  note(pitch * 2, 1.4, 0.008, 0.06, pitch * 2.001, 'sine', true)
  beat = (beat + 1) % line.length
}
export function unlock() {
  if (!window.AudioContext) return
  if (!ctx) {
    ctx = new AudioContext()
    bus = ctx.createGain()
    bus.connect(ctx.destination)
    setInterval(phrase, 550)
  }
  if (ctx.state === 'suspended') void ctx.resume()
}
export function toggle(k: keyof typeof settings) {
  settings[k] = !settings[k]
  localStorage[k] = settings[k] ? 'on' : 'off'
  if (k === 'music' && ctx) {
    bus.gain.value = Number(settings.music)
    phrase()
  }
}
export function sound(t: Tone) {
  if (!settings.sound || !ctx) return
  switch (t) {
    case 'click':
      note(660, 0.12, 0.052, 0, 420, 'triangle')
      break
    case 'order':
      note(340, 0.15, 0.064, 0, 165, 'triangle')
      note(540, 0.15, 0.035, 0.05, 380)
      break
    case 'hit':
      if (performance.now() - lastHit > 240) {
        lastHit = performance.now()
        note(140, 0.14, 0.065, 0, 40, 'triangle')
        note(2400, 0.055, 0.012, 0, 480, 'triangle')
      }
      break
    case 'alert':
      note(296, 0.6, 0.08, 0, 130)
      break
    case 'spell':
      note(330, 0.5, 0.06, 0, 1250)
      note(660, 0.8, 0.03, 0.1, 1200)
      break
    default: {
      const notes = {
        build: [392, 523],
        level: [440, 659, 880],
        win: [293, 440, 587, 740, 880],
        loss: [293, 261, 220, 146],
      }[t]
      notes.forEach((hz, i) => note(hz, 0.9, 0.06, 0.13 * i, hz, 'triangle'))
    }
  }
}
