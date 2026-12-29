import * as T from 'three'
import { sky } from './deathScene'
import type { Bike, Game } from './sim'
import { teamLights } from './palette'
import { BLADE_FINISH } from './blade'
import {
  BEAM,
  energy,
  FLARE,
  fortress,
  grainTexture,
  ground,
  halos,
  lightCards,
  LOCK,
  SIGHT,
} from './bladeProps'

// A thrown blade is a hollow disc with a white-hot rim and three dark slots.
function discs(max: number) {
  const profile = [
    [0.5, 0],
    [0.62, 0.09],
    [1, 0],
    [0.62, -0.09],
    [0.5, 0],
  ].map(([r, y]) => new T.Vector2(r, y))
  return new T.InstancedMesh(
    new T.LatheGeometry(profile, 24),
    new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexShader: `
    varying vec3 q,tint;
    void main(){q=position;tint=instanceColor;gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `
    varying vec3 q,tint;
    void main(){
     float r=length(q.xz);
     float slot=step(.8,sin(atan(q.z,q.x)*3.+r*5.))*step(r,.84);
     vec3 col=mix(tint*.75,vec3(1.),smoothstep(.7,.92,r)+.8*(1.-smoothstep(.5,.58,r)));
     gl_FragColor=vec4(mix(col,tint*.12,slot),1.);
    }`,
    }),
    max,
  )
}

export function bladeScene(scene: T.Scene, night: { value: number }) {
  const root = new T.Group()
  const u = { night, clock: { value: 0 }, rider: { value: new T.Vector3() } }
  const draw = new T.Object3D(),
    from = new T.Vector3(),
    to = new T.Vector3(),
    tint = new T.Color()
  const flying = discs(48),
    cards = lightCards(u, 96)
  flying.frustumCulled = false
  for (const m of [flying, cards.mesh]) m.instanceMatrix.setUsage(T.DynamicDrawUsage)
  function disc(size: number, c: T.Color) {
    if (flying.count >= 48) return
    draw.scale.setScalar(size)
    draw.updateMatrix()
    flying.setMatrixAt(flying.count, draw.matrix)
    flying.setColorAt(flying.count++, tint.copy(c).convertLinearToSRGB())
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
    for (const l of o.beams) {
      const left = l.fire - g.tick
      from.set(l.x, l.y, l.z)
      to.set(l.tx, l.ty, l.tz)
      if (left > 0) {
        // The line thickens as it charges, so the last moment to swerve is plain.
        const charge = Math.max(0, 1 - left / 43)
        cards.add(BEAM, from, 0.16 + charge * 0.3, 0xff4a1c, 0.6 + charge * 0.5, 0, 1 - charge, to)
        cards.add(SIGHT, from, 0.16 + charge * 0.24, 0xff4a1c, 0.7 + charge * 0.3, 0, 1 - charge, to)
        cards.add(FLARE, from, 0.8 + charge * 1.2, 0xff7a2a, 0.5 + charge * 0.7, 1)
        from.set(l.tx, l.ty - 0.82, l.tz)
        cards.add(LOCK, from, 10, 0xff5418, 1 + 0.3 * Math.sin(g.tick * 0.7) * charge, charge)
        // A column of light marks the spot when the ring is seen edge on.
        to.set(l.tx, l.ty + 7, l.tz)
        cards.add(BEAM, from, 0.5 + charge * 0.7, 0xff5418, 0.5 + charge * 0.5, 1, 0, to)
      } else {
        const fade = 1 + left / 11
        // Drawn whole for its few frames, since the deck would slice it lengthways.
        cards.add(SIGHT, from, 0.6 + fade * 1.1, 0x3d9bff, 0.3 + fade, 0, 0, to)
        cards.add(FLARE, from, 1.1 + fade, 0x58b4ff, fade, 1)
        cards.add(FLARE, to, 1.6 + fade * 2, 0x8fd0ff, 0.2 + fade, 1)
      }
    }
    for (const s of o.shots) {
      const c = teamLights[g.bikes[s.by].team]
      from.set(s.x, s.y, s.z)
      draw.position.copy(from)
      draw.rotation.set(0.24, g.tick * 0.5, 0.14)
      disc(1.35, c)
      cards.add(FLARE, from, 2.7, c, 0.8, 0.4, 1)
      to.set(s.x - s.dx, s.y - s.dy, s.z - s.dz)
        .sub(from)
        .setLength(16)
        .add(from)
      cards.add(BEAM, from, 1.25, c, 1, 1, 0, to)
    }
    for (const r of g.bikes)
      if (r.alive && o.armed[r.id])
        for (const side of [-1, 1]) {
          draw.position.copy(r.p).addScaledVector(r.d, -1.2)
          draw.position.x += side * r.d.z * 0.95
          draw.position.z -= side * r.d.x * 0.95
          draw.position.y += 1.04 + 0.13 * Math.sin(g.tick * 0.1)
          draw.rotation.set(side * 0.4, g.tick * 0.3 * side, 0)
          disc(0.62, teamLights[r.team])
          cards.add(FLARE, draw.position, 1.4, teamLights[r.team], 0.55, 0, 1)
        }
    // The prize turns above the finish, well clear of every rider.
    draw.position.set(BLADE_FINISH, 33.5, 0)
    draw.rotation.set(0, 0, Math.PI / 2 - 0.2)
    draw.rotateY(g.tick * 0.03)
    disc(5, teamLights[1])
    cards.add(FLARE, draw.position, 11.5, teamLights[1], 0.7, 0.3, 1)
    flying.instanceMatrix.needsUpdate = true
    flying.instanceColor!.needsUpdate = true
    cards.flush()
  }
}
