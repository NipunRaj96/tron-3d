import { Color } from 'three'

// Colour is presentation only. The simulation and the wire protocol use team indices.
export const swatches = {
  Cyan: '#00cfff',
  Blue: '#2377ff',
  Violet: '#a151ff',
  Rose: '#ff3da4',
  Red: '#ff2737',
  Orange: '#ff691f',
  Gold: '#ffcc13',
  Lime: '#89ff20',
  Mint: '#12ffba',
} as const
export type Colour = keyof typeof swatches
export const choices = Object.keys(swatches) as Colour[]
export function savedColour(name: string | null): Colour {
  return choices.find((c) => c === name) ?? 'Cyan'
}

export function lineupFor(chosen: Colour, online: boolean): Colour[] {
  if (online) return ['Blue', 'Red', 'Lime', 'Rose', 'Gold', 'Violet', 'Mint', 'Orange']
  const rival = ['Red', 'Orange', 'Gold', 'Rose'].includes(chosen) ? 'Cyan' : 'Orange'
  const lineup: Colour[] = [chosen, rival]
  // Give early Sumo teams distinct hues before filling the larger layouts.
  for (const other of ['Lime', 'Violet', 'Rose', 'Gold', 'Mint', 'Red', 'Blue', 'Cyan', 'Orange'] as const) {
    if (!lineup.includes(other)) lineup.push(other)
    if (lineup.length === 8) break
  }
  return lineup
}

// Keep references stable for all cached shader uniforms, including the showroom and replays.
export const teamNames = lineupFor('Cyan', false)
export const teamRGB = teamNames.map((name) => swatches[name])
export const teamLights = teamRGB.map((rgb) => new Color(rgb))
export function setPalette(chosen: Colour, online: boolean) {
  const next = lineupFor(chosen, online)
  if (next.every((name, i) => name === teamNames[i])) return false
  next.forEach((name, i) => {
    teamNames[i] = name
    teamRGB[i] = swatches[name]
    teamLights[i].set(teamRGB[i])
  })
  return true
}
