import { Game } from '../src/sim.ts'
for (const n of [2, 4, 8]) {
  const counts = {}
  const samples = []
  for (const skill of [0, 1, 2])
    for (const [input, keys] of Object.entries({
      idle: 0,
      gas: 1,
      left: 4,
      right: 8,
      'gas-left': 5,
      'gas-right': 9,
      boost: 17,
    })) {
      const g = new Game(n, true, false, 0, 17, 'race')
      g.status = 'race'
      g.bikes[0].keys = keys
      g.skill = skill
      while (g.tick < 600 && g.bikes[0].alive) g.step()
      const crash = g.crashes.find((c) => c.victim === 0)
      if (skill === 1) samples.push([input, crash ? +(g.tick / 60).toFixed(2) : '>10', crash?.owner])
      if (g.tick <= 120) {
        const k = crash?.owner === -2 ? 'barrier' : crash?.owner === 0 ? 'self' : 'rival'
        counts[k] = (counts[k] || 0) + 1
      }
    }
  console.log(
    'riders',
    n,
    'first two seconds per 21 scripted runs',
    JSON.stringify(counts),
    'Standard',
    JSON.stringify(samples),
  )
}
