import assert from 'node:assert/strict'
import test from 'node:test'
import { botLevel, recordMatch } from '../src/botLevel.ts'
import { gpSkill, gpTracks } from '../src/gp.ts'
import { Game } from '../src/sim.ts'

function shelf(start?: string) {
  let value: string | null = start ?? null
  return { getItem: () => value, setItem: (_: string, v: string) => void (value = v) }
}
function after(results: number[]) {
  const s = shelf()
  const seen = [botLevel(s, 'lives')]
  for (const r of results) {
    recordMatch(s, 'lives', r)
    seen.push(botLevel(s, 'lives'))
  }
  return seen.join('')
}
test('Two Rookie matches come first, then the bots follow results', () => {
  assert.equal(after([1, 1, 1, 1, 1, 1]), '0011222')
  assert.equal(after([-1, 1, -1, -1, -1, -1]), '0011000')
  assert.equal(after([-1, -1, -1, 1, 1]), '000001')
  // A draw or a split breaks the run.
  assert.equal(after([1, -1, 1, 0, 1, -1, 1]), '00111111')
})
test('Each mode keeps its own level, and damaged saves start again', () => {
  const s = shelf()
  for (let i = 0; i < 4; i++) recordMatch(s, 'sumo', 1)
  assert.equal(botLevel(s, 'sumo'), 2)
  assert.equal(botLevel(s, 'blade'), 0)
  for (const bad of ['x', '[]', 'null', '{"lives":{"played":"9","level":7}}', '{"lives":null}'])
    assert.equal(botLevel(shelf(bad), 'lives'), 0)
})
test('A Tron:GP track fixes its own bots, online as well', () => {
  assert.deepEqual(gpTracks.map(gpSkill), [0, 0, 1, 1, 2, 2])
  assert.equal(new Game(8, false, false, 0, 1, 'gp', 'plunge').skill, 2)
})
