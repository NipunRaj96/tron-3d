import * as T from 'three'
import {
  BLADE_FINISH,
  DECK,
  DECK_END,
  DECK_START,
  EDGE,
  LIMIT_X,
  LIMIT_Z,
  RAMP,
  ramps,
  SHELTER,
  shelters,
} from './blade'

// Static scenery for Bastion. A red bridge runs over a blue lower deck, so
// runner surfaces glow red and defender surfaces glow blue.
export type Uniforms = { night: { value: number }; clock: { value: number }; rider: { value: T.Vector3 } }
// GLSL wants a decimal point even when a tuned dimension lands on a whole number.
const num = (n: number) => n.toFixed(2)
// The bridge slab is this thick. Riders pass underneath it.
const SLAB = 1,
  SHIELD = 6
const common = `
 uniform float night;
 uniform float clock;
 uniform vec3 rider;
 const vec3 sun=normalize(vec3(1.,.136,-.112));
 const vec3 hot=vec3(1.,.11,.16);
 const vec3 ice=vec3(.27,.9,1.);
 const vec3 azure=vec3(.1,.45,1.);
 const vec3 amber=vec3(1.,.6,.1);
 const vec3 mint=vec3(.35,1.,.72);
 float sat(float x){return clamp(x,0.,1.);}
 float stripe(float x,float width){
  float aa=max(.001,fwidth(x)*.64);
  return (1.-smoothstep(max(0.,width-aa),width+aa,abs(x)))*min(1.,width/aa);
 }
 float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
 }
 // Matches the shared sky, so far walls melt into the skyline.
 vec3 horizon(vec3 ray){
  float facing=max(dot(ray,sun),0.);
  return mix(vec3(.63,.42,.68)+vec3(.41,.22,.035)*pow(facing,8.),
             vec3(.078,.11,.25)+vec3(.11,.21,.31)*pow(facing,8.),night);
 }
 vec3 haze(vec3 col,vec3 p,float limit){
  vec3 delta=p-cameraPosition;
  float depth=length(delta);
  return mix(col,horizon(delta/depth),smoothstep(130.,1150.,depth)*limit);
 }
`

// Floor, bridge and ramps share one material. Each stretch carries its nearest
// ramp and shelter, so paint and reflections cost no loops.
export function ground(root: T.Group, uniforms: Uniforms, grain: T.Texture) {
  const pos: number[] = [],
    kind: number[] = [],
    guide: number[] = []
  const nearest = <V>(list: V[], x: number, at: (v: V) => number) =>
    list.reduce((a, b) => (Math.abs(at(b) - x) < Math.abs(at(a) - x) ? b : a))
  function quad(corners: number[], type: number, x: number) {
    const ramp = nearest(ramps, x, (r) => r.x),
      post = nearest(shelters, x, (v) => v)
    for (const i of [0, 1, 2, 2, 1, 3]) {
      pos.push(corners[i * 3], corners[i * 3 + 1], corners[i * 3 + 2])
      kind.push(type)
      guide.push(ramp.x, ramp.side, post)
    }
  }
  // Split halfway between neighbours, where the nearest one changes.
  const middles = (list: number[]) => list.slice(1).map((x, i) => (x + list[i]) / 2)
  const rampCuts = middles(ramps.map((r) => r.x).sort((a, b) => a - b))
  function strips(a: number, b: number, cuts: number[], each: (a: number, b: number) => void) {
    const all = [a, ...cuts.filter((x) => x > a && x < b), b].sort((p, q) => p - q)
    for (let i = 1; i < all.length; i++) each(all[i - 1], all[i])
  }
  const under = DECK - SLAB
  strips(DECK_START, DECK_END, [...rampCuts, ...middles(shelters)], (a, b) => {
    const x = (a + b) / 2
    quad([a, DECK, -EDGE, a, DECK, EDGE, b, DECK, -EDGE, b, DECK, EDGE], 1, x)
    quad([a, under, -EDGE, a, under, EDGE, b, under, -EDGE, b, under, EDGE], 2, x)
    for (const z of [-EDGE, EDGE]) quad([a, under, z, b, under, z, a, DECK, z, b, DECK, z], 3, x)
  })
  quad(
    [DECK_END, under, -EDGE, DECK_END, under, EDGE, DECK_END, DECK, -EDGE, DECK_END, DECK, EDGE],
    3,
    DECK_END,
  )
  const wide = LIMIT_X + 16,
    deep = LIMIT_Z + 16
  strips(-wide, wide, rampCuts, (a, b) =>
    quad([a, 0, -deep, a, 0, deep, b, 0, -deep, b, 0, deep], 0, (a + b) / 2),
  )
  // The same curve the riders follow.
  for (const r of ramps) {
    const at = (t: number) => [r.side * (RAMP.foot - t * (RAMP.foot - RAMP.lip)), RAMP.height * t * t]
    const l = r.x - RAMP.half,
      h = r.x + RAMP.half
    for (let i = 0; i < 16; i++) {
      const [z, y] = at(i / 16),
        [w, v] = at((i + 1) / 16)
      quad([l, y, z, h, y, z, l, v, w, h, v, w], 4, r.x)
      for (const x of [l, h]) quad([x, 0, z, x, 0, w, x, y, z, x, v, w], 5, r.x)
    }
    const [z, y] = at(1)
    quad([l, 0, z, h, 0, z, l, y, z, h, y, z], 6, r.x)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('kind', new T.Float32BufferAttribute(kind, 1))
  geometry.setAttribute('guide', new T.Float32BufferAttribute(guide, 3))
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { ...uniforms, grain: { value: grain } },
      vertexShader: `
    attribute float kind; attribute vec3 guide;
    varying vec3 p; varying vec3 aim; varying float type;
    void main(){
     p=position;aim=guide;type=kind;
     gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    }`,
      fragmentShader:
        common +
        `
    uniform sampler2D grain;
    varying vec3 p; varying vec3 aim; varying float type;
    const float EDGE=${num(EDGE)},DECK=${num(DECK)},FINISH=${num(BLADE_FINISH)},LEFT=${num(DECK_START)},END=${num(DECK_END)};
    const float HALF=${num(RAMP.half)},LIP=${num(RAMP.lip)},FOOT=${num(RAMP.foot)},HIGH=${num(RAMP.height)},SAFE=${num(SHELTER)};
    // A chevron whose point leads towards rising \`along\`.
    float chevron(float along,float across,float gap,float thick){
     return stripe((fract((along+abs(across)*.75)/gap)-.5)*gap,thick);
    }
    vec3 runway(vec3 r,float wet,float rough){
     vec3 col=mix(vec3(.105,.05,.072),vec3(.06,.022,.047),night);
     vec2 plate=vec2(p.x/8.,p.z/5.);
     vec2 cell=abs(fract(plate)-.5)*vec2(8.,5.);
     float seam=max(stripe(cell.x-4.,.05),stripe(cell.y-2.5,.045));
     float bevel=max(stripe(cell.x-3.9,.025),stripe(cell.y-2.41,.025));
     col*=.72+.5*rough+.3*hash(floor(plate));
     col=col*(1.-.6*seam)+vec3(.12,.07,.1)*bevel;
     col+=horizon(r)*vec3(.95,.52,.58)*wet*.4*rough;
     // Lane lines and a dashed spine give the speed something to eat.
     col+=hot*(.34*stripe(abs(p.z)-EDGE/3.,.07)*step(.4,fract(p.x/12.))+.05*exp(-abs(abs(p.z)-EDGE/3.)*1.3));
     col+=vec3(1.,.5,.5)*.22*stripe(p.z,.12)*step(.6,fract(p.x/9.));
     float inside=EDGE-abs(p.z);
     // Where a defender can cross: amber band, chevrons coming from that ramp.
     float dx=p.x-aim.x,band=1.-smoothstep(HALF-.15,HALF+.15,abs(dx));
     float slash=smoothstep(.42,.5,abs(fract((p.x+p.z)/2.6)-.5)*2.);
     col=mix(col,col+amber*.07,band);
     col=mix(col,mix(vec3(.05,.025,.02),amber,slash),(1.-smoothstep(.7,.85,abs(abs(dx)-HALF+.8)))*.9);
     col=mix(col,amber*1.05,chevron(-p.z*aim.y-clock*9.,dx,6.,.4)*(1.-smoothstep(4.6,5.,abs(dx)))*.55);
     col+=amber*stripe(abs(dx)-HALF,.16);
     // Calm pool of light under a shelter.
     float sx=abs(p.x-aim.z),safe=1.-smoothstep(SAFE-.4,SAFE+.4,sx);
     col=mix(col,vec3(.015,.19,.19)*(.8+.4*rough),safe*.8);
     col+=mint*safe*(.1*(1.-smoothstep(0.,7.,abs(p.z)))+.3*chevron(p.x-clock*7.,p.z,8.,.25)*(1.-smoothstep(3.,4.,abs(p.z))));
     col+=ice*(stripe(sx-SAFE,.3)+.25*exp(-abs(sx-SAFE)*.8));
     float side=(sign(r.z)*EDGE-p.z)/(abs(r.z)<.001?.001:r.z);
     vec3 hit=p+r*side;
     float panel=(1.-smoothstep(SAFE-side*.1,SAFE+.4+side*.1,abs(hit.x-aim.z)))*(1.-smoothstep(4.,9.,hit.y-DECK));
     col+=ice*panel*step(0.,side)*(.04+.45*wet)*rough;
     if(p.x>FINISH-26.){
      float glow=exp(-abs(p.x-FINISH)*.11);
      glow*=p.x>FINISH?.35:1.;
      col+=mint*glow*(.26+.08*sin(clock*17.+p.z))*rough;
      float check=mod(floor((p.x-FINISH)/1.5)+floor(p.z/1.5),2.);
      col=mix(col,mix(vec3(.03,.1,.09),vec3(.8,1.,.93),check),step(abs(p.x-FINISH+1.5),1.5)*.88);
     }
     if(p.x>FINISH+1.){
      col=mix(col,mix(hot,mint,.35),chevron(p.x-clock*10.,p.z,3.2,.34)*.8);
      col+=hot*(stripe(END-p.x-.4,.4)+.6*exp(-(END-p.x)*.7));
     }
     // The drop: one hard red line on each open edge, visible from far back.
     float pulse=.75+.25*sin(p.x*.12-clock*6.);
     col+=hot*(.55*exp(-inside*.9)+.12*exp(-inside*.22))*pulse;
     col=mix(col,vec3(1.,.16,.2)*1.15,stripe(inside-.3,.3));
     col=mix(col,vec3(1.,.82,.8),stripe(inside-.16,.07)*pulse);
     col=mix(col,hot*.8,stripe(inside-1.25,.3)*step(.5,fract((p.x+inside)/3.))*.55);
     return col;
    }
    vec3 lowerDeck(vec3 r,float wet,float rough){
     vec3 col=mix(vec3(.03,.066,.155),vec3(.014,.034,.092),night);
     vec2 fine=abs(fract(p.xz/6.+.5)-.5)*6.;
     vec2 big=abs(fract(p.xz/30.+.5)-.5)*30.;
     vec2 q=max(abs(p.xz-vec2((LEFT+END)*.5,0.))-vec2((END-LEFT)*.5,EDGE),0.);
     float out_=length(q);
     float limit=min(${num(LIMIT_X)}-abs(p.x),${num(LIMIT_Z)}-abs(p.z));
     col*=.62+.55*rough+.24*hash(floor(p.xz/6.+.5));
     col+=horizon(r)*vec3(.42,.6,1.1)*wet*.34*rough;
     col+=azure*.27*max(stripe(fine.x,.035),stripe(fine.y,.035));
     float wave=.7+.3*sin(out_*.09-clock*2.4);
     float major=max(stripe(big.x,.09),stripe(big.y,.09));
     col+=azure*major*.75*wave+azure*.07*(exp(-big.x*1.1)+exp(-big.y*1.1));
     col+=ice*.8*(1.-smoothstep(.5,.62,max(big.x,big.y)))*wave;
     // The wide lane defenders swing through before lining up a ramp.
     float lane=abs(abs(p.z)-(FOOT+32.));
     float flow=step(.46,fract(p.x*.07-clock*.5));
     col=mix(col,vec3(.5,.86,1.),stripe(lane-3.4,.1)*.8);
     col=mix(col,ice,stripe(lane,.16)*flow*.75);
     // Run-up to the nearest ramp, and the glow round its footprint.
     float dx=p.x-aim.x,out2=p.z*aim.y;
     float lead=step(0.,out2)*smoothstep(FOOT,FOOT+2.,out2)*(1.-smoothstep(FOOT+18.,FOOT+44.,out2));
     col+=amber*lead*(chevron(-out2-clock*14.,dx,8.,.6)*.85*(1.-smoothstep(5.,5.4,abs(dx)))+stripe(abs(dx)-HALF,.18)*.8+.06*(1.-step(HALF,abs(dx))));
     vec2 foot=max(vec2(abs(dx)-HALF,abs(out2-(LIP+FOOT)*.5)-(FOOT-LIP)*.5),0.);
     col+=amber*.4*exp(-length(foot)*.7)+azure*.12*exp(-length(foot)*.16);
     // Shade under the bridge, with a light line below each open edge.
     float span=step(LEFT,p.x)*step(p.x,END);
     float z=abs(p.z)-EDGE;
     col*=1.-.5*span*(1.-smoothstep(-3.,1.5,z));
     col+=span*(hot*(.45*stripe(z,.18)+.18*exp(-abs(z)*.45))+azure*.5*stripe(z+2.2,.12));
     col+=azure*(.55*exp(-abs(limit)*.3)+.12*exp(-abs(limit)*.06));
     col=mix(col,ice,stripe(limit-2.6,.16)+.7*stripe(limit-3.5,.07));
     col*=1.-.55*step(limit,-1.);
     return col;
    }
    // Dark steel seen from below, lit by blue strips.
    vec3 belly(float rough){
     vec3 col=vec3(.032,.045,.09)*(.6+.6*rough);
     float rib=abs(fract(p.x/10.+.5)-.5)*10.;
     col+=vec3(.03,.05,.1)*stripe(rib,.5);
     col+=azure*(1.3*stripe(abs(p.z)-EDGE*.55,.22)+.25*exp(-abs(abs(p.z)-EDGE*.55)*.8));
     col+=ice*.55*stripe(p.z,.14)*step(.35,fract(p.x/6.-clock));
     col+=azure*.3*stripe(rib-.8,.07)*step(abs(p.z),EDGE*.55);
     col+=hot*.7*exp(-(EDGE-abs(p.z))*1.4);
     col+=amber*.5*stripe(abs(p.x-aim.x)-HALF,.2);
     return col;
    }
    vec3 fascia(){
     float down=DECK-p.y;
     vec3 col=vec3(.07,.035,.07);
     col+=hot*(1.5*stripe(down-.16,.14)+.4*exp(-down*3.));
     col+=azure*1.1*stripe(down-.86,.07);
     col+=amber*.9*(1.-step(HALF,abs(p.x-aim.x)))*stripe(down-.5,.14);
     return col;
    }
    // The riding face of a ramp: chevrons climbing towards the bridge.
    vec3 slope(vec3 r,float wet,float rough){
     float dx=p.x-aim.x,climb=FOOT-abs(p.z),t=sat(climb/(FOOT-LIP)),inside=HALF-abs(dx);
     vec3 col=mix(vec3(.05,.09,.2),vec3(.03,.052,.14),night)*(.7+.5*rough);
     col+=horizon(r)*vec3(.4,.55,1.)*wet*.25;
     col*=1.-.4*stripe((fract(climb/4.)-.5)*4.,.06);
     col+=amber*chevron(climb-clock*11.,dx,6.5,.75)*(1.-smoothstep(5.2,5.6,abs(dx)))*(.55+.5*t);
     col+=amber*(1.2*stripe(inside-.45,.35)+.3*exp(-inside*.7));
     col+=azure*1.2*stripe(inside-1.7,.14);
     col=mix(col,vec3(1.,.86,.55),stripe((1.-t)*(FOOT-LIP)-.5,.5));
     col+=amber*stripe(climb-.4,.4);
     return col;
    }
    vec3 cheek(float rough){
     bool back=type>5.5;
     float dx=p.x-aim.x;
     float t=sat((FOOT-abs(p.z))/(FOOT-LIP)),top=HIGH*t*t,down=top-p.y;
     vec3 col=vec3(.045,.055,.115)*(.7+.5*rough);
     float along=back?dx:abs(p.z);
     col+=azure*.22*stripe((fract(along/4.)-.5)*4.,.07);
     col+=amber*(1.3*stripe(down-.22,.2)+.35*exp(-down*1.1));
     col+=azure*(stripe(p.y-.25,.14)+.3*exp(-p.y*1.2));
     if(back){
      col+=amber*1.2*stripe(HALF-abs(dx)-.35,.25);
      col+=ice*.75*chevron(p.y-clock*4.,dx*.7,3.4,.28)*(1.-smoothstep(3.6,4.,abs(dx)))*step(p.y,HIGH-1.);
     }
     return col;
    }
    void main(){
     vec3 v=normalize(cameraPosition-p);
     vec3 fleck=texture2D(grain,p.xz*vec2(.006,.045)).rgb;
     float rough=.74+.3*fleck.r+.12*(texture2D(grain,p.xz*vec2(.07,.26)).g-.5);
     vec3 r=reflect(-v,normalize(vec3((fleck.g-.5)*.03,1.,(fleck.b-.5)*.03)));
     float wet=pow(1.-sat(v.y),3.);
     vec3 col;
     if(type>4.5)col=cheek(rough);
     else if(type>3.5)col=slope(r,wet,rough);
     else if(type>2.5)col=fascia();
     else if(type>1.5)col=belly(rough);
     else{
      col=type>.5?runway(r,wet,rough):lowerDeck(r,wet,rough);
      float shine=sat(dot(r,sun));
      col+=mix(vec3(1.,.5,.27),vec3(.3,.6,1.),night)*rough*(.16*pow(shine,24.)+.42*pow(shine,240.));
     }
     gl_FragColor=vec4(haze(col,p,.86),1.);
    }`,
    }),
  )
  mesh.frustumCulled = false
  root.add(mesh)
}

export function grainTexture() {
  const data = new Uint8Array(128 * 128 * 4)
  let seed = 71
  for (let i = 0; i < data.length; i++) data[i] = (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24
  const grain = new T.DataTexture(data, 128, 128)
  grain.wrapS = grain.wrapT = T.RepeatWrapping
  grain.magFilter = T.LinearFilter
  grain.minFilter = T.LinearMipmapLinearFilter
  grain.generateMipmaps = grain.needsUpdate = true
  return grain
}

const signs: [string, string][] = [
  ['BLADE GATE', '#5affb8'],
  ['SAFE', '#48e4ff'],
  ['BASTION', '#ff4a52'],
]
function signTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 1024
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#0a0a18'
  ctx.fillRect(0, 0, 1024, 1024)
  ctx.font = '900 88px Orbitron, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  signs.forEach(([label, colour], i) => {
    ctx.save()
    ctx.translate(512, i * 128 + 64)
    ctx.transform(1, 0, -0.13, 1, 0, 0)
    ctx.fillStyle = colour
    for (const s of [-1, 1]) for (let j = 0; j < 3; j++) ctx.fillRect(s * (400 + j * 32) - 10, -38, 20, 76)
    ctx.fillStyle = '#fff4f2'
    ctx.fillText(label, 0, 4, 700)
    ctx.restore()
  })
  return new T.CanvasTexture(c)
}

const LIGHT = 1,
  HAZARD = 2,
  CITY = 3,
  SLITS = 4,
  BEACON = 5,
  BANNER = 6,
  SIGN = 10
const red = 0xff2238,
  rose = 0xff6a62,
  cyan = 0x48e4ff,
  blue = 0x2a7dff,
  gold = 0xffc02e,
  lime = 0x62ffb8,
  plum = 0x3a1a2a,
  ash = 0x59404f,
  navy = 0x1a2745,
  steel = 0x3a4d74

// Every solid part and far tower is an instance of one box, drawn at once.
export function fortress(root: T.Group, uniforms: Uniforms) {
  const max = 4200
  const coat = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4),
    taper = new T.InstancedBufferAttribute(new Float32Array(max), 1)
  const geometry = new T.BoxGeometry()
  geometry.setAttribute('coat', coat)
  geometry.setAttribute('taper', taper)
  const blocks = new T.InstancedMesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: { ...uniforms, atlas: { value: signTexture() } },
      vertexShader: `
    attribute vec4 coat; attribute float taper;
    uniform vec3 rider;
    varying vec3 p,n; varying vec4 tint; varying vec2 tile,face; varying float id;
    void main(){
     vec3 q=position;
     q.xz*=mix(1.,taper,q.y+.5);
     p=(instanceMatrix*vec4(q,1.)).xyz;
     vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
     n=normalize(mat3(instanceMatrix)*(normal/size));
     face=abs(normal.x)>.5?size.zy:abs(normal.y)>.5?size.xz:size.xy;
     tile=uv;tint=coat;id=float(gl_InstanceID);
     gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
     // Drop any small part that comes between the camera and its rider.
     vec3 c=cameraPosition-instanceMatrix[3].xyz,h=size*.5+.3,d=(rider-cameraPosition)*.85+1e-4;
     vec3 a=(-h-c)/d,b=(h-c)/d,lo=min(a,b),hi=max(a,b);
     float near=max(lo.x,max(lo.y,lo.z)),far=min(hi.x,min(hi.y,hi.z));
     if(max(size.x,size.z)<45.&&near<far&&far>0.&&near<1.)gl_Position=vec4(0.,0.,2.,1.);
    }`,
      fragmentShader:
        common +
        `
    uniform sampler2D atlas;
    varying vec3 p,n; varying vec4 tint; varying vec2 tile,face; varying float id;
    void main(){
     vec3 col=tint.rgb;
     float mode=floor(tint.a+.5);
     vec2 m=tile*face;
     vec2 rim=min(m,face-m);
     float edge=min(rim.x,rim.y);
     vec3 v=normalize(cameraPosition-p);
     float limit=.86;
     if(mode==1.)col+=.12*sin(p.x*.14-clock*5.)*col+.25*(1.-smoothstep(0.,.5,abs(dot(n,v))));
     else if(mode==5.)col*=.55+.45*sin(clock*7.+p.z*.3);
     else if(mode==3.){
      // Skyline windows line up in storeys and fade before they can shimmer.
      float key=hash(vec2(id,35.));
      vec3 lamp=key<.3?vec3(1.,.36,.3):(key>.75?vec3(.8,.5,1.):vec3(.26,.7,1.));
      vec3 glass=mix(vec3(.15,.108,.235),vec3(.032,.04,.1),night);
      col=glass*(.7+.4*abs(n.z)+.3*key);
      vec2 uv=m/vec2(1.9,3.4),cell=floor(uv);
      vec2 aa=clamp(fwidth(uv)*.6,.001,.45);
      vec2 pane=1.-smoothstep(vec2(.34,.2)-aa,vec2(.34,.2)+aa,abs(fract(uv)-.5));
      float floorLit=hash(vec2(id,cell.y));
      col+=lamp*step(.6,hash(cell+id))*floorLit*pane.x*pane.y*(.5+.4*night);
      col+=lamp*.6*(stripe(face.y-m.y-1.2,.34)+stripe(rim.x-1.,.25)*step(.6,key));
      if(n.y>.5)col=glass*1.4;
      col=mix(col,horizon(-v),smoothstep(6.,-70.,p.y)*.8);
      limit=1.;
     }else if(mode>9.5){
      col=abs(n.x)>.9?texture2D(atlas,vec2(tile.x,1.-(mode-10.+1.-tile.y)/8.)).rgb:vec3(.05,.04,.08);
     }else if(mode==6.){
      // Cloth banner: hem, folds and a blade ring.
      float fold=.75+.25*sin(m.x*2.6+sin(m.y*.35-clock*1.3)*1.2);
      vec2 c=m-vec2(face.x*.5,face.y*.6);
      float r=length(c)/face.x;
      float mark=stripe(r-.29,.05)+stripe(r-.13,.05)+stripe(rim.x-.5,.14)+stripe(m.y-face.y*.16,.3);
      col=col*fold*(.24+.4*tile.y)+(col+.35)*sat(mark)*.8;
     }else{
      float key=sat(dot(n,normalize(vec3(.75,.55,-.35))));
      vec3 warm=mix(vec3(1.25,.92,1.),vec3(.62,.78,1.15),night);
      vec3 base=mode==4.?mix(vec3(.07,.075,.15),vec3(.045,.055,.12),night)+tint.rgb*vec3(.09,.06,.08):col*(1.-.38*night);
      vec3 lit=base*(.62+.75*key+.25*max(n.y,0.))*warm;
      vec2 seam=abs(fract(m/vec2(3.2,2.4))-.5);
      lit*=1.-.35*step(4.,min(face.x,face.y))*max(stripe((.5-seam.x)*3.2,.045),stripe((.5-seam.y)*2.4,.04));
      // A bright chamfer describes each plate without extra triangles.
      lit+=(base*.9+.05)*stripe(edge-.09,.05)*step(.35,min(face.x,face.y));
      lit+=vec3(.1,.075,.13)*pow(1.-abs(dot(n,v)),3.);
      if(mode==2.){
       float slash=smoothstep(.46,.5,abs(fract((m.x+m.y)/2.6)-.5)*2.);
       lit=mix(vec3(.055,.03,.045),vec3(1.,.6,.06)*(.92+.08*key),slash);
      }else if(mode==4.&&abs(n.y)<.5){
       vec2 cell=vec2(7.,10.);
       vec2 q=abs(fract(m/cell)-.5)*cell;
       float slot=stripe(q.x,.24)*(1.-smoothstep(2.3,2.5,q.y));
       float on=step(.22,hash(floor(m/cell)+id));
       lit+=col*on*(slot*1.1+.16*exp(-length(max(q-vec2(0.,2.2),0.))*.8));
       lit+=col*.8*stripe(face.y-m.y-1.4,.2);
      }
      col=lit;
     }
     gl_FragColor=vec4(haze(col,p,limit),1.);
    }`,
    }),
    max,
  )
  let count = 0
  const pose = new T.Object3D(),
    colour = new T.Color()
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    paint: number,
    mode = 0,
    top = 1,
    roll = 0,
    yaw = 0,
    pitch = 0,
  ) {
    pose.position.set(x, y, z)
    pose.rotation.set(roll, yaw, pitch)
    pose.scale.set(w, h, d)
    pose.updateMatrix()
    blocks.setMatrixAt(count, pose.matrix)
    colour.set(paint).convertLinearToSRGB()
    coat.setXYZW(count, colour.r, colour.g, colour.b, mode)
    taper.setX(count++, top)
  }
  // A battered tower: plinth, shaft, lit crown and battlements.
  function tower(x: number, z: number, w: number, h: number, light: number, body: number) {
    box(x, 1, z, w * 1.25, 14, w * 1.25, body, 0, 0.86)
    box(x, h / 2, z, w, h, w, light, SLITS, 0.84)
    box(x, h + 1, z, w * 1.08, 3, w * 1.08, body)
    box(x, h - 0.9, z, w * 1.1, 0.7, w * 1.1, light, LIGHT)
    for (const a of [-1, 0, 1])
      for (const b of [-1, 0, 1])
        if (a || b) box(x + a * w * 0.44, h + 3.6, z + b * w * 0.44, w * 0.2, 2.4, w * 0.2, body)
    box(x, h + 8, z, w * 0.36, 13, w * 0.36, light, SLITS, 0.6)
    box(x, h + 21, z, 0.7, 15, 0.7, light, LIGHT, 0.2)
  }

  const under = DECK - SLAB,
    long = DECK_END - DECK_START,
    middle = (DECK_START + DECK_END) / 2
  // Bridge girders and the lip of light along each open edge.
  for (const s of [-1, 1]) {
    box(middle, under - 0.35, s * (EDGE - 1.2), long, 0.7, 0.7, navy)
    box(middle, under - 0.75, s * (EDGE - 1.2), long, 0.12, 0.24, blue, LIGHT)
    box(middle, DECK - 0.16, s * (EDGE + 0.12), long, 0.18, 0.24, red, LIGHT)
  }
  box(DECK_END + 0.12, DECK - 0.16, 0, 0.24, 0.18, 2 * EDGE, lime, LIGHT)

  // A shelter carries the bridge: slim pylons below, a mast and stays above,
  // and a frame for its shields.
  for (const x of shelters) {
    for (const q of [-1, 1]) {
      const at = x + q * SHELTER * 0.7
      box(at, under - 0.8, 0, 1.4, 0.9, 2 * EDGE - 1, steel)
      for (const s of [-1, 1]) {
        box(at, under / 2, s * (EDGE - 2.4), 0.8, under, 0.8, steel, 0, 0.7)
        box(at - 0.42, under / 2, s * (EDGE - 2.4), 0.08, under - 1.4, 0.2, cyan, LIGHT)
      }
    }
    for (const s of [-1, 1]) {
      const z = s * (EDGE + 0.8)
      box(x, (DECK + 26) / 2, z, 1.2, DECK + 26, 0.9, steel, 0, 0.45)
      box(x, DECK + 16, z + s * 0.45, 0.2, 14, 0.12, cyan, LIGHT)
      box(x, DECK + 27, z, 0.5, 1.6, 0.5, 0xcdf8ff, LIGHT, 0.3)
      for (const q of [-1, 1]) {
        for (const [reach, high] of [
          [44, 24],
          [31, 19],
        ]) {
          const run = reach - 0.6
          const angle = -q * Math.atan2(high, run)
          box(
            x + q * (0.6 + run / 2),
            DECK + high / 2,
            z,
            Math.hypot(run, high),
            0.09,
            0.09,
            ash,
            0,
            1,
            0,
            0,
            angle,
          )
          box(x + q * reach, DECK - 0.5, s * (EDGE + 0.5), 1.4, 1, 1, steel)
        }
      }
      // Rails that hold the shields top and bottom.
      box(x, DECK + 0.12, s * (EDGE + 0.15), 2 * SHELTER, 0.24, 0.3, cyan, LIGHT)
      box(x, DECK + SHIELD + 0.2, s * (EDGE + 0.15), 2 * SHELTER, 0.4, 0.5, steel)
      box(x, DECK + SHIELD - 0.05, s * EDGE, 2 * SHELTER, 0.12, 0.2, cyan, LIGHT)
    }
    // Thin arches, chamfered at the shoulders.
    for (const q of [-1, -1 / 3, 1 / 3, 1]) {
      const at = x + q * SHELTER,
        foot = DECK + SHIELD,
        rise = 3,
        inset = EDGE * 0.4,
        angle = Math.atan2(rise, inset),
        slant = Math.hypot(rise, inset)
      box(at, foot + rise, 0, 0.5, 0.45, 2 * (EDGE - inset), steel)
      box(at, foot + rise - 0.28, 0, 0.18, 0.1, 2 * (EDGE - inset), cyan, LIGHT)
      for (const s of [-1, 1]) {
        const z = s * (EDGE - inset / 2)
        box(at, DECK + SHIELD / 2, s * (EDGE + 0.3), 0.55, SHIELD, 0.55, steel)
        box(at, DECK + SHIELD / 2, s * (EDGE - 0.02), 0.2, SHIELD - 0.4, 0.14, cyan, LIGHT)
        box(at, foot + rise / 2, z, 0.5, 0.45, slant, steel, 0, 1, s * angle)
        box(at, foot + rise / 2 - 0.28, z, 0.18, 0.1, slant, cyan, LIGHT, 1, s * angle)
      }
    }
    for (const q of [-1, 1]) {
      box(x + q * SHELTER, DECK + SHIELD + 1.9, 0, 0.3, 1.5, 12, cyan, SIGN + 1)
      box(x + q * SHELTER, DECK + SHIELD + 2.75, 0, 0.36, 0.12, 12.2, cyan, LIGHT)
    }
  }

  // Ramp beacons, tall enough to pick out from far down the lower deck.
  for (const r of ramps)
    for (const q of [-1, 1]) {
      const x = r.x + q * (RAMP.half + 0.6)
      for (const [out, high] of [
        [RAMP.foot, 12],
        [RAMP.lip, RAMP.height + 5],
      ]) {
        const z = r.side * out
        box(x, high / 2, z, 0.55, high, 0.55, steel, 0, 0.6)
        box(x, high * 0.66, z + r.side * 0.3, 0.3, high * 0.6, 0.12, gold, LIGHT)
        box(x + q * 0.3, high * 0.66, z, 0.12, high * 0.6, 0.3, gold, LIGHT)
        box(x, high + 0.6, z, 0.9, 1.2, 0.9, gold, LIGHT, 0.5)
      }
      // Lip bumper.
      box(r.x + q * RAMP.half, RAMP.height + 0.15, r.side * (RAMP.lip + 1), 0.4, 0.5, 2, gold, HAZARD)
    }

  // The finish: two generator pylons, coil rings and a loaded crossbeam.
  for (const s of [-1, 1]) {
    const z = s * (EDGE + 2.6)
    box(BLADE_FINISH, (DECK + 1) / 2, z, 1.6, DECK + 1, 1.6, steel, 0, 0.8)
    box(BLADE_FINISH - 0.82, DECK / 2, z, 0.08, DECK - 1, 0.3, lime, LIGHT)
    box(BLADE_FINISH, DECK - 0.5, s * (EDGE + 1.3), 2, 0.9, 2.6, steel)
    box(BLADE_FINISH, DECK + 9, z, 3.4, 18, 3, navy, 0, 0.74)
    for (let i = 0; i < 6; i++)
      box(BLADE_FINISH, DECK + 1.6 + i * 2.5, z, 3.8 - i * 0.2, 0.42, 3.2, lime, LIGHT)
    box(BLADE_FINISH - 1.6, DECK + 8, s * (EDGE + 0.9), 0.3, 15.6, 0.4, lime, LIGHT)
    box(BLADE_FINISH, DECK + 19, z, 4, 2, 3.6, steel)
    box(BLADE_FINISH, DECK + 24, z, 0.8, 8, 0.8, lime, LIGHT, 0.2)
  }
  box(BLADE_FINISH, DECK + 16.4, 0, 2.8, 2, 2 * EDGE + 10, navy)
  box(BLADE_FINISH - 0.4, DECK + 15.2, 0, 1.6, 0.34, 2 * EDGE + 4, lime, LIGHT)
  box(BLADE_FINISH - 1, DECK + 19, 0, 0.8, 3.2, 21, steel)
  box(BLADE_FINISH - 1.5, DECK + 19, 0, 0.3, 2.6, 20.8, lime, SIGN)

  // Outer limit: the low wall that stops defenders, then pylons behind it.
  for (const s of [-1, 1]) {
    box(0, 1, s * (LIMIT_Z + 1.4), 2 * LIMIT_X + 4, 2, 1.8, navy)
    box(0, 2.05, s * (LIMIT_Z + 1.2), 2 * LIMIT_X + 4, 0.22, 1.2, cyan, LIGHT)
    box(0, 0.7, s * (LIMIT_Z + 0.46), 2 * LIMIT_X, 0.2, 0.14, blue, LIGHT)
    box(s * (LIMIT_X + 1.4), 1, 0, 1.8, 2, 2 * LIMIT_Z + 4, navy)
    box(s * (LIMIT_X + 1.2), 2.05, 0, 1.2, 0.22, 2 * LIMIT_Z + 4, cyan, LIGHT)
    for (let x = -LIMIT_X + 20; x < LIMIT_X; x += 32) {
      box(x, 4.6, s * (LIMIT_Z + 3.6), 2.2, 9.2, 2.2, steel, 0, 0.55)
      box(x, 4.8, s * (LIMIT_Z + 2.7), 0.34, 7, 0.4, cyan, LIGHT)
      box(x, 9.8, s * (LIMIT_Z + 3.6), 1, 1.4, 1, 0xcdf8ff, LIGHT, 0.4)
    }
    // Curtain wall and flank towers, behind where the chase camera can reach.
    const wall = s * (LIMIT_Z + 17)
    box(0, 3.5, wall, 2 * LIMIT_X + 40, 17, 4, blue, SLITS)
    box(0, 12.6, wall - s * 0.6, 2 * LIMIT_X + 40, 1.2, 5.4, steel)
    for (let x = -LIMIT_X - 14; x <= LIMIT_X + 14; x += 9) box(x, 14.3, wall, 4.6, 2.2, 4, navy)
    for (let i = -3; i <= 3; i++) {
      const x = i * 125
      tower(x, wall + s * 5, 15, 31 + (i % 2 ? 6 : 0), blue, navy)
      box(x, 19, wall - s * 3.3, 6, 17, 0.3, blue, BANNER)
    }
    for (const end of [-1, 1])
      tower(end * (LIMIT_X + 25), s * (LIMIT_Z + 22), 23, 46, end < 0 ? red : blue, end < 0 ? plum : navy)
    // The far gatehouse frames the low sun instead of covering it.
    tower(LIMIT_X + 30, s * 74, 26, 52, blue, navy)
    box(LIMIT_X + 16.6, 30, s * 74, 0.3, 26, 9, blue, BANNER)
    box(LIMIT_X + 18, 3, s * 100, 5, 18, 40, blue, SLITS)
  }
  box(LIMIT_X + 19, 2, 0, 6, 16, 130, blue, SLITS)
  box(LIMIT_X + 18, 10.6, 0, 7, 1.2, 130, steel)
  for (let z = -60; z <= 60; z += 9) box(LIMIT_X + 18, 12, z, 4, 2.2, 4.6, navy)

  // The runners' keep closes the back of the bridge. Riders pass under its floor.
  const back = -LIMIT_X - 10
  const bridge = DECK_START - back
  box(DECK_START - bridge / 2, under, 0, bridge, 2 * SLAB, 44, plum)
  for (const s of [-1, 1]) {
    box(DECK_START - bridge / 2, 8.7, s * 21.6, bridge, 1.4, 1, ash)
    box(DECK_START - bridge / 2, 7.4, s * 22.1, bridge, 0.3, 0.3, red, LIGHT)
    tower(back - 16, s * 40, 24, 50, red, plum)
    box(back - 3.4, 30, s * 40, 0.3, 24, 9, red, BANNER)
    box(back - 12, 5, s * 90, 9, 26, 78, red, SLITS)
    box(back - 11, 18.4, s * 90, 11, 1.4, 78, ash)
    for (let j = 0; j < 9; j++) box(back - 8, 20.3, s * (56 + j * 9), 4, 2.4, 4.6, plum)
    box(DECK_START - 1.4, 14, s * 24, 2.6, 12, 8, plum, 0, 0.9)
    box(DECK_START, 14, s * 20.4, 0.24, 11, 0.5, red, LIGHT)
  }
  box(back - 22, 34, 0, 34, 84, 40, red, SLITS, 0.72)
  box(back - 22, 82, 0, 20, 26, 22, red, SLITS, 0.5)
  box(back - 22, 108, 0, 1.2, 30, 1.2, rose, LIGHT, 0.2)
  box(back - 22, 74.6, 0, 27, 1.2, 32, red, LIGHT)
  box(back - 22, 70, 0, 28, 8, 33, plum)
  box(back - 5.4, 62, 0, 0.5, 4.2, 33.6, red, SIGN + 2)
  for (const s of [-1, 1]) {
    box(back - 7.6, 34, s * 15.5, 1, 52, 1, red, LIGHT)
    box(back - 6.5, 32, s * 7, 0.4, 44, 8, red, BANNER)
  }
  box(DECK_START - 1.4, 21, 0, 3, 3.4, 58, ash)
  box(DECK_START, 21, 0, 0.3, 2.9, 23.2, red, SIGN + 2)
  box(DECK_START - 1.6, 13.6, 0, 1.4, 11.2, 41, red, SLITS)
  box(DECK_START - 0.6, DECK + 1, 0, 1, 2, 2 * EDGE, gold, HAZARD)
  box(DECK_START - 0.1, DECK + 2.4, 0, 0.2, 0.25, 2 * EDGE, red, LIGHT)
  for (let z = -18; z <= 18; z += 4) box(DECK_START - 0.7, 13.6, z, 0.5, 11, 0.7, ash)

  // City beyond the walls, lowest where the sun sits at the end of the run.
  let seed = 97
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function block(x: number, z: number, top: number) {
    const w = 15 + random() * 17,
      d = w * (0.75 + random() * 0.4)
    box(x, top / 2 - 40, z, w, top + 80, d, 0, CITY)
    box(x, top + 3.5, z, w * 0.72, 7, d * 0.7, 0, CITY)
    if (random() > 0.5) box(x, top + 12, z, w * 0.42, 10, d * 0.44, 0, CITY)
    if (random() > 0.6) box(x, top + 24, z, 0.8, 22, 0.8, 0, CITY)
  }
  for (const s of [-1, 1])
    for (let row = 0; row < 3; row++) {
      for (let x = -LIMIT_X - 20; x < LIMIT_X + 240; x += 25 + row * 9 + random() * 16)
        block(x, s * (LIMIT_Z + 64 + row * 48 + random() * 22), 22 + row * 20 + random() ** 2 * 84)
      for (let z = 24; z < 180; z += 26 + random() * 12) {
        block(LIMIT_X + 50 + row * 55 + random() * 24, s * z, 6 + z * 0.24 * (1 + random()) + row * 7)
        block(-LIMIT_X - 55 - row * 45 - random() * 24, s * z, 20 + row * 16 + random() ** 2 * 60)
      }
    }
  blocks.count = count
  blocks.frustumCulled = false
  root.add(blocks)
}

// Force panels in the shield frames and the live curtain in the finish arch.
export function energy(root: T.Group, uniforms: Uniforms) {
  const pos: number[] = [],
    uv: number[] = []
  // u and v are metres from the panel centre. The gate is flagged by x > 0.
  function panel(at: (u: number, v: number) => number[], w: number, h: number) {
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ]) {
      pos.push(...at((u * w) / 2, (v * h) / 2))
      uv.push((u * w) / 2, (v * h) / 2)
    }
  }
  for (const x of shelters)
    for (const z of [-EDGE, EDGE]) panel((u, v) => [x + u, DECK + SHIELD / 2 + v, z], 2 * SHELTER, SHIELD)
  panel((u, v) => [BLADE_FINISH, DECK + 7.6 + v, u], 2 * EDGE, 15.2)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms,
      side: T.DoubleSide,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      vertexShader: `
    varying vec3 p; varying vec2 m;
    void main(){p=position;m=uv;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader:
        common +
        `
    varying vec3 p; varying vec2 m;
    // Distance to the nearest hexagon edge, and the cell it belongs to.
    vec3 hexagon(vec2 q){
     const vec2 s=vec2(1.,1.732);
     vec4 c=floor(vec4(q,q-vec2(.5,.866))/s.xyxy)+.5;
     vec4 h=vec4(q-c.xy*s,q-(c.zw+.5)*s);
     vec4 best=dot(h.xy,h.xy)<dot(h.zw,h.zw)?vec4(h.xy,c.xy):vec4(h.zw,c.zw+.5);
     vec2 a=abs(best.xy);
     return vec3(.5-max(dot(a,s*.5),a.x),best.zw);
    }
    float arc(float at,float seed){
     float t=floor(clock*14.+seed*3.);
     float a=at*.35+seed*9.;
     float k=floor(a),f=fract(a);
     float big=mix(hash(vec2(k,t)),hash(vec2(k+1.,t)),f);
     a=at*1.7+seed*5.;k=floor(a);f=fract(a);
     return big*2.-1.+.36*(mix(hash(vec2(k,t+7.)),hash(vec2(k+1.,t+7.)),f)-.5);
    }
    void main(){
     float dist=length(p-cameraPosition);
     vec3 col; float alpha;
     if(abs(p.x-${num(BLADE_FINISH)})<1.){
      vec2 rim=vec2(${num(EDGE)},7.6)-abs(m);
      float frame=min(rim.x,7.6-m.y);
      col=mint*(.5*exp(-frame*.42)+.05);
      // Bolts snap between the pylons and leave the riding height clear.
      for(int i=0;i<3;i++){
       float k=float(i);
       float y=m.y-(4.9-k*2.3)-arc(m.x,k+1.)*(1.1+.4*k)*smoothstep(0.,5.,rim.x);
       float live=step(.34,hash(vec2(floor(clock*7.+k*.37),k)));
       col+=(vec3(.8,1.,.94)*stripe(y,.07+dist*.0006)+mint*.5*exp(-abs(y)*2.6))*live;
      }
      for(int i=0;i<2;i++){
       float k=float(i);
       float x=rim.x-1.1-k*.8-arc(m.y,k+5.)*.9;
       col+=vec3(.75,1.,.92)*stripe(x,.06+dist*.0006)+mint*.4*exp(-abs(x)*2.4);
      }
      float scan=stripe(fract(m.y*.5+clock*.9)-.5,.03);
      col+=mint*scan*.12;
      col*=1.-smoothstep(0.,1.,step(dist,7.))*.7;
      alpha=.04;
     }else{
      vec3 h=hexagon(m*.72);
      vec2 rim=vec2(${num(SHELTER)},${num(SHIELD / 2)})-abs(m);
      float frame=min(rim.x,rim.y);
      float cell=hash(h.yz);
      float sweep=exp(-abs(fract((m.x+m.y*.6)*.03-clock*.32+p.z)-.5)*16.);
      float beat=.5+.5*sin(clock*2.2+cell*6.3);
      float line=stripe(h.x,.03);
      vec3 body=mix(vec3(.03,.22,.28),vec3(.015,.13,.2),night)*(.75+.5*cell);
      col=body+mix(ice,vec3(1.),.6*sweep)*(line*(.6+.8*sweep)+.2*exp(-h.x*9.)+.24*sweep*cell+.16*beat*step(.72,cell));
      col+=ice*(.75*exp(-frame*1.3)+.16*exp(-frame*.35));
      alpha=.58;
      // See the bike through its cover when the camera swings outside.
      vec3 d=rider-cameraPosition;
      float t=dot(p-cameraPosition,d)/max(.01,dot(d,d));
      float open=t<.96&&dist<13.?1.-smoothstep(1.5,3.6,length(p-cameraPosition-t*d)):0.;
      col*=1.-.88*open;alpha*=1.-.92*open;
     }
     float fog=smoothstep(130.,1150.,dist)*.8;
     gl_FragColor=vec4(mix(col,horizon(normalize(p-cameraPosition))*alpha,fog),alpha);
    }`,
    }),
  )
  mesh.frustumCulled = false
  root.add(mesh)
}

export const BEAM = 0,
  FLARE = 1,
  LOCK = 2,
  EMBER = 3
// Additive light cards. `fx` holds the kind, power and two shape controls.
export function lightCards(uniforms: Uniforms, max: number) {
  const geometry = new T.PlaneGeometry(2, 1, 1, 6)
  const fx = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4)
  geometry.setAttribute('fx', fx)
  const mesh = new T.InstancedMesh(
    geometry,
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      vertexShader: `
    attribute vec4 fx;
    uniform float clock;
    varying vec4 f; varying vec2 q; varying vec3 tint; varying float len;
    void main(){
     f=fx;tint=instanceColor;q=vec2(position.x,position.y+.5);
     vec3 at=instanceMatrix[3].xyz,p;
     float wide=length(instanceMatrix[0].xyz);
     len=length(instanceMatrix[2].xyz);
     if(fx.x<.5){
      // A ribbon along the z axis turns its flat side to the camera.
      p=at+instanceMatrix[2].xyz*q.y;
      vec3 view=cameraPosition-p;
      vec3 side=normalize(cross(instanceMatrix[2].xyz,view)+1e-5);
      p+=side*position.x*max(wide,length(view)*.0035);
     }else if(fx.x>1.5&&fx.x<2.5){
      q.y=q.y*2.-1.;
      p=(instanceMatrix*vec4(q,0.,1.)).xyz;
     }else{
      q.y=q.y*2.-1.;
      if(fx.x>2.5){
       at.y+=mod(clock*fx.z+fx.w*40.,40.);
       at.xz+=vec2(sin(clock*.7+fx.w*20.),cos(clock*.5+fx.w*31.))*1.6;
      }
      // Lens streaks stretch sideways, so a flare near the floor keeps its shape.
      q.x*=1.+fx.z*3.*step(fx.x,1.5);
      p=at+(vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0])*q.x+
            vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1])*q.y)*wide;
     }
     gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
     // Pull flares forward so their cards never slice into the floor.
     if(fx.x>.5&&fx.x<1.5){
      vec3 view=cameraPosition-p;
      float pull=2.5/length(view)+.3*step(.01,fx.z+fx.w);
      vec4 front=projectionMatrix*viewMatrix*vec4(p+view*min(pull,.6),1.);
      if(front.w>.1)gl_Position.z=front.z/front.w*gl_Position.w;
     }
    }`,
      fragmentShader:
        common +
        `
    varying vec4 f; varying vec2 q; varying vec3 tint; varying float len;
    void main(){
     vec3 col;
     if(f.x<.5){
      float d=abs(q.x);
      float core=1.-smoothstep(.1,.3,d);
      float glow=exp(-d*3.4)*(1.-d);
      // z fades the tail, w runs dashes along a charging beam.
      float fade=mix(1.,pow(1.-q.y,1.6),f.z);
      fade*=mix(1.,.45+.55*step(.45,fract(q.y*len*.16-clock*5.)),f.w);
      col=(tint*glow*1.3+mix(tint,vec3(1.),.78)*core)*fade;
     }else if(f.x<1.5||f.x>2.5){
      float r=length(q);
      float wide=1.+f.z*3.*step(f.x,1.5);
      float rays=exp(-abs(q.y)*22.)*exp(-abs(q.x)*1.4)*step(1.01,wide);
      // w hollows the centre for the ring of a blade.
      if(f.x<1.5)r=mix(r,abs(r-.42)+.12,f.w);
      col=tint*(exp(-r*4.2)+rays)*(1.-smoothstep(.6,1.,max(abs(q.x)/wide,abs(q.y))))+vec3(.8)*exp(-r*13.)*(1.-f.w*step(f.x,1.5));
     }else{
      // Lock marker: z is the charge, and the closing ring lands on fire.
      float r=length(q)*10.,a=atan(q.y,q.x);
      float close=2.55+(1.-f.z)*6.6;
      float quarter=abs(fract(a*.6366+clock*.35)-.5);
      col=tint*(1.6*stripe(r-2.55,.34)+.7*exp(-abs(r-2.55)*1.1));
      col+=tint*(1.5*stripe(r-close,.26)*smoothstep(.1,.14,quarter)+.12*(1.-smoothstep(2.4,2.6,r))*(1.+f.z*3.));
      col+=vec3(1.,.8,.6)*step(r,3.9)*step(2.9,r)*(1.-smoothstep(.02,.03,quarter));
     }
     gl_FragColor=vec4(col*f.y,1.);
    }`,
    }),
    max,
  )
  mesh.frustumCulled = false
  mesh.count = 0
  const pose = new T.Object3D(),
    colour = new T.Color()
  mesh.setColorAt(0, colour)
  return {
    mesh,
    // `end` is the far point of a beam. Other kinds only use the position.
    add(
      kind: number,
      at: T.Vector3,
      size: number,
      paint: T.ColorRepresentation,
      power: number,
      z = 0,
      w = 0,
      end?: T.Vector3,
    ) {
      if (mesh.count >= max) return
      pose.position.copy(at)
      pose.rotation.set(kind === LOCK ? Math.PI / 2 : 0, 0, 0)
      pose.scale.setScalar(size)
      if (end) {
        pose.lookAt(end)
        pose.scale.z = at.distanceTo(end)
      }
      pose.updateMatrix()
      mesh.setMatrixAt(mesh.count, pose.matrix)
      mesh.setColorAt(mesh.count, colour.set(paint).convertLinearToSRGB())
      fx.setXYZW(mesh.count++, kind, power, z, w)
    },
    flush() {
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = fx.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
    },
  }
}

// Fixed halos, the searchlights over the walls and embers off the causeway.
export function halos(root: T.Group, uniforms: Uniforms) {
  const cards = lightCards(uniforms, 460)
  const at = new T.Vector3(),
    end = new T.Vector3()
  for (const r of ramps)
    for (const q of [-1, 1]) {
      const x = r.x + q * (RAMP.half + 0.6)
      cards.add(FLARE, at.set(x, 13, r.side * RAMP.foot), 3.4, gold, 0.7, 0.5)
      cards.add(FLARE, at.set(x, RAMP.height + 6, r.side * RAMP.lip), 2.4, gold, 0.55)
    }
  for (const s of [-1, 1]) {
    for (let x = -LIMIT_X + 20; x < LIMIT_X; x += 32)
      cards.add(FLARE, at.set(x, 9.9, s * (LIMIT_Z + 3.6)), 4.2, 0x2a9dff, 0.6)
    for (const x of shelters) cards.add(FLARE, at.set(x, DECK + 27.4, s * (EDGE + 0.8)), 4.5, cyan, 0.7, 0.6)
    cards.add(FLARE, at.set(BLADE_FINISH, DECK + 20.6, s * (EDGE + 2.6)), 10, lime, 0.8, 0.8)
    cards.add(FLARE, at.set(BLADE_FINISH - 2.6, DECK + 6, s * (EDGE + 1.6)), 9, lime, 0.3)
    for (const e of [-1, 1]) {
      at.set(e * (LIMIT_X + 25), 60, s * (LIMIT_Z + 22))
      end.set(at.x - e * 90, 330, at.z + s * 50)
      cards.add(BEAM, at, 9, e < 0 ? red : blue, 0.24, 1, 0, end)
    }
  }
  let seed = 41
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < 240; i++) {
    at.set(
      DECK_START + random() * (DECK_END - DECK_START),
      1,
      (random() < 0.5 ? -1 : 1) * (EDGE + 2 + random() * 16),
    )
    cards.add(
      EMBER,
      at,
      0.2 + random() * 0.28,
      random() < 0.7 ? 0xff4a2a : 0xffa040,
      1,
      1.5 + random() * 3,
      random(),
    )
  }
  cards.flush()
  root.add(cards.mesh)
}
