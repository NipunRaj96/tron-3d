import { Key } from './sim.ts'

// Physical keys and pointer IDs can drive the same action at the same time.
// Releasing a finger must never release a held keyboard key, or vice versa.
export class RideInput {
  private held = new Map<number | string, number>()
  private applied = 0

  private readonly apply: (mask: number) => void

  constructor(apply: (mask: number) => void) {
    this.apply = apply
  }

  hold(source: number | string, action: number) {
    if (action) this.held.set(source, action)
    else this.held.delete(source)
    let mask = 0
    for (const button of this.held.values()) mask |= button
    if (mask !== this.applied) {
      this.applied = mask
      this.apply(mask)
    }
  }

  reset() {
    this.held.clear()
    this.applied = 0
    this.apply(0)
  }
}

const glyph = (path: string) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4" aria-hidden="true"><path d="' +
  path +
  '"/></svg>'

export function mountTouch(
  hud: HTMLElement,
  active: () => boolean,
  camera: () => void,
  onInput: (mask: number) => void,
) {
  const controls = document.createElement('div')
  controls.id = 'touchControls'
  controls.innerHTML = `
    <div class="touchTurn" role="group" aria-label="Steer">
      <button data-ride="${Key.left}" aria-label="Turn left">${glyph('M19 12H5m7-7-7 7 7 7')}</button>
      <button data-ride="${Key.right}" aria-label="Turn right">${glyph('M5 12h14m-7-7 7 7-7 7')}</button>
    </div>
    <div class="touchDrive" role="group" aria-label="Speed">
      <button data-ride="${Key.fire}" class="tapFire">${glyph('M12 2v20M2 12h20M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12')}Fire</button>
      <button data-ride="${Key.boost}" class="tapBoost">${glyph('M5 5l7 7-7 7m8-14 7 7-7 7')}Boost</button>
      <button data-ride="${Key.brake}" class="tapBrake">${glyph('M5 7h14M5 12h14M5 17h14')}Brake</button>
      <button data-ride="${Key.gas}" class="tapGo">${glyph('M5 13l7-7 7 7M6 19l6-6 6 6')}Go</button>
    </div>
    <button class="tapCamera" aria-label="Switch camera">${glyph('M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0')}</button>`
  hud.append(controls)
  const buttons = [...controls.querySelectorAll<HTMLButtonElement>('[data-ride]')]
  const input = new RideInput((mask) => {
    for (const button of buttons) button.classList.toggle('held', !!(mask & Number(button.dataset.ride)))
    onInput(mask)
  })

  const enable = () => document.body.classList.add('touch')
  if (window.matchMedia('(pointer: coarse)').matches) enable()
  else {
    // A laptop with a touchscreen can start with keyboard controls.
    const detect = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return
      enable()
      document.removeEventListener('pointerdown', detect, true)
    }
    document.addEventListener('pointerdown', detect, true)
  }

  controls.querySelector<HTMLButtonElement>('.tapCamera')!.onclick = () => {
    if (active()) camera()
  }
  for (const button of buttons) {
    const key = Number(button.dataset.ride)
    button.onpointerdown = (event) => {
      if (!active() || event.button !== 0) return
      event.preventDefault()
      button.setPointerCapture(event.pointerId)
      input.hold(event.pointerId, key)
    }
    const release = (event: PointerEvent) => input.hold(event.pointerId, 0)
    button.onpointerup = release
    button.onpointercancel = release
    button.onlostpointercapture = release
    button.oncontextmenu = (event) => event.preventDefault()
  }
  return input
}
