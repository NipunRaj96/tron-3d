import { Game } from '../src/sim.ts'
for (const kind of ['ctf', 'race'] as const)
  for (const n of [2, 4, 8])
    for (const skill of [0, 1, 2]) {
      const g = new Game(n, true, false, 0, 1, kind)
      g.status = 'race'
      g.bikes[0].bot = true
      g.skill = skill
      let steals = 0
      for (let i = 0; i < 14400 && g.status === 'race'; i++) {
        const o = g.objective
        const count = o?.kind === 'ctf' ? o.flags.filter((f) => f.rider >= 0).length : 0
        g.step()
        if (o?.kind === 'ctf' && count < o.flags.filter((f) => f.rider >= 0).length) steals++
      }
      console.log(
        kind,
        n,
        skill,
        Math.round(g.tick / 60) + 's',
        g.score.join(':'),
        g.winner,
        'steals',
        steals,
        'crashes',
        g.stats.map((s) => s.falls).join(','),
        g.objective?.kind === 'race' ? g.objective.passed.join(',') : '',
      )
    }
