import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ARC, INNER, OUTER, SECTORS, FINISH, BASE, barriers, flagPosition } from './objectives'
import { teamLights } from './palette'
import type { Game } from './sim'

// Batch static frames, light strips and hazard casings into one opaque mesh.
// Positive rotation in the deck plane is from +X toward +Z.
function circuit() {
  const group = new T.Group()
  const shells: T.BufferGeometry[] = []
  function box(a: number, r: number, y: number, width: number, height: number, depth: number, hex: number) {
    const g = new T.BoxGeometry(width, height, depth)
    const color = new T.Color(hex)
    const data = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < data.length; i += 3) {
      const side = g.attributes.normal.getY(i / 3)
      const k = side > 0 ? 1.28 : side < 0 ? 0.55 : 1
      data[i] = color.r * k
      data[i + 1] = color.g * k
      data[i + 2] = color.b * k
    }
    g.setAttribute('color', new T.BufferAttribute(data, 3))
    g.translate(r, y, 0).rotateY(-a)
    shells.push(g)
  }
  const signs: T.BufferGeometry[] = []
  for (const { a, lo, hi } of barriers) {
    const mid = (hi + lo) / 2,
      length = hi - lo
    box(a, mid, 1.28, length, 2.56, 2, 0x10182a)
    box(a, mid, 0.26, length + 0.15, 0.47, 2.14, 0x353e50)
    box(a, mid, 0.5, length, 0.075, 2.2, 0xff631b)
    box(a, mid, 2.5, length, 0.14, 2.11, 0xff4d1b)
    for (const edge of [lo + 0.28, hi - 0.28]) {
      box(a, edge, 1.37, 0.52, 2.65, 2.21, 0x24293a)
      box(a, edge, 1.46, 0.15, 2.4, 2.26, 0xffb547)
      box(a, edge, 2.79, 0.38, 0.2, 1.48, 0xff992b)
    }
    for (const side of [1, -1]) {
      const face = new T.PlaneGeometry(length - 0.86, 1.65)
      const uv = face.getAttribute('uv')
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * Math.round(length / 2.4))
      face.translate(mid, 1.5, 1.014 * side).rotateY(-a)
      signs.push(face)
    }
  }
  const stripes = new T.Mesh(
    mergeGeometries(signs),
    new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexShader: `varying vec2 st;
    void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;
    void main(){
      float stripe=fract(st.x-.52*st.y);
      float edge=smoothstep(.0,.045,st.y)*(1.-smoothstep(.955,1.,st.y));
      float scan=.93+.07*cos(st.y*104.);
      float haze=exp(-.0038/gl_FragCoord.w);
      vec3 light=vec3(1.,.29+.29*st.y,.045)*step(.48,stripe)*edge*scan;
      gl_FragColor=vec4(mix(vec3(.12,.15,.26),vec3(.085,.06,.064)+light,haze),1.);
    }`,
    }),
  )
  group.add(stripes)
  const mid = (INNER + OUTER) / 2,
    span = OUTER - INNER + 3
  for (let i = 0; i < SECTORS; i++) {
    const a = i * ARC
    for (const side of [-1, 1]) {
      const r = mid + (side * span) / 2
      box(a, r, 5.25, 1.32, 10.5, 2.25, 0x182437)
      box(a, r, 1, 1.84, 2, 2.65, 0x334a62)
      box(a, r, 5.41, 0.36, 9.8, 2.32, 0x72abed)
      box(a, r, 9.8, 2.4, 1.75, 3, 0x314763)
      for (let k = 0; k < 3; k++) box(a, r, 8.98 + k * 0.46, 2.46, 0.18, 3.05, 0x91ddff)
    }
    box(a, mid, 10.5, span, 1.28, 1.68, 0x172335)
    box(a, mid, 11.23, span, 0.12, 1.76, 0x607e9b)
    box(a, mid, 9.78, span, 0.23, 1.83, i === 0 ? 0xffedd1 : 0x428ad4)
    for (let j = -5; j <= 5; j++) box(a, mid + j * 5.62, 10.4, 3.55, 0.19, 1.73, 0x6fa8d4)
  }
  const solid = new T.Mesh(mergeGeometries(shells), new T.MeshBasicMaterial({ vertexColors: true }))
  group.add(solid)
  // One active gate. Its plane is permeable, the amber hazards are solid.
  const gate = new T.Group()
  const glass = new T.Mesh(
    new T.PlaneGeometry(span, 9.9),
    new T.ShaderMaterial({
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
      vertexShader: `varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;
      void main(){
        float edge=min(min(st.x,1.-st.x)*6.7,min(st.y,1.-st.y));
        float glow=exp(-edge*17.)*.48+exp(-edge*180.);
        float arrow=step(.72,fract(20.*st.x-abs(st.y-.5)*3.))*step(st.y,.13);
        vec3 col=vec3(.06,1.,.76)+.36*glow;
        gl_FragColor=vec4(col,(.045+glow+.23*arrow)*smoothstep(.1,3.,1./gl_FragCoord.w));
      }`,
    }),
  )
  glass.material.forceSinglePass = true
  glass.position.set(mid, 4.95, 0)
  gate.add(glass)
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 128
  const panel = new T.CanvasTexture(canvas)
  panel.colorSpace = T.SRGBColorSpace
  const banner = new T.Mesh(new T.PlaneGeometry(24, 3), new T.MeshBasicMaterial({ map: panel }))
  banner.rotation.y = Math.PI
  banner.position.set(mid, 10.76, -1.1)
  gate.add(banner)
  group.add(gate)
  let last = -1
  return {
    group,
    update(passed: number) {
      if (passed === last) return
      last = passed
      const i = (passed + 1) % SECTORS
      gate.rotation.y = -i * ARC
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#071626'
      ctx.fillRect(0, 0, 1024, 128)
      ctx.fillStyle = '#67ffe2'
      ctx.fillRect(0, 117, 1024, 11)
      for (const side of [0, 1]) {
        ctx.save()
        if (side) {
          ctx.translate(1024, 0)
          ctx.scale(-1, 1)
        }
        for (let j = 0; j < 3; j++) {
          ctx.translate(39, 0)
          ctx.beginPath()
          ctx.moveTo(0, 23)
          ctx.lineTo(26, 23)
          ctx.lineTo(52, 57)
          ctx.lineTo(26, 91)
          ctx.lineTo(0, 91)
          ctx.lineTo(26, 57)
          ctx.fill()
        }
        ctx.restore()
      }
      ctx.textAlign = 'center'
      ctx.font = '900 72px Orbitron'
      ctx.fillText(passed + 1 >= FINISH ? 'FINISH' : i ? 'GATE  0' + i : 'LAP  LINE', 512, 84, 610)
      panel.needsUpdate = true
    },
  }
}

function beacon(team: number, time: { value: number }) {
  const group = new T.Group()
  const tint = teamLights[team]
  const stand = new T.Mesh(
    new T.CylinderGeometry(5, 5, 18, 36, 1, true),
    new T.ShaderMaterial({
      uniforms: { tint: { value: tint }, time },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      vertexShader: `varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;uniform vec3 tint;uniform float time;
    void main(){
      float ray=pow(.5+.5*sin(st.x*100.53+time),10.);
      float pulse=exp(-abs(fract(st.y-time*.38)-.5)*92.);
      gl_FragColor=vec4(sqrt(tint)+.04,(.09+.16*ray+.19*pulse)*(1.-st.y));
    }`,
    }),
  )
  stand.material.forceSinglePass = true
  stand.position.set(team ? BASE : -BASE, 9, 0)
  group.add(stand)
  const flag = new T.Group()
  const mast = new T.Mesh(
    new T.CylinderGeometry(0.052, 0.082, 5.36, 8),
    new T.MeshBasicMaterial({ color: 0xdbe5f4 }),
  )
  mast.position.y = 2.68
  const sheet = new T.Mesh(
    new T.PlaneGeometry(4.2, 2.45, 24, 5).translate(2.1, 3.92, 0),
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { time, tint: { value: tint } },
      vertexShader: `varying vec2 st;varying float light;uniform float time;
    void main(){
      st=uv;vec3 p=position;float wave=uv.x*7.6-time*6.5;
      p.z+=uv.x*(sin(wave)*.56+cos(wave*2.07+uv.y)*.12);
      p.y+=uv.x*(.12*sin(wave+.72*uv.y)-.23);
      light=.86+.18*cos(wave)+.05*cos(wave*2.);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,
      fragmentShader: `varying vec2 st;varying float light;uniform vec3 tint;
    void main(){
      float rim=step(.466,abs(st.y-.5));
      float slash=st.x+abs(st.y-.5)*.32;
      float stripe=step(.42,slash)*step(slash,.52)+step(.58,slash)*step(slash,.64);
      gl_FragColor=vec4(mix((.025+sqrt(tint))*light,vec3(.94,1.,1.),max(rim,stripe)),1.);
    }`,
    }),
  )
  const jewel = new T.Mesh(new T.OctahedronGeometry(0.31), new T.MeshBasicMaterial({ color: 0xffffff }))
  jewel.position.y = 5.54
  flag.add(mast, sheet, jewel)
  group.add(flag)
  return { group, flag }
}

export function course(scene: T.Scene, time: { value: number }) {
  let track: ReturnType<typeof circuit> | undefined
  let markers: ReturnType<typeof beacon>[] | undefined
  return (g: Game, id: number, c: T.Camera) => {
    const o = g.objective
    if (track) track.group.visible = o?.kind === 'race'
    if (markers) for (const m of markers) m.group.visible = o?.kind === 'ctf'
    if (!o || (o.kind !== 'race' && o.kind !== 'ctf')) return
    if (o.kind === 'race') {
      if (!track) {
        track = circuit()
        scene.add(track.group)
      }
      track.update(o.passed[id])
      return
    }
    if (!markers) {
      markers = [beacon(0, time), beacon(1, time)]
      for (const m of markers) scene.add(m.group)
    }
    for (let i = 0; i < 2; i++) {
      const f = o.flags[i],
        p = flagPosition(g, f),
        flag = markers[i].flag
      flag.position.set(p.x, p.y, p.z)
      if (f.rider >= 0) {
        const b = g.bikes[f.rider]
        flag.position.addScaledVector(b.n, 1.05).addScaledVector(b.d, -0.86)
        flag.quaternion.setFromUnitVectors(up, b.n)
        flag.rotateY(Math.atan2(b.d.z, -b.d.x))
        flag.scale.setScalar(0.39)
      } else {
        flag.rotation.set(0, Math.atan2(c.position.x - p.x, c.position.z - p.z), 0)
        flag.scale.setScalar(f.back ? 0.87 : 1.36)
      }
    }
  }
}
const up = new T.Vector3(0, 1, 0)
