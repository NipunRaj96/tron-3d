import * as T from 'three'
import {
  BLADE_FINISH,
  bulkheads,
  DECK,
  EDGE,
  LIMIT_X,
  LIMIT_Z,
  RAMP_END,
  railHeight,
  shields,
  START_X,
} from './blade'

// Static scenery for Bastion. The red causeway storms a blue citadel, so
// runner surfaces glow red and defender surfaces glow blue on both decks.
export type Uniforms = { night: { value: number }; clock: { value: number }; rider: { value: T.Vector3 } }
const left = START_X - 12,
  span = BLADE_FINISH - left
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
  return mix(col,horizon(delta/depth),smoothstep(80.,760.,depth)*limit);
 }
`

// Both decks, the ramp and the causeway walls. Each stretch of deck knows the
// barrier ahead and the nearest shield, so paint and reflections cost no loops.
export function ground(root: T.Group, uniforms: Uniforms, grain: T.Texture) {
  const pos: number[] = [],
    kind: number[] = [],
    gate: number[] = [],
    guide: number[] = []
  function quad(corners: number[], type: number, x = 0) {
    const ahead = bulkheads.filter((w) => w.x === (bulkheads.find((w) => w.x >= x)?.x ?? 0))
    const post = shields.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a))
    let block = [9999, 0, 0, 1],
      aim = [0, 0]
    if (ahead.length === 2) {
      block = [ahead[0].x, (ahead[0].hi + ahead[1].lo) / 2, (ahead[1].lo - ahead[0].hi) / 2, -1]
    } else if (ahead.length) {
      const { x, lo, hi } = ahead[0]
      block = [x, (lo + hi) / 2, (hi - lo) / 2, 1]
      // A centred barrier leaves a lane on either side.
      aim = lo > -EDGE && hi < EDGE ? [(hi + EDGE) / 2, 1] : [lo > -EDGE ? (lo - EDGE) / 2 : (hi + EDGE) / 2, 0]
    }
    for (const i of [0, 1, 2, 2, 1, 3]) {
      pos.push(corners[i * 3], corners[i * 3 + 1], corners[i * 3 + 2])
      kind.push(type)
      gate.push(...block)
      guide.push(...aim, post)
    }
  }
  const cuts = [
    left,
    ...bulkheads.map((w) => w.x),
    ...shields.slice(1).map((x, i) => (x + shields[i]) / 2),
    BLADE_FINISH,
    RAMP_END,
  ]
    .filter((x, i, all) => all.indexOf(x) === i)
    .sort((a, b) => a - b)
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1],
      b = cuts[i],
      h = railHeight(a),
      k = railHeight(b),
      middle = (a + b) / 2
    quad([a, h, -EDGE, a, h, EDGE, b, k, -EDGE, b, k, EDGE], 1, middle)
    for (const z of [-EDGE, EDGE]) quad([a, 0, z, b, 0, z, a, h, z, b, k, z], 2, middle)
  }
  quad([left, 0, -EDGE, left, 0, EDGE, left, DECK, -EDGE, left, DECK, EDGE], 3)
  const x = LIMIT_X + 16,
    z = LIMIT_Z + 16
  quad([-x, 0, -z, -x, 0, z, x, 0, -z, x, 0, z], 0)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('kind', new T.Float32BufferAttribute(kind, 1))
  geometry.setAttribute('gate', new T.Float32BufferAttribute(gate, 4))
  geometry.setAttribute('guide', new T.Float32BufferAttribute(guide, 3))
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { ...uniforms, grain: { value: grain } },
      vertexShader: `
    attribute float kind; attribute vec4 gate; attribute vec3 guide;
    varying vec3 p; varying vec4 wall; varying vec3 aim; varying float type;
    void main(){
     p=position;wall=gate;aim=guide;type=kind;
     gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    }`,
      fragmentShader:
        common +
        `
    uniform sampler2D grain;
    varying vec3 p; varying vec4 wall; varying vec3 aim; varying float type;
    const float EDGE=${EDGE}.,DECK=${DECK}.,FINISH=${BLADE_FINISH}.,RAMP=${RAMP_END}.,LEFT=${left}.;
    vec3 runway(vec3 r,float wet,float rough){
     vec3 col=mix(vec3(.088,.056,.076),vec3(.05,.031,.055),night);
     vec2 plate=vec2(p.x/8.,p.z/7.);
     vec2 cell=abs(fract(plate)-.5)*vec2(8.,7.);
     float seam=max(stripe(cell.x-4.,.05),stripe(cell.y-3.5,.045));
     float bevel=max(stripe(cell.x-3.9,.025),stripe(cell.y-3.41,.025));
     col*=.72+.5*rough+.3*hash(floor(plate));
     col=col*(1.-.6*seam)+vec3(.1,.07,.1)*bevel;
     col+=horizon(r)*vec3(.95,.52,.58)*wet*.42*rough;
     // Red inlays split the deck into three lanes.
     col+=hot*(.5*stripe(abs(p.z)-10.5,.07)*step(.35,fract(p.x/12.))+.05*exp(-abs(abs(p.z)-10.5)*1.3));
     // The floor is polished. Trace one bounce to the shields and barrier ahead.
     float side=(sign(r.z)*EDGE-p.z)/(abs(r.z)<.001?.001:r.z);
     vec3 hit=p+r*side;
     float near=1.-smoothstep(14.,38.,abs(p.x-aim.z));
     float panel=(1.-smoothstep(12.-side*.12,12.4+side*.12,abs(hit.x-aim.z)))*(1.-smoothstep(9.,16.5,hit.y))*near;
     col+=ice*panel*(.05+.42*wet)*rough;
     float inside=EDGE-abs(p.z);
     float front=wall.x-2.8-p.x;
     float sd=(abs(p.z-wall.y)-wall.z)*wall.w;
     float reach=(wall.x-2.-p.x)/max(.001,r.x);
     vec3 door=p+r*reach;
     float solid=1.-smoothstep(-.6,.6,(abs(door.z-wall.y)-wall.z)*wall.w);
     col+=amber*solid*step(0.,r.x)*step(0.,reach)*(1.-smoothstep(3.5,6.,door.y-DECK))*(.04+.45*wet)*rough;
     // Hatched paint ends exactly where the barrier becomes lethal.
     float zone=(1.-smoothstep(.65,.8,sd))*step(0.,wall.x-p.x);
     float slash=smoothstep(.44,.5,abs(fract((p.x+p.z)/4.)-.5)*2.);
     col=mix(col,mix(vec3(.05,.03,.04),amber,slash),zone*(1.-smoothstep(0.,15.,front))*.8);
     col+=amber*zone*stripe(front,.22);
     // Chevrons lead into the open lane.
     float lateral=abs(aim.y>.5?abs(p.z)-aim.x:p.z-aim.x);
     float beat=mod(p.x+lateral*.75,14.);
     float arrow=(stripe(beat-2.,.55)+stripe(beat-4.4,.3))*(1.-smoothstep(5.6,5.9,lateral));
     float run=.5+.5*cos((p.x-clock*46.)*.0785);
     float lead=smoothstep(2.,9.,front)*(1.-smoothstep(52.,70.,front))+step(9000.,wall.x)*step(p.x,FINISH-4.);
     col=mix(col,vec3(1.,.72,.68),arrow*lead*(.42+.4*run));
     // Twin rails of red light with a moving pulse.
     float pulse=.72+.28*sin(p.x*.12-clock*6.);
     col+=hot*(.62*exp(-inside*.34)+.16*exp(-inside*.09))*(.5+.6*rough);
     col=mix(col,hot*1.1+vec3(.0,.22,.2),stripe(inside-1.5,.2));
     col=mix(col,hot,stripe(inside-2.3,.07)*pulse);
     float tick=step(.5,fract((p.x+inside*.8)/3.));
     col=mix(col,hot*.8,stripe(inside-3.3,.42)*tick*.55);
     if(p.x>FINISH-26.){
      float glow=exp(-abs(p.x-FINISH)*.11);
      glow*=p.x>FINISH?.35:1.;
      col+=mint*glow*(.26+.08*sin(clock*17.+p.z))*rough;
      float check=mod(floor((p.x-FINISH)/1.5)+floor(p.z/1.5),2.);
      col=mix(col,mix(vec3(.03,.1,.09),vec3(.8,1.,.93),check),step(abs(p.x-FINISH+1.5),3.)*.88);
     }
     if(p.x>FINISH+2.){
      float slope=mod(p.x+abs(p.z)*.4,7.);
      col=mix(col,mix(hot,mint,.12),(stripe(slope-2.,.42)+.6*stripe(slope-3.3,.14))*(1.-smoothstep(13.6,14.,abs(p.z)))*.85);
     }
     return col;
    }
    vec3 lowerDeck(vec3 r,float wet,float rough){
     vec3 col=mix(vec3(.03,.066,.155),vec3(.014,.034,.092),night);
     vec2 fine=abs(fract(p.xz/6.+.5)-.5)*6.;
     vec2 big=abs(fract(p.xz/30.+.5)-.5)*30.;
     vec2 q=max(abs(p.xz-vec2((LEFT+RAMP)*.5,0.))-vec2((RAMP-LEFT)*.5,EDGE),0.);
     float out_=length(q);
     float limit=min(${LIMIT_X}.-abs(p.x),${LIMIT_Z}.-abs(p.z));
     col*=.62+.55*rough+.24*hash(floor(p.xz/6.+.5));
     col+=horizon(r)*vec3(.42,.6,1.1)*wet*.36*rough;
     col+=azure*.3*max(stripe(fine.x,.035),stripe(fine.y,.035));
     float wave=.7+.3*sin(out_*.09-clock*2.4);
     float major=max(stripe(big.x,.09),stripe(big.y,.09));
     col+=azure*major*.8*wave+azure*.075*(exp(-big.x*1.1)+exp(-big.y*1.1));
     col+=ice*.8*(1.-smoothstep(.5,.62,max(big.x,big.y)))*wave;
     // Patrol lanes circle the causeway at the distances defenders ride.
     float lane=min(abs(out_-14.),abs(out_-60.));
     float flow=step(.46,fract((abs(p.x)+abs(p.z))*.07-clock*.5));
     col=mix(col,vec3(.5,.86,1.),stripe(lane-3.4,.1)*.8);
     col=mix(col,ice,stripe(lane,.16)*flow*.75);
     col+=azure*.07*(1.-smoothstep(3.3,3.5,lane));
     // The causeway lights spill down the wall and mirror in the floor.
     col+=hot*(.34*exp(-out_*.16)+.1*exp(-out_*.035))*(.5+.6*rough);
     float back=(sign(p.z)*EDGE-p.z)/(abs(r.z)<.001?.001:r.z);
     vec3 hit=p+r*back;
     float soft=2.+back*.2;
     float onWall=step(0.,back)*smoothstep(LEFT-soft,LEFT+soft,hit.x)*(1.-smoothstep(FINISH-soft,FINISH+soft,hit.x))*exp(-out_*.022);
     col+=hot*onWall*(.7*exp(-abs(hit.y-7.4)*.9)+.16*(1.-smoothstep(4.,11.,hit.y)))*(.2+wet)*rough;
     col+=azure*(.55*exp(-abs(limit)*.3)+.12*exp(-abs(limit)*.06));
     col=mix(col,ice,stripe(limit-2.6,.16)+.7*stripe(limit-3.5,.07));
     col*=1.-.55*step(limit,-1.);
     return col;
    }
    vec3 armour(float rough){
     bool ends=type>2.5;
     float along=ends?p.z:p.x;
     float top=ends?DECK:DECK*sat((RAMP-p.x)/(RAMP-FINISH));
     float full=step(DECK-.01,top);
     vec3 col=mix(vec3(.17,.07,.1),vec3(.095,.032,.062),night)*(.55+.7*rough);
     float bay=abs(fract(along*.1+.5)-.5)*10.;
     float number=floor(along*.1);
     float middle=5.-bay;
     float row=abs(fract(p.y*.5+.25)-.5)*2.;
     col*=1.-.5*max(stripe(row,.04),stripe(middle-4.2,.05));
     // Alternate cooling vents with firing slits lit from within.
     float inBay=smoothstep(1.4,1.5,bay)*full;
     float kind=mod(number,3.);
     float height=smoothstep(1.3,1.4,p.y)*(1.-smoothstep(5.4,5.5,p.y));
     float louvre=smoothstep(.3,.5,fract(p.y*2.2));
     float ember=.5+.5*sin(number*2.4+clock*1.7);
     if(kind<.5)col=mix(col,mix(vec3(.02,.01,.02)+hot*(.16+.2*ember),col*1.7,louvre),inBay*height);
     else{
      float slot=abs(fract(along*(kind<1.5?.4:.8))-.5)/(kind<1.5?.4:.8);
      float slit=stripe(slot,kind<1.5?.2:.1)*inBay*smoothstep(1.7,1.8,p.y)*(1.-smoothstep(4.9,5.,p.y));
      col+=hot*.22*exp(-slot*1.7)*inBay*height;
      col=mix(col,vec3(1.,.36,.3),slit*(.75+.25*ember));
     }
     // Shielded stretches wear the shield colour, so defenders know what is covered.
     float cover=(1.-smoothstep(11.8,12.,abs(p.x-aim.z)))*(ends?0.:1.);
     col+=ice*cover*(.1+.7*stripe(top-p.y-2.,.13)+.4*stripe(p.y-1.,.1));
     col+=hot*(.85*exp(-(top-p.y)*.9)+(1.-cover)*stripe(top-p.y-.45,.14)*step(top,DECK-.01));
     col+=azure*.42*exp(-p.y*.85);
     col=mix(col,azure,stripe(p.y-.22,.1)*.9);
     return col;
    }
    void main(){
     vec3 v=normalize(cameraPosition-p);
     vec2 uv=type>1.5?vec2(p.x+p.z,p.y):p.xz;
     vec3 fleck=texture2D(grain,uv*vec2(.006,.045)).rgb;
     float rough=.74+.3*fleck.r+.12*(texture2D(grain,uv*vec2(.07,.26)).g-.5);
     vec3 r=reflect(-v,normalize(vec3((fleck.g-.5)*.03,1.,(fleck.b-.5)*.03)));
     float facing=sat(v.y);
     float wet=pow(1.-facing,3.);
     vec3 col;
     if(type>1.5)col=armour(rough);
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
  ...shields.map((_, i): [string, string] => ['SECTOR ' + (i + 1), '#ff4a52']),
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
  const max = 3200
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
  ) {
    pose.position.set(x, y, z)
    pose.rotation.set(roll, yaw, 0)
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

  for (const s of [-1, 1]) {
    const z = s * EDGE
    // Causeway trim. Below 6 m it stays inside the wall that stops defenders.
    box(left + span / 2, 7.6, z + s * 0.9, span, 0.75, 1.8, ash)
    box(left + span / 2, 7.02, z + s * 1.6, span, 0.2, 0.3, red, LIGHT)
    box(left + span / 2, 8.2, z + s * 0.3, span, 0.42, 0.6, plum)
    box(left + span / 2, 8.5, z + s * 0.3, span, 0.2, 0.44, rose, LIGHT)
    for (let x = left; x < BLADE_FINISH - 4; x += 10) {
      box(x, 3.15, z + s * 0.3, 1.9, 6.3, 0.9, plum, 0, 0.82)
      box(x, 6.75, z + s * 0.8, 1.3, 1.1, 1.5, ash)
      box(x, 3.2, z + s * 0.72, 0.24, 3.8, 0.16, red, LIGHT)
    }
    for (const x of shields) {
      for (const q of [-1, 1]) {
        const post = x + q * 11.55
        box(post, 13.4, z + s * 0.5, 0.9, 10.8, 2, steel)
        box(post - q * 0.5, 12, z, 0.14, 7.3, 0.5, cyan, LIGHT)
        box(post, 12.2, z - s * 0.56, 0.3, 6.6, 0.16, cyan, LIGHT)
        box(post, 12.2, z + s * 1.56, 0.3, 6.6, 0.16, cyan, LIGHT)
        box(post, 3.6, z + s * 0.35, 2.3, 7.2, 1, steel, 0, 0.9)
        box(post, 3.8, z + s * 0.82, 0.5, 4.6, 0.16, cyan, LIGHT)
        // Braces and gantries stay overhead of both decks.
        box(post, 10.9, z + s * 2.5, 0.7, 9.6, 0.8, steel, 0, 1, -s * 0.38)
        box(post, 19.2, z - s * 2.6, 1, 7.6, 1.1, steel, 0, 1, -s * 0.98)
        box(post - 0.52, 18.8, z - s * 2.4, 0.14, 7.2, 0.3, red, LIGHT, 1, -s * 0.98)
      }
      box(x, 16.35, z + s * 0.4, 24, 0.95, 1.7, steel)
      box(x, 15.8, z, 22.2, 0.2, 0.5, cyan, LIGHT)
      box(x, 8.35, z + s * 0.2, 23.8, 0.7, 1.5, steel)
      box(x, 8.76, z, 22.2, 0.16, 0.5, cyan, LIGHT)
      box(x, 17.1, z + s * 0.4, 8, 0.6, 1.2, cyan, LIGHT, 0.8)
    }
  }
  shields.forEach((x, i) => {
    for (const q of [-1, 1]) {
      box(x + q * 11.55, 21.4, 0, 1.1, 1.2, 46, steel)
      box(x + q * 11.55 - 0.3, 20.7, 0, 0.5, 0.22, 45, red, LIGHT)
      for (const s of [-1, 1]) box(x + q * 11.55, 20.72, s * 15, 1.3, 0.24, 5, 0xffe3dc, LIGHT)
    }
    for (const s of [-1, 1]) box(x, 21.4, s * 20, 23, 0.7, 0.9, ash)
    box(x - 12.3, 21.6, 0, 0.5, 2.9, 19, ash)
    box(x - 12.6, 21.6, 0, 0.3, 2.3, 18.4, red, SIGN + 1 + i)
  })

  // Blast doors keep the lethal footprint: 4 m deep, 4.8 m high, lo to hi.
  for (const w of bulkheads) {
    const middle = (w.lo + w.hi) / 2,
      width = w.hi - w.lo
    box(w.x, 10.3, middle, 3.2, 4.6, width - 0.4, plum)
    box(w.x, 8.5, middle, 4, 1, width, ash)
    box(w.x, 12.35, middle, 4, 0.7, width, ash)
    box(w.x, 12.75, middle, 4.1, 0.2, width, gold, LIGHT)
    box(w.x, 9.06, middle, 3.7, 0.16, width - 1, red, LIGHT)
    const panels = Math.round(width / 5.5)
    const step = (width - 1.2) / panels
    for (let i = 0; i < panels; i++) {
      const z = w.lo + 0.6 + step * (i + 0.5)
      box(w.x, 10.65, z, 3.75, 2.5, step - 0.5, gold, HAZARD)
      box(w.x, 13.05, z, 0.8, 0.5, 1.1, 0xff5a1c, BEACON)
    }
    for (const end of [w.lo + 0.3, w.hi - 0.3]) {
      box(w.x, 10.5, end, 4.2, 5, 0.7, ash)
      box(w.x - 2.12, 10.5, end, 0.12, 4.6, 0.34, gold, LIGHT)
      box(w.x + 2.12, 10.5, end, 0.12, 4.6, 0.34, gold, LIGHT)
      box(w.x, 10.65, end, 3.1, 3, 0.96, gold, HAZARD)
    }
  }

  // The finish: two generator pylons, coil rings and a loaded crossbeam.
  for (const s of [-1, 1]) {
    const z = s * EDGE
    box(BLADE_FINISH, 3.3, z + s * 0.35, 6, 6.6, 1, steel, 0, 0.9)
    box(BLADE_FINISH, 3.4, z + s * 0.84, 0.6, 5, 0.16, lime, LIGHT)
    box(BLADE_FINISH, 16.5, z + s * 2.2, 5, 20, 4, navy, 0, 0.74)
    for (let i = 0; i < 6; i++) box(BLADE_FINISH, 9.6 + i * 2.5, z + s * 2, 5.4 - i * 0.2, 0.42, 4, lime, LIGHT)
    box(BLADE_FINISH - 2.3, 16, z + s * 0.6, 0.4, 15.6, 0.5, lime, LIGHT)
    box(BLADE_FINISH, 27.4, z + s * 2.2, 5.6, 2, 4.6, steel)
    box(BLADE_FINISH, 32, z + s * 2.2, 1, 8, 1, lime, LIGHT, 0.2)
    box(BLADE_FINISH, 21.8, z - s * 3, 2.6, 8.4, 1.4, steel, 0, 1, -s * 0.85)
  }
  box(BLADE_FINISH, 24.4, 0, 3.4, 2, 54, navy)
  box(BLADE_FINISH - 0.4, 23.2, 0, 2, 0.34, 50, lime, LIGHT)
  box(BLADE_FINISH - 1.6, 25.6, 0, 1, 4, 27, steel)
  box(BLADE_FINISH - 2.2, 25.6, 0, 0.4, 3.25, 26, lime, SIGN)

  // Outer limit: the low wall that stops defenders, then pylons behind it.
  for (const s of [-1, 1]) {
    box(0, 1, s * (LIMIT_Z + 1.4), 2 * LIMIT_X + 4, 2, 1.8, navy)
    box(0, 2.05, s * (LIMIT_Z + 1.2), 2 * LIMIT_X + 4, 0.22, 1.2, cyan, LIGHT)
    box(0, 0.7, s * (LIMIT_Z + 0.46), 2 * LIMIT_X, 0.2, 0.14, blue, LIGHT)
    box(s * (LIMIT_X + 1.4), 1, 0, 1.8, 2, 2 * LIMIT_Z + 4, navy)
    box(s * (LIMIT_X + 1.2), 2.05, 0, 1.2, 0.22, 2 * LIMIT_Z + 4, cyan, LIGHT)
    for (let i = -10; i <= 10; i++) {
      const x = i * 30
      box(x, 4.6, s * (LIMIT_Z + 3.6), 2.2, 9.2, 2.2, steel, 0, 0.55)
      box(x, 4.8, s * (LIMIT_Z + 2.7), 0.34, 7, 0.4, cyan, LIGHT)
      box(x, 9.8, s * (LIMIT_Z + 3.6), 1, 1.4, 1, 0xcdf8ff, LIGHT, 0.4)
    }
    // Curtain wall and flank towers, behind where the chase camera can reach.
    const wall = s * (LIMIT_Z + 17)
    box(0, 3.5, wall, 2 * LIMIT_X + 40, 17, 4, blue, SLITS)
    box(0, 12.6, wall - s * 0.6, 2 * LIMIT_X + 40, 1.2, 5.4, steel)
    for (let x = -LIMIT_X - 14; x <= LIMIT_X + 14; x += 9) box(x, 14.3, wall, 4.6, 2.2, 4, navy)
    for (let x = -210; x <= 210; x += 105) {
      tower(x, wall + s * 5, 15, 31 + ((x + 210) % 2 ? 6 : 0), blue, navy)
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

  // The runners' keep. Its bridge clears the lower deck by more than 6 m.
  const back = -LIMIT_X - 10
  const bridge = left - back
  box(left - bridge / 2, 7.4, 0, bridge, 1.6, 44, plum)
  for (const s of [-1, 1]) {
    box(left - bridge / 2, 8.7, s * 21.6, bridge, 1.4, 1, ash)
    box(left - bridge / 2, 7.4, s * 22.1, bridge, 0.3, 0.3, red, LIGHT)
    tower(back - 16, s * 40, 24, 50, red, plum)
    box(back - 3.4, 30, s * 40, 0.3, 24, 9, red, BANNER)
    box(back - 12, 5, s * 90, 9, 26, 78, red, SLITS)
    box(back - 11, 18.4, s * 90, 11, 1.4, 78, ash)
    for (let j = 0; j < 9; j++) box(back - 8, 20.3, s * (56 + j * 9), 4, 2.4, 4.6, plum)
    box(left - 0.6, 14, s * 24, 2.6, 12, 8, plum, 0, 0.9)
    box(left + 0.8, 14, s * 20.4, 0.24, 11, 0.5, red, LIGHT)
  }
  box(back - 22, 34, 0, 34, 84, 40, red, SLITS, 0.72)
  box(back - 22, 82, 0, 20, 26, 22, red, SLITS, 0.5)
  box(back - 22, 108, 0, 1.2, 30, 1.2, rose, LIGHT, 0.2)
  box(back - 22, 74.6, 0, 27, 1.2, 32, red, LIGHT)
  box(back - 22, 70, 0, 28, 8, 33, plum)
  box(back - 5.4, 62, 0, 0.5, 4.2, 33.6, red, SIGN + 6)
  for (const s of [-1, 1]) {
    box(back - 7.6, 34, s * 15.5, 1, 52, 1, red, LIGHT)
    box(back - 6.5, 32, s * 7, 0.4, 44, 8, red, BANNER)
  }
  box(left - 0.6, 21, 0, 3, 3.4, 58, ash)
  box(left + 1, 21, 0, 0.3, 2.9, 23.2, red, SIGN + 6)
  box(left - 0.8, 13.6, 0, 1.4, 11.2, 41, red, SLITS)
  for (let z = -18; z <= 18; z += 4) box(left + 0.1, 13.6, z, 0.5, 11, 0.7, ash)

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
      for (let x = -410; x < 640; x += 25 + row * 9 + random() * 16)
        block(x, s * (184 + row * 48 + random() * 22), 22 + row * 20 + random() ** 2 * 84)
      for (let z = 24; z < 180; z += 26 + random() * 12) {
        block(400 + row * 55 + random() * 24, s * z, 6 + z * 0.24 * (1 + random()) + row * 7)
        block(-405 - row * 45 - random() * 24, s * z, 20 + row * 16 + random() ** 2 * 60)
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
  for (const x of shields) for (const z of [-EDGE, EDGE]) panel((u, v) => [x + u, 12.3 + v, z], 22.4, 7.4)
  panel((u, v) => [BLADE_FINISH, 15.6 + v, u], 2 * EDGE, 15.2)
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
     if(p.x>${BLADE_FINISH - 1}.&&p.x<${BLADE_FINISH + 1}.){
      vec2 rim=vec2(${EDGE}.,7.6)-abs(m);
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
      vec2 rim=vec2(11.2,3.7)-abs(m);
      float frame=min(rim.x,rim.y);
      float cell=hash(h.yz);
      float sweep=exp(-abs(fract((m.x+m.y*.6)*.03-clock*.32+p.z)-.5)*16.);
      float beat=.5+.5*sin(clock*2.2+cell*6.3);
      float line=stripe(h.x,.03);
      vec3 body=mix(vec3(.03,.2,.3),vec3(.015,.12,.22),night)*(.75+.5*cell);
      col=body+ice*(line*(.5+.7*sweep)+.2*exp(-h.x*9.)+.24*sweep*cell+.16*beat*step(.72,cell));
      col+=ice*(.75*exp(-frame*1.3)+.16*exp(-frame*.35));
      alpha=.82;
      // See the bike through its cover when the camera swings outside.
      vec3 d=rider-cameraPosition;
      float t=dot(p-cameraPosition,d)/max(.01,dot(d,d));
      float open=t<.96&&dist<13.?1.-smoothstep(1.5,3.6,length(p-cameraPosition-t*d)):0.;
      col*=1.-.88*open;alpha*=1.-.92*open;
     }
     float fog=smoothstep(80.,760.,dist)*.8;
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
  EMBER = 3,
  SIGHT = 4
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
     if(fx.x<.5||fx.x>3.5){
      // A ribbon along the z axis turns its flat side to the camera.
      p=at+instanceMatrix[2].xyz*q.y;
      vec3 view=cameraPosition-p;
      vec3 side=normalize(cross(instanceMatrix[2].xyz,view)+1e-5);
      p+=side*position.x*max(wide,length(view)*(fx.x>3.5?.006:.0035));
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
     // The deck hides most of a shot from below. Show its line through the floor.
     if(fx.x>3.5)gl_Position.z=-.999*gl_Position.w;
    }`,
      fragmentShader:
        common +
        `
    varying vec4 f; varying vec2 q; varying vec3 tint; varying float len;
    void main(){
     vec3 col;
     if(f.x<.5||f.x>3.5){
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
  const cards = lightCards(uniforms, 420)
  const at = new T.Vector3(),
    end = new T.Vector3()
  for (const w of bulkheads)
    for (const z of [w.lo + 0.3, w.hi - 0.3]) cards.add(FLARE, at.set(w.x, 13.1, z), 2.6, 0xff8a1e, 0.75, 0.5)
  for (const s of [-1, 1]) {
    for (let i = -10; i <= 10; i++)
      cards.add(FLARE, at.set(i * 30, 9.9, s * (LIMIT_Z + 3.6)), 4.2, 0x2a9dff, 0.6)
    for (const x of shields)
      for (const q of [-1, 1]) cards.add(FLARE, at.set(x + q * 11.55, 17.2, s * EDGE), 3, cyan, 0.4)
    cards.add(FLARE, at.set(BLADE_FINISH, 28.6, s * (EDGE + 2.2)), 11, lime, 0.8, 0.8)
    cards.add(FLARE, at.set(BLADE_FINISH - 2.6, 14, s * (EDGE + 1)), 13, lime, 0.4)
    for (const e of [-1, 1]) {
      at.set(e * (LIMIT_X + 25), 60, s * (LIMIT_Z + 22))
      end.set(at.x - e * 90, 330, at.z + s * 50)
      cards.add(BEAM, at, 9, e < 0 ? red : blue, 0.24, 1, 0, end)
    }
  }
  let seed = 41
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < 240; i++) {
    at.set(left + random() * span, 1, (random() < 0.5 ? -1 : 1) * (EDGE + 2 + random() * 16))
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
