import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { arenaFor, stripeX, type Post } from './arena.ts'
import { DROP, type Bike, type Game } from './sim.ts'

// Bake every stack and lift plate into a single indexed draw per arena.
// The same shader handles the steel, glazed cores and luminous joint strips.
const vertexShader = `
  attribute float finish;
  varying vec3 world, norm;
  varying vec2 tile;
  varying float layer;
  void main() {
    world=position;
    tile=uv;
    layer=finish;
    norm=normal;
    gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
  }
`
const fragmentShader = `
  uniform float clock;
  uniform bool crystal;
  uniform vec3 rider;
  varying vec3 world, norm;
  varying vec2 tile;
  varying float layer;
  void main() {
    vec3 ray=cameraPosition-world;
    float range=length(ray);
    vec3 eye=ray/max(.01,range);
    vec3 n=normalize(norm);
    vec3 lamp=crystal ? vec3(.54,.25,1.) : vec3(1.,.33,.029);
    vec3 spark=crystal ? vec3(.22,.94,1.) : vec3(1.,.85,.39);
    vec3 ink=crystal ? vec3(.086,.039,.195) : vec3(.14,.086,.13);
    float shine=max(0.,dot(n,normalize(vec3(.88,.35,-.3))));
    float edge=1.-clamp(dot(eye,n),0.,1.);
    float panel=abs(fract(tile.x*(crystal?10.:18.))-.5);
    float band=smoothstep(.427,.46,panel);
    float light=.69+shine*.84+edge*edge*.6;
    vec3 col=(ink+vec3(.036,.045,.065))*light;
    col+=vec3(.095,.113,.142)*pow(max(0.,n.y),2.);
    if(layer<.5) {
      col*=.88+.13*cos(world.y*2.);
      col+=.08*band;
    } else if(layer<1.5) {
      // Pulsing core behind shutters, with a sawtooth crown on the needles.
      float pulse=.5+.5*cos(world.y*.48-clock*2.3);
      if(crystal) {
        // Light trapped inside cut glass, brightest along the facet edges.
        float facet=abs(fract(tile.x*10.)-.5);
        float vein=1.-smoothstep(.01,.05,abs(panel-.12-.23*tile.y));
        float depth=pow(1.-edge,2.);
        col=mix(vec3(.07,.02,.2),vec3(.34,.12,.85),depth*.7+.3*fract(floor(tile.x*10.)*.37));
        col+=spark*vein*(.35+.65*pulse);
        col+=(lamp+.25)*smoothstep(.45,.5,facet)*.8;
      } else {
        // Furnace doors in armour plate, white hot low down and cooling above.
        vec2 door=vec2(fract(tile.x*12.)-.5,fract(world.y/5.2)-.5);
        float slot=(1.-smoothstep(.2,.225,abs(door.x)))*(1.-smoothstep(.3,.33,abs(door.y)));
        float bars=smoothstep(.1,.2,abs(fract(door.y*9.)-.5));
        float heat=clamp(1.15-tile.y*.8+.22*sin(clock*2.1+floor(tile.x*12.)*2.4+world.y*.4),0.,1.3);
        col*=.5+.25*step(.46,abs(door.y));
        col+=lamp*heat*exp(-max(abs(door.x)-.2,0.)*14.)*.3;
        col=mix(col,mix(vec3(.5,.05,.01),mix(lamp,spark,heat*.75),heat)*(.4+.6*bars),slot);
      }
    } else if(layer<2.5) {
      col=mix(lamp,spark,.41+.3*cos(tile.x*125.66-clock*2.));
    } else if(layer<3.5) {
      float stripe=fract(18.*tile.x-world.y*.28);
      float cut=smoothstep(.46,.53,stripe)*(1.-smoothstep(.93,1.,stripe));
      col=mix(col*.4,crystal?vec3(.5,.3,1.):vec3(.95,.5,.07),cut*.8);
    } else if(layer<4.5) {
      // A high-contrast rib, visible even against the sun.
      col=mix(col*.67,vec3(.91,.94,1.),1.-band);
    } else {
      vec2 lane=(tile-.5)*2.;
      float radius=length(lane);
      if(radius>1.)discard;
      vec3 mint=vec3(.125,1.,.73);
      float t=lane.x-.47*abs(lane.y);
      float chevrons=step(.54,fract(t*2.9))*step(-.84,t)*step(t,.34)*step(abs(lane.y),.64);
      float stripe=step(abs(abs(world.x)-${stripeX}.),.22);
      float ring=step(.93,radius)+.22*step(.86,radius);
      float sweep=.75+.25*sin(t*6.-clock*4.);
      col=vec3(.02,.103,.115)+mint*(.11+.16*sweep+ring+chevrons*sweep);
      col+=vec3(.95)*stripe;
    }
    // If a chase camera crosses solid geometry on a tight pass, dissolve
    // just the portion occluding this rider. Keep hazards ahead opaque.
    if(range<10. && layer<4.5) {
      vec3 delta=rider-cameraPosition;
      float t=dot(-ray,delta)/max(.01,dot(delta,delta));
      if(t>0. && t<.96 && length(ray+t*delta)<1.15+t*1.4) discard;
    }
    gl_FragColor=vec4(mix(col,vec3(.197,.2,.361),1.-exp(-range*.00246)),1.);
  }
`

function structures(id: 'foundry' | 'rift', material: T.ShaderMaterial) {
  const layout = arenaFor(id)
  const parts: T.BufferGeometry[] = []
  const metal = 0,
    core = 1,
    glow = 2,
    caution = 3,
    rib = 4,
    plate = 5
  function add(g: T.BufferGeometry, finish: number) {
    g.setAttribute(
      'finish',
      new T.BufferAttribute(new Float32Array(g.attributes.position.count).fill(finish), 1),
    )
    parts.push(g)
  }
  function post({ x, z, r, h }: Post) {
    const segments = id === 'rift' ? 10 : 24
    function drum(y: number, top: number, bottomR: number, topR: number, layer: number) {
      const mesh = new T.CylinderGeometry(
        r * topR,
        r * bottomR,
        top - y,
        segments,
        1,
        false,
        Math.PI / segments,
      )
      if (id === 'rift') mesh.computeVertexNormals()
      add(mesh.translate(x, (y + top) * 0.5, z), layer)
    }
    const base = -DROP - 1
    if (h < 0) {
      drum(base, h - 0.46, 1, 1, caution)
      drum(h - 0.46, h - 0.27, 1, 1, glow)
      drum(h - 0.27, h, 1, 0.92, metal)
      return
    }
    const apron = h > 30 && x === 0 ? -8 : 3
    drum(base, apron, 1, 1, metal)
    // Keep the repeated hazard bands above all points of the sloping deck.
    for (let y = -13; y < apron; y += 3) {
      drum(y, y + 0.55, 1.004, 1.004, caution)
      drum(y + 0.58, y + 0.7, 1.012, 1.012, glow)
      drum(y + 1.7, y + 1.95, 1.02, 1.02, metal)
    }
    if (id === 'foundry') {
      const crown = h - 5
      drum(apron, apron + 1, 0.99, 0.92, metal)
      drum(apron + 1, crown, 0.92, 0.89, core)
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6
        const brace = new T.BoxGeometry(1.23, crown - apron, 1.28)
        brace
          .translate(0, (apron + crown) * 0.5, r * 0.9)
          .rotateY(a)
          .translate(x, 0, z)
        add(brace, metal)
      }
      drum(crown, crown + 0.32, 1, 1, glow)
      drum(crown + 0.32, h - 2, 1, 1, metal)
      drum(h - 2, h - 1.7, 1, 0.99, rib)
      drum(h - 1.7, h - 1, 0.89, 0.86, metal)
      drum(h - 1, h, 0.86, 0.86, glow)
      drum(h - 0.1, h + 0.01, 0.76, 0.76, metal)
    } else {
      const neck = h - Math.min(14, (h - apron) * 0.45)
      drum(apron, apron + 0.28, 1, 1, glow)
      drum(apron + 0.28, neck, 0.99, 0.85, core)
      drum(neck, neck + 0.48, 0.87, 0.87, rib)
      drum(neck + 0.48, h, 0.87, 0.04, metal)
      // Stepped fins catch highlights above the valley.
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5
        const blade = new T.CylinderGeometry(0.06, 1.65, h - apron - 2, 4)
        blade
          .translate(0, (h + apron - 2) * 0.5, r * 0.79)
          .rotateY(a)
          .translate(x, 0, z)
        add(blade, i % 2 ? glow : metal)
      }
    }
  }
  for (const p of layout.posts) post(p)
  for (const p of layout.pads) {
    const geo = new T.PlaneGeometry(p.r * 2, p.r * 2).rotateX(-Math.PI / 2)
    if (p.x > 0) geo.rotateY(Math.PI)
    add(geo.translate(p.x, -DROP + 0.036, p.z), plate)
  }
  const mesh = new T.Mesh(mergeGeometries(parts), material)
  mesh.name = id
  return mesh
}

export function arenaScene(scene: T.Scene) {
  const uniforms = {
    clock: { value: 0 },
    crystal: { value: false },
    rider: { value: new T.Vector3() },
  }
  const material = new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader })
  const cache = new Map<string, T.Mesh>()
  let active: T.Mesh | undefined
  return (g: Game, rider: Bike = g.bikes[0]) => {
    const id = g.mapId
    if (active && active.name !== id) {
      active.visible = false
      active = undefined
    }
    if (id !== 'foundry' && id !== 'rift') return
    if (!active) {
      active = cache.get(id)
      if (!active) {
        active = structures(id, material)
        cache.set(id, active)
        scene.add(active)
      }
      active.visible = true
    }
    uniforms.clock.value = g.tick / 60
    uniforms.rider.value.copy(rider.p).addScaledVector(rider.n, 1.1)
    uniforms.crystal.value = id === 'rift'
  }
}
