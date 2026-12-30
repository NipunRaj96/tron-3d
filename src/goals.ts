import type { Game } from './sim.ts'
import { FINISH, SECTORS, TARGET } from './objectives.ts'
import { gpOrder } from './gp.ts'

type Mode = 'lives' | 'rounds' | 'sumo' | 'ctf' | 'race' | 'practice' | 'death' | 'parkour' | 'blade' | 'gp'
const modes: Mode[] = ['lives', 'rounds', 'sumo', 'ctf', 'race', 'death', 'parkour', 'blade', 'gp', 'practice']
const labels = {
  lives: ['3 Lives', 'knockout', 'Catch a rival in your trail.'],
  rounds: ['Elimination', 'knockout', 'Cut across a rival’s path.'],
  sumo: ['Sumo', 'dome', 'Be inside the blue dome at zero.'],
  ctf: ['Capture the Flag', 'capture', 'Bring their flag back to your base.'],
  parkour: ['Parkour', 'section', 'Land the first section.'],
  blade: ['Blade Run', 'knockout', 'Stop a runner or win the missiles.'],
  gp: ['Tron:GP', 'rider beaten', 'Finish ahead of someone.'],
  death: ['Death Race', 'section', 'Pass the first fork on Skybreak.'],
  race: ['Circuit Rush', 'gate', 'Ride through the next green gate.'],
  practice: ['Free Ride', 'boost jump', 'Boost up a ramp to jump.'],
}
const key = 'vector-shift.bests.v1'
type Best = Partial<Record<Mode, number>>
type Store = Pick<Storage, 'getItem' | 'setItem'>

export function modeOf(g: Game): Mode {
  return g.practice ? 'practice' : (g.objective?.kind ?? (g.sumo ? 'sumo' : g.threeLives ? 'lives' : 'rounds'))
}

function count(mode: Mode, value: number) {
  if (mode === 'gp') return value + (value === 1 ? ' rider beaten' : ' riders beaten')
  return value + ' ' + labels[mode][1] + (value === 1 ? '' : 's')
}

function goal(mode: Mode, best: number) {
  if (!best) return labels[mode][2]
  const steps =
    mode === 'gp'
      ? [3, 5, 7]
      : mode === 'death' || mode === 'parkour'
        ? [1, 3, 5, 7]
        : mode === 'race'
          ? [SECTORS / 2, SECTORS, SECTORS * 2, FINISH]
          : [2, mode === 'ctf' ? TARGET : 3]
  const next = steps.find((n) => n > best)
  if (!next) return 'Goal complete'
  return 'Try for ' + count(mode, next) + (mode === 'practice' ? ' in one ride' : ' in one match')
}

// Local best scores, shared by this browser. No data is sent to another rider.
export class RiderGoals {
  private best: Best = {}
  private improved?: Mode
  private jumps = 0
  private inAir = false
  private store?: Store

  constructor(store?: Store) {
    try {
      this.store = store ?? window.localStorage
    } catch {
      /* Private browsing can disable storage. Keep session bests. */
    }
    this.reset()
  }

  // An invitation can open another tab. Keep better scores earned there.
  private mergeSaved() {
    try {
      const saved = JSON.parse(this.store?.getItem(key) || '{}')
      for (const mode of modes) {
        if (Number.isSafeInteger(saved?.[mode]) && saved[mode] > (this.best[mode] ?? 0))
          this.best[mode] = saved[mode]
      }
    } catch {
      /* Ignore unreadable data. */
    }
  }

  reset() {
    this.mergeSaved()
    this.improved = undefined
    this.jumps = 0
    this.inAir = false
  }

  private save(mode: Mode, value: number) {
    if (value <= (this.best[mode] ?? 0) || !Number.isSafeInteger(value)) return
    this.mergeSaved()
    if (value <= (this.best[mode] ?? 0)) return
    this.best[mode] = value
    this.improved = mode
    try {
      this.store?.setItem(key, JSON.stringify(this.best))
    } catch {
      /* No storage space. Keep playing. */
    }
  }

  private score(g: Game, id: number) {
    const o = g.objective
    if (g.practice) return this.jumps
    if (o?.kind === 'blade') return g.stats[id].kos
    if (o?.kind === 'gp') return g.bikes.length - 1 - gpOrder(g, o).indexOf(id)
    if (o) return o.kind === 'ctf' ? o.captures[id] : o.passed[id]
    return g.sumo ? (g.stats[id].domes ?? 0) : g.stats[id].kos
  }

  observe(g: Game, id: number) {
    if (g.lesson || g.bikes[id].bot) return
    if (g.practice) {
      // Count a boosted takeoff once. The bike can launch from a bank
      // automatically and the player can also boost halfway through a jump.
      const b = g.bikes[id]
      if (g.status === 'ready') {
        if (this.jumps || this.inAir) this.reset()
      } else if (g.status === 'race') {
        if (b.air && !this.inAir && b.boost > 0) this.save('practice', ++this.jumps)
        this.inAir = b.air
      }
    } else if (g.status === 'over') {
      this.save(modeOf(g), this.score(g, id))
    }
  }

  summary(g: Game, id: number) {
    if (g.lesson || g.bikes[id].bot) return ''
    const mode = modeOf(g),
      value = this.score(g, id)
    const best = this.best[mode] ?? 0
    const improved = mode === this.improved && value === best
    const label = improved ? 'New best' : g.practice ? 'This ride' : 'Your score'
    return (
      '<div class="goalSummary"><div><span>' +
      label +
      '</span><b>' +
      count(mode, value) +
      '</b></div><div>' +
      (best && !improved ? '<span>Best · ' + best + '</span>' : '') +
      goal(mode, best) +
      '</div></div>'
    )
  }

  records() {
    this.mergeSaved()
    const list = modes
      .map((mode) => {
        const best = this.best[mode] ?? 0
        return (
          '<li><div><strong>' +
          labels[mode][0] +
          '</strong><span>' +
          goal(mode, best) +
          '</span></div><b>' +
          (best ? count(mode, best) : '—') +
          '</b></li>'
        )
      })
      .join('')
    return (
      '<div class="goalRecords"><p>Best scores on this browser. Try any goal you like.</p><ul>' +
      list +
      '</ul></div>'
    )
  }
}
