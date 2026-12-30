import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { sky } from './deathScene'
import { type Bike, type Game, LIFE } from './sim'
import { teamLights } from './palette'
import { BLADE_FINISH, DECK, EDGE, LOCK_TIME, lockTime } from './blade'
import { BEAM, energy, FLARE, fortress, grainTexture, ground, halos, lightCards, LOCK } from './bladeProps'

// A guided missile, about 2.6 m long with its nose along +z: hot tip, team body.
function missiles(max: number) {
  const body = new T.LatheGeometry(
    [
      [0, -1.2],
      [0.26, -1.15],
      [0.2, -0.95],
      [0.27, 0.45],
      [0.17, 0.95],
      [0, 1.4],
    ].map(([r, y]) => new T.Vector2(r, y)),
    12,
  )
  const fin = new T.BoxGeometry(1.15, 0.5, 0.07).translate(0, -0.85, 0)
  const geometry = mergeGeometries([body, fin, fin.clone().rotateY(Math.PI / 2)])!.rotateX(Math.PI / 2)
  const mesh = new T.InstancedMesh(
    geometry,
    new T.ShaderMaterial({
      vertexShader: `
    varying vec3 q,tint;
    void main(){q=position;tint=instanceColor;gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `
    varying vec3 q,tint;
    void main(){
     float out_=length(q.xy);
     vec3 col=tint*(.45+.5*smoothstep(-.2,.3,q.y));
     col=mix(col,vec3(1.),smoothstep(.6,1.,q.z)+1.-smoothstep(.02,.07,abs(q.z-.2)));
     col=mix(col,mix(tint,vec3(1.),.35),step(.34,out_));
     gl_FragColor=vec4(col,1.);
    }`,
    }),
    max,
  )
  mesh.frustumCulled = false
  return mesh
}

export function bladeScene(scene: T.Scene, night: { value: number }) {
  const root = new T.Group()
  const u = { night, clock: { value: 0 }, rider: { value: new T.Vector3() } }
  const draw = new T.Object3D(),
    from = new T.Vector3(),
    to = new T.Vector3(),
    tint = new T.Color()
  const flying = missiles(32),
    cards = lightCards(u, 96)
  for (const m of [flying, cards.mesh]) m.instanceMatrix.setUsage(T.DynamicDrawUsage)
  // Places a missile at `draw.position`, nose along (x, y, z).
  function dart(size: number, c: T.Color, x: number, y: number, z: number) {
    if (flying.count >= 32) return
    draw.scale.setScalar(size)
    draw.lookAt(draw.position.x + x, draw.position.y + y, draw.position.z + z)
    draw.updateMatrix()
    flying.setMatrixAt(flying.count, draw.matrix)
    flying.setColorAt(flying.count++, tint.copy(c).convertLinearToSRGB())
  }
  // A defender's light across the bridge, raised so a head-on runner can read it.
  function wall(g: Game, r: Bike) {
    let low: T.Vector3 | undefined,
      high: T.Vector3 | undefined,
      born = 0
    // Newest crossing only. Walk back until the trail leaves the deck again.
    for (let i = r.trail.length - 1; i >= 0; i--) {
      const { p, t } = r.trail[i]
      if (p.y <= DECK - 0.5 || Math.abs(p.z) >= EDGE) {
        if (low) break
        continue
      }
      born = Math.max(born, t)
      if (!low || p.z < low.z) low = p
      if (!high || p.z > high.z) high = p
    }
    if (!low || !high) return
    const power = Math.min(1, (LIFE - (g.tick - born)) / 60)
    if (power <= 0) return
    const c = teamLights[r.team]
    from.set(low.x, DECK + 1.2, low.z)
    to.set(high.x, DECK + 1.2, high.z)
    cards.add(BEAM, from, 3.2, c, power, 0, 0, to)
    from.lerp(to, 0.5)
    to.copy(from).y += 16
    cards.add(BEAM, from, 2.2, c, 0.6 * power, 1, 0, to)
  }
  return (g: Game, b: Bike) => {
    const o = g.objective
    root.visible = o?.kind === 'blade'
    if (o?.kind !== 'blade') return
    if (!root.parent) {
      sky(root, u)
      ground(root, u, grainTexture())
      fortress(root, u)
      energy(root, u)
      halos(root, u)
      root.add(flying, cards.mesh)
      scene.add(root)
    }
    u.clock.value = g.tick / 60
    u.rider.value.copy(b.p).addScaledVector(b.n, 1.1)
    flying.count = cards.mesh.count = 0
    for (const s of o.shots) {
      const c = teamLights[g.bikes[s.by].team],
        len = Math.hypot(s.dx, s.dy, s.dz) || 1
      draw.position.set(s.x, s.y, s.z)
      dart(1.5, c, s.dx, s.dy, s.dz)
      from.set(s.x - (s.dx / len) * 1.9, s.y - (s.dy / len) * 1.9, s.z - (s.dz / len) * 1.9)
      cards.add(FLARE, from, 2.6 + 0.4 * Math.sin(g.tick * 1.7), c, 1, 0.5)
      to.set(from.x - (s.dx / len) * 18, from.y - (s.dy / len) * 18, from.z - (s.dz / len) * 18)
      cards.add(BEAM, from, 0.7, c, 1, 1, 0, to)
    }
    for (const id of o.done) {
      const armed = g.bikes[id]
      if (!armed.alive) continue
      for (const side of [-1, 1]) {
        const { p, d } = armed
        draw.position.copy(p).addScaledVector(d, -0.5)
        draw.position.x -= side * d.z * 1.05
        draw.position.z += side * d.x * 1.05
        draw.position.y += 1.15 + 0.12 * Math.sin(g.tick * 0.1 + side)
        dart(0.55, teamLights[armed.team], d.x, d.y, d.z)
        from.copy(draw.position).addScaledVector(d, -0.75)
        cards.add(FLARE, from, 0.8, teamLights[armed.team], 0.8, 0.3)
      }
      const prey = g.bikes[o.targets[id]]
      if (!prey?.alive) continue
      const charge = Math.min(1, lockTime(armed, g, o) / LOCK_TIME),
        locked = charge >= 1,
        flash = locked ? 1.2 + 0.5 * Math.sin(g.tick * 0.8) : 0.75,
        colour = locked ? 0xff1a22 : 0xffa51c
      from.copy(prey.p).y += 0.15
      cards.add(LOCK, from, locked ? 9 : 12, colour, flash, charge)
      to.copy(from).y += 8
      cards.add(BEAM, from, locked ? 0.7 : 0.35, colour, flash * 0.7, 1, 0, to)
      if (locked) cards.add(FLARE, to, 2.2, colour, flash * 0.6, 0.6)
    }
    for (const r of g.bikes) if (r.team !== o.runners) wall(g, r)
    // The prize: a missile turning over the finish while anyone can still claim it.
    if (g.bikes.some((r) => r.alive && r.team === o.runners && !o.done.includes(r.id))) {
      const spin = g.tick * 0.025
      draw.position.set(BLADE_FINISH, DECK + 26, 0)
      dart(4.2, teamLights[o.runners], Math.sin(spin) * 0.55, 1, Math.cos(spin) * 0.55)
      cards.add(FLARE, draw.position, 10, teamLights[o.runners], 0.6, 0.3, 1)
    }
    flying.instanceMatrix.needsUpdate = true
    if (flying.instanceColor) flying.instanceColor.needsUpdate = true
    cards.flush()
  }
}
