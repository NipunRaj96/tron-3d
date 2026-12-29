import test from 'node:test'
import assert from 'node:assert/strict'
import {
  choices,
  swatches,
  lineupFor,
  savedColour,
  setPalette,
  teamNames,
  teamRGB,
  teamLights,
} from '../src/palette.ts'
import { Game } from '../src/sim.ts'
import { board, feed } from '../src/results.ts'
import { snapshot } from '../src/network.ts'

test('Each selectable paint has a contrasting opponent and up to eight distinct Sumo teams', () => {
  for (const colour of choices) {
    const names = lineupFor(colour, false)
    assert.equal(names[0], colour)
    assert.equal(names.length, 8)
    assert.equal(new Set(names.map((n) => swatches[n])).size, 8)
    const [a, b] = names.map((n) => Number.parseInt(swatches[n].slice(1), 16))
    const distance = Math.hypot(
      (a >> 16) - (b >> 16),
      ((a >> 8) & 255) - ((b >> 8) & 255),
      (a & 255) - (b & 255),
    )
    assert.ok(distance > 180)
    assert.equal(savedColour(colour), colour)
  }
  for (const key of [null, 'unknown', '__proto__', 'toString', '<script>'])
    assert.equal(savedColour(key), 'Cyan')
})
test('All online clients agree on blue versus red, including extra Sumo teams', () => {
  const online = lineupFor('Cyan', true)
  assert.deepEqual(online.slice(0, 2), ['Blue', 'Red'])
  assert.equal(new Set(online).size, 8)
  for (const name of choices) assert.deepEqual(lineupFor(name, true), online)
})
test('Existing material colours, scoreboards and crash reports switch with the room and revert on exit', () => {
  const g = new Game(4, false, false, 0, 777, 'ctf')
  const lights = teamLights.slice()
  g.crashes.push({ victim: 1, owner: 2, at: 0 })
  const frame = JSON.stringify(snapshot(g, 0))
  try {
    for (const online of [false, true, false]) {
      setPalette('Orange', online)
      const [a, b] = online ? ['Blue', 'Red'] : ['Orange', 'Cyan']
      assert.deepEqual(teamNames.slice(0, 2), [a, b])
      assert.ok(board(g, 0).includes(a.toUpperCase() + ' 2'))
      assert.ok(feed(g, 0).includes(b.toUpperCase() + ' 1'))
      for (let i = 0; i < 8; i++) {
        assert.equal(teamLights[i], lights[i])
        assert.equal('#' + lights[i].getHexString(), teamRGB[i])
        assert.equal(teamRGB[i], swatches[teamNames[i]])
      }
      assert.equal(JSON.stringify(snapshot(g, 0)), frame)
    }
  } finally {
    setPalette('Cyan', false)
  }
})
