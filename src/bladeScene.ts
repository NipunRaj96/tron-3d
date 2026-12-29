import * as T from 'three'
import { sky } from './deathScene'
import type { Bike, Game } from './sim'
import { teamLights } from './palette'
import { BLADE_FINISH, bulkheads, DECK, EDGE, LIMIT_X, LIMIT_Z, RAMP_END, shields, START_X } from './blade'

// One static draw for the industrial decks, layered shield walls, towers and neon strips.
function station(root: T.Group, night: { value: number }) {
  const blocks = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({
      uniforms: { night },
      vertexShader: `
    varying vec3 vPos,vNormal,tint;
    void main(){
     vec4 p=instanceMatrix*vec4(position,1.);
     vPos=p.xyz;
     vNormal=normalize(mat3(instanceMatrix)*normal);
     tint=instanceColor;
     gl_Position=projectionMatrix*viewMatrix*p;
    }`,
      fragmentShader: `
    varying vec3 vPos,vNormal,tint;
    uniform float night;
    void main(){
     vec3 p=vPos,n=normalize(vNormal);
     vec3 eye=normalize(cameraPosition-p);
     bool floorTile=n.y>.9;
     vec2 uv=floorTile?p.xz:vec2(abs(n.x)>.5?p.z:p.x,p.y);
     float hash=fract(sin(dot(floor(uv*vec2(.56,.28)),vec2(23.43,4.13)))*14743.);
     float shade=.48+.26*n.y+.18*n.x;
     vec3 col=tint*shade;
     if(tint.r+tint.g+tint.b>1.05)col=tint;
     else if(floorTile){
       float seams=step(.982,max(fract(p.x/6.),fract(p.z/4.)));
       float gloss=pow(max(0.,dot(reflect(-eye,n),normalize(vec3(.87,.26,-.24)))),24.);
       col+=vec3(.53,.22,.15)*gloss+.047*hash-.052*seams;
       float ledge=abs(abs(p.z)-28.);
       col+=.28*exp(-ledge*.22)*(p.y>4.?vec3(1.,.05,.18):vec3(.08,.46,1.));
       if(abs(p.z)<25.&&p.y>7.98&&p.x<219.){
         float arrow=mod(p.x+abs(p.z)*.63,22.);
         col+=vec3(.23,.29,.36)*step(abs(p.z),7.)*(step(arrow,1.2)+step(abs(arrow-3.),.47));
         col+=vec3(.36,.28,.3)*step(abs(abs(p.z)-20.),.1)*step(.5,fract(p.x/5.));
       }
       col+=vec3(.085,.12,.19)*pow(1.-abs(dot(eye,n)),4.);
     }else if(abs(p.x)>325.||abs(p.z)>139.){
       vec2 windowUv=fract(uv*vec2(.56,.28));
       col+=mix(vec3(.06,.41,.64),vec3(.87,.49,.16),step(.93,hash))*step(.68,hash)*step(.34,windowUv.x)*step(.62,windowUv.y);
     }else if(tint.r>.24&&tint.g<.12){
       col+=vec3(.8,.36,.02)*step(.5,fract((p.z+p.y*.7)/3.5));
     }
     float fog=smoothstep(70.,540.,length(cameraPosition-p));
     gl_FragColor=vec4(mix(col,mix(vec3(.59,.38,.57),vec3(.065,.11,.24),night),fog*.9),1.);
    }`,
    }),
    1100,
  )
  let count = 0
  const pose = new T.Object3D(),
    colour = new T.Color()
  function box(x: number, y: number, z: number, w: number, h: number, d: number, paint: number, rz = 0) {
    pose.position.set(x, y, z)
    pose.rotation.z = rz
    pose.scale.set(w, h, d)
    pose.updateMatrix()
    blocks.setMatrixAt(count, pose.matrix)
    blocks.setColorAt(count++, colour.set(paint).convertLinearToSRGB())
  }
  const cyan = 0x45e6ff,
    pink = 0xff4678,
    steel = 0x202b48,
    mint = 0x66ffba
  box(0, -1.6, 0, 2 * LIMIT_X + 5, 3.2, 2 * LIMIT_Z + 5, 0x142039)
  const left = START_X - 12,
    span = BLADE_FINISH - left
  box(left + span / 2, 4, 0, span, 8, EDGE * 2, 0x312440)
  const run = RAMP_END - BLADE_FINISH,
    tilt = -Math.atan2(DECK, run)
  box(
    BLADE_FINISH + run / 2 + Math.sin(tilt) * 0.25,
    4 - 0.25 * Math.cos(tilt),
    0,
    Math.hypot(run, DECK),
    0.5,
    EDGE * 2,
    0x393355,
    tilt,
  )
  for (const sign of [-1, 1]) {
    const side = sign * EDGE
    box(0, 1, sign * (LIMIT_Z + 1), 622, 2, 2, steel)
    box(0, 2, sign * (LIMIT_Z + 1), 622, 0.3, 2, cyan)
    box(sign * (LIMIT_X + 1), 1, 0, 2, 2, 254, steel)
    box(sign * (LIMIT_X + 1), 2, 0, 2, 0.3, 254, cyan)
    box(left + span / 2, 8.2, side, span, 0.38, 0.56, pink)
    box(left + span / 2, 1, side, span, 0.28, 0.56, cyan)
    for (let x = -305; x < 310; x += 10) {
      box(x, 0.02, sign * 103, 6, 0.035, 0.24, cyan)
      if (x > left && x < 219) box(x, 4.5, side, 0.16, 3.8, 0.3, cyan)
    }
    for (const x of shields) {
      box(x, 12, side, 24, 8, 1.2, steel)
      box(x, 16, side, 24, 0.35, 1.25, cyan)
      for (const q of [-1, 1]) box(x + 12 * q, 9, side, 0.68, 14, 1.22, cyan)
    }
    for (let j = 0; j < 48; j++) {
      const x = j * 15 - 354,
        h = 26 + 85 * (0.5 + 0.5 * Math.sin(j * 47.1 + sign * j * 0.32)) ** 3
      const z = sign * (158 + Math.sin(j * 48) * 11)
      box(x, h / 2 - 16, z, 13, h + 24, 16, 0x15182a)
      box(x, h - 4, z, 13.2, 0.35, 16.2, j % 4 === 0 ? pink : cyan)
    }
    for (let j = 0; j < 18; j++) {
      const z = j * 17 - 144,
        h = 27 + 55 * (0.5 + 0.5 * Math.sin(j * 17 + sign)) ** 2
      box(sign * 347, h / 2 - 6, z, 22, h + 12, 14, steel)
    }
    box(BLADE_FINISH, 15, sign * 27, 2, 14, 1, mint)
  }
  for (const w of bulkheads) {
    const middle = (w.lo + w.hi) * 0.5,
      width = w.hi - w.lo
    box(w.x, 10.4, middle, 4, 4.8, width, 0x511220)
    box(w.x, 12.85, middle, 4.2, 0.26, width, 0xffce51)
    for (const end of [w.lo, w.hi]) box(w.x, 10.4, end, 4.2, 4.8, 0.3, 0xffce51)
  }
  box(BLADE_FINISH, 22, 0, 2, 0.75, 55, mint)
  for (let i = 0; i < 28; i++) box(BLADE_FINISH - 1, 8.03, i * 2 - 27, 1.95, 0.045, 2, i % 2 ? mint : 0xffffff)
  blocks.count = count
  blocks.frustumCulled = false
  root.add(blocks)
}

export function bladeScene(scene: T.Scene, night: { value: number }) {
  const root = new T.Group()
  const u = { night, clock: { value: 0 }, rider: { value: new T.Vector3() } }
  const draw = new T.Object3D(),
    to = new T.Vector3(),
    tint = new T.Color()
  const material = new T.MeshBasicMaterial({ toneMapped: false })
  const beams = new T.InstancedMesh(new T.BoxGeometry(), material, 24)
  const flying = new T.InstancedMesh(new T.TorusGeometry(1, 0.15, 4, 16), material, 40)
  for (const m of [beams, flying]) {
    m.frustumCulled = false
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
  }
  function part(mesh: T.InstancedMesh, c: T.ColorRepresentation) {
    draw.updateMatrix()
    mesh.setMatrixAt(mesh.count, draw.matrix)
    mesh.setColorAt(mesh.count++, tint.set(c))
  }
  return (g: Game, b: Bike) => {
    const o = g.objective
    root.visible = o?.kind === 'blade'
    if (o?.kind !== 'blade') return
    if (!root.parent) {
      sky(root, u)
      station(root, night)
      root.add(flying, beams)
      scene.add(root)
    }
    u.clock.value = g.tick / 60
    u.rider.value.copy(b.p)
    flying.count = beams.count = 0
    for (const l of o.beams) {
      const fired = g.tick >= l.fire
      draw.position.set(l.x, l.y, l.z)
      to.set(l.tx, l.ty, l.tz)
      const len = draw.position.distanceTo(to),
        width = fired ? 0.32 : 0.048
      draw.lookAt(to)
      draw.scale.set(width, width, len)
      draw.position.lerp(to, 0.5)
      part(beams, fired ? 0xd5ffff : 0xff6433)
      if (!fired) {
        draw.position.set(l.tx, l.ty - 0.85, l.tz)
        draw.rotation.set(Math.PI / 2, 0, 0)
        draw.scale.setScalar(2.4 + 0.2 * Math.sin(g.tick * 0.42))
        part(flying, 0xff5b18)
      }
    }
    for (const s of o.shots) {
      draw.position.set(s.x, s.y, s.z)
      draw.rotation.set(1.33, g.tick * 0.19, 0.14)
      draw.scale.set(1.27, 0.92, 1.3)
      part(flying, teamLights[g.bikes[s.by].team])
      draw.lookAt(to.set(s.x - s.dx, s.y - s.dy, s.z - s.dz))
      draw.translateZ(1.85)
      draw.scale.set(0.2, 0.12, 3.7)
      part(beams, teamLights[g.bikes[s.by].team])
    }
    for (const r of g.bikes)
      if (r.alive && o.armed[r.id]) {
        for (const side of [-1, 1]) {
          draw.position.copy(r.p).addScaledVector(r.d, -1.2)
          draw.position.x += side * r.d.z * 0.95
          draw.position.z -= side * r.d.x * 0.95
          draw.position.y += 1.04 + 0.13 * Math.sin(g.tick * 0.1)
          draw.rotation.set(1.4, side * 0.54, g.tick * 0.12)
          draw.scale.set(0.59, 0.42, 1.1)
          part(flying, teamLights[r.team])
        }
      }
    for (const mesh of [beams, flying]) {
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }
}
