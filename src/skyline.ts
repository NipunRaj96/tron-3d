import * as T from 'three'
import { RIM } from './sim'

// A single batch of stepped towers outside the riding surface. Height, lighting
// and facade patterns are generated once, with no shadow maps or image downloads.
export function skyline(scene: T.Scene, night: { value: number }) {
  let seed = 107
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const towers = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({
      uniforms: { night },
      vertexShader: `
    varying vec3 world;
    varying vec3 norm;
    varying vec2 coord;
    varying vec2 dim;
    varying float id;
    void main(){
      vec4 p=instanceMatrix*vec4(position,1.);
      norm=normalize(mat3(instanceMatrix)*normal);
      dim=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
      if (abs(normal.x)>.5)dim.x=length(instanceMatrix[2].xyz);
      coord=uv*dim;
      world=p.xyz;
      id=float(gl_InstanceID);
      gl_Position=projectionMatrix*viewMatrix*p;
    }`,
      fragmentShader: `
    uniform float night;
    varying vec3 world;
    varying vec3 norm;
    varying vec2 coord;
    varying vec2 dim;
    varying float id;
    float hash(vec2 s){
      vec3 q=fract(vec3(s.xyx)*vec3(.103,.137,.097));
      q+=dot(q,q.yzx+31.32);
      return fract((q.x+q.y)*q.z);
    }
    void main(){
      float face=.35+.65*max(0.,dot(norm,vec3(.83,.24,-.49)));
      vec3 base=mix(vec3(.146,.103,.226),vec3(.026,.037,.094),night);
      vec3 col=base*(face+.71);
      vec2 grid=coord/vec2(2.05,3.8);
      vec2 cell=floor(grid);
      float pattern=hash(cell+id);
      float floorLit=hash(vec2(cell.y,id));
      vec2 rect=abs(fract(grid)-.5);
      vec2 aa=min(vec2(.38),fwidth(grid)*.54);
      vec2 lit=1.-smoothstep(vec2(.322,.204)-aa,vec2(.332,.214)+aa,rect);
      vec3 tint=mix(vec3(.23,.59,1.),vec3(1.,.70,.43),step(.72,hash(vec2(id,93.))));
      float edge=dim.y-coord.y;
      float rim=(1.-smoothstep(.28,1.14,abs(edge-2.)))*step(.52,hash(vec2(id,3.)));
      float strip=(1.-smoothstep(.32,.99,abs(coord.x-1.25)))*step(.81,hash(vec2(id,4.)));
      float warning=step(dim.x,1.2)*(1.-smoothstep(.4,2.4,edge));
      col+=vec3(.98,.087,.045)*warning;
      col+=tint*(.17+.83*night)*(rim*.53+strip*.38+lit.x*lit.y*step(.64,pattern)*floorLit*.78);
      float haze=clamp((distance(cameraPosition,world)-160.)*.0015,.04,.83);
      vec3 fog=mix(vec3(.716,.443,.664),vec3(.14,.21,.416),night);
      gl_FragColor=vec4(mix(col,fog,haze),1.);
    }`,
    }),
    720,
  )
  const obj = new T.Object3D()
  let index = 0
  function segment(a: number, r: number, w: number, d: number, bottom: number, h: number) {
    obj.position.set(Math.cos(a) * r, bottom + h / 2, Math.sin(a) * r)
    obj.rotation.y = -a + Math.PI / 2
    obj.scale.set(w, h, d)
    obj.updateMatrix()
    towers.setMatrixAt(index++, obj.matrix)
  }
  for (let i = 0; i < 166; i++) {
    const a = ((i + random()) * Math.PI * 2) / 166
    const district = Math.pow(Math.max(0, Math.sin(a * 5 + 1.74)), 2)
    const r = RIM + 89 + random() * 184
    const h = 42 + random() * 40 + district * (22 + random() ** 2 * 83)
    const w = 10 + random() * 22
    segment(a, r, w, w * 0.81, -30, h + 30)
    if (random() > 0.34) segment(a, r, w * 0.7, w * 0.71, h, 6.5)
    if (h > 119 || random() > 0.81) segment(a, r, 0.94, 0.94, h, 11 + random() * 21)
  }
  towers.count = index
  scene.add(towers)
  return towers
}
