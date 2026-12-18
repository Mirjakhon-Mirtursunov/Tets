# Crownfall simulation

The server owns one `Game` per running match. The browser sends orders and draws team-specific snapshots. The engine runs independently of the renderer, wall-clock time, sockets and sound. Run `npx vitest run tests/sim*.test.ts` to exercise it with no server or browser.

## Entry points

| API | Responsibility |
| --- | --- |
| `new Game(config)` | Generate the map, seed camps, armies and resources, and compute initial vision. |
| `game.command(seatId, order)` | Apply a valid order or return a reason for rejection. The transport supplies the authenticated seat ID. |
| `game.step()` | Advance 100 ms of game time. Skip finished matches. |
| `game.view(seatId)` | Collect the current public board and visible state for immediate serialization to that seat. |

The simulation uses a fixed 10 ticks per second. Tile centers have integer coordinates and moving actors use fractional positions. Terrain and vision arrays use `y * size + x`. Entities receive monotonically increasing IDs. Lobby seats can be sparse. Neutral entities use owner `-1`.

## What happens each tick

1. Bots that are due to plan submit regular orders through `orders.ts`.
2. Units update timers, regeneration, production, work or combat in entity insertion order. Defeated players lose all remaining pieces.
3. Local collision separation resolves overlaps independently for ground and flying units.
4. The engine refreshes shared team vision. The network sends a different snapshot to each connected player. Live records may change on the next tick, so copy a view before retaining it for analysis.

`navigation.ts` searches an eight-neighbor grid with A*. Static obstacles include water, rock, buildings and resource footprints. Bridges allow travel and prohibit construction. Diagonals require both adjacent cardinal steps to be open. The search returns a route to the closest reachable point when it cannot reach the target. `motion.ts` reuses routes between ticks and replans for changing targets and obstacles. Aircraft cross terrain directly.

`state.ts` stores server-only path and work state separately from entities. Fog values are 0 for unseen, 1 for explored and 2 for visible. A team shares vision, yet only a seat's owner can command its units. Live opponent resource balances, research, queues and destinations are withheld. The final score includes every player's statistics and the winning team.

## Economy and combat

- A player starts with 420 gold, 240 timber, four workers already harvesting, two infantry, one hero and a hall. Workers carry loads to completed halls. Gold mines and trees are finite. A worker can resume the previous resource after completing a building.
- Construction requires a visible, clear footprint and on-site workers. Extra builders shorten the work. Abandoning an unfinished structure refunds 75%. Repairs cost one timber per 24 health, including a partial final repair.
- Each producer supports five queued tasks. Gold, timber and population are reserved up front. Canceling a task removes the last entry and refunds its price. A blocked producer waits for a free exit. Destroyed housing can leave an army over capacity. Further recruitment requires enough supply. The absolute population cap is 100.
- A hall supports 18 population and a house adds 10. Tier 2 unlocks the spire, workshop, second hero and research. Tier 3 unlocks flight. See `src/catalog.ts` for the exact prices, faction bonuses, equipment and spell values.
- Attack orders on the ground engage nearby enemies en route. Move orders ignore combat. Hold restricts attacks to current range. Patrol alternates between the starting point and destination. Stop clears the route and returns troops to normal defense. Melee units cannot hit aircraft. Mages share an attack and healing cooldown. Siege weapons deal double damage to buildings.
- Heroes within 10 tiles of an allied kill gain experience up to level 10. Wild ogres award 110 gold to the killer and 75 experience to each eligible hero. A hero gains 70 maximum health, 20 maximum mana and five attack damage per level. The ultimate unlocks at level 3. A fallen hero can be recruited again with retained level, experience and equipment.
- The merchant sells equipment within four tiles. Heroes have four inventory slots. Gear applies passively, and an elixir consumes one slot until used. At a nearby merchant, the shop can buy back one owned item at half price rounded down. A sale removes the item before crediting gold.
- Losing the last **completed** hall or surrendering eliminates a player. An unfinished expansion cannot save a player. A team wins when it is the last surviving team.

## Signature units and structures

These passives are available without research. A structure must be complete for its passive to work. Secondary hits apply the target's own armor and cannot trigger additional attacks.

| House | Structure | Troop |
| --- | --- | --- |
| Verdant Court | A Briar Post sees 14 tiles instead of 10. Its firing range is unchanged. | Every third Longbow shot sends a second arrow at half power to another visible enemy within 2.5 tiles of the target and within firing range. |
| Ember Pact | A Brass Keep restores 4 health per second after eight seconds without damage. | A Ram Cannon deals 35% of its attack power to other enemy ground troops within two tiles of the impact. The building damage multiplier applies to the main hit only. |
| Tideborn | A Tide Shrine grants allied heroes within six tiles 4 extra mana per second. Overlapping shrines provide one bonus. | A Tidecaller also restores half the main heal to up to two other injured allies within three tiles of the recipient. Deep Current doubles all three heals. |
| Umbral Host | Dusk Eye hits halve target troop damage for three seconds. A longer curse keeps its duration. | Fellwings remove up to eight mana from a hero on each hit. |

## Bot strategy

Bots use the same order validation, upgrade gates, economy and combat rules as human players. Difficulty changes their decision interval, desired workforce, production scale and attack cadence.

| Difficulty | Plan interval | Initial miner / woodworker targets | First planned attack | Usual wave interval | Population target |
| --- | ---: | ---: | ---: | ---: | ---: |
| Easy | 5 s | 3 / 2 | 110 s | 55 s | 36 |
| Normal | 2.7 s | 4 / 3 | 82 s | 37 s | 58 |
| Hard | 1.6 s | 6 / 3 | 61 s | 27 s | 82 |

Planning is staggered by seat. Bots rebalance harvesters, replace missing builders, restore damaged halls, recruit troops and research upgrades. A cleared mine can become a second base. Heroes aim spells at visible enemies or injured allies and buy equipment when passing the merchant. Bots defend their base and can dispatch idle reserves to nearby allied halls. Full armies shorten the interval between waves.

Bots begin with the public spawn positions. They remember enemy halls observed by their team and discard a location after confirming its destruction. When opponents survive the loss of all known halls, the army splits into scouting groups. The groups investigate mines and sweep the rest of the map for expansions. This behavior has a regression test using a hidden relocation.

## Where to extend

- Add or rebalance roster entries in `src/model.ts` and `src/catalog.ts`. Update the HUD and atlas ordering when adding entity kinds.
- Adjust terrain in `src/sim/maps.ts` and initial placement in `src/sim/game.ts`. The connectivity test checks paths to all halls, camps and the merchant for every supported map size and player count.
- Keep order validation and payment in `src/sim/orders.ts`. Resolve new effects in `combat.ts` or `economy.ts`. Keep any private routing or decision data out of the wire model.
- Tune bot production and tactical priorities in `src/sim/ai.ts`. Use the eight-player conquest test to check for prolonged stalemates or resource underflow after changes.
