import * as T from 'three'
import type { Suspension } from './motion'
import { teamLights } from './palette.ts'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
type P = [number, number, number]
type Ring = [number, number, number, number, number?]
type Finish = [number, number]
const rubber: Finish = [0x0e1520, 0.12],
  matte: Finish = [0x172131, 0.3],
  onyx: Finish = [0x0b101d, 0.74],
  metal: Finish = [0x505d70, 0.83],
  white: Finish = [0xe0e9ef, 0.56],
  glass: Finish = [0x091226, 1.03],
  stripe: Finish = [0, 2],
  led: Finish = [0, 3],
  lamp: Finish = [0, 4],
  red: Finish = [0, 5],
  suit: Finish = [0x111829, 0.23]
const vert = `
attribute float finish;
attribute vec3 paint;
varying vec3 N,W,C;
varying float F;
void main(){
 N=mat3(modelMatrix)*normal;
 W=(modelMatrix*vec4(position,1.)).xyz;
 C=paint; F=finish;
 gl_Position=projectionMatrix*viewMatrix*vec4(W,1.);
}`
// Analytic sky, arena and strip-light reflections avoid a cube capture per bike.
const frag = `
#ifdef GARAGE
uniform sampler2D environmentMap;
#endif
uniform vec3 team;
uniform float night;
varying vec3 N,W,C;
varying float F;
void main(){
 vec3 n=normalize(N),v=normalize(cameraPosition-W),r=reflect(-v,n);
 float h=r.y;
 float rim=pow(1.-abs(dot(n,v)),3.);
 float light=max(0.,dot(n,normalize(vec3(.894,.326,-.308))));
 float sunLobe=max(0.,dot(r,normalize(vec3(.894,.326,-.308))));
 float gloss=F*F;
 vec3 env=mix(vec3(.004,.008,.016),vec3(.13,.21,.33),smoothstep(.4,.85,h));
 env+=vec3(.09,.18,.26)*smoothstep(.13,.75,-h);
 float bar=h+.31*r.x;
 env+=vec3(.61,.89,1.)*smoothstep(.55,.57,bar)*(1.-smoothstep(.59,.75,bar));
 env+=vec3(.23,.45,.52)*smoothstep(-.19,-.16,h)*(1.-smoothstep(-.16,-.125,h));
 env+=vec3(.29,.74,1.)*pow(max(0.,dot(r,normalize(vec3(.4,.65,-.66)))),58.)*2.;
 env+=vec3(1.,.45,.18)*pow(max(0.,dot(r,normalize(vec3(-.87,.27,.3)))),36.)*1.5;
 #ifdef GARAGE
 // A dedicated showroom material keeps the environment lookup out of the race shader.
 vec2 garageUv=vec2(.6+atan(r.z,r.x)*.159155,.5+asin(clamp(r.y,-1.,1.))*.31831);
 vec3 room=textureLod(environmentMap,garageUv,mix(4.,.7,smoothstep(.28,1.,F))).rgb;
 room=room*room*room*room;
 env=env*.58+room*mix(vec3(1.18,.95,.73),vec3(.44,.67,1.),night);
 #endif
 vec3 col=C*(.14+.12*n.y+.6*light)+env*(.52*rim+gloss*.24)+.002*F;
 col+=rim*vec3(.13,.47,.63)*max(0.,n.y+.14);
 col+=team*.019*pow(max(0.,-n.y),4.);
 // A warm, low sun and cooler floodlights on the clear coat. Matte
 // armour receives a softer lobe than the visor and exposed metal.
 float coat=smoothstep(.36,1.,F);
 col*=mix(vec3(1.03,1.,.99),vec3(.53,.67,.88),night);
 col+=vec3(1.,.59,.29)*(1.-night)*pow(sunLobe,24.+100.*coat)*(.09+.93*coat);
 col+=vec3(.31,.68,1.)*pow(max(0.,dot(r,normalize(vec3(-.61,.71,.35)))),64.)*coat*(.3+.82*night);
 if(F>1.)col=mix(col,vec3(.003,.055,.095)+team*.082,.32*rim+.23*smoothstep(.1,.6,h));
 if(F>1.5)col=team*(.78+.52*light)+env*.18;
 if(F>2.5)col=team*1.46+vec3(.11,.12,.12)+rim*.24;
 if(F>3.5)col=vec3(.87,1.,1.);
 if(F>4.5)col=vec3(1.,.034,.02);
 if(F>5.5)col=.29+team*1.75;
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}`
const cache = new Map<string, T.BufferGeometry[]>()
function geometry(detail: boolean, studio: boolean, distant = false, articulated = false) {
  const key = (distant ? 'far' : studio ? 'studio' : detail ? 'hi' : 'lo') + (articulated ? '-moving' : '')
  if (cache.has(key)) return cache.get(key)!
  const parts: T.BufferGeometry[][] = articulated ? [[], [], [], [], []] : [[], []]
  let section = 0
  const segments = studio ? 52 : detail ? 32 : 16
  function add(g: T.BufferGeometry, f: Finish) {
    g.deleteAttribute('uv')
    const count = g.attributes.position.count,
      c = new T.Color(f[0]),
      arr = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) c.toArray(arr, i * 3)
    g.setAttribute('paint', new T.BufferAttribute(arr, 3))
    g.setAttribute('finish', new T.BufferAttribute(new Float32Array(count).fill(f[1]), 1))
    parts[section].push(g.index ? g : g.toNonIndexed())
  }
  // Cross sections follow X. Their vertical centres, height and width define the silhouette.
  function shell(rings: Ring[], f: Finish, power = 0.85, offset = 0) {
    const pts: number[] = [],
      faces: number[] = [],
      m = detail ? 20 : 10
    const pow = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), power)
    rings.forEach(([x, y, h, w, z = offset], i) => {
      for (let j = 0; j < m; j++) {
        const a = (j / m) * 2 * Math.PI
        pts.push(x, y + h * pow(Math.cos(a)), z + w * pow(Math.sin(a)))
        if (i > 0) {
          const b = i * m + j,
            c = i * m + ((j + 1) % m)
          faces.push(b - m, c - m, b, b, c - m, c)
        }
      }
    })
    for (let j = 1; j < m - 1; j++) {
      let b = (rings.length - 1) * m
      faces.push(0, j + 1, j, b, b + j, b + j + 1)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
    g.setIndex(faces)
    g.computeVertexNormals()
    add(g, f)
  }
  function ball(pos: P, size: P, f: Finish, angle = 0) {
    add(
      new T.SphereGeometry(1, studio ? 24 : detail ? 16 : 10, studio ? 15 : detail ? 10 : 6)
        .scale(...size)
        .rotateZ(angle)
        .translate(...pos),
      f,
    )
  }
  function rod(a: P, b: P, r: number, f: Finish, r2 = r) {
    const v = new T.Vector3(...b).sub(new T.Vector3(...a))
    const g = new T.CylinderGeometry(r2, r, v.length(), studio ? 12 : detail ? 8 : 5)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize()))
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)
    add(g, f)
  }
  function line(f: Finish, w: number, ...p: P[]) {
    for (let i = 1; i < p.length; i++) rod(p[i - 1], p[i], w, f)
  }
  function ring(
    x: number,
    y: number,
    z: number,
    r: number,
    w: number,
    f: Finish,
    depth = 1,
    start = 0,
    length = Math.PI * 2,
  ) {
    add(
      new T.TorusGeometry(
        r,
        w,
        studio ? 10 : detail ? 7 : 4,
        Math.max(3, Math.ceil((segments * length) / (Math.PI * 2))),
        length,
      )
        .scale(1, 1, depth)
        .rotateZ(start)
        .translate(x, y, z),
      f,
    )
  }
  // At a projected height of a few pixels, keep the silhouette and luminous rings.
  if (distant) {
    for (const x of [-1.24, 1.24]) {
      add(new T.CylinderGeometry(0.61, 0.61, 0.51, 12).rotateX(Math.PI / 2).translate(x, 0.624, 0), rubber)
      for (const sign of [-1, 1]) ring(x, 0.624, sign * 0.254, 0.46, 0.064, led)
    }
    ball([0, 0.71, 0], [1.82, 0.42, 0.417], onyx)
    rod([-0.49, 1, 0], [0.29, 1.33, 0], 0.26, suit)
    ball([0.44, 1.54, 0], [0.26, 0.26, 0.24], glass)
    for (const sign of [-1, 1]) rod([-0.42, 1.14, sign * 0.23], [0.27, 1.44, sign * 0.23], 0.048, led)
    const merged = [mergeGeometries(parts[0])]
    cache.set(key, merged)
    return merged
  }
  const ice: Finish = [0, 6]
  // Hollow wheels with split shells over a recessed contact band.
  for (const x of [-1.24, 1.24]) {
    const axle = articulated ? (x < 0 ? 2 : 3) : 0
    section = axle
    const y = 0.624
    ring(x, y, 0, 0.498, 0.126, rubber, 2.02)
    ring(x, y, 0, 0.399, 0.069, onyx, 4.2)
    // Inlaid light conductors run around the tread and stay visible from behind.
    for (const s of [-1, 1]) {
      ring(x, y, s * 0.129, 0.598, 0.028, stripe, 1.5)
      ring(x, y, s * 0.129, 0.617, 0.011, ice, 1.82)
    }
    if (detail)
      for (let j = 0; j < 52; j++) {
        const a = (j * Math.PI) / 26
        const at = (k: number, z: number): P => [x + 0.62 * Math.cos(a + k), y + 0.62 * Math.sin(a + k), z]
        line(matte, 0.003, at(0, -0.082), at(0.018, 0), at(0, 0.082))
      }
    for (const s of [-1, 1]) {
      section = axle
      const z = s * 0.249
      ring(x, y, z * 0.79, 0.493, 0.112, onyx, 1.35)
      ring(x, y, z * 1.32, 0.448, 0.036, stripe)
      ring(x, y, z * 1.374, 0.448, 0.026, ice)
      ring(x, y, z * 1.29, 0.378, 0.012, metal)
      ring(x, y, z * 1.195, 0.364, 0.006, led)
      // The wheel turns inside a fixed fairing.
      if (detail) ring(x, y, s * 0.34, 0.392, 0.008, white, 1, 0.4, 0.28)
      section = 0
      ring(x, y, z * 0.73, 0.546, 0.098, onyx, 1.33, 0.17, 2.81)
      ring(x, y, z * 0.94, 0.576, 0.088, onyx, 0.84, 0.44, 2.29)
      ring(x, y, z * 1.243, 0.559, 0.009, led, 1, 0.43, 2.28)
      ring(x, y, z * 1.16, 0.61, 0.012, metal, 1, 0.59, 1.46)
      if (detail) for (let j = 0; j < 8; j++) ring(x, y, z, 0.353, 0.006, metal, 1, j * 0.785, 0.36)
    }
    section = axle
    // Recessed, capped inner hub with a turbine centre.
    rod([x, y, -0.108], [x, y, 0.108], 0.372, rubber)
    for (const s of [-1, 1]) {
      ring(x, y, 0.12 * s, 0.274, 0.024, matte)
      ring(x, y, 0.141 * s, 0.26, 0.005, stripe)
      rod([x, y, 0.09 * s], [x, y, 0.13 * s], 0.232, onyx)
      ring(x, y, 0.161 * s, 0.069, 0.009, led)
      if (detail)
        for (let j = 0; j < 24; j++) {
          const a = (j * Math.PI) / 12
          line(
            matte,
            0.007,
            [x + 0.1 * Math.cos(a), y + 0.1 * Math.sin(a), 0.132 * s],
            [x + 0.21 * Math.cos(a + 0.31), y + 0.21 * Math.sin(a + 0.31), 0.132 * s],
          )
        }
    }
  }
  section = 0
  shell(
    [
      [-1.23, 0.68, 0.06, 0.061],
      [-0.905, 0.606, 0.355, 0.085],
      [-0.801, 0.604, 0.339, 0.32],
      [-0.32, 0.55, 0.267, 0.289],
      [0.12, 0.56, 0.293, 0.264],
      [0.787, 0.668, 0.416, 0.278],
      [0.891, 0.667, 0.413, 0.085],
      [1.25, 0.762, 0.11, 0.056],
    ],
    onyx,
    0.76,
  )
  shell(
    [
      [-0.872, 0.34, 0.04, 0.144],
      [-0.57, 0.326, 0.118, 0.196],
      [0.46, 0.32, 0.11, 0.232],
      [0.848, 0.456, 0.059, 0.12],
    ],
    matte,
    0.51,
  )
  shell(
    [
      [-1.57, 1.127, 0.025, 0.074],
      [-1.25, 1.218, 0.085, 0.206],
      [-1.014, 1.186, 0.153, 0.219],
      [-0.657, 0.975, 0.156, 0.278],
      [-0.23, 0.804, 0.064, 0.173],
    ],
    onyx,
  )
  shell(
    [
      [0.04, 0.862, 0.037, 0.147],
      [0.46, 1.002, 0.228, 0.201],
      [0.77, 1.108, 0.185, 0.234],
      [1.194, 1.213, 0.094, 0.231],
      [1.51, 1.154, 0.029, 0.128],
    ],
    onyx,
  )
  shell(
    [
      [0.514, 1.245, 0.052, 0.126],
      [0.746, 1.298, 0.061, 0.159],
      [1.02, 1.287, 0.042, 0.179],
      [1.37, 1.258, 0.008, 0.113],
    ],
    glass,
  )
  for (const s of [-1, 1]) {
    const z = s * 0.305
    shell(
      [
        [-0.863, 0.478, 0.046, 0.062],
        [-0.672, 0.513, 0.123, 0.095],
        [-0.289, 0.471, 0.091, 0.073],
        [0.311, 0.486, 0.087, 0.074],
        [0.687, 0.652, 0.039, 0.049],
      ],
      metal,
      0.61,
      z,
    )
    shell(
      [
        [-0.807, 0.476, 0.026, 0.051],
        [-0.363, 0.47, 0.063, 0.086],
        [0.338, 0.51, 0.06, 0.08],
        [0.612, 0.594, 0.022, 0.086],
      ],
      onyx,
      0.61,
      z * 1.065,
    )
    shell(
      [
        [0.083, 0.916, 0.019, 0.034],
        [0.503, 1.055, 0.155, 0.064],
        [0.856, 1.128, 0.089, 0.068],
        [1.31, 1.225, 0.026, 0.02],
      ],
      onyx,
      0.78,
      z * 0.88,
    )
    shell(
      [
        [-1.35, 1.216, 0.021, 0.025],
        [-1.02, 1.157, 0.083, 0.075],
        [-0.661, 0.99, 0.123, 0.083],
        [-0.356, 0.835, 0.041, 0.048],
      ],
      onyx,
      0.7,
      z * 0.863,
    )
    line(led, 0.016, [-1.229, 1.247, z * 0.92], [-0.947, 1.181, z * 1.067], [-0.553, 0.962, z * 1.08])
    line(led, 0.014, [0.212, 0.987, z * 1.003], [0.608, 1.188, z * 1.03], [1.099, 1.256, z * 0.96])
    line(
      stripe,
      0.029,
      [-0.777, 0.339, z * 1.02],
      [-0.412, 0.289, z * 0.85],
      [0.32, 0.294, z * 0.864],
      [0.776, 0.41, z * 1.06],
    )
    line(
      ice,
      0.012,
      [-0.833, 0.372, z * 1.067],
      [-0.404, 0.313, z * 0.951],
      [0.335, 0.323, z * 0.979],
      [0.722, 0.418, z * 1.09],
    )
    line(ice, 0.009, [-0.44, 0.485, z * 1.354], [0.277, 0.516, z * 1.345], [0.506, 0.577, z * 1.34])
    // Split headlights and swept brake lamps.
    ring(1.24, 0.624, 0.134 * s, 0.642, 0.016, lamp, 1, 0.225, 0.85)
    ring(-1.24, 0.624, 0.126 * s, 0.642, 0.017, red, 1, 2.174, 0.72)
    rod([0.53, 0.78, 0], [0.54, 0.694, 0.452 * s], 0.048, matte)
    rod([-0.742, 0.556, z], [-0.72, 0.54, 0.484 * s], 0.039, matte)
    if (detail)
      for (let i = 0; i < 3; i++)
        line(
          led,
          0.008,
          [0.704 + i * 0.051, 1.078 + i * 0.01, z * 1.11],
          [0.774 + i * 0.051, 1.16 + i * 0.012, z * 1.11],
        )
  }
  section = 1
  // Tucked rider with articulated-looking knee, shoulder and wrist armour.
  ball([-0.32, 0.919, 0], [0.25, 0.141, 0.228], suit, 0.22)
  shell(
    [
      [-0.526, 0.953, 0.067, 0.139],
      [-0.34, 1.023, 0.154, 0.184],
      [-0.064, 1.134, 0.169, 0.176],
      [0.141, 1.23, 0.195, 0.235],
      [0.264, 1.295, 0.136, 0.183],
      [0.34, 1.337, 0.067, 0.126],
    ],
    suit,
  )
  shell(
    [
      [-0.529, 1.048, 0.017, 0.103],
      [-0.232, 1.245, 0.066, 0.165],
      [0.083, 1.402, 0.062, 0.184],
      [0.212, 1.42, 0.018, 0.105],
    ],
    onyx,
    0.66,
  )
  rod([0.114, 1.316, 0], [0.362, 1.454, 0], 0.117, rubber)
  for (const s of [-1, 1]) {
    const z = s * 0.312
    ball([-0.154, 0.816, z * 0.85], [0.334, 0.132, 0.122], suit, -0.51)
    ball([0.052, 0.687, z * 1.076], [0.139, 0.127, 0.117], onyx, -0.56)
    ball([0.094, 0.721, z * 1.273], [0.104, 0.08, 0.058], matte, -0.52)
    rod([0.045, 0.663, z * 1.13], [-0.526, 0.648, z * 1.31], 0.098, suit, 0.066)
    rod([-0.128, 0.66, z * 1.199], [-0.521, 0.648, z * 1.31], 0.103, onyx, 0.071)
    ball([-0.624, 0.616, z * 1.385], [0.191, 0.076, 0.082], rubber, 0.49)
    line(stripe, 0.016, [-0.404, 1.004, z * 0.864], [-0.181, 0.943, z * 1.14], [0.004, 0.788, z * 1.369])
    line(
      ice,
      0.012,
      [0.063, 0.702, z * 1.46],
      [0.017, 0.602, z * 1.39],
      [-0.442, 0.635, z * 1.54],
      [-0.567, 0.583, z * 1.583],
    )
    const shoulder: P = [0.156, 1.29, z * 0.752],
      elbow: P = [0.165, 0.966, z * 1.427],
      hand: P = [0.535, 0.72, z * 1.333]
    rod(shoulder, elbow, 0.103, suit, 0.077)
    ball(shoulder, [0.149, 0.14, 0.124], suit)
    ball([0.14, 1.325, z * 0.895], [0.153, 0.124, 0.106], onyx, 0.16)
    ball(elbow, [0.097, 0.09, 0.09], onyx)
    rod(elbow, hand, 0.088, suit, 0.058)
    rod([0.221, 0.93, z * 1.422], [0.411, 0.798, z * 1.364], 0.091, onyx, 0.068)
    rod([0.379, 0.818, z * 1.369], [0.409, 0.799, z * 1.366], 0.075, ice)
    ball(hand, [0.096, 0.065, 0.076], rubber, -0.31)
    line(
      led,
      0.014,
      [-0.475, 1.11, z * 0.43],
      [-0.288, 1.245, z * 0.556],
      [-0.043, 1.36, z * 0.684],
      [0.082, 1.395, z * 1.156],
      [0.201, 1.391, z * 1.153],
    )
    line(stripe, 0.017, [0.113, 1.307, z * 1.218], [0.08, 1.189, z * 1.257], [0.146, 0.993, z * 1.681])
    line(ice, 0.009, [0.193, 0.957, z * 1.713], [0.38, 0.836, z * 1.59])
    if (detail) {
      for (let i = 0; i < 4; i++)
        ball([0.583, 0.681 + i * 0.009, z * (1.159 + 0.105 * i)], [0.04, 0.05, 0.019], matte, 0.3)
      for (let i = 0; i < 3; i++)
        line(
          metal,
          0.01,
          [-0.363 + i * 0.073, 1.092 + i * 0.045, z * 0.574],
          [-0.321 + i * 0.073, 1.088 + i * 0.045, z * 0.594],
        )
    }
  }
  line(led, 0.021, [-0.442, 1.131, 0], [-0.221, 1.319, 0], [0.05, 1.45, 0])
  for (const s of [-1, 1]) {
    line(
      ice,
      0.016,
      [-0.405, 1.16, 0.075 * s],
      [-0.215, 1.32, 0.13 * s],
      [0.045, 1.455, 0.14 * s],
      [0.147, 1.418, 0.185 * s],
    )
    line(led, 0.016, [0.145, 1.42, 0.205 * s], [0.142, 1.33, 0.395 * s], [0.128, 1.213, 0.345 * s])
  }
  const before = parts[1].length
  // Full-face helmet, wraparound visor, chin bar and recessed comms.
  ball([0.359, 1.698, 0], [0.249, 0.246, 0.208], onyx, -0.23)
  ball([0.497, 1.626, 0], [0.125, 0.137, 0.159], rubber)
  shell(
    [
      [0.279, 1.696, 0.04, 0.19],
      [0.356, 1.695, 0.088, 0.212],
      [0.502, 1.673, 0.101, 0.194],
      [0.61, 1.667, 0.081, 0.119],
      [0.631, 1.66, 0.051, 0.04],
    ],
    glass,
    0.91,
  )
  shell(
    [
      [0.299, 1.563, 0.023, 0.136],
      [0.443, 1.526, 0.062, 0.186],
      [0.592, 1.53, 0.07, 0.112],
      [0.639, 1.557, 0.026, 0.067],
    ],
    matte,
    0.68,
  )
  for (const s of [-1, 1]) {
    const z = s * 0.206
    line(
      stripe,
      0.011,
      [0.137, 1.736, z * 0.46],
      [0.233, 1.735, z * 0.904],
      [0.315, 1.768, z],
      [0.465, 1.768, z * 0.946],
      [0.571, 1.749, z * 0.585],
    )
    line(led, 0.008, [0.39, 1.56, z * 0.902], [0.522, 1.557, z * 0.814], [0.628, 1.586, z * 0.43])
    rod([0.284, 1.672, z * 0.91], [0.284, 1.672, z * 1.04], 0.058, matte)
    ring(0.284, 1.672, z * 1.057, 0.04, 0.008, led)
    if (detail)
      line(
        metal,
        0.006,
        [0.17, 1.806, z * 0.43],
        [0.295, 1.887, z * 0.654],
        [0.409, 1.891, z * 0.635],
        [0.531, 1.837, z * 0.43],
      )
  }
  parts[1].slice(before).forEach((g) => g.translate(0.067, -0.164, 0))
  if (articulated) {
    parts[4] = parts[1].splice(before)
    for (const g of parts[4]) g.translate(-0.36, -1.29, 0)
    for (const i of [2, 3]) for (const g of parts[i]) g.translate(i === 2 ? 1.24 : -1.24, -0.624, 0)
  }
  const result = parts.map((arr) => mergeGeometries(arr))
  cache.set(key, result)
  return result
}
export const skyLight = { value: 0 }
const paints = teamLights.map(
  (team) =>
    new T.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { team: { value: team }, night: skyLight },
      side: T.DoubleSide,
    }),
)
export function cycle(team: number, detail = true, studio = false, articulated = false, panorama?: T.Texture) {
  const g = new T.Group()
  const material = panorama
    ? new T.ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        defines: { GARAGE: 1 },
        uniforms: { ...paints[team].uniforms, environmentMap: { value: panorama } },
        side: T.DoubleSide,
      })
    : paints[team]
  geometry(detail, studio, false, articulated).forEach((buf, i) => {
    const mesh = new T.Mesh(buf, material)
    if (i === 2 || i === 3) mesh.position.set(i === 2 ? -1.24 : 1.24, 0.624, 0)
    if (i === 4) mesh.position.set(0.36, 1.29, 0)
    g.add(mesh)
  })
  return g
}

export function setDetail(bike: T.Group, high: boolean) {
  const parts = geometry(high, false, false, bike.children.length === 5)
  for (let i = 0; i < parts.length; i++) (bike.children[i] as T.Mesh).geometry = parts[i]
}
export function distantCycle(team: number) {
  return new T.Mesh(geometry(false, false, true)[0], paints[team])
}

// Pivot rider and suit around the seat, with the helmet looking into the bend.
// Only the camera bike uses separate axles and a neck joint.
export function pose(bike: T.Group, s: Suspension, first: boolean, airPitch: number) {
  const [chassis, body, rear, front, helmet] = bike.children
  bike.rotation.set(s.lean, 0, airPitch * 0.52)
  bike.position.y = 0.14 * Math.abs(s.lean)
  chassis.position.y = s.travel
  chassis.rotation.z = s.pitch
  body.visible = !first
  const roll = s.lean * 0.16
  body.rotation.set(roll, 0, s.pitch - s.tuck)
  body.position.set(0.76 * (s.pitch - s.tuck), s.travel + 0.22 * (s.pitch - s.tuck), -0.76 * roll)
  if (helmet) {
    helmet.visible = !first
    helmet.position.set(0.36, 1.29, 0).applyQuaternion(body.quaternion).add(body.position)
    helmet.rotation.set(-s.lean * 0.28, -s.look, s.pitch - s.tuck * 0.32, 'YXZ')
    rear.rotation.z = s.spin
    front.rotation.set(0, -s.fork, s.spin, 'YXZ')
  }
}
