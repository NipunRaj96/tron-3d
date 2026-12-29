import * as T from 'three'
import { type Bike, type Game, DROP, ASPECT, PIT, LIP, FLOOR, rideSpeed } from './sim'
import { distantCycle } from './cycle'
import { teamLights } from './palette'

// Project a mirrored low-detail silhouette onto the playing surface. The
// glints live in the normal depth buffer, with no second camera or scene pass.
export function reflections(scene: T.Scene, grain: { value: T.DataTexture }) {
  const mesh = new T.InstancedMesh(
    distantCycle(0).geometry,
    new T.ShaderMaterial({
      uniforms: { grain },
      transparent: true,
      depthWrite: false,
      side: T.BackSide,
      vertexShader: `attribute float finish;
      varying vec3 tint;
      varying vec2 ground;
      varying float strength;
      void main(){
        vec3 v=(instanceMatrix*vec4(position,1.)).xyz;
        float deck=instanceMatrix[3].y < -7. ? -${DROP}. : 0.;
        float height=max(.0,v.y-deck);
        float eye=cameraPosition.y-deck;
        float ratio=eye/max(.1,eye+height);
        ground=mix(cameraPosition.xz,v.xz,ratio);
        float rim=1.-smoothstep(.28,1.,normalize(cameraPosition-vec3(ground.x,deck,ground.y)).y);
        strength=(.18+.27*rim)*exp(-height*.63);
        tint=finish>1.5 ? instanceColor*1.6+vec3(.055) : vec3(.015,.023,.036);
        gl_Position=projectionMatrix*viewMatrix*vec4(ground.x,deck+.017,ground.y,1.);
      }`,
      fragmentShader: `varying vec3 tint;
      varying vec2 ground;
      varying float strength;
      uniform sampler2D grain;
      void main(){
        float wear=texture2D(grain,ground*vec2(.56,.13)).r;
        gl_FragColor=vec4(tint,strength*(.36+wear));
      }`,
    }),
    8,
  )
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = -1
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  return (g: Game, vehicles: { bike: T.Group }[], id: number, first: boolean, scale: number) => {
    mesh.count = 0
    if (scale >= 0.8) {
      const deck = g.sumo || g.objective?.kind === 'race'
      for (const b of g.bikes) {
        if (!b.alive || (first && b.id === id) || b.p.distanceToSquared(g.bikes[id].p) > 42 * 42) continue
        if (g.objective && g.objective.kind !== 'race' && g.objective.kind !== 'ctf') {
          if (b.air || Math.abs(b.p.y) > 0.02 || b.n.y < 0.999 || Math.abs(g.bikes[id].p.y) > 0.1) continue
        } else if (!deck) {
          // Reflect only across a shared flat deck, never through a ramp.
          const eye = g.bikes[id].p
          const r = Math.hypot(b.p.x, b.p.z * ASPECT)
          if (
            b.air ||
            Math.abs(b.p.y - eye.y) > 0.1 ||
            Math.hypot(b.p.x, b.p.z) > FLOOR - 3 ||
            (r > PIT - 3 && r < LIP + 4)
          )
            continue
        }
        const bike = vehicles[b.id].bike
        // bikeLights has updated the vehicle matrices for this tick.
        mesh.setMatrixAt(mesh.count, bike.matrixWorld)
        mesh.setColorAt(mesh.count++, teamLights[b.team])
      }
    }
    mesh.visible = mesh.count > 0
    if (mesh.visible) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }
}

// Short, directional metal sparks. Trigger once for each colliding pair and
// stream from the rear tyre of a sliding bike, including on replay.
// No per-frame allocations and no gameplay randomness.
export function sparks(scene: T.Scene) {
  const capacity = 192
  const mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `varying vec2 st;
      varying vec3 tint;
      void main(){
        st=uv*2.-1.;
        vec4 c=viewMatrix*vec4(instanceMatrix[3].xyz,1.);
        vec2 vel=(viewMatrix*vec4(instanceMatrix[0].xyz,0.)).xy;
        vec2 across=normalize(vec2(-vel.y,vel.x)+.0001);
        c.xy+=position.x*vel+position.y*across*instanceMatrix[1].x;
        tint=instanceColor*smoothstep(.1,1.,-c.z);
        gl_Position=projectionMatrix*c;
      }`,
      fragmentShader: `varying vec2 st;varying vec3 tint;
      void main(){
        float t=1.-smoothstep(.03,1.,dot(st,st));
        gl_FragColor=vec4(tint,t);
      }`,
    }),
    capacity,
  )
  mesh.frustumCulled = mesh.visible = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  const dust = Array.from({ length: capacity }, () => ({
    p: new T.Vector3(),
    v: new T.Vector3(),
    floor: 0,
    life: 0,
  }))
  const prev = new Uint8Array(8),
    mat = new T.Matrix4(),
    tint = new T.Color()
  let cursor = 0,
    lastTick = 0
  const roll = (g: Game, b: Bike, v: T.Vector3) =>
    g.sumo || b.air ? v.copy(b.v) : v.copy(b.d).multiplyScalar(b.speed)
  const va = new T.Vector3(),
    vb = new T.Vector3(),
    side = new T.Vector3()
  return (g: Game, dt: number, cut: boolean) => {
    if (cut) {
      if (mesh.visible) for (const s of dust) s.life = 0
      mesh.visible = false
      for (const b of g.bikes) prev[b.id] = b.impact
      lastTick = g.tick
      return
    }
    // One pair per bike every other tick, whatever the display rate.
    if (g.tick >> 1 !== lastTick >> 1) {
      for (const b of g.bikes) {
        const speed = rideSpeed(b)
        if (!b.alive || b.air || Math.abs(b.slip) < 0.16 || (g.sumo ? b.v.length() : speed) < 12) continue
        side.crossVectors(b.d, b.n)
        roll(g, b, va)
        for (let i = 0; i < 2; i++) {
          const s = dust[cursor++ % capacity]
          const spread = Math.sin(cursor * 9.85)
          s.p.copy(b.p).addScaledVector(b.d, -1.3).addScaledVector(b.n, 0.08)
          s.p.addScaledVector(side, spread * 0.16 - Math.sign(b.slip) * 0.3)
          s.floor = s.p.y - 0.05
          s.v
            .copy(va)
            .multiplyScalar(0.8)
            .addScaledVector(side, Math.sign(b.slip) * -(speed * 0.22 + 5 * Math.abs(spread)))
            .addScaledVector(b.n, 2 + ((cursor * 5) % 5))
          s.life = 0.16 + (cursor % 5) * 0.035
        }
      }
    }
    lastTick = g.tick
    for (const a of g.bikes) {
      if (!a.alive || a.impact <= prev[a.id]) continue
      for (const b of g.bikes) {
        if (a.id >= b.id || !b.alive || b.impact <= prev[b.id] || b.p.distanceToSquared(a.p) > 6 * 6) continue
        const angle = Math.atan2(b.p.z - a.p.z, b.p.x - a.p.x)
        roll(g, a, va)
        roll(g, b, vb)
        for (let i = 0; i < 18; i++) {
          const s = dust[cursor++ % capacity]
          const yaw = angle + Math.sin(i * 9.85) * 0.77 + (i % 2 ? 1 : -1) * 1.57
          const speed = 4 + ((i * 17) % 13)
          s.p.copy(a.p).lerp(b.p, 0.5)
          s.floor = s.p.y + 0.035
          s.p.y += 0.5 + (i % 4) * 0.14
          s.v.set(Math.cos(yaw) * speed, 1 + ((i * 5) % 8), Math.sin(yaw) * speed)
          s.v.addScaledVector(va, 0.25).addScaledVector(vb, 0.25)
          s.life = 0.19 + (i % 7) * 0.033
        }
      }
    }
    for (const b of g.bikes) prev[b.id] = b.impact
    mesh.count = 0
    for (const s of dust) {
      if (s.life <= 0) continue
      s.life -= dt
      s.v.y -= 26 * dt
      s.p.addScaledVector(s.v, dt)
      if (s.p.y < s.floor) {
        s.p.y = s.floor
        s.v.y *= -0.37
      }
      if (s.life <= 0) continue
      const size = Math.min(1, s.life * 6)
      mat.makeTranslation(s.p)
      mat.elements[0] = s.v.x * 0.046 * size
      mat.elements[1] = s.v.y * 0.046 * size
      mat.elements[2] = s.v.z * 0.046 * size
      mat.elements[4] = 0.095 * size
      mesh.setMatrixAt(mesh.count, mat)
      mesh.setColorAt(mesh.count++, tint.setRGB(2.3, 0.35 + 2.1 * s.life, 0.09 + s.life).multiplyScalar(size))
    }
    mesh.visible = mesh.count > 0
    if (mesh.visible) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }
}
