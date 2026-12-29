import * as T from 'three'
import type { Bike, Game } from './sim.ts'
import { bounds, level, gates, gateCenter, gateHalf, pillars, jumpX, landingX, finishX } from './death.ts'

type Uniforms = { night: { value: number }; clock: { value: number }; rider: { value: T.Vector3 } }
const haze = `
 uniform float night;
 uniform float clock;
 uniform vec3 rider;
 const vec3 sun = normalize(vec3(1.,.136,-.112));
 const vec3 cyan = vec3(.21,.92,1.);
 const vec3 amber = vec3(1.,.57,.16);
 const vec3 mint = vec3(.23,1.,.74);
 float sat(float x){return clamp(x,0.,1.);}
 float stripe(float x,float width){
  float aa=max(.001,fwidth(x)*.64);
  return (1.-smoothstep(max(0.,width-aa),width+aa,abs(x)))*min(1.,width/aa);
 }
 vec3 horizon(vec3 ray){
  float facing=max(dot(ray,sun),0.);
  return mix(vec3(.63,.42,.68)+vec3(.41,.22,.035)*pow(facing,8.),
             vec3(.078,.11,.25)+vec3(.11,.21,.31)*pow(facing,8.),night);
 }
 vec3 atmosphere(vec3 col,vec3 p){
   vec3 delta=p-cameraPosition;
   float depth=length(delta);
   return mix(col,horizon(delta/depth),smoothstep(20.,440.,depth)*.96);
 }
 bool blocked(vec3 p){
   vec3 delta=p-cameraPosition;
   if(dot(delta,delta)>140.) return false;
   vec3 dir=rider-cameraPosition;
   float t=dot(delta,dir)/max(.01,dot(dir,dir));
   return t>0. && t<.95 && length(delta-t*dir)<1.5+t;
 }
 float hash(vec2 p){
   vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
   q+=dot(q,q.yzx+33.33);
   return fract((q.x+q.y)*q.z);
 }
`

export function sky(root: T.Group, uniforms: Uniforms) {
  const backdrop = new T.Mesh(
    new T.BoxGeometry(2, 2, 2),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms,
      vertexShader: `
    varying vec3 ray;
    void main(){
      ray=position;
      gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*ray,1.)).xyww;
    }`,
      fragmentShader:
        haze +
        `
    varying vec3 ray;
    void main(){
      vec3 v=normalize(ray);
      float altitude=max(v.y,0.);
      vec3 rose=mix(vec3(.87,.36,.48),vec3(.12,.19,.425),night);
      vec3 zenith=mix(vec3(.085,.083,.32),vec3(.011,.015,.072),night);
      vec3 col=mix(horizon(v),rose,smoothstep(.02,.23,altitude));
      col=mix(col,zenith,smoothstep(.135,.59,altitude));
      col=mix(col,zenith,smoothstep(.02,.52,-v.y));
      vec2 cell=vec2(atan(v.z,v.x),v.y)*156.;
      float star=hash(floor(cell));
      col+=step(.988,star)*(1.-smoothstep(.0,.22,length(fract(cell)-.5)))*(.75*night+.25)*smoothstep(.14,.44,v.y);
      float r=length(v-sun);
      vec3 glow=mix(vec3(1.,.51,.13),vec3(.31,.64,1.),night);
      col+=glow*(.2*exp(-r*5.)+.24*exp(-abs(r-.081)*52.));
      float rim=stripe(r-.096,.00055)+.5*stripe(r-.101,.00029);
      float slats=smoothstep(.02,.1,fract(v.y*93.))*(1.-smoothstep(.91,1.,fract(v.y*93.)));
      float mask=(1.-smoothstep(.081,.082,r))*mix(slats,1.,smoothstep(.05,.16,v.y));
      col=mix(col,mix(vec3(1.,.64,.27),vec3(.93,1.,1.),max(night,smoothstep(.05,.204,v.y))),mask);
      col+=rim*glow*.6;
      // Fine orbital lanes cut across the upper sky.
      float arc=dot(v,normalize(vec3(-.29,1.,-.18)));
      col+=(stripe(arc,.0016)*.41+stripe(arc-.012,.00048)*.39+stripe(arc+.009,.00045)*.25)*glow;
      gl_FragColor=vec4(col,1.);
    }`,
    }),
  )
  backdrop.frustumCulled = false
  backdrop.renderOrder = 20
  root.add(backdrop)
}

// A canyon of setback towers. Each tier, roof plant and antenna is an
// instance of one box. The facade grid is in metres so storeys line up.
function city(root: T.Group, uniforms: Uniforms, random: () => number) {
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: `
    varying vec3 world, norm;
    varying vec2 coord, extent;
    varying float id;
    void main(){
      world=(instanceMatrix*vec4(position,1.)).xyz;
      norm=normal;
      extent=vec2(abs(normal.x)>.5?instanceMatrix[2].z:instanceMatrix[0].x,instanceMatrix[1].y);
      coord=uv*extent;
      id=float(gl_InstanceID);
      gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    }`,
    fragmentShader:
      haze +
      `
    varying vec3 world,norm;
    varying vec2 coord,extent;
    varying float id;
    void main(){
      float key=hash(vec2(id,35.));
      vec3 tint=key<.25?vec3(1.,.43,.25):(key>.72?vec3(.84,.49,1.):vec3(.26,.79,1.));
      vec3 glass=mix(vec3(.139,.116,.245),vec3(.034,.042,.101),night);
      vec3 col=glass*(.79+.47*abs(norm.z)+.24*key);
      vec2 uv=coord/vec2(1.75,3.3);
      vec2 cell=floor(uv);
      float bank=hash(vec2(id,cell.y));
      vec2 tile=abs(fract(uv)-.5);
      vec2 aa=clamp(fwidth(uv)*.6,.001,.45);
      vec2 panel=1.-smoothstep(vec2(.35,.22)-aa,vec2(.35,.22)+aa,tile);
      float window=step(.58,hash(cell+id))*bank*panel.x*panel.y;
      float crown=extent.y-coord.y;
      float side=min(coord.x,extent.x-coord.x);
      float outline=stripe(crown-1.1,.32)+stripe(side-1.,.25)*step(.55,key);
      col+=tint*(window*(.43+.46*night)+.64*outline+.085*panel.y*bank);
      col=mix(col,glass*1.5,max(norm.y,0.));
      if(extent.x<1.4) col+=vec3(1.,.13,.12)*(1.-smoothstep(.5,2.,crown))*(.7+.3*cos(clock*4.+id));
      float dist=length(world-cameraPosition);
      float fog=clamp(.03+smoothstep(30.,510.,dist)*.98+smoothstep(10.,125.,-world.y)*.63,0.,1.);
      gl_FragColor=vec4(mix(col,horizon(normalize(world-cameraPosition)),fog),1.);
    }`,
  })
  const buildings = new T.InstancedMesh(new T.BoxGeometry(), material, 2400)
  const m = new T.Matrix4()
  let count = 0
  function block(x: number, z: number, w: number, d: number, y: number, h: number) {
    buildings.setMatrixAt(count++, m.makeScale(w, h, d).setPosition(x, y + h / 2, z))
  }
  for (const s of [-1, 1])
    for (let row = 0; row < 3; row++) {
      for (let x = -320; x < 2060; x += 30 + row * 12 + random() * 24) {
        const near = Math.max(...[-24, 0, 24].map((dx) => Math.abs(bounds(x + dx, s)[s < 0 ? 0 : 1])))
        const z = s * (near + 46 + row * 85 + random() * 53)
        const width = 14 + random() * 21
        const depth = width * (0.74 + 0.38 * random())
        const top = -18 + 24 * row + random() ** 2 * 114
        block(x, z, width, depth, -172, 172 + top)
        block(x, z, width * 0.74, depth * 0.71, top, 6)
        if (random() > 0.52) {
          block(x, z, width * 0.47, depth * 0.48, top + 6, 9)
          block(x, z, 0.84, 0.84, top + 15, 8 + random() * 28)
        }
      }
    }
  // At each fork, frame the open view down to the city with lower rooftops.
  for (let i = 0; i < 92; i++) {
    const x = 10 + random() * 1690,
      z = random() * 140 - 53
    block(x, z, 12 + random() * 18, 12 + random() * 18, -158, 85 + random() * 37)
  }
  buildings.count = count
  buildings.renderOrder = 10
  root.add(buildings)
}

const roadShader =
  haze +
  `
 varying vec3 p, norm;
 varying vec2 lane;
 uniform sampler2D grain;
 void main(){
  vec3 v=normalize(cameraPosition-p);
  vec3 normalDir=normalize(norm);
  vec2 uv=vec2(p.x,lane.x);
  vec2 brush=texture2D(grain,uv*vec2(.036,.11)).rg;
  float fleck=texture2D(grain,uv*vec2(.32,.85)).b;
  vec3 reflection=reflect(-v,normalize(normalDir+vec3(brush.r-.5,0.,brush.g-.5)*.075));
  float spec=sat(dot(reflection,sun));
  float edge=min(lane.x,lane.y-lane.x);
  float inside=lane.y-lane.x;
  bool split=(p.x>155.&&p.x<475.)||(p.x>770.&&p.x<1090.);
  bool arena=p.x>1090.&&p.x<1350.;
  bool jump=p.x>842.&&p.x<=${jumpX}.&&p.z<0.;
  bool sprint=p.x>1350.;
  float curb=split?edge:inside;
  float tunnel=1.-smoothstep(93.,119.,p.x);
  bool approach=(p.x>106.&&p.x<=155.)||(p.x>724.&&p.x<=770.);
  vec3 route=(split||approach)?(p.z<0.?amber:mint):cyan;
  if(arena)route=vec3(1.,.326,.27);
  vec3 deck=mix(vec3(.117,.153,.225),vec3(.049,.073,.132),night);
  vec2 panel=abs(mod(uv+vec2(3.,1.625),vec2(6.,3.25))-vec2(3.,1.625));
  float cut=max(stripe(panel.x,.038),stripe(panel.y,.025));
  float bevel=max(stripe(panel.x-.054,.018),stripe(panel.y-.04,.015));
  float fresnel=1.-sat(dot(normalDir,v));
  float rough=.71+.34*brush.g+.25*(fleck-.5);
  vec3 col=deck*(.76+rough*.28-.52*cut+.29*bevel);
  col+=vec3(.12,.116,.18)*fresnel*fresnel*rough;
  col+=mix(vec3(1.,.45,.22),vec3(.31,.66,1.),night)*rough*(.18*pow(spec,27.)+.39*pow(spec,264.))*(1.-tunnel);
  float lamp=abs(mod(p.x+5.,10.)-5.);
  float tube=abs(abs(p.z)-12.);
  col*=1.-tunnel*.38;
  col+=tunnel*rough*(cyan*(.085*exp(-lamp*1.7)+.18*exp(-tube*.52))+
     vec3(.63,.2,1.)*.17*exp(-abs(abs(p.z)-20.)*.6));
  // Dashed guide lanes widen with the combat arena. Reserve the center
  // for crossing traffic and distinguish the two shoulders before a split.
  float laneSpace=lane.y*.25;
  float line=abs(mod(lane.x+laneSpace*.5,laneSpace)-laneSpace*.5);
  float dash=step(.54,fract(p.x/10.));
  float white=stripe(line,.078)*dash*(arena?.18:.52);
  white+=stripe(curb-1.46,.087)*.83+stripe(curb-1.79,.031)*.5;
  col=mix(col,vec3(.72,.83,.95),sat(white));
  float grit=step(.42,fract((p.x+curb*.75)*.38));
  col=mix(col,route,.85*stripe(curb-.68,.49)*grit);
  col+=route*(.26*exp(-curb*.66)+.65*stripe(curb-1.13,.07))*rough;
  if(split||approach||sprint||p.x<142.){
    float distanceFromAxis=abs(lane.x-lane.y*.5);
    float pace=jump?5.:sprint?12.:24.;
    float arrow=mod(p.x+distanceFromAxis*.71,pace);
    float paint=(stripe(arrow-1.1,.43)+stripe(arrow-2.68,.43))*step(distanceFromAxis,jump?10.:3.9);
    col=mix(col,route,paint*(jump?.9:.56));
    if(jump) col+=amber*.25*exp(-abs(arrow-1.1))*(.71+.29*sin(p.x-clock*10.));
  }
  if(p.x>1090.&&p.x<1350.){
    float dist=100.;
    ${pillars.map((b) => 'dist=min(dist,length(p.xz-vec2(' + b.x + '.,' + b.z + '.))-' + b.r + '.);').join('\n')}
    col+=route*(.36*exp(-abs(dist)*.5)+.82*stripe(dist-1.44,.19)+.57*stripe(dist-1.97,.085));
  }
  if(abs(p.x-${finishX}.)<2.4 || abs(p.x-4.)<1.2){
    col=mix(col,vec3(.89,.98,1.),.83*mod(floor(p.x/1.2)+floor(p.z/1.2),2.));
  }
  if(p.z<0. && (abs(p.x-${jumpX}.)<.73||abs(p.x-${landingX}.)<.73))col=amber;
  gl_FragColor=vec4(atmosphere(col,p),1.);
 }`

function roadway(root: T.Group, uniforms: Uniforms, random: () => number) {
  const data = new Uint8Array(256 * 256 * 4)
  for (let i = 0; i < data.length; i++) data[i] = random() * 256
  const grain = new T.DataTexture(data, 256, 256)
  grain.wrapS = grain.wrapT = T.RepeatWrapping
  grain.magFilter = T.LinearFilter
  grain.minFilter = T.LinearMipmapLinearFilter
  grain.generateMipmaps = grain.needsUpdate = true
  const road = new T.ShaderMaterial({
    uniforms: { ...uniforms, grain: { value: grain } },
    side: T.DoubleSide,
    vertexShader: `
   varying vec3 p,norm; varying vec2 lane;
   void main(){
    p=position; norm=normal.y<0.?-normal:normal; lane=uv;
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
   }`,
    fragmentShader: roadShader,
  })
  const rail = new T.ShaderMaterial({
    uniforms,
    side: T.DoubleSide,
    vertexShader: `
   varying vec3 p; varying vec2 trim;
   void main(){p=position;trim=uv;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    fragmentShader:
      haze +
      `
   varying vec3 p; varying vec2 trim;
   void main(){
     if(blocked(p))discard;
     vec3 accent=trim.y<.5?cyan:trim.y<1.5?amber:trim.y<2.5?mint:vec3(1.,.326,.27);
     float y=trim.x;
     float rivet=abs(mod(p.x,4.)-2.);
     float frame=stripe(rivet,.075)+stripe(y+.71,.07);
     float slash=step(.4,fract((p.x+.56*y)/2.7));
     vec3 base=vec3(.064,.091,.15)+vec3(.10,.14,.18)*frame;
     float flash=.76+.24*sin(p.x*.28-clock*5.);
     base+=accent*(stripe(y-.92,.1)+.64*stripe(y-.25,.17)*slash+stripe(y+1.78,.15)*flash+.26*exp(-abs(y-.87)*3.));
     base+=vec3(.69)*stripe(y-1.06,.04);
     gl_FragColor=vec4(atmosphere(base,p),1.);
   }`,
  })
  const pos: number[] = [],
    attr: number[] = [],
    indices: number[] = []
  const railPos: number[] = [],
    railUV: number[] = [],
    railIndex: number[] = []
  function flush(material: T.ShaderMaterial, vertices: number[], coordinates: number[], triangles: number[]) {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(coordinates, 2))
    geometry.setIndex(triangles)
    if (material === road) geometry.computeVertexNormals()
    root.add(new T.Mesh(geometry, material))
  }
  function connect(i: number, n: number) {
    indices.push(i, i + 1, i + n, i + 1, i + 1 + n, i + n)
  }
  // Rows at the exact fork and ramp stations keep the collision profile,
  // road markings and edge lights continuous, even on the steep left bank.
  const cuts = [-45, 155, 475, 770, 882, jumpX, landingX, 1090, 1350, 1570, 1690]
  for (const s of [-1, 1]) {
    for (let k = 0; k < cuts.length - 1; k++) {
      const start = cuts[k],
        end = cuts[k + 1]
      if (start === jumpX && s < 0) continue
      const split = start === 155 || (start >= 770 && start < 1090)
      const lanes = start === 155 && s < 0 ? 26 : 2
      for (let x = start; x <= end; x++) {
        const [a, b] = bounds(x, s)
        for (let j = 0; j <= lanes; j++) {
          const z = s < 0 ? b - ((b - a) * j) / lanes : a + ((b - a) * j) / lanes
          const i = pos.length / 3
          pos.push(x, level(x, z), z)
          attr.push(((b - a) * j) / lanes, b - a)
          if (x < end && j < lanes) connect(i, lanes + 1)
        }
      }
      for (const inner of split ? [false, true] : [false]) {
        for (let x = start; x <= end; x++) {
          const z = bounds(x, s)[Number(s < 0 === inner)]
          const h = level(x, z),
            mode = split ? (s < 0 ? 1 : 2) : start === 1090 ? 3 : 0
          const i = railPos.length / 3
          for (const height of [-2.5, 1.1]) {
            railPos.push(x, h + height, z)
            railUV.push(height, mode)
          }
          if (x < end) railIndex.push(i, i + 1, i + 2, i + 1, i + 3, i + 2)
        }
      }
    }
  }
  flush(road, pos, attr, indices)
  flush(rail, railPos, railUV, railIndex)
}

const dark = 0x11182d,
  steel = 0x314363,
  edge = 0x71809e,
  blue = 0x47deff,
  ice = 0xd6ffff,
  violet = 0xaa66ff,
  gold = 0xffa934,
  mint = 0x50ffc0,
  red = 0xff443f
const signs: [string, number][] = [
  ['SKYBREAK', blue],
  ['WALL RIDE', gold],
  ['LOW ROAD', mint],
  ['CROSSING', blue],
  ['GATES', red],
  ['JUMP', gold],
  ['BYPASS', mint],
  ['BOOST', gold],
  ['COMBAT', red],
  ['SPRINT', blue],
  ['FINISH', mint],
]
function signAtlas() {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 2048
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#090f21'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.font = '900 110px Orbitron, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  signs.forEach(([label, color], i) => {
    ctx.save()
    ctx.translate(512, i * 180 + 90)
    ctx.transform(1, 0, -0.13, 1, 0, 0)
    ctx.fillStyle = '#' + color.toString(16).padStart(6, '0')
    for (const s of [-1, 1]) for (let j = 0; j < 3; j++) ctx.fillRect(s * (400 + j * 32) - 11, -50, 22, 100)
    ctx.fillStyle = '#eaffff'
    ctx.fillText(label, 0, 5, 710)
    ctx.restore()
  })
  return new T.CanvasTexture(c)
}

// One baked mesh for all static architecture, one sliding assembly per
// gate. Material codes select light strips, hazard stripes or atlas rows.
function architecture(root: T.Group, uniforms: Uniforms) {
  const material = new T.ShaderMaterial({
    uniforms: { ...uniforms, atlas: { value: signAtlas() } },
    vertexShader: `
   attribute vec4 paint;
   varying vec4 coat;
   varying vec2 tile;
   varying vec3 world, n;
   void main(){
    coat=paint;tile=uv;n=normal;
    world=position+modelMatrix[3].xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
   }`,
    fragmentShader:
      haze +
      `
   varying vec4 coat;
   varying vec2 tile;
   varying vec3 world,n;
   uniform sampler2D atlas;
   void main(){
    if(blocked(world))discard;
    vec3 col=coat.rgb;
    float mode=coat.a;
    if(mode<.5){
     float shine=dot(n,normalize(vec3(-.6,.71,.3)));
     col*=.82+.29*shine-.19*night;
     col+=vec3(.065,.095,.14)*(1.-abs(dot(n,normalize(world-cameraPosition))));
    }else if(mode<1.5){
     col*=.94+.06*sin(world.x*.45-clock*5.);
    }else if(mode<2.5){
     float stripe=step(.47,fract(tile.x*20.+world.y*.23));
     col=mix(vec3(.084,.061,.124),col,stripe*.95);
    }else if(mode<3.5){
     float panel=abs(fract(tile.x*20.)-.5);
     float pulse=.55+.45*cos(world.y*1.4-clock*4.);
     col=mix(vec3(.144,.075,.127),col*(.58+.42*pulse),smoothstep(.23,.27,panel));
    }else if(n.x<-.95){
     vec2 coord=vec2(tile.x,1.-((mode-10.)*180.+(1.-tile.y)*180.)/2048.);
     col=texture2D(atlas,coord).rgb;
    }
    gl_FragColor=vec4(atmosphere(col,world),1.);
   }`,
  })
  const pos: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    paint: number[] = [],
    indices: number[] = []
  const box = new T.BoxGeometry(),
    drum = new T.CylinderGeometry(1, 1, 1, 40)
  const v = new T.Vector3(),
    q = new T.Quaternion(),
    euler = new T.Euler()
  function part(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    mode = 0,
    roll = 0,
    shape: T.BufferGeometry = box,
    yaw = 0,
  ) {
    const i0 = pos.length / 3
    q.setFromEuler(euler.set(roll, yaw, 0, 'YXZ'))
    const a = shape.attributes
    for (let i = 0; i < a.position.count; i++) {
      v.fromBufferAttribute(a.position, i)
        .set(v.x * w, v.y * h, v.z * d)
        .applyQuaternion(q)
      pos.push(x + v.x, y + v.y, z + v.z)
      v.fromBufferAttribute(a.normal, i).applyQuaternion(q)
      normal.push(v.x, v.y, v.z)
      uv.push(a.uv.getX(i), a.uv.getY(i))
      paint.push((color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, mode)
    }
    for (const i of shape.index!.array) indices.push(i0 + i)
  }
  function batch() {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geo.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
    geo.setAttribute('paint', new T.Float32BufferAttribute(paint, 4))
    geo.setIndex(indices)
    const mesh = new T.Mesh(geo, material)
    root.add(mesh)
    pos.length = normal.length = uv.length = paint.length = indices.length = 0
    return mesh
  }
  function sign(x: number, z: number, index: number, width = 25, y = 8.75) {
    const height = width * 0.175
    const color = signs[index][1]
    part(x, y, z, 1.1, height + 0.64, width + 0.6, steel)
    part(x - 0.51, y, z, 0.28, height, width, dark, 10 + index)
    for (const s of [-1, 1])
      part(x - 0.56, y + s * (height * 0.5 + 0.12), z, 0.22, 0.15, width + 0.25, color, 1)
  }
  function bridge(x: number, width: number, index: number, other?: number, z = 0, y = 8.75) {
    const color = signs[index][1]
    for (const s of [-1, 1]) {
      const side = z + s * (width / 2 + 1.1)
      part(x, y * 0.5 - 1, side, 1.66, y + 3, 1.85, steel)
      part(x - 0.79, y * 0.5, side, 0.18, y, 0.48, color, 1)
      part(x, y - 1.25, side - s * 1.62, 1.35, 4.7, 0.83, dark, 0, -s * 0.85)
    }
    part(x, y, z, 0.99, 1.1, width + 3.86, dark)
    part(x - 0.48, y - 0.32, z, 0.09, 0.24, width + 3.8, color, 1)
    if (other !== undefined) {
      sign(x, -width / 4, index, 23, y)
      sign(x, width / 4, other, 23, y)
    } else sign(x, z, index, Math.min(width - 3, 30), y)
  }
  // Split canopy with an open strip of sky and recessed linear lights.
  for (const s of [-1, 1]) {
    part(40, 6.8, s * 27.5, 142, 16, 1.5, dark)
    part(40, 17.7, s * 17.4, 142, 1.16, 12.3, dark)
    part(40, 15.12, s * 25.04, 142, 6.29, 1.36, steel, 0, -s * 0.77)
    part(40, 16.91, s * 12, 142, 0.25, 0.68, blue, 1)
    part(40, 16.95, s * 18.5, 142, 0.19, 0.34, violet, 1)
    for (const y of [2.1, 3, 9.5, 10.4]) part(40, y, s * 26.69, 142, 0.16, 0.19, y < 3 ? blue : violet, 1)
  }
  for (let x = -20; x <= 110; x += 10) {
    const accent = x % 30 === 0 ? violet : blue
    for (const s of [-1, 1]) {
      part(x, 5.5, s * 26.66, 1.78, 13.4, 1.24, steel)
      part(x - 0.81, 6, s * 26.36, 0.26, 11.8, 0.41, accent, 1)
      part(x, 14.17, s * 23.66, 1.75, 8.9, 1.58, steel, 0, -s * 0.78)
      part(x - 0.87, 14.01, s * 23.5, 0.18, 8.9, 0.41, accent, 1, -s * 0.78)
      part(x, 16.68, s * 14.2, 1.69, 1.08, 13, dark)
      part(x - 0.8, 16.31, s * 14.2, 0.24, 0.26, 12.84, accent, 1)
      part(x, 16.01, s * 10.72, 1.73, 0.27, 4.4, ice, 1)
      part(x, 5.5, s * 26.01, 0.54, 4.14, 0.12, ice, 1)
    }
    if (x % 30 === 0) part(x, 16.86, 0, 1.59, 0.84, 16, steel)
  }
  bridge(29, 52, 0)
  bridge(124, 52, 1, 2)
  bridge(491, 52, 3)
  bridge(563, 52, 4)
  bridge(752, 52, 5, 6)
  bridge(865, 26, 7, undefined, (bounds(865, -1)[0] + bounds(865, -1)[1]) / 2)
  bridge(1090, 52, 8)
  bridge(1350, 52, 9)
  bridge(finishX, 52, 10)
  // Elevated track foundations and lit posts describe the forks against
  // the skyline, with taller markers either side of the landing.
  for (let x = 120; x < 1630; x += 16)
    for (const s of [-1, 1]) {
      if (x > jumpX && x < landingX && s < 0) continue
      const [a, b] = bounds(x, s)
      const z = s < 0 ? a : b,
        h = level(x, z)
      const fork = (x >= 155 && x <= 475) || (x >= 770 && x <= 1090)
      const accent = fork ? (s < 0 ? gold : mint) : blue
      const high = x > 1350 ? 5.5 : 2.25
      part(x, h + high * 0.5 - 1.4, z + s * 0.65, 0.87, high + 2.8, 1.2, steel)
      part(x - 0.43, h + high * 0.5, z + s * 0.48, 0.15, high, 0.36, accent, 1)
      part(x, h + high, z + s * 0.65, 0.92, 0.3, 1.22, ice, 1)
      if (x % 48 === 24) {
        const center = (a + b) / 2
        part(x, level(x, center) / 2 - 51, center, 7, 102 + level(x, center), 9, dark)
        part(x, level(x, center) - 4, center, 9, 2, 15, steel)
      }
    }
  for (const x of [jumpX, landingX]) {
    const [a, b] = bounds(x, -1)
    const h = level(x, (a + b) / 2)
    part(x + (x === jumpX ? -0.24 : 0.24), h - 1.59, (a + b) / 2, 0.48, 2.65, b - a, red, 2)
    for (const s of [-1, 1]) {
      const z = s < 0 ? a - 0.6 : b + 0.6
      part(x, h + 2.7, z, 0.98, 9.4, 1.1, dark)
      for (let j = 0; j < 5; j++) part(x, h + 1 + j * 1.35, z, 1.05, 0.67, 1.2, x === jumpX ? gold : mint, 1)
    }
  }
  for (const x of gates) {
    part(x, 9.44, 0, 3.1, 1.47, 62, steel)
    part(x - 1.55, 9.71, 0, 0.17, 0.19, 62, red, 1)
    for (const s of [-1, 1]) {
      part(x, 4.65, s * 28.4, 3.8, 11, 4.6, dark)
      part(x - 1.86, 4.65, s * 27.09, 0.19, 10.9, 0.59, red, 1)
    }
  }
  for (const { x, z, r } of pillars) {
    function stack(y: number, h: number, radius: number, tint: number, mode = 0) {
      part(x, y, z, radius, h, radius, tint, mode, 0, drum)
    }
    stack(0.74, 1.48, r, steel)
    stack(0.41, 0.39, r + 0.022, red, 1)
    stack(2.16, 1.37, r - 0.12, gold, 2)
    stack(3, 0.33, r, red, 1)
    stack(9.6, 12.89, r * 0.83, red, 3)
    for (let j = 0; j < 12; j++) {
      const a = (j * Math.PI) / 6
      part(
        x + r * 0.85 * Math.cos(a),
        9.6,
        z + r * 0.85 * Math.sin(a),
        r * 0.18,
        12.84,
        1.16,
        steel,
        0,
        0,
        box,
        -a,
      )
    }
    stack(16.15, 0.36, r, ice, 1)
    stack(16.89, 1.12, r, dark)
    stack(17.55, 0.28, r * 0.94, red, 1)
    stack(18.53, 1.8, r * 0.62, steel)
  }
  // Runway frames converge through the final dash.
  for (let x = 1370; x < 1590; x += 18) {
    const width = bounds(x, 1)[1]
    for (const s of [-1, 1]) {
      const z = s * (width + 1.33)
      part(x, 5, z, 2.13, 12, 1.88, steel)
      part(x, 13, z - s * 3, 2.13, 9.54, 1.9, steel, 0, -s * 0.79)
      part(x - 1.03, 5, z - s * 0.6, 0.19, 11, 0.38, mint, 1)
      part(x - 1.03, 13, z - s * 3.57, 0.19, 9.48, 0.38, mint, 1, -s * 0.79)
      part(x, 16.24, z - s * 7.51, 2.12, 0.92, 5.11, ice, 1)
    }
  }
  batch()
  return gates.map((x) => {
    for (const s of [-1, 1]) {
      const z = s * (gateHalf + 14.8)
      part(x, 4.25, z, 2.5, 8.5, 29.6, dark)
      part(x - 1.26, 1.32, z, 0.14, 1.87, 29.5, red, 2)
      part(x, 8.38, z, 2.62, 0.21, 29.55, red, 1)
      part(x, 4.3, s * (gateHalf + 0.21), 2.61, 8.6, 0.42, mint, 1)
      for (let j = 0; j < 7; j++)
        for (const dir of [-1, 1]) {
          part(
            x - 1.27,
            4.92 + dir * 0.92,
            s * (gateHalf + 2.55 + 3.73 * j),
            0.14,
            2.58,
            0.52,
            red,
            1,
            s * dir * 0.76,
          )
        }
    }
    part(x, 8.39, 0, 2.58, 0.48, gateHalf * 2, mint, 1)
    return batch()
  })
}
export function deathScene(scene: T.Scene, night: { value: number }) {
  const root = new T.Group()
  const uniforms = { night, clock: { value: 0 }, rider: { value: new T.Vector3() } }
  let moving: T.Mesh[] | undefined
  return (g: Game, rider: Bike) => {
    root.visible = g.objective?.kind === 'death'
    if (!root.visible) return
    if (!moving) {
      let seed = 249
      const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
      sky(root, uniforms)
      city(root, uniforms, random)
      roadway(root, uniforms, random)
      moving = architecture(root, uniforms)
      scene.add(root)
    }
    uniforms.clock.value = g.tick / 60
    uniforms.rider.value.copy(rider.p).addScaledVector(rider.n, 1.15)
    for (let i = 0; i < moving.length; i++) moving[i].position.z = gateCenter(i, g.tick)
  }
}
