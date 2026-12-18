# Hosting Crownfall for friends

One host runs a Node process. It serves the browser game and runs every match, including solo skirmishes. Players only need a current desktop browser and the host's URL. Lobby codes are private invitations. There's no account or public room listing.

## Run on this machine

**Mac shortcuts.** With Node and npm installed, open `Play Crownfall.command` to listen on loopback only. Open `Host on LAN.command` on a trusted network to start a separate match server on port 3001. The LAN shortcut listens on all interfaces. Share the network address printed by that second terminal and create the lobby there. Use a reachable address ending in `:3001`. The two processes have separate lobbies. Both shortcuts run the production build before starting, and reuse an existing Crownfall server on their own port when possible.

Install Node.js 22.12 or newer and npm on the host. Run these commands from the repository root.

```sh
npm ci
npm run build
npm start
```

Open [the local game](http://127.0.0.1:3000). To invite friends on the same network, give them the host's LAN address and port, for example `http://192.168.1.25:3000`. Replace the example IP with the host's actual address. Allow inbound TCP on that port for your private network. Keep the terminal open. Ctrl+C ends all rooms.

For local development, run `npm run dev` after `npm ci`. Open [the development game](http://127.0.0.1:5173). Vite handles client changes. Restart the process for server or simulation changes. Keep the development server local.

| Command | Default bind address | Default port |
| --- | --- | --- |
| `npm start` | `0.0.0.0` | 3000 |
| `npm run dev` | `127.0.0.1` | 5173 |
| `Play Crownfall.command` | `127.0.0.1` | 3000 |
| `Host on LAN.command` | `0.0.0.0` | 3001 |

Set `HOST` and `PORT` in the process environment to override these values. Command-line arguments take priority. For example, `npm start -- --host 127.0.0.1 --port 8080` listens only on the host's loopback address.

## Play across the internet

Use a single always-on Node host accessible to your group over HTTPS. A private network connecting your friends also works. For a managed Node service, set the build command to `npm ci && npm run build` and the start command to `npm start`. Install dev dependencies during build. Use the platform's assigned `PORT`. Keep one running instance with WebSocket support. Static-only hosting such as GitHub Pages cannot run this simulation.

For a self-managed server, build the project and run `npm start -- --host 127.0.0.1` behind a TLS reverse proxy. Forward the whole site to that process, including `/socket.io/`. Preserve the original Host header, allow WebSocket upgrades and HTTP long polling, and use a proxy timeout of at least 60 seconds. For example, a Caddyfile for an existing domain pointing to your server can be as small as the following. Replace the example domain.

```
game.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

The app expects to be served at the domain root. No separate frontend origin, database or shared storage is needed. For a private group, restrict access to trusted players at the network or proxy level. Anyone who can open the site can create a room. Anyone with a room code can join an open multiplayer lobby.

## Start a match

1. The host creates a multiplayer lobby and shares its code with friends using the same server URL.
2. Choose a map with enough seats. Amber Vale fits two, Sunken Ford fits four, and The Broken Crown fits eight. AI and people use the same seat pool.
3. Free-for-all gives every seat its own team. Team battles allow any combination of allies and enemies. Co-op puts all humans on one team and all bots on the other, so add at least one bot.
4. Have guests ready up after the last configuration change. The host starts the match. Once play starts, only returning players can reclaim their seats.
5. After a match, the host can return the group to the lobby. Guests ready up again before the next match.

## Connection and recovery

- Each browser tab receives a private reconnect token. Keep the same tab and URL when refreshing. For separate players on one machine, use independent browser profiles or private windows.
- A dropped connection reserves the seat for 120 seconds after the server detects the loss. Other players can keep playing. When nobody is connected, simulation ticks stop. A disconnected solo game pauses and needs to be resumed after reconnecting.
- Leaving explicitly gives up the seat immediately. An expired or departed player forfeits an active match. If the host leaves, another human inherits control. When the last human leaves, the room is removed.
- Match data and tokens live in memory. Restarts, sleeping hosts, automatic service shutdown and redeploys can interrupt play. Restarting the process clears all rooms. Schedule updates between matches.
- If a friend cannot connect, confirm the URL points to the host, both browsers are on the same server instance, and the proxy routes WebSocket upgrades and polling requests to that instance. A room code alone cannot find a server on another machine.

## Verify a host

Run `npm test` to run the Vitest suite. The network tests use temporary loopback ports and exercise eight independent clients, filtered views, ownership checks, session expiry and lobby permissions. For a manual check after deployment, join the same lobby from two different browsers, ready up, give a unit an order, reload one tab, and check that the right army returns. Finish by surrendering one side and returning to the lobby.

## Bandwidth and performance

The server simulates 10 ticks per second. It sends each seat a reliable map and full view on start, reconnect and match end. During play, each compressed update replaces all dynamic data visible to that seat. The server can skip a frame on a busy connection without breaking subsequent updates. Coordinate rounding applies only to network copies.

Two local trials on Node 26.15.1 used eight independent WebSocket clients in a four-versus-four battle on The Broken Crown. Each trial lasted 12.8 seconds. All eight armies marched toward the center simultaneously. The crowded trial started with 44 extra melee and ranged units per seat to exercise large battles.

| Trial | Average server upload | Busiest 3.2 s interval | Updates per second per seat | Skipped updates |
| --- | ---: | ---: | ---: | ---: |
| 56 starting units | 51.1 kB/s | 55.0 kB/s | 9.92 | 0 |
| 408 units in a synthetic battle | 388.8 kB/s | 493.1 kB/s | 9.93 | 0 |

The upload figures combine all eight connections. The busiest measured interval used about 3.95 Mbit/s. These samples include compressed WebSocket traffic. They exclude initial game asset downloads, TLS, proxy overhead and internet latency. Actual demand varies with visibility, unit counts, WebSocket compression support and network conditions. Allow headroom for more intense battles and simultaneous page loads.

Reproduce either trial locally after installing dependencies. The benchmark binds a temporary loopback port and exits on completion.

```sh
npx tsx tests/network-profile.ts
npx tsx tests/network-profile.ts --stress
```
