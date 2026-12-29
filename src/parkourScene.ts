import * as T from 'three'
import type { Game, Bike } from './sim.ts'
import { checkpoints } from './death.ts'
import {
  isParkour,
  parkourBounds,
  parkourGap,
  parkourJumps,
  parkourLevel,
  parkourObstacles,
  parkourObstacleZ,
  type ParkourId,
} from './parkour.ts'

// Distances are in road metres. Both environments have a luminous floor well
// below the decks, a ringed planet and a common atmospheric falloff.
const common = `
uniform float night, clock, lava;
uniform vec3 rider;
vec3 ice = vec3(.19,.94,1.);
vec3 fire = vec3(1.,.39,.065);
vec3 accent(){return mix(ice,fire,lava);}
vec3 haze(){
  return mix(mix(vec3(.62,.81,.94),vec3(.16,.27,.46),night),
             mix(vec3(.96,.43,.28),vec3(.46,.14,.21),night),lava);
}
vec3 fog(vec3 p,vec3 col){
  return mix(col,haze(),smoothstep(32.,460.,length(p-cameraPosition)));
}
float line(float x,float w){
  float aa=max(.0001,.65*fwidth(x));
  return (1.-smoothstep(max(0.,w-aa),w+aa,abs(x)))*min(1.,w/aa);
}
float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
`

function makeStage(id: ParkourId, night: { value: number }) {
  const group = new T.Group()
  const magma = id === 'magma'
  const uniforms = {
    night,
    clock: { value: 0 },
    lava: { value: Number(magma) },
    rider: { value: new T.Vector3() },
  }
  const sky = new T.Mesh(
    new T.BoxGeometry(2, 2, 2),
    new T.ShaderMaterial({
      uniforms,
      depthWrite: false,
      side: T.BackSide,
      vertexShader: `
    varying vec3 look;
    void main(){
      look=position;
      gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
    }`,
      fragmentShader:
        common +
        `
    varying vec3 look;
    void main(){
      vec3 d=normalize(look);
      vec3 zenith=mix(vec3(.14,.19,.53),vec3(.23,.095,.23),lava)*(1.-.81*night);
      vec3 col=mix(haze(),zenith,smoothstep(.015,.48,d.y));
      vec2 star=vec2(atan(d.z,d.x),d.y)*166.;
      col+=step(.986,hash(floor(star)))*(1.-smoothstep(.01,.17,length(fract(star)-.5)))*(.35+.65*night)*smoothstep(.08,.39,d.y);
      vec3 target=normalize(vec3(1.,.21,mix(-.21,.24,lava)));
      vec3 a=d-target;
      float r=length(a);
      vec3 tint=mix(vec3(.43,.84,1.),vec3(1.,.58,.16),lava);
      col+=tint*(.48*exp(-abs(r-.115)*45.)+.13*exp(-5.*r));
      float orbit=length(vec2(a.z,(a.y+.29*a.z)*6.));
      float bands=.38*line(orbit-.21,.011)+.58*line(orbit-.226,.003)+.28*line(orbit-.19,.003);
      if(r<.115){
        float phase=smoothstep(-.085,.12,a.y-.72*a.z);
        col=mix(zenith,tint,.07+.85*phase+.04*sin(a.y*252.+a.z*46.));
        col+=.67*tint*pow(r/.115,9.);
      }
      if(r>.115||a.y+.29*a.z<0.)col+=bands*tint;
      if(d.y<-.01){
        float dist=(cameraPosition.y+52.)/-d.y;
        vec2 p=(cameraPosition.xz+dist*d.xz)*.12;
        float waves=sin(p.x+sin(.42*p.y+clock*.3))+sin(p.y+.66*sin(p.x*1.7+clock*.52));
        vec3 sea=mix(vec3(.23,.48,.72)+.05*waves,vec3(.59,.092,.061)+fire*(.18*waves+.71*exp(-abs(waves)*4.)),lava);
        col=mix(sea,haze(),smoothstep(50.,450.,dist));
      }
      gl_FragColor=vec4(col,1.);
    }`,
    }),
  )
  sky.frustumCulled = false
  sky.renderOrder = 20
  group.add(sky)

  const positions: number[] = [],
    metrics: number[] = [],
    indices: number[] = []
  // Split the deck into independent strips. The inner edge fades away at
  // merges. Store the transverse distances for antialiased paint in the shader.
  for (const side of [-1, 1])
    for (let x = -35; x < 1660; x++) {
      if (parkourGap(x + 0.5, 0, id)) continue
      const start = positions.length / 3
      for (const u of [x, x + 1]) {
        const [lo, hi] = parkourBounds(u, side, id)
        const outside = side < 0 ? lo : hi,
          inside = side < 0 ? hi : lo
        const separation = parkourBounds(u, 1, id)[0] - parkourBounds(u, -1, id)[1]
        const lip = parkourJumps(id).find(([l]) => u <= l && u >= l - 36)?.[0]
        const h = parkourLevel(u, outside, id)
        for (const [z, drop] of [
          [outside, -2],
          [outside, 0],
          [inside, 0],
          [inside, -2],
        ]) {
          positions.push(u, h + drop, z)
          metrics.push(Math.abs(z - outside), hi - lo, separation, lip === undefined ? 0 : lip - u + 1)
        }
      }
      for (let j = 0; j < 3; j++) {
        const i = start + j
        indices.push(i, i + 1, i + 4, i + 4, i + 1, i + 5)
      }
    }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('metric', new T.Float32BufferAttribute(metrics, 4))
  geo.setIndex(indices)
  group.add(
    new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms,
        side: T.DoubleSide,
        vertexShader: `
      attribute vec4 metric;
      varying vec4 m;
      varying vec3 world;
      void main(){
        m=metric;world=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
        fragmentShader:
          common +
          `
      varying vec4 m;
      varying vec3 world;
      void main(){
        float x=world.x,edge=m.x,inner=m.y-edge;
        float dist=mix(edge,min(edge,inner),smoothstep(.01,.45,m.z));
        float lane=abs(edge-m.y*.5);
        vec3 base=mix(vec3(.085,.134,.214),vec3(.173,.113,.145),lava);
        float grid=line(mod(x,5.)-2.5,.033)+line(mod(edge,5.)-2.5,.03);
        vec3 col=base*(1.-.39*night)+.05*grid+.034*exp(-lane*.41);
        col+=accent()*(.09*exp(-dist*.4)+line(dist-.58,.13)+.44*line(dist-1.04,.04));
        col+=vec3(.59,.73,.82)*line(inner,.075)*(1.-smoothstep(.02,.12,m.z))*step(5.,mod(x,9.));
        float dash=step(1.,mod(x-dist,3.));
        col+=accent()*.67*dash*(1.-smoothstep(1.45,1.55,dist))*step(1.08,dist);
        float arrow=line(mod(x+.55*lane,8.)-4.,.45)*(1.-smoothstep(2.7,3.,lane));
        if(m.w>.5){
          col+=vec3(1.,.68,.085)*(.22+.7*arrow+.19*cos(m.w*.79+clock*8.));
          col+=vec3(.89,.73,.4)*line(m.w-1.45,.4);
        }else{
          col+=accent()*arrow*.23*step(23.,mod(x,32.));
        }
        if(x>1595.&&x<1601.)col=mix(vec3(.07),vec3(.94),mod(floor(x/1.5)+floor(world.z/1.5),2.));
        gl_FragColor=vec4(fog(world,col),1.);
      }`,
      }),
    ),
  )

  // One batch per shape. Taller basalt columns and suspended ice spires
  // frame turns. The dynamic collision cylinders use the same shader.
  function material() {
    return new T.ShaderMaterial({
      uniforms,
      vertexShader: `
        varying vec3 world,norm,tint;
        varying vec2 local;
        void main(){
          world=(instanceMatrix*vec4(position,1.)).xyz;
          norm=normalize(mat3(instanceMatrix)*normal);
          tint=instanceColor;
          local=uv;
          gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
        }`,
      fragmentShader:
        common +
        `
        varying vec3 world,norm,tint;
        varying vec2 local;
        void main(){
          vec3 ray=rider-cameraPosition;
          vec3 offset=world-cameraPosition;
          float t=dot(offset,ray)/max(.001,dot(ray,ray));
          if(t>0.&&t<.96&&length(offset-ray*t)<1.32)discard;
          float lit=.71+.29*dot(norm,normalize(vec3(.25,.68,-.64)));
          vec3 col=tint*lit;
          if(tint.r>1.5){
            float stripes=step(.5,fract(local.x*14.+world.y*.25));
            float band=step(.56,fract(local.y*3.));
            col=mix(vec3(.145,.035,.082),vec3(1.,.16,.13),band*(.38+.62*stripes));
            col+=vec3(1.,.65,.32)*line(mod(local.y*3.,1.)-.53,.025);
          }else if(tint.b<.4&&tint.r<.4){
            col*=1.-.44*night;
            col+=accent()*(.36*line(local.y-.89,.004)+.1*line(local.x-.5,.02));
          }else col=tint;
          gl_FragColor=vec4(fog(world,col),1.);
        }`,
    })
  }
  type Part = [number, number, number, number, number, number, T.Color, number?]
  function batch(shape: T.BufferGeometry, items: Part[]) {
    const mesh = new T.InstancedMesh(shape, material(), items.length)
    const tmp = new T.Object3D()
    items.forEach(([x, y, z, w, h, d, color, roll], i) => {
      tmp.position.set(x, y, z)
      tmp.scale.set(w, h, d)
      tmp.rotation.x = roll ?? 0
      tmp.updateMatrix()
      mesh.setMatrixAt(i, tmp.matrix)
      mesh.setColorAt(i, color)
    })
    group.add(mesh)
    return mesh
  }
  const beams: Part[] = [],
    spires: Part[] = []
  const dark = new T.Color(0.085, 0.12, 0.2),
    light = magma ? new T.Color(1, 0.36, 0.08) : new T.Color(0.11, 0.9, 1)
  const mint = new T.Color(0.26, 1, 0.66),
    white = new T.Color(0.98, 0.94, 0.8)
  let seed = 5849
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < 680; i++) {
    const x = rand() * 2130 - 230,
      z = (i % 2 ? 1 : -1) * (109 + rand() * 280)
    const h = 32 + rand() ** 2 * 132,
      r = 5 + rand() * 22
    const shade = rand() * 0.12
    const color = magma ? new T.Color(0.19 + shade, 0.102, 0.156) : new T.Color(0.11, 0.21 + shade, 0.36)
    spires.push([x, h * 0.5 - 69, z, r, h, r, color])
    if (i % 3 === 0) spires.push([x, h - 65, z, 0.19, 28, 0.19, light])
  }
  for (const x of checkpoints) {
    const lo = parkourBounds(x, -1, id)[0],
      hi = parkourBounds(x, 1, id)[1],
      color = x === 1600 ? white : mint
    const y = parkourLevel(x, lo, id)
    beams.push(
      [x, y + 15, (lo + hi) / 2, 2, 1.8, hi - lo + 5, dark],
      [x - 1.04, y + 14.8, (lo + hi) / 2, 0.12, 0.51, hi - lo + 5, color],
    )
    for (const side of [-1, 1]) {
      const z = side < 0 ? lo - 1.4 : hi + 1.4
      beams.push([x, y - 23, z, 3, 82, 2.4, dark], [x - 1.56, y + 7, z, 0.15, 15, 0.65, color])
      for (let j = 0; j < 3; j++)
        beams.push([x - 1.22, y + 15, z - side * (3.3 + j * 1.75), 0.22, 2.3, 0.67, white, side * 0.45])
    }
  }
  for (let x = 0; x <= 1610; x += 12) {
    if (parkourGap(x, 0, id)) continue
    for (const side of [-1, 1]) {
      const z = parkourBounds(x, side, id)[side < 0 ? 0 : 1] + side * 0.6
      const y = parkourLevel(x, z, id)
      beams.push([x, y - 0.32, z, 0.65, 3.5, 0.8, dark], [x, y + 1.62, z, 0.66, 0.42, 0.82, light])
      if (x % 48 === 0) beams.push([x, y - 41, z, 3, 80, 2, dark])
    }
  }
  for (const [, land] of parkourJumps(id)) {
    const width = parkourBounds(land, 1, id)[1] * 2
    beams.push([land, -0.42, 0, 0.45, 0.9, width, mint])
    for (const s of [-1, 1]) beams.push([land, 3, s * (width / 2 + 1), 0.8, 10, 0.8, mint])
  }
  batch(new T.BoxGeometry(1, 1, 1), beams)
  batch(new T.CylinderGeometry(magma ? 0.84 : 0.09, 1, 1, 6, 1, false), spires)
  const obstacles = parkourObstacles(id)
  const danger = new T.Color(2, 0, 0)
  const columns = batch(
    new T.CylinderGeometry(1, 1, 1, 24),
    obstacles.map((p) => [p.x, 0, p.z, p.r, 14, p.r, danger]),
  )
  columns.frustumCulled = false
  const matrix = new T.Matrix4()
  function update(g: Game, b: Bike) {
    uniforms.clock.value = g.tick / 60
    uniforms.rider.value.copy(b.p).addScaledVector(b.n, 1.2)
    obstacles.forEach((p, i) => {
      const z = parkourObstacleZ(p, g.tick)
      matrix.makeScale(p.r, 14, p.r).setPosition(p.x, parkourLevel(p.x, z, id) + 5, z)
      columns.setMatrixAt(i, matrix)
    })
    columns.instanceMatrix.needsUpdate = true
  }
  return { group, update }
}

export function parkourScene(scene: T.Scene, night: { value: number }) {
  const stages = new Map<ParkourId, ReturnType<typeof makeStage>>()
  return (g: Game, rider: Bike) => {
    const id = g.mapId
    for (const stage of stages.values()) stage.group.visible = false
    if (!isParkour(id) || g.objective?.kind !== 'parkour') return
    let stage = stages.get(id)
    if (!stage) {
      stage = makeStage(id, night)
      stages.set(id, stage)
      scene.add(stage.group)
    }
    stage.group.visible = true
    stage.update(g, rider)
  }
}
