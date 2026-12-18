import { describe, expect, it } from 'vitest'
import { BUILDINGS } from '../src/catalog'
import { placement } from '../src/client/field/actors'
import { toTile, toWorld } from '../src/client/field/draw'
import { Game } from '../src/sim/game'
import { MAPS } from '../src/sim/maps'
import { canPlace } from '../src/sim/orders'

describe('isometric field', () => {
  it('projects every map corner and fractional unit position back to its original tile', () => {
    for (const { size } of MAPS) {
      for (const x of [0, 7.13, size / 2, size - 1]) {
        for (const y of [0, 11.4, size / 2, size - 1]) {
          const result = toTile(toWorld({ x, y }))
          expect(result.x).toBeCloseTo(x, 10)
          expect(result.y).toBeCloseTo(y, 10)
        }
      }
    }
  })

  it.each(MAPS)('predicts authoritative building footprints on $name', ({ id }) => {
    const game = new Game({
      map: id,
      players: [
        { id: 0, name: 'Tester', team: 1, faction: 'vale' },
        { id: 1, name: 'Opponent', team: 2, faction: 'forge' },
      ],
    })
    const view = game.view(0)
    // Fogged locations, water, trees, a mine, workers, the hall and open tiles.
    const locations = view.fog.flatMap((v, i) =>
      v === 2 || i % 37 === 0 ? [{ x: i % view.board.size, y: Math.floor(i / view.board.size) }] : [],
    )
    for (const kind of BUILDINGS) {
      const preview = locations.map((p) => placement(view, kind, p))
      expect(preview).toContain(true)
      expect(preview).toContain(false)
      expect(preview).toEqual(locations.map((p) => canPlace(game, game.players[0], kind, p)))
    }
  })
})
