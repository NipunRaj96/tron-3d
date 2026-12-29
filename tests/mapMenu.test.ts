import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mapList, maps, type MapId } from '../src/maps.ts'
import { mapMenu } from '../src/mapMenu.ts'
import type { Format } from '../src/objectives.ts'

const groups: [Format | undefined, number, MapId[]][] = [
  [undefined, 0, ['helix', 'foundry', 'rift']],
  ['ctf', 0, ['helix', 'foundry', 'rift']],
  [undefined, 4, ['helix', 'undertow', 'switchyard']],
  ['race', 0, ['circuit']],
  ['death', 0, ['viaduct']],
  ['blade', 0, ['bastion']],
  ['parkour', 0, ['skyrail', 'magma']],
]
for (const [format, teams, expected] of groups) {
  test('Map picker shows only compatible tracks for ' + (format ?? (teams ? 'Sumo' : 'Arena')), () => {
    const available = mapList(format, teams)
    assert.deepEqual(available, expected)
    for (const current of expected) {
      const html = mapMenu(current, available)
      assert.deepEqual(
        Array.from(html.matchAll(/id="map-(\w+)"/g), (m) => m[1]),
        expected,
      )
      assert.equal(html.match(/aria-pressed="true"/g)?.length, 1)
      assert.ok(html.includes('id="map-' + current + '" aria-pressed="true"'))
      assert.ok(html.includes(maps[current][0]))
      assert.ok(!html.includes('undefined'))
    }
  })
}
