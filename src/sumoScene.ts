import * as T from 'three'
import type { Game } from './sim.ts'
import { sumoBumpers } from './sumo.ts'

const ink = 0x101528,
  steel = 0x3e526e,
  rim = 0x899ab6,
  mint = 0x52ffd2,
  ice = 0xbaffec,
  gold = 0xffaf42
const tau = 2 * Math.PI

// Bake the trim, rotors and frames into one indexed mesh per arena. Each
// moving vertex carries the pivot and angular speed of its turbine.
function build(id: 'undertow' | 'switchyard') {
  const position: number[] = [],
    colors: number[] = [],
    pivots: number[] = [],
    index: number[] = []
  const box = new T.BoxGeometry()
  const tube = new T.CylinderGeometry(1, 1, 1, 48)
  const matrix = new T.Matrix4(),
    rotation = new T.Quaternion(),
    vector = new T.Vector3(),
    scale = new T.Vector3()
  const euler = new T.Euler()
  for (const { x, z, r, half, spin } of sumoBumpers(id)) {
    function part(
      shape: T.BufferGeometry,
      color: number,
      dx: number,
      y: number,
      dz: number,
      width: number,
      height: number,
      depth: number,
      yaw = 0,
      tilt = 0,
      moving = false,
    ) {
      const offset = position.length / 3
      rotation.setFromEuler(euler.set(tilt, yaw, 0, 'YXZ'))
      matrix.compose(vector.set(x + dx, y, z + dz), rotation, scale.set(width, height, depth))
      const { position: p, normal: n } = shape.attributes
      for (let i = 0; i < p.count; i++) {
        vector.fromBufferAttribute(p, i).applyMatrix4(matrix)
        position.push(vector.x, vector.y, vector.z)
        vector.fromBufferAttribute(n, i).applyQuaternion(rotation)
        const shade =
          color >= mint && color !== rim ? 1 : 0.76 + 0.21 * vector.y + 0.23 * vector.x - 0.07 * vector.z
        colors.push((color >> 16) * shade, ((color >> 8) & 255) * shade, (color & 255) * shade)
        pivots.push(x, z, moving ? (24 * spin) / r : 0)
      }
      for (const i of shape.index!.array) index.push(i + offset)
    }
    if (spin) {
      // Moving mint blades and rim markers follow the actual direction of
      // the kick. The outside drums turn opposite the large central one.
      const hub = r > 20,
        count = hub ? 24 : 12
      function drum(y: number, radius: number, h: number, color: number) {
        part(tube, color, 0, y, 0, radius, h, radius)
      }
      drum(0.13, r - 0.68, 0.26, steel)
      drum(0.31, r - 0.72, 0.11, mint)
      drum(1.05, r - 1.15, 1.43, ink)
      drum(1.78, r - 0.78, 0.21, steel)
      drum(1.95, r - 0.8, 0.13, mint)
      drum(2.05, r - 1.24, 0.12, ink)
      for (let i = 0; i < count; i++) {
        const a = (tau * i) / count
        const c = Math.cos(a),
          s = Math.sin(a)
        for (const dir of [-1, 1]) {
          part(
            box,
            mint,
            c * (r - 1.05),
            1.08 + dir * 0.27,
            s * (r - 1.05),
            0.19,
            0.17,
            1.28,
            -a,
            dir * spin * 0.47,
            true,
          )
        }
        part(box, steel, c * r * 0.61, 2.14, s * r * 0.61, r * 0.55, 0.23, r * 0.086, -a + spin * 0.38, 0, true)
        part(box, ice, c * (r - 0.89), 1.82, s * (r - 0.89), 0.26, 0.2, 1.65, -a, 0, true)
      }
      drum(2.31, r * 0.38, 0.63, steel)
      drum(2.78, r * 0.32, 0.37, mint)
      drum(3.34, r * 0.29, 0.78, ink)
      drum(3.8, r * 0.24, 0.14, ice)
      // Open cage above the axle leaves the dome visible between spars.
      const lift = hub ? 16 : 8
      for (let i = 0; i < 6; i++) {
        const a = (i * tau) / 6,
          dx = Math.cos(a) * r * 0.17,
          dz = Math.sin(a) * r * 0.17
        part(box, steel, dx, 3.8 + lift / 2, dz, 0.74, lift, 0.74, -a)
        part(box, mint, dx * 1.2, 3.8 + lift / 2, dz * 1.2, 0.2, lift, 0.2, -a)
      }
      drum(lift + 3.8, r * 0.24, 0.72, steel)
      drum(lift + 4.3, r * 0.22, 0.31, mint)
      drum(lift + 4.65, r * 0.19, 0.42, ink)
    } else {
      // Low, flanged crash rails. Their ends carry high striped pylons
      // and a gantry over the inside crossing. The opening stays clear.
      const inward = -Math.sign(z)
      for (const [y, width, h, color] of [
        [0.18, 3.16, 0.36, steel],
        [0.43, 3.1, 0.14, gold],
        [1.05, 2.77, 1.12, ink],
        [1.68, 3, 0.19, rim],
        [1.83, 3, 0.12, gold],
      ]) {
        part(box, color, 0, y, 0, width * 2, h, half * 2)
        for (const side of [-1, 1]) part(tube, color, 0, y, side * half, width, h, width)
      }
      for (const side of [-1, 1]) {
        const end = side * half
        part(box, steel, 0, 4.15, end, 3.56, 8.3, 3.82)
        part(box, ink, 0, 8.64, end, 4.12, 1.2, 4.2)
        part(box, gold, 0, 9.34, end, 4.16, 0.25, 4.24)
        for (let i = 0; i < 5; i++) part(box, gold, 0, 2.65 + i * 1.15, end, 3.61, 0.54, 3.85)
        for (let i = 0; i < half - 1; i += 4) {
          const shift = i * 2 - half + 3
          for (const dir of [-1, 1]) {
            part(box, gold, side * 2.81, 1.06 + dir * 0.23, shift, 0.16, 0.2, 1.17, 0, dir * inward * 0.41)
          }
          part(box, steel, side * 2.86, 1.08, shift + 2.7, 0.23, 1.17, 0.56)
        }
      }
      if (half === 27) {
        const gap = -inward * 19.5 - z
        part(box, steel, 0, 8.57, gap, 2.96, 1.07, 27)
        part(box, gold, 0, 7.99, gap, 3.02, 0.16, 26)
        for (let i = -5; i <= 5; i++) part(box, ink, 0, 8.57, gap + i * 2, 3.08, 0.76, 0.71, 0, 0.51)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute(
    'tint',
    new T.Float32BufferAttribute(
      colors.map((c) => c / 255),
      3,
    ),
  )
  geometry.setAttribute('pivot', new T.Float32BufferAttribute(pivots, 3))
  geometry.setIndex(index)
  const time = { value: 0 }
  const material = new T.ShaderMaterial({
    uniforms: { time },
    vertexShader: `
      attribute vec3 tint,pivot;
      varying vec3 colorOut,world;
      uniform float time;
      void main(){
        world=position;
        float a=time*pivot.z;
        float c=cos(a),s=sin(a);
        world.xz=mat2(c,s,-s,c)*(world.xz-pivot.xy)+pivot.xy;
        colorOut=tint;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: `
      varying vec3 colorOut,world;
      void main(){
        vec3 delta=world-cameraPosition;
        // Cut away only the part of the rail between the chase camera
        // and the rider. Keep the first-person view intact.
        if(cameraPosition.y>3.0 && dot(delta.xz,delta.xz)<66.0)discard;
        // Trim glows. Everything else is worn plate with seams, lit from the
        // sun side and by the trim beside it.
        vec3 n=normalize(cross(dFdx(world),dFdy(world)));
        float bright=max(colorOut.r,max(colorOut.g,colorOut.b));
        float trim=smoothstep(.62,.8,bright);
        vec3 a=abs(n);
        vec2 face=a.y>.6?world.xz:a.x>a.z?world.zy:world.xy;
        vec2 cell=abs(fract(face/vec2(1.6,1.15))-.5);
        float seam=smoothstep(.0,.035,.5-max(cell.x,cell.y));
        float grime=fract(sin(dot(floor(face/vec2(1.6,1.15)),vec2(12.99,78.23)))*4375.5);
        float sun=max(0.,dot(n,vec3(.894,.326,-.308)));
        float rim=pow(1.-abs(dot(n,normalize(delta))),3.);
        vec3 plate=colorOut*(.42+.5*sun+.18*grime)*(.55+.45*seam)+rim*vec3(.1,.14,.2);
        float slats=.62+.38*smoothstep(.12,.3,abs(fract(face.x*.9+face.y*.45)-.5));
        vec3 lit=colorOut*(slats*.78+.3*rim)+.05;
        vec3 col=mix(plate,lit,trim);
        gl_FragColor=vec4(mix(vec3(.06,.07,.12),col,exp(-.0027*length(delta))),1.);
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  return { mesh, time }
}

export function sumoScene(scene: T.Scene) {
  const cache = new Map<string, ReturnType<typeof build>>()
  return (g: Game) => {
    const id = g.mapId
    for (const [key, entry] of cache) entry.mesh.visible = !!g.sumo && key === id
    if (!g.sumo || (id !== 'undertow' && id !== 'switchyard')) return
    let entry = cache.get(id)
    if (!entry) {
      entry = build(id)
      cache.set(id, entry)
      scene.add(entry.mesh)
    }
    entry.time.value = g.tick / 60
  }
}
