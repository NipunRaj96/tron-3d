import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BANK, RIM } from './sim.ts'

// Stadium dressing shared by every bowl. Everything stands outside the riding
// surface, is built once and moves in the vertex shader, so it costs a handful
// of draw calls and no work per frame.
type Shared = Record<'neon' | 'haze' | 'night' | 'time' | 'pattern', { value: unknown }>
const tau = 2 * Math.PI
const MASTS = 24

function masts(shared: Shared) {
  // A leaning truss with a lamp rack. Paint: 0 steel, 1 neon strip, 2 lamp.
  const parts: T.BufferGeometry[] = []
  function box(x: number, y: number, z: number, w: number, h: number, d: number, paint: number, tilt = 0) {
    const g = new T.BoxGeometry(w, h, d).rotateZ(tilt).translate(x, y, z)
    g.setAttribute('paint', new T.BufferAttribute(new Float32Array(g.attributes.position.count).fill(paint), 1))
    parts.push(g)
  }
  box(0, 6, 0, 9, 13, 11, 0)
  box(-4.7, 6, 0, 0.5, 9, 1.4, 1)
  for (const z of [-3.4, 3.4]) {
    box(-2, 32, z, 1.8, 48, 1.6, 0, 0.1)
    box(-3.1, 32, z, 0.4, 46, 0.5, 1, 0.1)
  }
  for (let i = 0; i < 6; i++) box(-0.4 - i * 0.8, 16 + i * 7.4, 0, 1, 0.9, 7, 0)
  box(-6, 57, 0, 3, 9, 17, 0, 0.3)
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 5; i++) box(-7.9 + row * 0.85, 54.2 + row * 2.8, (i - 2) * 3.2, 0.7, 2, 2.4, 2, 0.3)
  box(-4, 63, 0, 0.7, 5, 0.7, 1)
  const mesh = new T.InstancedMesh(
    mergeGeometries(parts),
    new T.ShaderMaterial({
      uniforms: shared as never,
      vertexShader: `attribute float paint;varying float kind,reach,id;varying vec3 n;varying float up;
      void main(){
        vec4 p=instanceMatrix*vec4(position,1.);
        n=mat3(instanceMatrix)*normal;kind=paint;up=position.y;id=float(gl_InstanceID);
        reach=distance(cameraPosition,p.xyz);
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
      fragmentShader: `uniform vec3 neon,haze;uniform float night,time;
      varying float kind,reach,id;varying vec3 n;varying float up;
      void main(){
        float sun=max(0.,dot(normalize(n),vec3(.894,.326,-.308)));
        vec3 col=mix(vec3(.05,.055,.1),vec3(.02,.028,.06),night)*(1.+2.6*sun*(1.-night*.7));
        float climb=.55+.45*step(.5,fract(up*.09-time*.6+id*.37));
        if(kind>.5)col=neon*(1.15*climb)+.08;
        if(kind>1.5)col=mix(vec3(1.),neon,.18)*1.25;
        float fog=(1.-exp(-reach*.0019))*(kind>.5?.35:1.);
        gl_FragColor=vec4(mix(col,haze,fog),1.);
      }`,
    }),
    MASTS,
  )
  const o = new T.Object3D()
  for (let i = 0; i < MASTS; i++) {
    const a = ((i + 0.5) / MASTS) * tau
    o.position.set(Math.cos(a) * (RIM + 9), BANK - 4, Math.sin(a) * (RIM + 9))
    o.rotation.y = -a
    o.updateMatrix()
    mesh.setMatrixAt(i, o.matrix)
  }
  return mesh
}

// Soft shafts from every other lamp rack, drawn as camera-facing blades.
function shafts(shared: Shared) {
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], 3))
  g.setIndex([0, 1, 2, 2, 1, 3])
  g.instanceCount = MASTS / 2
  const mesh = new T.Mesh(
    g,
    new T.ShaderMaterial({
      uniforms: shared as never,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      vertexShader: `uniform float time;varying vec2 st;
      void main(){
        float a=(float(gl_InstanceID)*2.+.5)*${(tau / MASTS).toFixed(5)};
        float sway=sin(time*.35+a*3.)*.16;
        vec3 top=vec3(cos(a)*${RIM + 2}.,${BANK + 54}.,sin(a)*${RIM + 2}.);
        vec3 foot=vec3(cos(a+sway)*96.,0.,sin(a+sway)*96.);
        vec3 axis=foot-top;
        vec3 mid=top+axis*position.y;
        vec3 side=normalize(cross(axis,cameraPosition-mid));
        st=position.xy;
        mid+=side*(position.x-.5)*mix(3.,34.,position.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(mid,1.);
      }`,
      fragmentShader: `uniform vec3 neon;uniform float night;varying vec2 st;
      void main(){
        float x=abs(st.x-.5)*2.;
        float glow=(1.-smoothstep(.0,1.,x))*(1.-smoothstep(.0,.95,st.y))*smoothstep(0.,.03,st.y);
        gl_FragColor=vec4(mix(vec3(.8,.85,1.),neon,.55),glow*mix(.1,.2,night));
      }`,
    }),
  )
  mesh.frustumCulled = false
  return mesh
}

// Two light trains lap the rim in opposite directions.
function trains(shared: Shared) {
  const cars = 28
  const mesh = new T.InstancedMesh(
    new T.BoxGeometry(2.6, 2.6, 8.4),
    new T.ShaderMaterial({
      uniforms: shared as never,
      vertexShader: `uniform float time;varying vec3 p;varying float lead,reach;
      void main(){
        float id=float(gl_InstanceID);
        float way=id<14.?1.:-1.;
        float k=mod(id,14.);
        float a=way*(time*.21-k*.0415)+(way<0.?2.:0.);
        float r=${RIM + 3}.+(way<0.?5.:0.);
        float c=cos(a),s=sin(a);
        vec3 w=vec3(c*(r+position.x)-s*position.z,${BANK + 5}.+position.y+(way<0.?5.:0.),s*(r+position.x)+c*position.z);
        p=position;lead=step(k,.5);reach=distance(cameraPosition,w);
        gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
      }`,
      fragmentShader: `uniform vec3 neon,haze;varying vec3 p;varying float lead,reach;
      void main(){
        float window=step(abs(p.y-.25),.42)*step(.2,fract(p.z*.6));
        vec3 col=vec3(.03,.035,.06)+neon*.12;
        col=mix(col,vec3(1.,.93,.78),window);
        col=mix(col,neon*1.3+.1,step(abs(p.y+.95),.14));
        col=mix(col,vec3(1.),lead*step(3.9,abs(p.z)));
        gl_FragColor=vec4(mix(col,haze,(1.-exp(-reach*.0016))*.5),1.);
      }`,
    }),
    cars,
  )
  mesh.frustumCulled = false
  return mesh
}

// Embers, crystal dust or spray. The pattern number picks the motion.
function motes(shared: Shared) {
  const count = 420
  const seeds = new Float32Array(count * 3)
  let seed = 91
  for (let i = 0; i < seeds.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    seeds[i] = seed / 4294967296
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(seeds, 3))
  const mesh = new T.Points(
    g,
    new T.ShaderMaterial({
      uniforms: shared as never,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `uniform float time,pattern;varying float life;
      void main(){
        float rise=pattern>.5&&pattern<1.5?1.:.28;
        life=fract(position.y+time*(.05+.07*position.x)*rise);
        // Keep the cloud around the camera so few points still fill the view.
        vec2 at=(fract(position.xz-cameraPosition.xz/150.)-.5)*150.+cameraPosition.xz;
        at+=vec2(sin(time*.7+position.x*40.),cos(time*.6+position.z*40.))*1.6;
        vec4 v=viewMatrix*vec4(at.x,-13.+life*52.,at.y,1.);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(projectionMatrix[1][1]*(46.+70.*position.z)/max(1.,-v.z),1.,9.);
        life=smoothstep(0.,.12,life)*(1.-smoothstep(.55,1.,life))*smoothstep(2.,9.,-v.z);
      }`,
      fragmentShader: `uniform vec3 neon;uniform float pattern;varying float life;
      void main(){
        float d=length(gl_PointCoord-.5)*2.;
        vec3 col=pattern>.5&&pattern<1.5?vec3(1.,.5,.12):neon+.12;
        gl_FragColor=vec4(col,life*(1.-smoothstep(.1,1.,d))*.75);
      }`,
    }),
  )
  mesh.frustumCulled = false
  return mesh
}

// Broken crystal drifts over the rim of the Rift.
function shards(shared: Shared) {
  const count = 46
  const mesh = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    new T.ShaderMaterial({
      uniforms: shared as never,
      vertexShader: `uniform float time;varying vec3 n;varying float reach,h;
      void main(){
        float id=float(gl_InstanceID);
        vec4 p=instanceMatrix*vec4(position,1.);
        p.y+=sin(time*.5+id*2.1)*2.4;
        n=normalize(mat3(instanceMatrix)*normal);h=position.y;
        reach=distance(cameraPosition,p.xyz);
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
      fragmentShader: `uniform vec3 haze;uniform float time;varying vec3 n;varying float reach,h;
      void main(){
        float facet=.35+.65*max(0.,dot(normalize(n),normalize(vec3(.6,.5,-.6))));
        vec3 col=mix(vec3(.2,.07,.5),vec3(.35,.85,1.),facet*facet);
        col+=vec3(.55,.3,1.)*smoothstep(.0,.6,-h)*.6;
        gl_FragColor=vec4(mix(col,haze,(1.-exp(-reach*.0018))*.6),1.);
      }`,
    }),
    count,
  )
  const o = new T.Object3D()
  for (let i = 0; i < count; i++) {
    const a = i * 2.39996,
      r = RIM + 10 + ((i * 37) % 60),
      s = 3 + ((i * 13) % 10)
    o.position.set(Math.cos(a) * r, BANK + 18 + ((i * 29) % 58), Math.sin(a) * r)
    o.rotation.set((i % 5) * 0.12, i, (i % 7) * 0.1)
    o.scale.set(s * 0.45, s * 1.6, s * 0.45)
    o.updateMatrix()
    mesh.setMatrixAt(i, o.matrix)
  }
  mesh.frustumCulled = false
  return mesh
}

export function arenaProps(scene: T.Scene, shared: Shared) {
  const crystal = shards(shared),
    dust = motes(shared),
    light = shafts(shared)
  scene.add(masts(shared), trains(shared), crystal, dust, light)
  return {
    dress(pattern: number) {
      crystal.visible = pattern === 2
    },
    // Blended layers cost the most on a slow GPU and matter the least.
    lite(on: boolean) {
      dust.visible = light.visible = !on
    },
  }
}
