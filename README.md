# Crownfall · War of the Four Houses

An original isometric fantasy RTS for a private group of 2–8 players. Play a solo skirmish against bots, fight for yourself in free-for-all, form mixed human and AI teams, or team up against the AI. Win by destroying the last completed headquarters of every opposing team.

![Crownfall battlefield](docs/battlefield.webp)

## Play

**Players** open the host’s URL in a desktop browser. A mouse or trackpad and keyboard work best. There are no player downloads or accounts. The server runs solo games too.

**Host** uses Node.js 22.12 or newer with npm. From this folder run

```sh
npm ci
npm run build
npm start
```

Open [Crownfall on this computer](http://127.0.0.1:3000). The terminal also prints network addresses. Friends on your LAN need the address reachable from their devices. For internet play, use the [private hosting guide](HOSTING.md). Keep the Node process running during the match.

On a Mac with Node installed, double-click **Play Crownfall.command** to build and open a local game on port 3000. For a group on a trusted network, **Host on LAN.command** starts a separate server on port 3001 and prints the addresses you can share. Press Control-C in the terminal to stop that server.

### First skirmish

1. Pick **Skirmish**, **Verdant Court**, **Amber Vale** and **Easy**. Your four workers start collecting gold and timber.
2. Press **W**, choose **Hunting Lodge**, then click open ground. Right-click the foundation with another worker to speed up construction. Build a **Treehouse** before hitting the population cap.
3. Select the completed Lodge and train Longbows. Protect them with Thorn Guards. Upgrade **Oakheart** to unlock Elowen, healing, siege and house research. Tier 3 adds flight.
4. Press **F** to select the army. Press **A** and click the map to fight through a route. Hunt ogres around guarded mines, expand with another Oakheart and buy gear from the center merchant.
5. Watch for hollow diamonds on the minimap. These mark unscouted enemy starts. Attack a rival headquarters, then scout for expansions if the rival survives.

### Private multiplayer

The host chooses **Multiplayer**, enters a name and creates a private room. Share the host URL and six-character code with friends. The copy button copies an invite link when available, or a code on loopback. Guests can also join by entering the code on the same server. Choose your house, set teams and difficulty, then ready up. Changing the roster or settings clears guest readiness. The host starts the battle.

| Map | Seats | Terrain |
| --- | ---: | --- |
| Amber Vale | 2 | A winding river, a central crossing and outer routes |
| Sunken Ford | 2–4 | Twin rivers, bridges and rocky chokepoints |
| The Broken Crown | 2–8 | A contested island with eight approaches |

In team battle, assign identical team numbers to allies. In co-op, add at least one AI opponent. Team members share sight. Only the owner commands an army. After a disconnect, reload the same tab within 120 seconds to reclaim the seat. Multiplayer battles continue during menus and while other humans are connected. Solo games pause on disconnect.

## Command reference

| Input | Effect |
| --- | --- |
| Left-click / drag | Inspect or select a unit / box-select your troops |
| Shift-click or Shift-drag | Change the selection |
| Double-click | Select visible units of the same type |
| Right-click | Move, attack, gather, finish a building or repair it |
| M / A / P, then click | Move, attack-move or patrol |
| H / S | Hold position / stop and resume normal defense |
| W / F / Space | Cycle workers / select the army / focus a base |
| F1 / F2 | Select and center a hero |
| Q / R, then click | Aim the hero’s spell / ultimate from level 3 |
| Control or Command + 1–9 | Save a selection |
| 1–9 / press twice | Recall a group / center the camera |
| Arrow keys / middle drag | Pan the camera |
| Mouse wheel / + and − beside the map | Zoom |
| Minimap click or drag / right-click | Navigate / order selected troops |
| Escape | Cancel targeting, close a dialog or open the battle menu |

Use **Settings** to toggle effects, the synthesized score and edge scrolling. Hover command tiles for prices, requirements and effects. Click the player icon in battle for team standings. Full enemy statistics appear after the match.

## The four houses

| House | Heroes | Strengths | House research |
| --- | --- | --- | --- |
| Verdant Court | Rowan and Elowen | Faster timber gathering, split arrows, far-sighted towers | Boughsight increases archer range |
| Ember Pact | Brann and Ivara | Extra gold, self-repairing keeps, cannon splash damage | Blast Furnace doubles siege damage |
| Tideborn | Neris and Orun | Mana recovery, restorative shrines, group healing | Deep Current doubles healing |
| Umbral Host | Veyr and Sable | Faster movement, weakening towers, mana-draining fliers | Night Feast restores health on attack |

Heroes gain experience near allied kills, even when other troops land the final blow. Bring a hero within four tiles of the merchant and choose **Shop**. Gear takes effect when purchased. Click an equipped item in the shop to sell it at half price, rounded down. Close the shop to drink an elixir. Summon fallen heroes at the headquarters with their level and equipment intact.

## Development

```sh
npm run dev
npm test
npm run build
npm run test:browser
npm run test:browser -- --conquest
```

Development runs at [127.0.0.1:5173](http://127.0.0.1:5173). Restart it after server changes. The browser tests serve the production build on a temporary loopback port. Build before testing. Tests use Playwright with local Chrome. To use Playwright’s Chromium instead, run `npx playwright install chromium` and set `BROWSER_CHANNEL=chromium`. No test browser is needed to host a game.

- [Hosting](HOSTING.md) covers LAN, internet, reconnects, process configuration and bandwidth.
- [Simulation](SIMULATION.md) explains order validation, economy, navigation, combat and AI.
- [Engineering and QA](DEVELOPMENT.md) describes the architecture, implementation milestones, tests and limits.
- [Third-party notices](THIRD_PARTY.md) cover fonts, icons and dependencies.

The source checkout carries local Git history. A source ZIP is a portable snapshot that excludes dependencies and generated build files.
