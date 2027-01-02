import { rideSpeed } from './sim'
import { localStorage } from './preferences'
import { bladeScene } from './bladeScene'
import { parkourScene } from './parkourScene'
import { parkourGap, parkourLevel } from './parkour'
import { gpScene } from './gpScene'
import { gpTrack, locate } from './gp'
import { DECK, ground, isRunner, onDeck } from './blade'
import { velocity } from './velocity'
import { deathScene } from './deathScene'
import { level, rampGap } from './death'
import { arenaScene } from './arenaScene'
import { sumoScene } from './sumoScene'
import { wake } from './sumo'
import { course } from './course'
import { reflections, sparks } from './impact'
import { dome } from './dome'
import * as T from 'three'
import { Showroom } from './showroom'
import { bowl } from './bowl'
import { Bike, Game, HEIGHT, clamp, surface, LIFE } from './sim'
import { Suspension } from './motion'
import { cycle, distantCycle, setDetail, pose } from './cycle'
import { teamLights } from './palette'
const V = T.Vector3,
  Y = new V(0, 1, 0),
  right = new V(),
  up = new V(),
  dir = new V(),
  m = new T.Matrix4(),
  tmp = new V(),
  horizon = new V()
const ribbons = [...teamLights, ...teamLights].map(
  (c, i) =>
    new T.ShaderMaterial({
      uniforms: { team: { value: c }, safe: { value: i >= teamLights.length ? 1 : 0 } },
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
      vertexShader: `varying vec2 t;void main(){t=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform vec3 team;uniform float safe; varying vec2 t;
  void main(){
    float d=min(t.y,1.-t.y);
    float nearFade=smoothstep(.05,1.1,1./gl_FragCoord.w);
    if(t.y>1.5){
      float f=abs(t.y-3.);
      float core=1.-smoothstep(.015,.112,f);
      float falloff=(.46-.31*safe)*exp(-3.7*f);
      gl_FragColor=vec4(team*(.68+.78*core)+vec3(.39)*exp(-f*23.),nearFade*(falloff+.69*core)*smoothstep(0.,.07,t.x));
      #include <colorspace_fragment>
      return;
    }
    float edge=exp(-d*12.);
    float streak=smoothstep(.95,1.,sin(120.*t.y))*0.06;
    vec3 col=team*(1.35-d*1.16+streak)+pow(edge,3.)*.83;
    col+=team*edge*.42;
    // A translucent dashed stripe marks passable teammate trails.
    float dash=step(.47,fract(t.x*15.))*smoothstep(.34,.44,d);
    col+=safe*dash*.6;
    gl_FragColor=vec4(col,nearFade*mix(.65+.35*edge,.16+.31*edge+.64*dash,safe)*(.52+.48*smoothstep(.0,.065,t.x)));
    #include <colorspace_fragment>
  }`,
    }),
)
function ribbon(team: number) {
  const geo = new T.BufferGeometry(),
    index: number[] = []
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(1548), 3).setUsage(T.DynamicDrawUsage))
  geo.setAttribute('uv', new T.BufferAttribute(new Float32Array(1032), 2).setUsage(T.DynamicDrawUsage))
  for (let i = 0; i < 128; i++) {
    for (const j of [i * 4, i * 4 + 2]) index.push(j, j + 1, j + 4, j + 4, j + 1, j + 5)
  }
  geo.setIndex(index)
  geo.setDrawRange(0, 0)
  ribbons[team].forceSinglePass = true
  ribbons[team + teamLights.length].forceSinglePass = true
  const mesh = new T.Mesh(geo, ribbons[team])
  mesh.frustumCulled = false
  return mesh
}
const rise = (distance: number) => 0.22 + 0.78 * T.MathUtils.smoothstep(distance, 1.2, 6)
function updateRibbon(g: T.BufferGeometry, b: Bike, tick: number, sumo: boolean) {
  const height = sumo ? 0.26 : HEIGHT
  const pos = g.attributes.position,
    uv = g.attributes.uv
  const joined = b.alive && !b.phase && tick > 0
  b.trail.forEach(({ p, n, t }, i) => {
    const j = i * 4,
      left = b.trail[Math.max(0, i - 1)].p,
      next = b.trail[Math.min(b.trail.length - 1, i + 1)].p
    // Keep the glow on the same side through a stop or a change of direction.
    // Flipping it would twist the ribbon into a knot.
    tmp.subVectors(next, left).cross(n)
    if (tmp.lengthSq() > 1e-6) {
      tmp.normalize()
      right.copy(i && tmp.dot(right) < 0 ? tmp.negate() : tmp)
    }
    const age = 1 - (tick - t) / (sumo ? 60 : LIFE)
    pos.setXYZ(j, p.x + n.x * 0.01, p.y + n.y * 0.01, p.z + n.z * 0.01)
    // The wall grows out of the rear wheel over a few metres. At full height it
    // would stand up beside a leaning bike like a spike. Older light that the
    // rider passes again keeps its true, lethal height.
    const fresh = joined && i > b.trail.length - 16
    const top = fresh ? height * rise(p.distanceTo(b.p)) : height
    pos.setXYZ(j + 1, p.x + n.x * top, p.y + n.y * top, p.z + n.z * top)
    for (let k = 0; k < 2; k++) {
      tmp
        .copy(p)
        .addScaledVector(n, 0.037)
        .addScaledVector(right, k ? 1.45 : -1.45)
      pos.setXYZ(j + 2 + k, tmp.x, tmp.y, tmp.z)
    }
    uv.setXY(j, age, 0)
    uv.setXY(j + 1, age, 1)
    uv.setXY(j + 2, age, 2)
    uv.setXY(j + 3, age, 4)
  })
  let count = b.trail.length
  // A predicted rider may lead the most recent server sample. Join it to the wheel.
  if (joined && count > 0) {
    // Reversing in Sumo lays the light from the front wheel instead.
    const back = sumo && wake(b) > 0 ? -1 : 1
    const end = dir.copy(b.p).addScaledVector(b.d, -1.22 * back)
    // Only the newest samples can be ahead of a bike drawn between two ticks.
    const oldest = Math.max(1, count - 2)
    while (count > oldest && tmp.subVectors(b.trail[count - 1].p, end).dot(b.d) * back > 0) count--
    const j = count * 4
    tmp.crossVectors(b.d, b.n).normalize()
    right.copy(tmp.dot(right) < 0 ? tmp.negate() : tmp)
    for (let k = 0; k < 4; k++) {
      tmp
        .copy(end)
        .addScaledVector(b.n, k === 1 ? height * rise(1.22) : 0.038)
        .addScaledVector(right, k < 2 ? 0 : k === 2 ? -1.45 : 1.45)
      pos.setXYZ(j + k, tmp.x, tmp.y, tmp.z)
      uv.setXY(j + k, 1, k === 3 ? 4 : k)
    }
    count++
  }
  // Only upload populated vertices. A Sumo trail is at most 31 rows.
  if (count > 1) {
    for (const a of [pos, uv] as T.BufferAttribute[]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, count * 4 * a.itemSize)
      a.needsUpdate = true
    }
  }
  g.setDrawRange(0, Math.max(0, count - 1) * 12)
}
function aura(team: number) {
  const mesh = new T.Mesh(
    new T.PlaneGeometry(6.4, 3.7),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { tint: { value: teamLights[team] }, braking: { value: 0 } },
      vertexShader: `varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 u;uniform vec3 tint;uniform float braking;
    void main(){
      vec2 p=(u-.5)*2.;
      float lamp=exp(-5.*p.x*p.x-6.*p.y*p.y);
      float wheels=exp(-5.*p.y*p.y-26.*pow(abs(abs(p.x)-.39),2.));
      float shadow=exp(-7.*p.x*p.x-25.*p.y*p.y);
      float tire=exp(-85.*p.y*p.y-82.*pow(abs(abs(p.x)-.39),2.));
      float stop=braking*exp(-15.*(p.x+.57)*(p.x+.57)-12.*p.y*p.y);
      vec3 col=vec3(.002,.004,.008)+tint*(.31*lamp+.72*wheels)*(1.-tire);
      col+=vec3(1.,.035,.008)*stop;
      gl_FragColor=vec4(col,min(1.,.68*lamp+.51*wheels+.43*shadow+.76*tire));
      #include <colorspace_fragment>
    }`,
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = 0.022
  return mesh
}
const markerGeometry = new T.ConeGeometry(0.18, 0.32, 4)
const markers = teamLights.map((light) => {
  const material = new T.MeshBasicMaterial({ fog: false })
  material.color = light
  return material
})
function tailLight(team: number) {
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: {
      team: { value: teamLights[team] },
      size: { value: 1 },
      power: { value: 1 },
      braking: { value: 0 },
    },
    vertexShader: `varying vec2 v;uniform float size;void main(){
      v=uv;
      vec4 pos=modelViewMatrix*vec4(0.,0.,0.,1.);
      pos.xy+=position.xy*size;
      gl_Position=projectionMatrix*pos;
    }`,
    fragmentShader: `uniform vec3 team;uniform float power,braking;varying vec2 v;
    void main(){vec2 p=(v-.5)*2.;
      float shine=exp(-dot(p,p)*5.5)+exp(-p.x*p.x*4.-p.y*p.y*110.)*.45;
      gl_FragColor=vec4(mix(team+.055,vec3(1.,.041,.012),braking*.93),power*shine);
    }`,
  })
  const light = new T.Mesh(new T.PlaneGeometry(2.1, 1.55), mat)
  light.position.set(-1.92, 0.58, 0)
  return light
}
function vehicle(team: number, high: boolean, articulated: boolean) {
  const root = new T.Group(),
    bike = cycle(team, high, false, articulated),
    shadow = aura(team),
    trail = ribbon(team)
  const marker = new T.Mesh(markerGeometry, markers[team])
  marker.rotation.z = Math.PI
  marker.position.y = 2.65
  const distant = distantCycle(team)
  const boost = tailLight(team)
  marker.visible = boost.visible = false
  root.add(bike, shadow, marker, boost, distant)
  return { root, bike, shadow, trail, marker, boost, distant, motion: new Suspension() }
}
// One batched light pass for all eight riders. Project small cones onto the same
// surface as the wheels. The local beam is shaded in the arena material.
function bikeLights(scene: T.Scene) {
  const quads = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `varying vec2 st; varying vec3 tint;
      void main(){
        st=uv-.5; tint=instanceColor;
        vec4 c=viewMatrix*vec4(instanceMatrix[3].xyz,1.);
        c.xy+=position.xy*instanceMatrix[0].xy;
        gl_Position=projectionMatrix*c;
      }`,
      fragmentShader: `varying vec2 st; varying vec3 tint;
      void main(){
        float f=exp(-dot(st,st)*17.);
        gl_FragColor=vec4(tint,f*.72+pow(f,7.)*.45);
      }`,
    }),
    40,
  )
  const geo = new T.BufferGeometry()
  const positions = new T.BufferAttribute(new Float32Array(8 * 18 * 3), 3).setUsage(T.DynamicDrawUsage)
  const uvs: number[] = [],
    indices: number[] = []
  for (let i = 0; i < 8 * 9; i++) {
    uvs.push(0, (i % 9) / 8, 1, (i % 9) / 8)
    const j = i * 2
    if (i % 9 !== 8) indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3)
  }
  geo.setAttribute('position', positions)
  geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  const beams = new T.Mesh(
    geo,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      vertexShader: `varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
      uniforms: { strength: { value: 0.53 } },
      fragmentShader: `varying vec2 st; uniform float strength;void main(){
      float x=abs(st.x-.5)*2.;
      float f=(1.-smoothstep(.19,1.,x))*smoothstep(.02,.2,st.y)*(1.-smoothstep(.21,1.,st.y));
      gl_FragColor=vec4(.75,.76,.86,f*strength);
    }`,
    }),
  )
  beams.material.forceSinglePass = true
  quads.frustumCulled = beams.frustumCulled = false
  quads.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(quads, beams)
  const tint = new T.Color(),
    point = new V(),
    n = new V(),
    side = new V(),
    eye = new V()
  let count = 0,
    cones = 0
  const protectedLight = new T.Color(0xd5f8ff),
    headlamp = new T.Color(0xfff1de)
  function halo(x: number, y: number, w: number, h: number, power: number, color: T.Color, model: T.Matrix4) {
    if (power <= 0.012) return
    point.set(x, y, 0).applyMatrix4(model)
    m.identity().setPosition(point)
    m.elements[0] = w
    m.elements[1] = h
    quads.setMatrixAt(count, m)
    quads.setColorAt(count++, tint.copy(color).multiplyScalar(power))
  }
  return (bikes: ReturnType<typeof vehicle>[], game: Game, rider: Bike, camera: T.Camera, first: boolean) => {
    count = cones = 0
    for (const b of game.bikes) {
      if (!b.alive) continue
      const local = b === rider
      const dist = b.p.distanceTo(rider.p)
      const obj = bikes[b.id].bike
      obj.updateWorldMatrix(true, false)
      const model = obj.matrixWorld
      const front = eye.subVectors(camera.position, b.p).normalize().dot(b.d)
      if (!local || !first) {
        const power = b.phase ? 0.78 : 0.225
        const team = b.phase ? protectedLight : teamLights[b.team]
        if (dist < 75) {
          halo(-1.24, 0.61, 1.98, 2.04, power, team, model)
          halo(1.24, 0.61, 1.98, 2.04, power, team, model)
          halo(-0.17, 1.32, 1.26, 1.48, power * 0.68, team, model)
        }
        if (!local)
          halo(1.92, 0.81, 2.5 + dist * 0.012, 1.32 + dist * 0.008, clamp(front) * 0.92, headlamp, model)
      }
      if (local || b.air || dist > 145) continue
      side.crossVectors(b.d, b.n)
      for (let row = 0; row <= 8; row++) {
        const x = 1 + row * 1.78
        for (const sign of [-1, 1]) {
          point
            .copy(b.p)
            .addScaledVector(b.d, x)
            .addScaledVector(side, sign * (0.96 + 0.52 * x))
          const correction =
            game.sumo || game.objective?.kind === 'race'
              ? (n.copy(Y), point.y)
              : game.objective && game.objective.kind !== 'ctf'
                ? (n.copy(b.n), 0)
                : surface(point, n)
          point.addScaledVector(n, 0.075 - correction)
          positions.setXYZ(cones++, point.x, point.y, point.z)
        }
      }
    }
    beams.material.uniforms.strength.value = game.sumo ? 0.29 : 0.53
    geo.setDrawRange(0, (cones / 18) * 48)
    positions.needsUpdate = true
    quads.count = count
    quads.instanceMatrix.needsUpdate = true
    if (quads.instanceColor) quads.instanceColor.needsUpdate = true
  }
}
function debris(scene: T.Scene) {
  const count = 896,
    mesh = new T.InstancedMesh(new T.OctahedronGeometry(0.12), new T.MeshBasicMaterial(), count)
  mesh.frustumCulled = false
  mesh.visible = false
  // One instanced billboard pass for the flash and the luminous fragments.
  // Depth testing keeps the burst behind any nearby crest or passing bike.
  const flares = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `varying vec3 tint; varying vec2 st;
    void main(){
      vec4 v=viewMatrix*vec4(instanceMatrix[3].xyz,1.);
      float size=instanceMatrix[0].x;
      float nearFade=smoothstep(.5,2.6,-v.z);
      v.xy+=position.xy*vec2(size,min(size,2.95));
      st=uv*2.-1.;
      tint=instanceColor*nearFade;
      gl_Position=projectionMatrix*v;
    }`,
      fragmentShader: `varying vec3 tint; varying vec2 st;
    void main(){
      float r=dot(st,st);
      float a=exp(-5.5*r)+exp(-58.*r);
      gl_FragColor=vec4(tint+.12*max(tint.r,tint.b)*exp(-24.*r),a);
    }`,
    }),
    count + 8,
  )
  flares.frustumCulled = flares.visible = false
  flares.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh, flares)
  const flashes = Array.from({ length: 8 }, () => ({ pos: new V(), life: 0, team: 0 }))
  const tint = new T.Color()
  function flare(p: T.Vector3, size: number, color: T.Color, strength: number) {
    m.makeScale(size, size, size).setPosition(p)
    flares.setMatrixAt(flares.count, m)
    flares.setColorAt(flares.count++, tint.copy(color).multiplyScalar(strength))
  }
  const palette = [new T.Color(0xffffff), new T.Color(0x172944), ...teamLights]
  const dust = Array.from({ length: count }, () => ({ v: new V(), pos: new V(), life: 0, color: 0 }))
  const item = new T.Object3D()
  let cursor = 0
  return {
    explode(b: Bike) {
      mesh.visible = true
      const flash = flashes[b.id]
      flash.pos.copy(b.p).addScaledVector(b.n, 1.26)
      flash.team = b.team
      flash.life = 0.33
      for (let i = 0; i < 112; i++) {
        const k = cursor++ % count,
          d = dust[k]
        d.pos
          .copy(b.p)
          .addScaledVector(b.n, 0.22 + Math.random() * 1.4)
          .addScaledVector(b.d, Math.random() * 3.5 - 1.75)
        d.life = 0.36 + Math.random() * 0.92
        d.v
          .randomDirection()
          .multiplyScalar(Math.random() * 14)
          .addScaledVector(b.n, 5)
          .addScaledVector(b.d, 7)
        d.color = i % 6 === 0 ? 0 : i % 4 ? 2 + b.team : 1
      }
    },
    update(dt: number, flat = false) {
      if (!mesh.visible) return
      let k = 0
      flares.count = 0
      for (const f of flashes) {
        if ((f.life -= dt) > 0) flare(f.pos, 12 - 16 * f.life, palette[2 + f.team], 2.6 * f.life)
      }
      for (const d of dust) {
        if (d.life > dt) {
          d.v.y -= 20 * dt
          d.life -= dt
          d.pos.addScaledVector(d.v, dt)
          const depth = flat ? (tmp.copy(Y), d.pos.y) : surface(d.pos, tmp)
          if (depth < 0) {
            d.pos.addScaledVector(tmp, -depth)
            if (d.v.dot(tmp) < 0) d.v.reflect(tmp).multiplyScalar(0.49)
          }
          item.position.copy(d.pos)
          item.rotation.set(d.life * 8, k, d.life * 14)
          item.scale.set(1, 0.44, 1.85).multiplyScalar(clamp(d.life * 2))
          item.updateMatrix()
          mesh.setMatrixAt(k, item.matrix)
          mesh.setColorAt(k++, palette[d.color])
          if (d.color !== 1) flare(d.pos, 1.12 * clamp(d.life * 3), palette[d.color], d.color ? 0.25 : 0.14)
        } else d.life = 0
      }
      mesh.count = k
      mesh.visible = k > 0
      flares.visible = flares.count > 0
      mesh.instanceMatrix.needsUpdate = flares.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      if (flares.instanceColor) flares.instanceColor.needsUpdate = true
    },
  }
}
export class View {
  // Multisampling is fixed for the life of the page. Skip it where an earlier
  // match showed the GPU cannot spare it, or the rider asked for Performance.
  renderer = new T.WebGLRenderer({
    antialias:
      localStorage.getItem('quality') !== 'low' && !(Number(localStorage.getItem('renderScale') ?? 1) < 0.6),
    powerPreference: 'high-performance',
  })
  camera = new T.PerspectiveCamera(58, 1, 0.065, 1100)
  scene = new T.Scene()
  stadium = new T.Scene()
  uniforms = bowl(this.stadium)
  drawBlade = bladeScene(this.scene, this.uniforms.night)
  drawGp = gpScene(this.scene, this.uniforms.night)
  drawParkour = parkourScene(this.scene, this.uniforms.night)
  drawVelocity = velocity(this.scene)
  drawDeath = deathScene(this.scene, this.uniforms.night)
  drawArena = arenaScene(this.scene)
  drawSumo = sumoScene(this.scene)
  drawCourse = course(this.scene, this.uniforms.time)
  drawDome = dome(this.scene, this.uniforms.zone)
  bikes: ReturnType<typeof vehicle>[] = []
  showroom = new Showroom()
  particles = debris(this.scene)
  lights = bikeLights(this.scene)
  reflect = reflections(this.scene, this.uniforms.weather)
  scatter = sparks(this.scene)
  orientation = new T.Quaternion()
  target = new T.Quaternion()
  facing = new V()
  reset = true
  scale = 1
  detail = true
  first = false
  steady = false
  rear = false
  glance = 0
  orbit = 0
  spectator = -1
  replaying = false
  cut = false
  nextRider(game: Game, id: number) {
    if (game.bikes[id].lives) return
    for (let i = 1; i <= game.bikes.length; i++) {
      const j = (this.following + i) % game.bikes.length
      if (game.bikes[j].alive) {
        this.spectator = j
        break
      }
    }
  }
  constructor() {
    this.scene.add(this.stadium)
    document.body.prepend(this.renderer.domElement)
    this.resize()
  }
  // Build every shader behind the menu. Otherwise the first crash, dome or jump
  // of a session compiles its own and drops frames.
  warm() {
    // Three.js picks a different program once a mesh has instance colours, and
    // allocates them on first use. Settle that before compiling.
    this.scene.traverse((o) => {
      const mesh = o as T.InstancedMesh
      if (!mesh.isInstancedMesh || mesh.instanceColor) return
      const { vertexShader } = mesh.material as T.ShaderMaterial
      if (!vertexShader || vertexShader.includes('instanceColor')) mesh.setColorAt(0, new T.Color())
    })
    this.renderer.compileAsync(this.scene, this.camera).catch(() => {})
    // Bike meshes are merged on first use, including when quality steps down.
    for (const high of [true, false]) cycle(0, high, false, true)
    cycle(0, false)
    distantCycle(0)
  }
  resize() {
    const w = innerWidth,
      h = innerHeight
    const ratio = Math.min(devicePixelRatio, Math.sqrt(2080000 / (w * h))) * this.scale
    const canvas = this.renderer.domElement
    if (
      canvas.width !== Math.floor(w * ratio) ||
      canvas.height !== Math.floor(h * ratio) ||
      this.renderer.getPixelRatio() !== ratio
    ) {
      this.renderer.setDrawingBufferSize(w, h, ratio)
    }
    canvas.style.width = w + 'px'
    canvas.style.height = h + 'px'
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }
  garageAngle = Math.atan2(0.608, 0.794)
  menu() {
    this.reset = true
    const c = this.camera
    this.bikes.forEach((b) => (b.root.visible = b.trail.visible = false))

    this.particles.update(2)
    this.uniforms.lamp.value = 0
    c.clearViewOffset()
    const portrait = c.aspect <= 1
    // Keep the front tyre and reflection above the paint selector on wide screens.
    const offset = portrait ? 0.155 : clamp(0.022 + (c.aspect - 1.6) * 0.15, 0.017, 0.072)
    const distance = portrait ? 5.1 : 5.96
    c.position.set(Math.sin(this.garageAngle), 0.065, -Math.cos(this.garageAngle)).multiplyScalar(distance)
    c.position.y += 0.84
    c.up.copy(Y)

    c.lookAt(0, 0.84, 0)
    c.fov =
      (2 *
        Math.atan((Math.max(portrait ? 7.05 : 3.18, (portrait ? 4.33 : 6.34) / c.aspect) / distance) * 0.5) *
        180) /
      Math.PI
    c.updateProjectionMatrix()
    c.setViewOffset(
      innerWidth,
      innerHeight,
      portrait ? 0 : -innerWidth * (innerWidth < 960 ? 0.218 : 0.199),
      innerHeight * offset,
      innerWidth,
      innerHeight,
    )
    this.showroom.render(this.renderer, c)
  }
  inspect(angle: number) {
    const c = this.camera

    c.clearViewOffset()
    c.position.set(Math.sin(angle) * 6, 1.92, -Math.cos(angle) * 6)
    c.lookAt(0, 0.87, 0)
    c.fov = (2 * Math.atan(Math.max(2.61, 4.65 / c.aspect) / 12) * 180) / Math.PI
    c.updateProjectionMatrix()
    this.showroom.render(this.renderer, c)
  }
  lastAlive: boolean[] = []
  following = -1
  airOffset = 0
  buffet = 0
  draw(game: Game, id: number, dt: number) {
    const { camera: c, uniforms, particles } = this
    if (this.reset) {
      this.showroom.release()
      this.particles.update(2)
    }
    const parkour = game.objective?.kind === 'parkour',
      hunt = game.objective?.kind === 'blade' ? game.objective : undefined,
      gp = game.objective?.kind === 'gp'
    const blade = !!hunt
    const death = game.objective?.kind === 'death' || blade || parkour || gp
    this.stadium.visible = !death
    if (!death) {
      this.uniforms.setMap(game.mapId)
      this.uniforms.lite(this.scale < 0.7)
    }
    const circuit = game.objective?.kind === 'race' || death
    const flat = !!game.sumo || circuit
    this.uniforms.arch.visible = !flat && game.mapId === 'helix'
    this.uniforms.objective.value = circuit ? 2 : game.objective ? 1 : 0
    this.uniforms.setDeck(flat)
    this.drawDome(game)
    const subject = game.bikes[id]
    if (this.reset || subject.alive) this.spectator = -1
    const first = this.first && !this.rear && !this.glance
    const focus = game.bikes[this.spectator]
    uniforms.time.value = game.tick / 60
    const showBurst =
      game.sumo && !subject.alive && game.crashes.some((e) => e.victim === id && game.elapsed - e.at < 48)
    const rider =
      this.replaying || subject.alive || subject.respawn || showBurst
        ? subject
        : focus?.alive
          ? focus
          : (game.bikes.find((b) => b.alive && b.team === subject.team) ??
            game.bikes.find((b) => b.alive) ??
            subject)
    const snap =
      this.cut ||
      this.reset ||
      game.status === 'ready' ||
      this.following !== rider.id ||
      !this.lastAlive[rider.id]
    this.drawArena(game, rider)
    this.drawSumo(game)
    this.drawDeath(game, rider)
    this.drawBlade(game, rider)
    this.drawGp(game, rider)
    this.drawParkour(game, rider)
    this.drawVelocity(
      !this.steady && rider.alive && game.status === 'race' ? rideSpeed(rider, !!game.sumo) : 0,
      rider.turn,
      dt,
    )
    this.following = rider.id
    if (this.cut) {
      this.particles.update(2)
      this.lastAlive = game.bikes.map((b) => b.alive)
    }
    if (this.bikes.length !== game.bikes.length || this.reset) {
      this.bikes.forEach((v) => {
        this.scene.remove(v.root, v.trail)
        v.trail.geometry.dispose()
        v.shadow.material.dispose()
        v.shadow.geometry.dispose()
        v.boost.geometry.dispose()
        v.boost.material.dispose()
      })
      this.detail = this.scale > 0.7
      this.bikes = game.bikes.map((b) => {
        const v = vehicle(b.team, b.id === id && this.detail, b.id === id)
        this.scene.add(v.root, v.trail)
        return v
      })
      this.lastAlive = game.bikes.map((b) => b.alive)
      c.clearViewOffset()
    }
    if (this.detail !== this.scale > 0.7) {
      this.detail = this.scale > 0.7
      setDetail(this.bikes[id].bike, this.detail)
    }
    game.bikes.forEach((b, i) => {
      const { root, bike, shadow, trail, marker, boost, distant } = this.bikes[i]
      // Defenders ride below the runners and have to time a jump they cannot see.
      const above = hunt && !isRunner(rider, hunt) && isRunner(b, hunt) && onDeck(b)
      marker.visible = b.alive && (above || (b.team === rider.team && rider !== b))
      if (marker.visible) marker.scale.setScalar(clamp(rider.p.distanceTo(b.p) * 0.07, 1, 12))
      // At long range keep a small, team-coloured light visible on the horizon.
      const distance = rider.p.distanceTo(b.p)
      const far = clamp((distance - 38) / 68)
      const glow = boost.material.uniforms
      boost.visible = true
      boost.position.set(-1.93, 0.72 + far * 0.6, 0)
      glow.size.value = (b.boost ? 2.03 : 1.3) + distance * 0.011
      glow.power.value = b.phase ? 0.65 + 0.31 * Math.sin(game.tick * 0.39) : b.boost ? 1.15 : 0.48 + far * 0.5
      if (this.lastAlive[i] && !b.alive) particles.explode(b)
      const reset = this.cut || this.reset || game.status === 'ready' || !this.lastAlive[i]
      this.lastAlive[i] = b.alive
      root.visible = b.alive
      // Hysteresis avoids repeated detail changes near the transition distance.
      const threshold = this.scale < 0.74 ? 40 : 82
      distant.visible = distance > threshold + (distant.visible ? -5 : 5)
      bike.visible = !distant.visible
      shadow.visible = !b.air && !distant.visible
      trail.visible = true
      trail.material =
        ribbons[
          b.team +
            (game.lesson || (hunt ? isRunner(b, hunt) : !game.sumo && b.team === rider.team && b !== rider)
              ? teamLights.length
              : 0)
        ]
      updateRibbon(trail.geometry, b, game.tick, !!game.sumo || (!!hunt && isRunner(b, hunt)))
      root.position.copy(b.p)
      right.crossVectors(b.d, b.n).normalize()
      this.target.setFromRotationMatrix(m.makeBasis(b.d, b.n, right))
      const roll = b.air ? (9 * dt) / (root.quaternion.angleTo(this.target) || 1) : 1
      root.quaternion.slerp(
        this.target,
        reset || first ? 1 : Math.min(roll, 1 - Math.exp(-dt * (b.air ? 13 : 34))),
      )
      const state = this.bikes[i].motion
      state.update(b, !!game.sumo, dt, reset)
      pose(bike, state, first && b === rider, b.pitch)
      distant.rotation.copy(bike.rotation)
      glow.braking.value = state.brake
      glow.power.value += state.brake * 0.57
      shadow.material.uniforms.braking.value = state.brake
      boost.position.z = Math.sin(state.lean) * 0.64
      boost.position.y = 0.68 * Math.cos(state.lean) + state.travel + far * 0.6
    })
    particles.update(dt, flat)
    if (rider.alive || this.reset || this.cut) {
      const b = rider,
        k = snap ? 1 : 1 - Math.exp(-dt * (first ? 25 : b.air ? 7 : 10 - Math.abs(b.turn) * 4.75))
      right.crossVectors(b.d, b.n).normalize()
      if (b.air && !first) {
        dir.copy(b.d)
        dir.y *= 0.58
        dir.normalize()
        up.crossVectors(right, dir).normalize()
        this.target.setFromRotationMatrix(m.makeBasis(dir, up, right))
      } else this.target.setFromRotationMatrix(m.makeBasis(b.d, b.n, right))
      // Leaving a wall rolls the bike upright. Pan there instead of whipping round.
      const swing = this.orientation.angleTo(this.target)
      this.orientation.slerp(this.target, b.air && !snap ? Math.min(k, (4.2 * dt) / (swing || 1)) : k)
      this.facing.set(1, 0, 0).applyQuaternion(this.orientation)
      right.set(0, 0, 1).applyQuaternion(this.orientation)
      up.set(0, 1, 0).applyQuaternion(this.orientation)
      // Blend the horizon separately from the vehicle frame. Preserve clearance on near-vertical climbs.
      horizon.copy(Y).projectOnPlane(this.facing)
      c.up
        .copy(up)
        .lerp(horizon, first ? 0.53 : 0.69)
        .normalize()
      // Slide beside the airborne ribbon to keep the bike and landing in view.
      this.airOffset +=
        ((b.air && !this.steady ? 4.25 : 0) - this.airOffset) * (snap ? 1 : 1 - Math.exp(-dt * (b.air ? 6 : 9)))
      this.orbit += (-this.glance * 1.29 - this.orbit) * (snap ? 1 : 1 - Math.exp(-dt * 14))
      const ride = this.bikes[b.id].motion
      if (first) {
        c.position
          .copy(b.p)
          .addScaledVector(b.n, this.steady ? 1.72 : 1.72 + ride.travel * 0.62 - ride.tuck * 0.46)
          .addScaledVector(b.d, 0.36)
          .addScaledVector(right, this.steady ? 0 : Math.sin(ride.lean) * 0.58)
        if (!this.steady) c.up.applyAxisAngle(this.facing, ride.lean * 0.19)
        dir
          .copy(this.facing)
          .addScaledVector(up, -0.12)
          .applyAxisAngle(right, b.pitch * 0.55 + (this.steady ? 0 : ride.pitch * 0.52))
      } else {
        const speed = this.steady ? 0.5 : clamp((b.speed - 12) / 57)
        // Drop towards the road at speed. A lower eye makes the surface rush past.
        const crouch = this.steady || b.air ? 0 : speed * speed * (circuit ? 0.95 : 0.5)
        c.position
          .copy(b.p)
          .addScaledVector(this.facing, (game.sumo ? -8.45 : circuit ? -7.9 : -6.55) - speed * 1.02)
          .addScaledVector(up, (game.sumo ? 4.6 : circuit ? 3.65 : 2.7) - crouch)
        c.position.addScaledVector(c.up, 0.32).addScaledVector(right, this.airOffset)
        if (this.rear || Math.abs(this.orbit) > 0.001) {
          c.position
            .sub(b.p)
            .applyAxisAngle(up, this.rear ? Math.PI : this.orbit)
            .add(b.p)
        }
        if (parkour) {
          if (!parkourGap(c.position.x, c.position.z, game.mapId))
            c.position.y = Math.max(c.position.y, parkourLevel(c.position.x, c.position.z, game.mapId) + 1.45)
        } else if (blade) {
          // Under the bridge the camera stays under it too.
          if (b.p.y > DECK - 1 || Math.abs(c.position.z) > 12)
            c.position.y = Math.max(c.position.y, ground(c.position.x, c.position.z, b.p.y) + 1.48)
          else c.position.y = clamp(c.position.y, 1.3, DECK - 1.8)
        } else if (gp) {
          c.position.y = Math.max(
            c.position.y,
            locate(gpTrack(game.mapId), c.position.x, c.position.z).y + 1.45,
          )
        } else if (death) {
          if (!rampGap(c.position.x, c.position.z))
            c.position.y = Math.max(c.position.y, level(c.position.x, c.position.z) + 1.5)
        } else {
          const dist = surface(c.position, tmp)
          if (dist < 0.75) c.position.addScaledVector(tmp, 0.75 - dist)
        }
        const lift = game.sumo
          ? clamp((Math.hypot(b.p.x - game.sumo.x, b.p.z - game.sumo.z) - game.sumo.radius) / 54) * 1.46
          : 0
        dir
          .copy(b.p)
          .addScaledVector(b.n, 1.32 + lift)
          .addScaledVector(this.facing, 1.12)
          .addScaledVector(b.d, 1.04)
          .sub(c.position)
        if (this.rear || Math.abs(this.orbit) > 0.001) {
          const ahead = this.rear ? -1 : Math.cos(this.orbit)
          dir
            .copy(b.p)
            .addScaledVector(b.n, 1.33)
            .addScaledVector(this.facing, 2.16 * ahead)
            .sub(c.position)
        }
        if (b.air) dir.y -= 0.28
        if (!this.steady) {
          if (!this.rear && Math.abs(this.orbit) < 0.01) dir.addScaledVector(right, ride.look * 1.18)
          c.position.addScaledVector(up, ride.travel * 0.58)
        }
      }
      if (b.impact && !this.steady) c.position.addScaledVector(right, 0.07 * Math.sin(b.impact * 2))
      const rush = this.steady ? 0 : T.MathUtils.smoothstep(rideSpeed(b, !!game.sumo), 16, 250 / 3.6)
      // Wind buffeting builds over the last third of the speed range. Shake the
      // aim, not the position, so the camera never clips the road.
      // The aim line is 1 m long in first person and about 10 m behind the bike.
      // Scale by it so both views turn by the same small angle.
      const shake = b.air || game.status !== 'race' ? 0 : rush ** 4 * 0.0033 * dir.length()
      this.buffet += dt * 60
      dir
        .addScaledVector(up, shake * (Math.sin(this.buffet * 0.83) + 0.6 * Math.sin(this.buffet * 1.61)))
        .addScaledVector(right, shake * 0.7 * Math.sin(this.buffet * 0.59 + 1))
      c.lookAt(tmp.copy(c.position).add(dir))
      c.fov +=
        ((first ? 78 : game.sumo ? 64 : circuit ? 62 : this.steady ? 60 : 57) +
          rush * (first ? 16 : 23) +
          (b.boost > 0 && !this.steady ? 6 : 0) -
          c.fov) *
        k
      c.updateProjectionMatrix()
      uniforms.team.value.copy(teamLights[b.team])
      uniforms.head.value.copy(b.p)
      uniforms.forward.value.copy(b.d)
      uniforms.groundUp.value.copy(b.n)
      uniforms.lamp.value = b.alive ? (first ? 0.8 : 1) : 0
      uniforms.headAngle.value = ride.fork * 0.6
      uniforms.braking.value = ride.brake
    } else uniforms.lamp.value = 0
    this.drawCourse(game, rider.id, c)
    this.lights(this.bikes, game, rider, c, first)
    this.reflect(game, this.bikes, rider.id, first, this.scale)
    this.scatter(game, dt, this.reset || this.cut)
    this.cut = false
    this.reset = false
    this.renderer.render(this.scene, c)
  }
}
