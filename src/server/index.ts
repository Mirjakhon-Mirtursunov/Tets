import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { networkInterfaces } from 'node:os'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import sirv from 'sirv'
import { attachMatches } from './matches'

const args = process.argv.slice(2)
const dev = args.includes('--dev')
function flag(name: string) {
  const index = args.indexOf(name)
  const next = args[index + 1]
  if (index >= 0) return next && !next.startsWith('--') ? next : ''
  return args.find((a) => a.startsWith(name + '='))?.slice(name.length + 1)
}

const port = Number(flag('--port') ?? process.env.PORT ?? (dev ? 5173 : 3000))
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be 1–65535.')
const host = flag('--host') ?? process.env.HOST ?? (dev ? '127.0.0.1' : '0.0.0.0')

const http = createServer()
if (dev) {
  const { createServer: createViteServer } = await import('vite')
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: { server: http, path: '/__vite' } },
    appType: 'spa',
  })
  http.on('request', vite.middlewares)
} else {
  const dist = resolve('dist')
  if (!existsSync(resolve(dist, 'index.html'))) throw new Error('Run npm run build before npm start.')
  http.on('request', sirv(dist, { etag: true, gzip: true, brotli: true }))
}

attachMatches(http)
http.listen(port, host || '0.0.0.0', () => {
  const local = !host || host === '0.0.0.0' ? '127.0.0.1' : host
  console.log(`Crownfall at http://${local}:${port} (listening on ${host || '0.0.0.0'})`)
  if (host === '0.0.0.0' || !host) {
    for (const entry of Object.values(networkInterfaces()).flat()) {
      if (entry?.family === 'IPv4' && !entry.internal)
        console.log(`Network address: http://${entry.address}:${port}`)
    }
  }
  if (args.includes('--open') && process.platform === 'darwin') {
    execFile('open', [`http://127.0.0.1:${port}`], (error) => {
      if (error) console.log('Open the local address above in your browser.')
    })
  }
})
