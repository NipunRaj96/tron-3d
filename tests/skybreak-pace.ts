// Run both starting sides of each route strategy with the same bot difficulty.
import assert from 'node:assert/strict'
import { Game } from '../src/sim.ts'

for (const count of [2, 4, 8]) {
  const wins = [0, 0]
  const times: number[] = []
  const routes = { bank: 0, low: 0, jump: 0, bypass: 0 }
  for (let seed = 0; seed < 8; seed++) {
    for (let skill = 0; skill < 3; skill++) {
      const game = new Game(count, true, false, 0, seed, 'death')
      game.skill = skill
      game.bikes[0].bot = true
      while (game.status !== 'over' && game.elapsed < 9000) {
        game.step()
        for (const bike of game.bikes) {
          if (!bike.alive) continue
          if (bike.old.x < 320 && bike.p.x >= 320) routes[bike.p.z < 0 ? 'bank' : 'low']++
          if (bike.old.x < 930 && bike.p.x >= 930) routes[bike.air ? 'jump' : 'bypass']++
        }
      }
      assert.equal(game.status, 'over', JSON.stringify({ count, seed, skill }))
      times.push(game.elapsed / 60)
      if (game.winner >= 0) wins[game.winner]++
    }
  }
  console.log({ count, wins, races: times.length, min: Math.min(...times), max: Math.max(...times), routes })
  assert(Object.values(routes).every((value) => value > 0))
}
