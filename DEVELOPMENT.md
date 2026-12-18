# Crownfall engineering and QA

## Architecture

Crownfall uses one Node process. It serves a Vite production build, hosts private Socket.IO rooms, and runs a separate simulation for each active match. The client lazy-loads Phaser on first battle. The menu and command panel use the DOM, which lets them stay readable independently of camera zoom.

| Source | Responsibility |
| --- | --- |
| `src/model.ts` | Discriminated commands, player data, entities, terrain and player views |
| `src/catalog.ts` | Faction rosters, statistics, production relationships, technology, spells and prices |
| `src/protocol.ts` | Typed Socket.IO events, invitation data, reconnect credentials and snapshot reconstruction |
| `src/server/index.ts` | Node HTTP entry point, Vite middleware in development, static files in production |
| `src/server/lobby.ts` | Room capacity, human and AI seats, host rights, readiness and alliances |
| `src/server/matches.ts` | Session binding, game clock, replication, disconnect grace and room disposal |
| `src/sim` | Match lifecycle, order validation, AI, map creation, visibility, movement, economy and combat |
| `src/client/main.ts` | Client session, screens, reconnects, actions and dialogs |
| `src/client/battle.ts` | Selection, control groups, targeting, contextual orders, game events and match results |
| `src/client/field.ts` and `field/` | Phaser scene, input, interpolation, depth ordering, terrain, sprite atlas, fog and minimap |
| `src/client/menu.ts`, `hud.ts`, `ui.ts` and CSS | Lobby, guide, portraits, descriptions, prices and controls |
| `src/client/audio.ts` | Gesture-activated Web Audio synthesis, effects and optional music |

### Example order

1. The client projects a pointer position back into grid space. A translucent building preview checks visible terrain, occupants and footprint.
2. The player sends a `build` command containing worker IDs, the building kind and a point. The server supplies the authenticated seat from the connection.
3. `issue` validates ownership, type, affordability, headquarters tier, bounds, sight and occupancy before spending resources. Rejections return a human-readable reason. Bots use the same validation functions.
4. A foundation reserves the area. Workers navigate there and advance construction in fixed simulation steps. Finishing a structure enables its production and supply effects.
5. The server filters the action’s results for each team. The client replaces its state on receipt and interpolates between unit positions.

For exact AI priorities, hero rules, collision handling and economic values see [the simulation reference](SIMULATION.md).

### Networking and visibility

A room runs through lobby, playing and finished phases. Guests ready up before the host can start. The host can return a finished match to the lobby. A six-character code admits players to the lobby. A separate random credential, saved in tab session storage, reclaims an existing seat. The game has no persistent user identities.

The authoritative game advances every 100 ms. Start, recovery and final packets include the complete static board. Other packets include a full set of dynamic data for the receiving seat, making the next update usable after a dropped frame. The server rounds positions only in the disposable packet. Its game state retains full precision. Clients interpolate for presentation. Socket.IO uses compressed WebSocket messages and supports HTTP polling.

Allies share explored and visible terrain. Starting locations and terrain are public. The minimap uses hollow diamonds for unscouted opposing sites. The server hides unseen enemy troops, private plans, enemy balances and unobserved effects. After the game, the full board and final statistics are available. For deployment details, room lifetimes and bandwidth samples see [hosting](HOSTING.md).

### Art and sound

The original landscape, hero portraits and faction sprites were generated for Crownfall, packed into local WebP assets and visually checked in play. No remote art requests are needed. Every faction uses a 6 × 3 atlas of 256-pixel cells. Row one holds six buildings, row two holds the worker and five military classes, and row three holds both heroes and neutral scenery. The shared portrait sheet has four columns for the houses and two rows for their heroes. The renderer recolors blue cloth and roof accents by seat and preserves the source shading.

Terrain, fog, atmospheric detail, construction effects, projectiles and selection helpers are procedural. The visible battlefield uses Phaser’s Canvas renderer and a custom scene object. The interface uses local font packages, Lucide icons and a custom crown emblem. Sound effects and music use synthesized notes. See [dependency notices](THIRD_PARTY.md).

## Milestones

| Local commit | Working change |
| --- | --- |
| `e36754d` and `11f2310` | Established TypeScript contracts and a shared gameplay catalog. |
| `3992a0b` and `a1f744f` | Connected maps, workers, navigation, heroes, combat, AI and headless match tests. |
| `a200e7f` and `a2a8010` | Added authoritative rooms, reconnects and measured eight-client synchronization. Static geometry moved out of routine updates. |
| `797f47f` and `70da726` | Integrated original artwork and a Phaser field with camera, selection, fog, effects and minimap. |
| `03ff270` and `8d196d7` | Joined the main menu, production, hero gear and commands to live play. Refined framing and minimap scouting. |
| `fe1a965` and `1efc15e` | Corrected a hidden-expansion stalemate by adding scouting. Introduced four building and four troop specialties. |
| `1b83e50` and `bdf1466` | Retired replaced tab credentials and added price-checked item resale. |
| `8d921fc` and `491c818` | Added browser scenarios, a desktop launch path and consistent source formatting. |

## Verification

The production build and tests were repeated from an exported Git tree with no existing dependencies. The clean build matched the working directory’s build byte-for-byte. Test environment used macOS, Node 26.15.1, npm 11.21.3 and local Google Chrome 159.0.8154.108.

| Command | Coverage and observed result |
| --- | --- |
| `npm ci` and `npm run build` | Clean install, strict TypeScript check and Vite build passed. |
| `npm test` | 40 tests across 5 files passed. Includes 26 simulation and faction cases, 10 room and network cases, and 4 projection and placement cases. |
| `npm run test:browser` | Passed using the production site, first solo and then eight independent Chrome contexts. No browser errors were reported. |
| `npm run test:browser -- --conquest` | Two independent sessions finished by headquarters destruction without surrender. The winner’s results recorded one building razed. |
| `npx tsx tests/network-profile.ts --stress` | Local eight-client load profile with 408 units. See [measured bandwidth](HOSTING.md#bandwidth-and-performance). |

The standard browser run covers production and cancellation, building placement, hero cooldowns, control groups, solo pause and reload, a full four-versus-four lobby, recruitment and attack-move by every human seat, host and guest recovery, results, a rematch and co-op. The conquest scenario builds a barracks, trains three Longbows, moves a hero to the merchant, buys and resells equipment, and attacks the other base while its troops defend automatically. Both scenarios interact with player-facing controls. Use `SHOTS=/path/to/screenshots` with either browser command to save milestones.

![Eight-seat test lobby](docs/lobby.webp)

## Limits and release procedure

- Automated multiplayer runs used isolated sessions on one computer over loopback. The tests do not measure home Wi-Fi, public internet latency, proxy behavior or a group of physical devices.
- The controls target desktop browsers. Chrome was the tested browser. Small touch screens, Safari and Firefox have not been qualified.
- Rooms, AI state and matches live in memory. A restart discards them. The 120-second reconnect window is for temporary client disconnections.
- The game is intended for trusted groups. Anyone with the host URL can create a lobby, and anyone with the invitation can attempt to join it before it starts. Restrict public hosting if needed.
- Local matches and repeatable simulations establish playability. Balance across human skill levels still needs group playtesting.

For future changes, run `npm run format`, rebuild, and rerun all three test commands. Review the Git diff and verify `origin` points to the intended repository before sharing changes. The project is prepared for a separate owner-approved push.
