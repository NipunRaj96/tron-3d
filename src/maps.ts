import type { Format } from './objectives.ts'

export const maps = {
  helix: ['Helix Bowl', 'Ride the curved walls and dive through the sunken centre.'],
  foundry: ['Foundry', 'Weave between stacks or hit mint pads at speed to jump trails.'],
  rift: ['Rift', 'Vault the centre wall or slip between the spires.'],
  undertow: ['Undertow', 'Bank off spinning turbines or sweep around the outside.'],
  switchyard: ['Switchyard', 'Cut through rail gaps or take the long way around.'],
  circuit: ['Halo Circuit', 'Choose the inside line through three laps of barriers.'],
  bastion: ['Bastion', 'Run the high road, dodge lasers and unlock guided blades.'],
  skyrail: ['Skyrail', 'Switch between sky bridges and clear two speed jumps.'],
  magma: ['Magma Run', 'Leap lava channels and dodge sliding crushers.'],
  viaduct: ['Skybreak', 'Split routes, moving gates and one jump over the city.'],
} as const
export type MapId = keyof typeof maps
const bowl: MapId[] = ['helix', 'foundry', 'rift'],
  sumo: MapId[] = ['helix', 'undertow', 'switchyard'],
  circuit: MapId[] = ['circuit'],
  death: MapId[] = ['viaduct'],
  parkour: MapId[] = ['skyrail', 'magma'],
  blade: MapId[] = ['bastion']
export function mapList(format?: Format, teams = 0): readonly MapId[] {
  return teams
    ? sumo
    : format === 'parkour'
      ? parkour
      : format === 'blade'
        ? blade
        : format === 'race'
          ? circuit
          : format === 'death'
            ? death
            : bowl
}
export function matchMap(id: unknown, format?: Format, teams = 0): MapId | undefined {
  const valid = mapList(format, teams)
  return id === undefined ? valid[0] : valid.find((key) => key === id)
}
