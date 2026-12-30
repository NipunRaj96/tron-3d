import { isRunner } from './blade.ts'
import { parkourObstacles } from './parkour.ts'
import { Game, Key, SPAWN } from './sim.ts'

export const rideSteps = [
  { keys: 'Hold ↑ or W to ride', touch: 'Hold Go to ride', tip: 'Your trail is safe here.' },
  { keys: 'Tap ← or → to turn', touch: 'Tap ← or → to turn', tip: 'Release the throttle to coast to a stop.' },
  {
    keys: 'Hold ↓ or S to brake',
    touch: 'Hold Brake to slow down',
    tip: 'Brake and steer at speed to drift. Countersteer to straighten up.',
  },
  { keys: 'Tap Shift to boost', touch: 'Tap Boost for a burst of speed', tip: 'Try it on a straight path.' },
] as const

// Only the local first ride bypasses trail crashes. Every action still uses
// the ordinary bike controls, collision surface and fixed 60 Hz movement.
export class FirstRide {
  step = 0
  complete = false
  private pending = 0
  private game: Game
  constructor(game: Game) {
    this.game = game
    if (!game.practice || game.bikes.length !== 1 || game.sumo || game.objective) {
      throw new Error('The first ride requires a solo practice bike.')
    }
    game.lesson = true
    game.status = 'race'
    game.timer = 0
    const bike = game.bikes[0]
    bike.p.set(-SPAWN, 0, 0)
    bike.old.copy(bike.p)
    bike.speed = 0
  }

  // A fast touch can start and end between two animation frames.
  press(input: number) {
    this.pending |= input
  }

  clear() {
    this.pending = 0
  }

  // Return true only once, after the rider has experienced a real boost.
  advance() {
    const bike = this.game.bikes[0]
    const held = bike.keys
    const input = held | this.pending
    this.clear()
    if (!this.step && !(input & Key.gas)) return false
    const wasAir = bike.air
    const before = bike.speed
    bike.keys = input
    this.game.step()
    bike.keys = held
    if (this.complete) return false
    switch (this.step) {
      case 0:
        this.step++
        break
      case 1:
        if (!!(input & Key.left) !== !!(input & Key.right) && Math.abs(bike.turn) > 0.12) this.step++
        break
      case 2:
        if (!wasAir && input & Key.brake && bike.speed < 20 && bike.speed <= before) {
          this.step++
          // Experimenting with boost early must not block the next lesson.
          bike.boost = bike.cooldown = 0
        }
        break
      case 3:
        if (bike.boost > 0) this.step++
        break
      case 4:
        if (bike.boost === 0) {
          this.complete = true
          return true
        }
    }
    return false
  }
}

export function crashTip(g: Game, player: number) {
  const b = g.bikes[player]
  if (b.alive && !b.respawn) return ''
  for (let i = g.crashes.length - 1; i >= 0; --i) {
    const event = g.crashes[i]
    if (event.victim !== player) continue
    if (
      event.owner === -2 &&
      parkourObstacles(g.mapId).some((p) => g.objective?.kind === 'parkour' && Math.abs(p.x - b.p.x) < p.r + 2)
    )
      return g.mapId === 'magma'
        ? 'A crusher hit you. Watch which way it slides and pass behind it.'
        : 'You hit a pillar. Pick a side early.'
    if (event.owner === -2 && g.objective?.kind === 'parkour')
      return 'Stay on the deck and accelerate straight over the jump strips.'
    if (event.owner === -2 && g.objective?.kind === 'death') {
      if (b.p.x > 900 && b.p.x < 1020) return 'Boost straight up the left ramp or take the right road.'
      if (b.p.x < 770) return 'Aim for the moving gap. Brake to adjust your line.'
      return 'Dodge the pillars. The outside lane gives you space.'
    }
    if (event.owner === -2) return 'You hit a barrier. Aim for the gap.'
    if (g.sumo) return 'You were outside the dome at zero. Get back in before the buzzer.'
    if (event.owner === -3) return 'You stayed parked too long. Keep rolling.'
    if (event.owner === player) return 'You crossed your trail. Tap to turn wider.'
    if (event.owner >= 0 && g.objective?.kind === 'blade')
      return isRunner(b, g.objective)
        ? 'You hit a light wall. Watch the ramps and brake until it fades.'
        : 'A missile hit you. Swerve out of its aim before the lock completes.'
    if (event.owner >= 0) return 'You hit a rival’s trail. Dodge solid lines.'
  }
  return ''
}

export function steadyCamera(saved: string | null, reducedMotion: boolean) {
  return saved === null ? reducedMotion : saved === 'on'
}
