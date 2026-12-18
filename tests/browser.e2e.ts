/**
 * End-to-end production smoke test using only player-facing controls.
 * Build first. Eight separate browser contexts have isolated session storage.
 * No game debug API, simulated WebSocket messages or privileged commands.
 */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { chromium, type Page } from 'playwright'
import sirv from 'sirv'
import { attachMatches } from '../src/server/matches'

assert(existsSync('dist/index.html'), 'Run npm run build before the browser tests.')
const http = createServer(sirv('dist'))
const engine = attachMatches(http)
http.listen(0, '127.0.0.1')
await once(http, 'listening')
const url = 'http://127.0.0.1:' + (http.address() as AddressInfo).port
const browser = await chromium
  .launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true })
  .catch(async (error) => {
    await engine.close()
    throw error
  })
const pages: Page[] = [],
  errors: string[] = []
async function player(i: number) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(20000)
  pages[i] = page
  page.on('pageerror', (e) => errors.push('Page ' + i + ' · ' + e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push('Console ' + i + ' · ' + msg.text())
  })
  return page
}
const action = (p: Page, key: string) => p.locator(`button[data-act="${key}"]`)
const click = (p: Page, key: string) => action(p, key).click()
const ready = async (p: Page) => {
  await p.locator('#connection.online').waitFor()
}
const canvas = async (p: Page) => {
  await p.locator('#field canvas[aria-label="Battlefield"]').waitFor()
  await p.locator('#resources').getByText('Tier 1').waitFor()
  await p.locator('#time').filter({ hasNotText: '00:00' }).waitFor()
}
const snap = async (p: Page, name: string) => {
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}
async function withdraw(p: Page) {
  await click(p, 'menu')
  await click(p, 'concede')
  await click(p, 'surrender')
}
async function selectLodge(p: Page) {
  // Wait for the first rendered frame with the construction site, not just
  // the network tick confirming the order.
  await p.mouse.move(312, 352)
  await p.locator('#hint').filter({ hasText: 'Hunting Lodge ·' }).waitFor()
  await p.mouse.click(312, 352)
}
async function solo(p: Page) {
  await p.goto(url)
  await ready(p)
  await snap(p, 'title')
  await click(p, 'guide')
  await p.locator('.guide').waitFor()
  await click(p, 'close')
  await click(p, 'options')
  await click(p, 'toggle:music')
  await click(p, 'close')
  await click(p, 'solo')
  await p.locator('select.difficulty').selectOption('easy')
  await click(p, 'start')
  await canvas(p)
  await p.mouse.move(100, 340)
  await snap(p, 'opening')
  await click(p, 'train:worker')
  await p.locator('.progress').waitFor()
  await click(p, 'cancel')
  await p.locator('.progress').waitFor({ state: 'detached' })
  await p.keyboard.press('w')
  await click(p, 'build:barracks')
  await p.locator('#hint').getByText('Build Hunting Lodge', { exact: false }).waitFor()
  // Clear ground to the left of the starting hall. No camera movement yet.
  await p.mouse.click(312, 369)
  await p
    .locator('#info')
    .getByText(/Worker · build/i)
    .waitFor()
  await selectLodge(p)
  await p
    .locator('#info')
    .getByText(/Building · /)
    .waitFor()
  await snap(p, 'foundation')
  await p.keyboard.press('f')
  await p.keyboard.press('Control+1')
  await p.keyboard.press('F1')
  await p.keyboard.press('q')
  await p.mouse.click(620, 360)
  await p.locator('[data-act="order:skill"] strong').waitFor()
  await p.keyboard.press('1')
  await p
    .locator('#info')
    .getByText(/3 selected/)
    .waitFor()
  await p.keyboard.press('h')
  await p.keyboard.press('p')
  await p.mouse.click(720, 391)
  await p.keyboard.press('s')
  await p.keyboard.press('Space')
  await selectLodge(p)
  await action(p, 'train:ranged').waitFor()
  await click(p, 'train:ranged')
  await p.locator('.progress').waitFor()
  await p.mouse.move(980, 290)
  await snap(p, 'production')
  await p.reload()
  await click(p, 'resume')
  await canvas(p)
  await click(p, 'menu')
  const time = await p.locator('#time').innerText()
  await p.waitForTimeout(1250)
  assert.equal(await p.locator('#time').innerText(), time)
  await click(p, 'resume')
  await withdraw(p)
  await p.getByRole('heading', { name: 'Defeat' }).waitFor()
  await click(p, 'leave')
  await ready(p)
  console.log(
    'Solo passed · building, queue, cancel, spell cooldown, control group, pause, reload, surrender',
  )
}
async function friends(host: Page) {
  await click(host, 'multi')
  await host.fill('#name', 'North')
  await click(host, 'host')
  const code = await action(host, 'copy').innerText()
  assert.match(code, /^[A-Z0-9]{6}$/)
  await host.locator('#mode').selectOption('teams')
  await host.locator('select.team').first().waitFor()
  const others = await Promise.all(Array.from({ length: 7 }, (_, i) => player(i + 1)))
  await Promise.all(
    others.map(async (p, i) => {
      await p.goto(url + '/?room=' + code)
      await p.locator('#name').fill('Guest ' + (i + 1))
      await ready(p)
      await click(p, 'join')
      await action(p, 'ready').waitFor()
    }),
  )
  await host.locator('.seat').nth(7).waitFor()
  const factions = ['vale', 'forge', 'tide', 'veil']
  for (const [i, p] of others.entries()) {
    const f = factions[(i + 1) % 4]
    await click(p, 'faction:' + f)
    await p.locator(`[data-act="faction:${f}"][aria-pressed="true"]`).waitFor()
  }
  await Promise.all(others.map((p) => click(p, 'ready')))
  await host.locator('.seat .ready').nth(7).waitFor()
  await snap(host, 'lobby8')
  await click(host, 'start')
  await Promise.all(pages.map(canvas))
  await Promise.all(
    pages.map(async (p) => {
      await click(p, 'train:worker')
      await p.locator('.progress').waitFor()
      await p.keyboard.press('f')
      await p.keyboard.press('a')
      await p.locator('#mini').click()
    }),
  )
  console.log('Eight contexts joined · each recruited and issued attack-move')
  await others[2].reload()
  await canvas(others[2])
  await host.reload()
  await canvas(host)
  await click(host, 'score')
  assert.equal(await host.locator('tbody tr').count(), 8)
  await host.getByRole('button', { name: 'Return' }).click()
  const enemies = await Promise.all(
    others.map(async (p) => {
      await click(p, 'score')
      const team = await p.locator('tbody tr').filter({ hasText: '(you)' }).locator('td').nth(1).innerText()
      await p.keyboard.press('Escape')
      return team === '2' ? withdraw(p).then(() => true) : false
    }),
  )
  assert.equal(enemies.filter(Boolean).length, 4)
  await host.getByRole('heading', { name: 'Victory' }).waitFor()
  await Promise.all(pages.map((p) => p.locator('.scores tbody tr').nth(7).waitFor()))
  await snap(host, 'victory')
  await click(host, 'rematch')
  await Promise.all(pages.map((p) => p.locator('.seat').nth(7).waitFor()))
  await Promise.all(others.slice(1).map((p) => click(p, 'leave')))
  await host.locator('.seat').nth(2).waitFor({ state: 'detached' })
  await host.locator('#mode').selectOption('coop')
  await host.locator('select.team').first().waitFor({ state: 'detached' })
  await click(host, 'ai')
  await host.locator('select.difficulty').waitFor()
  await click(others[0], 'ready')
  await host.locator('.seat .ready').nth(1).waitFor()
  await click(host, 'start')
  await Promise.all([host, others[0]].map(canvas))
  await withdraw(others[0])
  await others[0].getByRole('heading', { name: 'Eliminated' }).waitFor()
  await withdraw(host)
  await host.getByRole('heading', { name: 'Defeat' }).waitFor()
  console.log('Team battle passed · seat recovery, results, rematch and co-op against AI')
}
// Real-time two-player match, allowed to end only by destroying the last hall.
async function conquest(host: Page) {
  const guest = await player(1)
  await host.goto(url)
  await ready(host)
  await click(host, 'multi')
  await host.fill('#name', 'Rowan')
  await click(host, 'host')
  await host.selectOption('#map', 'crossroads')
  await host.locator('.roster').getByText(/1\/2/).waitFor()
  const code = await action(host, 'copy').innerText()
  await guest.goto(url)
  await ready(guest)
  await click(guest, 'multi')
  await guest.fill('#name', 'Sable')
  await guest.fill('#code', code)
  await click(guest, 'join')
  await click(guest, 'faction:veil')
  await guest.locator('[aria-label="Umbral Host"][aria-pressed="true"]').waitFor()
  await click(guest, 'ready')
  await host.locator('.seat .ready').nth(1).waitFor()
  await click(host, 'start')
  await Promise.all([host, guest].map(canvas))
  const issueAt = async (p: Page, key: string, y: number) => {
    await p.keyboard.press(key)
    const box = (await p.locator('#mini').boundingBox())!
    await p.mouse.click(box.x + box.width * 0.5, box.y + box.height * y)
  }
  await host.keyboard.press('w')
  await click(host, 'build:barracks')
  await host.mouse.click(312, 369)
  await host
    .locator('#info')
    .getByText(/Worker · build/i)
    .waitFor()
  await selectLodge(host)
  await action(host, 'train:ranged').waitFor()
  for (let i = 0; i < 3; i++) await click(host, 'train:ranged')
  await host
    .locator('.progress')
    .getByText(/Queue 3/)
    .waitFor()
  await host.keyboard.press('F1')
  await issueAt(host, 'm', 0.51)
  await click(host, 'shop')
  const blade = host.locator('[data-act="buy:blade"]:not(.locked)')
  await blade.waitFor({ timeout: 30000 })
  await blade.click()
  await host.locator('.items [data-tip*="Oathblade"]').waitFor()
  await click(host, 'buy:orb')
  await click(host, 'sell:orb')
  await action(host, 'sell:orb').waitFor({ state: 'detached' })
  await click(host, 'shop')
  await host.keyboard.press('F1')
  await host.mouse.move(811, 310)
  await snap(host, 'merchant')
  await host.keyboard.press('Space')
  await selectLodge(host)
  await action(host, 'train:ranged').waitFor()
  await host.locator('.progress').waitFor({ state: 'detached', timeout: 32000 })
  await host.keyboard.press('f')
  await host
    .locator('#info')
    .getByText(/6 selected/)
    .waitFor()
  await issueAt(host, 'a', 0.8)
  await host.locator('#mini').click()
  await host.mouse.move(853, 285)
  await host.waitForTimeout(8000)
  await snap(host, 'march')
  await guest.keyboard.press('F1')
  await guest.mouse.move(135, 269)
  await guest.waitForTimeout(3200)
  await snap(guest, 'defense')
  await guest.keyboard.press('Space')
  await guest.locator('#info .portrait').filter({ hasNotText: '1800 / 1800' }).waitFor({ timeout: 50000 })
  await snap(guest, 'siege')
  await host.getByRole('heading', { name: 'Victory' }).waitFor({ timeout: 65000 })
  await guest.getByRole('heading', { name: 'Defeat' }).waitFor()
  assert.equal(await host.locator('tbody tr').first().locator('td').nth(5).innerText(), '1')
  await snap(host, 'conquest')
  console.log('Conquest passed · merchant, equipment, reinforcement, combat and last-hall victory')
}

try {
  const host = await player(0)
  if (process.argv.includes('--conquest')) await conquest(host)
  else {
    await solo(host)
    await friends(host)
  }
  assert.deepEqual(errors, [])
  console.log('Browser QA passed on ' + browser.version())
} catch (e) {
  console.error(errors)
  for (const [i, p] of pages.entries()) {
    if (!p || p.isClosed()) continue
    console.error(i, (await p.locator('body').innerText()).slice(-460))
    await snap(p, 'failed-' + i)
  }
  throw e
} finally {
  await browser.close()
  await engine.close()
}
