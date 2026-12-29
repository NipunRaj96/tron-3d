import * as T from 'three'
import { arenaFor } from './arena.ts'
import { maps, type MapId } from './maps.ts'
import { teamLights } from './palette'
import { INNER, OUTER, BASE, PAD } from './objectives'
import { skyline } from './skyline'
import { arenaProps } from './arenaProps'
import { FLOOR, BANK, RIM, DROP, PIT, LIP, ASPECT, basin, surface } from './sim'
const tau = 2 * Math.PI
// Use the same dimensions for the arena mesh, its shaders and the simulation.
const light = `
uniform float night;
const vec3 sun=normalize(vec3(.894,.326,-.308));
uniform vec3 haze,skyLow,skyMid,skyHigh,neon;
uniform float time;
const vec3 gold=vec3(1.,.53,.42);
const float radius=${RIM.toFixed(2)};
const float floorEdge=${FLOOR.toFixed(2)};
const float bank=${BANK.toFixed(2)};
float sat(float v){return clamp(v,0.,1.);}

vec3 aerial(vec3 ray){
  float h=max(0.,dot(ray,sun));
  return mix(haze + vec3(.304,.104,.09)*pow(h,7.)+gold*.25*pow(h,44.),vec3(.084,.139,.29)+vec3(.09,.135,.28)*pow(h,8.),night);
}
`
const vert = `
uniform vec4 zone;
uniform float objective;
varying vec3 P;
varying vec2 U;
varying vec3 N;
void main(){
  P=position;N=normal;U=uv;
  if((zone.z>0. || objective>1.5) && position.y<0.){P.y=0.;N=vec3(0.,1.,0.);}
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`
const frag = `
varying vec3 P;
varying vec2 U;
varying vec3 N;
uniform sampler2D panels;
uniform sampler2D branding;
uniform sampler2D footprints;
uniform vec3 rimLight, deckTint;
uniform float pattern;
uniform bool stacks;
uniform sampler2D weather;
uniform vec4 zone;
uniform float objective;
uniform vec3 head;
uniform vec3 forward;
uniform vec3 team, base0, base1;
uniform vec3 groundUp;
uniform float lamp,headAngle,braking;
${light}
float band(float a,float w){
 float d=max(fwidth(a)*.53,.001);
 return (1.-smoothstep(max(0.,w-d),w+d,abs(a)))*min(1.,w/d);
}
// A core line with a soft halo. The halo fades out before it can alias, and
// both stay thin and dim up close. Only a lethal trail may look like a trail.
float neonLine(float a,float w,float spread){
 return band(a,w)+.3*exp(-abs(a)*spread)*exp(-fwidth(a)*2.6);
}
float every(float a,float step){return (abs(fract(a/step-.5)-.5))*step;}
// Each arena has its own floor. x is steady light, y a travelling pulse and
// z shades the plates between the lines.
vec3 floorLight(vec2 p,float r){
 if(pattern<.5){
  float d=min(every(p.x,9.),every(p.y,9.));
  float wave=exp(-pow(mod(r-time*34.,150.)-75.,2.)*.012);
  return vec3(neonLine(d,.018,3.4)*(.38+1.*smoothstep(14.,70.,distance(p,head.xz))),band(d,.03)*wave*(.5+1.1*smoothstep(14.,60.,distance(p,head.xz))),.8+.2*mod(floor(p.x/9.)+floor(p.y/9.),2.));
 }
 if(pattern<1.5){
  vec2 q=p/2100.;
  float warp=texture2D(weather,q*1.9).r;
  float a=texture2D(weather,q+warp*.0035).g-.5;
  float b=texture2D(weather,q*2.3+.37).b-.5;
  float vein=exp(-abs(a)*46.)+.45*exp(-abs(b)*60.);
  float heat=.55+.45*sin(time*1.3+warp*18.+r*.05);
  return vec3(vein*(.5+.5*heat),vein*vein*heat*.7,1.-.45*smoothstep(.0,.3,abs(a)));
 }
 if(pattern<2.5){
  float s=12.;
  vec2 u=vec2(p.x*.5+p.y*.8660254,p.x*.5-p.y*.8660254);
  float d=min(every(p.x,s),min(every(u.x,s),every(u.y,s)));
  vec3 id=floor(vec3(p.x,u)/s);
  float facet=fract(sin(dot(id,vec3(12.98,78.23,37.71)))*4375.5);
  float glint=smoothstep(.86,1.,sin(time*.9+facet*6.283));
  return vec3(neonLine(d,.018,3.)*(.4+.35*smoothstep(14.,60.,distance(p,head.xz))),glint*.2+band(d,.035)*glint,.5+.8*facet);
 }
 if(pattern<3.5){
  float n=texture2D(weather,p/1500.+vec2(time*.0007,-time*.0005)).g;
  float a=r+(n-.5)*20.-time*4.5;
  float d=every(a,11.);
  float cross=texture2D(weather,p/900.-vec2(time*.0011,0.)).r;
  return vec3(neonLine(d,.07,1.5)*(.5+.6*n),pow(1.-abs(cross-n),14.)*.5,.72+.5*n);
 }
 if(pattern<4.5){
  float lane=every(p.y,24.);
  float rail=min(abs(lane-1.5),abs(lane-1.9));
  float tie=band(every(p.x,3.),.35)*step(lane,2.9);
  float run=mod(p.x*(mod(floor(p.y/24.+.5),2.)*2.-1.)+time*52.,130.);
  return vec3(neonLine(rail,.09,2.4)+.13*tie,band(rail,.07)*exp(-run*.05)*1.7,1.-.4*step(lane,2.9));
 }
 float d=min(every(r,9.),every(atan(p.y,p.x)*r,12.));
 return vec3(band(d,.018)*(.3+.7*smoothstep(14.,60.,distance(p,head.xz))),band(d,.03)*exp(-pow(mod(r*2.-time*40.,120.)-60.,2.)*.01),1.);
}
void main(){
 float r=length(P.xz);
 float path=U.y;
 vec2 uv=path>0.?vec2(U.x*300.,path/4.2):P.xz/4.2;
 vec4 tile=texture2D(panels,uv);
 vec3 pat=texture2D(weather,uv*.017).rgb;
 vec3 scuff=texture2D(weather,uv*.48).rgb;
 vec3 n=normalize(N+vec3(tile.g-.5,0.,tile.b-.5)*.16+(scuff-.5)*.038);
 vec3 v=normalize(cameraPosition-P);
 vec3 refl=reflect(-v,n);
 float grazing=1.-sat(dot(n,v));
 float spec=sat(dot(refl,sun));
 float proj=dot(P.xz,sun.xz);
 float distanceToRim=sqrt(max(0.,proj*proj+radius*radius-r*r))-proj;
 float direct=smoothstep(-6.,16.,P.y+distanceToRim*.345-bank);
 float diff=sat(dot(n,sun));
 float gloss=.42+pat.r*.28+scuff.g*.24;
 float inner=length(P.xz*vec2(1.,${ASPECT}));
 float well=(zone.z>0. || objective>1.5)?0.:1.-smoothstep(${PIT}.0,${LIP}.0,inner);
 float lines=0.,rubber=0.,safety=0.,emit=0.;
 vec3 steel=mix(vec3(.177,.191,.283),vec3(.067,.065,.156),smoothstep(0.,65.,path));
 if(path<=0.){
   steel=steel*.46+vec3(.07,.072,.09)*well;
   float dir=fract(U.x*128.);
   float lip=inner-${LIP}.;
   float edge=inner-${PIT}.;
   lines=band(lip,.12)+band(edge,.16)+band(r-floorEdge+4.,.09)+band(r-12.,.18);
   rubber=band(lip+1.,.56)+band(edge-1.2,.86)+band(r-floorEdge+3.,.45);
   safety=band(lip+1.,.25)*step(.72,dir)+band(edge-1.2,.23)*step(.78,dir);
   if(zone.z>0.){
     lines=band(r-160.,.14)+band(r-139.,.09)+band(r-12.,.08)+band(r-12.35,.04);
     safety=band(r-159.,.41)*step(.35,dir);
     rubber=band(r-159.,1.3)+band(r-139.,.68);
   }
   emit=zone.z>0.?band(r-160.,.18):band(r-12.36,.04)+band(edge+.35,.07)*step(.92,dir);
   if(objective>1.5){
     float dist=min(r-${INNER}.,${OUTER}.-r);
     float lane=abs(fract((r-${INNER}.)/13.)-.5);
     float angle=atan(P.z,P.x);
     float along=angle*20.37183;
     float arrows=step(.72,fract(along+abs(lane-.5)*.94))*step(.22,lane)*step(.87,fract(along*.25));
     float dash=step(.61,fract(along*.5));
     rubber=1.-smoothstep(.4,2.4,dist);
     lines=band(dist-1.6,.12)+band(lane,.006)*dash+arrows*.28;
     emit=band(dist,.23);
     safety=band(dist-.62,.36)*step(.4,fract(along*2.));
     steel=mix(vec3(.033,.041,.068),vec3(.126,.15,.211),smoothstep(-1.,0.,dist));
     if(P.x>0. && abs(P.z)<2.7)steel=mix(steel,vec3(.84),.71*mod(floor(r/1.35)+floor(P.z/1.35),2.));
   }
 } else {
   float pace=fract(U.x*128.);
   lines=band(path-5.,.09)+band(path-62.,.1);
   rubber=band(path-58.,4.)+band(path-76.,3.);
   safety=band(path-56.,.5)*step(.72,pace);
   if(path>12.&&path<39.){
     vec4 id=texture2D(branding,vec2(U.x*2.,(path-12.)/27.));
     steel=mix(steel,id.rgb,id.a*.126);
   }
   emit=band(path-75.,.14)*step(.05,pace)+band(path-57.,.12)*step(.94,pace);
 }
 steel=mix(steel,vec3(.045,.048,.084),sat(rubber)*.65);
 steel=mix(steel,vec3(.62,.64,.758),sat(lines)*.47);
 steel=mix(steel,vec3(.95,.43,.197),sat(safety)*.65);
 float age=(.72+pat.g*.28+scuff.r*.12)*tile.r*1.17;
 vec3 color=steel*deckTint*(vec3(.74,.79,1.)+vec3(.48,.188,.134)*direct*(.44+diff))*age;
 color+=vec3(.082,.105,.245)*grazing*grazing*gloss*(.44+sat(refl.y));
 color+=gold*direct*gloss*(.26*pow(spec,19.)+.95*pow(spec,250.));
 // The arena's own light sits in the deck, dimmer than any rider's trail.
 // Midnight darkens the surfaces below, not the lights.
 float lift=mix(1.,2.3,night);
 if(path<=0.){
   vec3 f=floorLight(P.xz,r);
   color*=f.z;
   float quiet=zone.z>0.?1.-.55*(1.-smoothstep(-2.,2.,length(P.xz-zone.xy)-zone.z)):1.;
   if(objective>1.5)quiet*=.35+.65*step(0.,-min(r-${INNER}.,${OUTER}.-r));
   color+=neon*(f.x*.62+f.y)*quiet*lift*.8;
 }else{
   // Ribs, a running light band and the crowd above it.
   float rib=abs(fract(U.x*96.)-.5);
   color*=.62+.5*smoothstep(.02,.07,rib);
   color+=neon*band(rib*14.,.16)*smoothstep(8.,30.,path)*.5*lift;
   float tape=step(43.,path)*step(path,49.);
   float arrow=step(.52,fract(U.x*220.-abs(path-46.)*.16-time*1.1));
   color=mix(color,neon*(.1+.95*arrow)*lift+.03,tape*.9);
   color+=neon*(band(path-42.4,.22)+band(path-49.6,.22))*1.1*lift;
   vec2 seat=vec2(U.x*1500.,path*.95);
   vec4 fan=texture2D(weather,(floor(seat)+.5)/256.,-12.);
   vec2 spot=fract(seat)-.5;
   float blink=.55+.45*sin(time*(2.+5.*fan.b)+fan.g*40.);
   float crowd=step(57.,path)*step(path,68.)*step(.55,fan.r)*exp(-dot(spot,spot)*13.)*blink;
   color+=mix(neon,vec3(1.,.85,.65),step(.5,fan.g))*crowd*.85*lift*exp(-fwidth(seat.y)*.7);
 }
 // Metallic highlights break across the brushed grain. Keep all light strips above the ride line.
 color*=mix(vec3(.91,.934,.96),vec3(.26,.364,.53),night);
 float station=abs(fract(U.x*24.+.5)-.5);
 float lights=exp(-station*station*130.);
 float wall=smoothstep(3.,70.,path);
 color+=vec3(.105,.15,.239)*lights*wall*(.48+night*.52);
 float top=band(path-69.,.25)*(1.-smoothstep(.061,.076,station));
 color+=rimLight*(emit+top*2.+lights*.43*exp(-abs(path-69.)*.36));
 // Stretch the rim lights into the rough, reflective floor in the direction of the view ray.
 vec2 point=P.xz+refl.xz*distanceToRim;
 float edgeAngle=atan(point.y,point.x)*3.81971863;
 float sheen=abs(fract(edgeAngle+.5)-.5);
 float shine=exp(-sheen*sheen*58.)*smoothstep(.46,.94,grazing)*gloss;
 color+=vec3(.052,.099,.162)*shine*(.6+night)*tile.r;

 // Warm pool and long reflection below the suspended arc.
 if(stacks && path<=0.){
   vec2 ambient=texture2D(footprints,P.xz/256.+.5).rg;
   color*=1.-.62*ambient.r;
   color+=ambient.g*gloss*rimLight*(.55+.41*night);
 }else if(!stacks && zone.z<=0. && objective<1.5){
 vec2 fromArc=vec2(P.x,abs(P.z)-32.);
 color+=vec3(1.,.39,.074)*well*(.41*exp(-dot(fromArc,fromArc)*.004)+.27*exp(-P.x*P.x*.002))*gloss;
 color+=vec3(.45,.32,.17)*exp(-r*r*.004);
 }
 float fade=length(cameraPosition-P);
 vec3 L=P-head;
 float front=dot(L,forward);
 float lateral=dot(L,cross(forward,groundUp));
 float vertical=dot(L,groundUp);
 // Soft cutoff projected onto the actual slope, with a concentrated central beam.
 float wide=1.32+.49*max(0.,front);
 float x=(lateral-front*headAngle)/wide;
 float beam=(1.-smoothstep(.65,1.35,abs(x)))*exp(-abs(vertical)*.18);
 float intensity=smoothstep(.93,3.9,front)*exp(-.064*max(front-5.,0.));
 color+=mix(vec3(.91,.898,.84),vec3(.685,.858,1.),night)*lamp*beam*intensity*(.45+.44*exp(-x*x*2.))*age;
 color+=team*(.43*exp(-dot(L,L)*.17)+.22*exp(-lateral*lateral*.64-abs(front+1.)*.46-abs(vertical)));
 // Surface wear breaks up the low red reflection under the brake light.
 if(front<0. && front>-9. && abs(lateral)<2.5){
   float tail=exp(-abs(front+2.)*.72-abs(vertical)*1.6-lateral*lateral*1.85);
   color+=vec3(1.,.024,.006)*braking*tail*gloss*age;
 }
 // A stretched footprint follows the projected sun and the local bank normal.
 vec3 shadowRay=normalize(groundUp*dot(sun,groundUp)-sun);
 float s=clamp(dot(L,shadowRay),0.,5.2);
 vec3 pedal=L-shadowRay*s;
 pedal-=forward*clamp(dot(pedal,forward),-1.2,1.2);
 float shadow=exp(-dot(pedal,pedal)/(0.11+s*.11));
 color*=1.-shadow*direct*.42*(1.-smoothstep(2.9,5.2,s));
 // Ease bright headlight highlights into white. Preserve panel detail in the basin.
 vec3 peak=max(vec3(0.),color-.70);
 color=color-peak+.34*peak/(.34+peak);
 float fog=1.-exp(-fade*.0031);
 color=mix(color,aerial(-v)*.74,fog);
 if(zone.z>0. && path<=0.){
   vec2 rel=P.xz-zone.xy;
   float d=length(rel)-zone.z;
   float bearing=atan(rel.x,rel.y);
   float ticks=step(.48,fract(bearing*15.2789));
   vec3 glow=mix(vec3(.05,.55,1.),vec3(1.,.064,.024),zone.w);
   float perimeter=band(d,.19)+.64*band(d-.52,.06)+.93*ticks*band(d+.59,.20);
   color+=vec3(.01,.095,.23)*(1.-smoothstep(-.09,.09,d));
   color+=glow*(perimeter+exp(-abs(d)*1.26)*.67);
   color+=vec3(.76,.91,1.)*band(d,.059);
   color+=vec3(.022,.11,.20)*band(length(rel)-1.12,.07);
 }
 if(objective>1.5 && path<=0.){
   float gap=min(r-${INNER}.,${OUTER}.-r);
   color+=vec3(.08,.58,1.)*(.62*exp(-.9*abs(gap))+.29*exp(-.16*abs(gap)));
   float lane=abs(fract((r-${INNER}.)/13.)-.5);
   float arrows=atan(P.z,P.x)*10.185916+.52*lane;
   color+=vec3(.26,.38,.41)*band(lane,.012)*step(.65,fract(arrows))*step(1.,gap);
 }
 if(objective>.5 && objective<1.5 && path<=0.){
   vec2 delta=vec2(abs(P.x)-${BASE}.,P.z);
   float d=length(delta)-${PAD}.;
   float t=fract(atan(delta.x,delta.y)*6.3662);
   vec3 col=sqrt(P.x>0.?base1:base0);
   color+=col*(.19*(1.-smoothstep(-.1,.1,d))+.9*band(d,.27)+.62*exp(-abs(d)*.53));
   color+=col*(.6*step(.28,t)*band(d-.94,.34)+band(d+4.,.085)+band(d+8.,.15));
   color+=vec3(.86)*band(d,.065);
 }
 gl_FragColor=vec4(color,1.);
}`
function texture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  draw(cv.getContext('2d')!)
  const t = new T.CanvasTexture(cv)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.anisotropy = 4
  return t
}
let seed = 168
function rand() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
function grain() {
  const pixels = new Uint8Array(256 * 256 * 4)
  for (let i = 0; i < pixels.length; i++) pixels[i] = Math.floor(rand() * 256)
  const t = new T.DataTexture(pixels, 256, 256)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.generateMipmaps = true
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipmapLinearFilter
  t.needsUpdate = true
  return t
}
function panels() {
  return texture(1024, 1024, (c) => {
    const a = c.createImageData(1024, 1024)
    for (let i = 0; i < 1024 * 1024; i++) {
      const x = i % 1024,
        y = Math.floor(i / 1024),
        dx = Math.min(x, 1023 - x),
        dy = Math.min(y, 1023 - y)
      const d = Math.min(dx, dy),
        noise = (rand() - 0.5) * 22
      let shade = 224 + noise + Math.sin(0.24 * y) * 1.9
      if (d < 2) shade = 45
      else if (d < 4) shade = 112
      else if (d < 6) shade = 255
      if (dx < 16 || dy < 16) shade -= 14
      if (dx < 60 && dy < 60) {
        const len = Math.hypot(dx - 36, dy - 36)
        if (len < 10) shade = len < 7 ? 97 : 210 + (dy - 36) * 8
      }
      a.data[i * 4] = shade
      a.data[i * 4 + 1] = 128 + noise + (dx < 5 ? 116 : 0)
      a.data[i * 4 + 2] = 128 - noise + (dy < 5 ? 116 : 0)
      a.data[i * 4 + 3] = 255
    }
    c.putImageData(a, 0, 0)
    c.fillStyle = 'rgba(69,128,128,.87)'
    for (let i = 0; i < 17; i++) c.fillRect(373 + i * 16, 22, 8, 18)
    for (let i = 0; i < 4; i++) {
      c.save()
      c.translate(512, 512)
      c.rotate((i * Math.PI) / 2)
      c.fillRect(-483, -403, 2, 806)
      c.restore()
    }
    // Recessed fasteners catch the beam at grazing angles.
    for (let x = 80; x < 1024; x += 96)
      for (let y = 80; y < 1024; y += 96) {
        c.fillStyle = 'rgba(255,128,184,.8)'
        c.beginPath()
        c.arc(x, y + 2, 5, 0, tau)
        c.fill()
        c.fillStyle = 'rgba(45,110,78,.77)'
        c.beginPath()
        c.arc(x, y, 4.5, 0, tau)
        c.fill()
      }
    for (let i = 0; i < 450; i++) {
      c.fillStyle = 'rgba(80,115,125,.14)'
      c.fillRect(rand() * 1024, rand() * 1024, 1 + rand() * 36, 0.5 + rand() * 1.6)
    }
  })
}
function sky(scene: T.Scene, weather: T.Texture, night: { value: number }, shared: object) {
  const mat = new T.ShaderMaterial({
    depthWrite: false,
    side: T.BackSide,
    uniforms: { ...shared, night, weather: { value: weather } } as never,
    vertexShader: `varying vec3 dir;void main(){dir=position;vec4 v=projectionMatrix*viewMatrix*vec4(cameraPosition+position,1.);gl_Position=v.xyww;}`,
    fragmentShader: `
   varying vec3 dir;
   uniform sampler2D weather;
   ${light}
   float noise(vec2 x){return texture2D(weather,x/256.).g;}
   void main(){
    vec3 v=normalize(dir);
    float h=sat(v.y);
    vec3 sky=mix(skyLow,skyMid,smoothstep(.03,.4,h));
    sky=mix(sky,skyHigh,smoothstep(.3,.8,h));
    vec2 p=v.xz/(h+.08)*vec2(3.,4.)+5.;
    float cloud=noise(p)*.46+noise(p*2.2)*.26+noise(p*4.)*.145+noise(p*8.)*.09+noise(p*19.)*.045;
    float s=sat(dot(v,sun));
    sky=mix(sky,skyMid*.62+skyLow*.22+.76*gold*pow(s,8.),smoothstep(.39,.75,cloud)*.78);
    sky+=gold*(pow(s,13.)*.21+pow(s,114.)*.24+pow(s,1400.)*.42+smoothstep(.99972,.99982,s));
    if(night>.5){
      float low=exp(-h*4.7);
      sky=skyHigh*.22+vec3(.004,.008,.03)+(neon*.2+vec3(.05,.12,.24))*low;
      // Curtains of light in the arena's colour.
      float fold=v.x*3.2+sin(v.z*4.+time*.09)*.7;
      float curtain=pow(.5+.5*sin(fold*4.+noise(vec2(fold*9.,3.))*3.),3.);
      sky+=neon*curtain*smoothstep(.1,.24,h)*(1.-smoothstep(.3,.78,h))*.34;
      sky+=vec3(.252,.062,.27)*low*pow(1.-s,3.);
      sky+=vec3(.19,.24,.54)*pow(s,17.)*.62;
      vec2 starGrid=v.xz/(1.+h)*490.;
      float star=texture2D(weather,(floor(starGrid)+.5)/256.,-12.).r;
      sky+=smoothstep(.987,.9999,star)*exp(-dot(fract(starGrid)-.5,fract(starGrid)-.5)*19.)*.7;
      vec3 moon=normalize(vec3(.894,.242,-.308));
      float disc=length(v-moon)/.055;
      vec2 local=vec2(dot(v,normalize(cross(moon,vec3(0.,1.,0.)))),v.y-moon.y)/.055;
      float scatter=pow(max(0.,1.-abs(disc-1.)),6.);
      float light=smoothstep(.77,.80,length(local-vec2(-.34,.24)));
      float textureMoon=noise(local*8.)*.16+.78;
      sky=mix(sky,mix(vec3(.056,.09,.23),vec3(.69,.93,1.)*textureMoon,light),1.-smoothstep(.987,1.,disc));
      sky+=vec3(.24,.6,1.)*scatter*(.16+.52*light);
      sky=mix(sky,vec3(.043,.068,.16)+vec3(.15,.105,.25)*pow(s,5.),smoothstep(.47,.77,cloud)*.72);
    }
    gl_FragColor=vec4(sky,1.);
   }`,
  })
  const m = new T.Mesh(new T.SphereGeometry(40, 32, 20), mat)
  m.frustumCulled = false
  // Draw sky last among opaque objects so the depth buffer rejects covered pixels.
  m.renderOrder = 10
  scene.add(m)
}
// The arc is suspended above the deck so that every approach is rideable.
// A single draw renders the luminous bands and a second batches their halos.
function arc(scene: T.Group, weather: T.Texture, time: { value: number }) {
  const m = new T.ShaderMaterial({
    uniforms: { weather: { value: weather }, time },
    vertexShader: `varying vec2 st; void main() {
      st = uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader: `varying vec2 st;uniform float time;uniform sampler2D weather;
    void main() {
      float a=st.x*38.;
      float h=abs(st.y-.5)*2.;
      float flicker=texture2D(weather,vec2(a*.003-time*.012,h*.026+time*.011)).r;
      float cut=smoothstep(.083,.108,abs(fract(a)-.5));
      float beam=smoothstep(.022,.048,abs(fract(a*3.+2.*st.y)-.5));
      float stripe=smoothstep(.22,.26,h)*(1.-smoothstep(.36,.43,h));
      vec3 frame=vec3(.067,.059,.10)+.15*stripe;
      vec3 hot=mix(vec3(1.,.28,.024),vec3(1.,.97,.68),flicker);
      gl_FragColor=vec4(mix(frame,hot,cut*max(stripe,(1.-smoothstep(.68,.74,h))*beam*(.33+.64*flicker))),1.);
    }`,
  })
  const arc = new T.Mesh(new T.TorusGeometry(32, 1.19, 12, 152, Math.PI), m)
  arc.rotation.y = Math.PI / 2
  arc.position.y = 6 - DROP
  scene.add(arc)
  const count = 100
  const halos = new T.InstancedMesh(
    new T.PlaneGeometry(10, 12),
    new T.ShaderMaterial({
      uniforms: { time, weather: { value: weather } },
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 st; varying float k;
      void main(){st=uv-.5; k=float(gl_InstanceID);
        vec4 p=viewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
        p.xy+=position.xy;gl_Position=projectionMatrix*p;}`,
      fragmentShader: `varying vec2 st; varying float k; uniform float time; uniform sampler2D weather;
      void main(){
        vec2 p=st; p.y-=.09;
        float flow=texture2D(weather,vec2(st.x*.026+k*.12,st.y*.026-time*.034)).r;
        flow=flow*.68+.32*texture2D(weather,vec2(st.x*.075+k*.31,st.y*.045-time*.058)).b;
        float heat=exp(-dot(p,p)*68.);
        float flame=smoothstep(.46,.73,flow)*exp(-p.x*p.x*94.-p.y*p.y*16.);
        gl_FragColor=vec4(1.,.15+.48*flow,.025,.116*exp(-dot(st,st)*15.)+.23*heat+1.41*flame);
      }`,
    }),
    count,
  )
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * i) / (count - 1)
    halos.setMatrixAt(i, new T.Matrix4().makeTranslation(0, 6 - DROP + 32 * Math.sin(a), -32 * Math.cos(a)))
  }
  scene.add(halos)
}
// Neon, deck tint, then dusk sky from the horizon up. The order also picks the
// floor pattern in the shader.
type Rgb = [number, number, number]
const order: MapId[] = ['helix', 'foundry', 'rift', 'undertow', 'switchyard', 'circuit']
const themes: Partial<Record<MapId, [string, Rgb, Rgb, Rgb, Rgb]>> = {
  helix: ['#2f8dff', [0.8, 0.95, 1.25], [1.0, 0.46, 0.5], [0.36, 0.2, 0.56], [0.03, 0.05, 0.22]],
  foundry: ['#ff6a1c', [1.3, 0.86, 0.7], [1.0, 0.5, 0.2], [0.46, 0.17, 0.16], [0.09, 0.04, 0.09]],
  rift: ['#9a6bff', [0.95, 0.8, 1.4], [0.72, 0.42, 0.95], [0.26, 0.16, 0.62], [0.03, 0.03, 0.2]],
  undertow: ['#23f0c0', [0.62, 1.1, 1.12], [0.5, 0.86, 0.82], [0.08, 0.36, 0.5], [0.01, 0.07, 0.2]],
  switchyard: ['#ffb02e', [1.12, 1.0, 0.86], [1.0, 0.72, 0.42], [0.3, 0.34, 0.52], [0.05, 0.08, 0.2]],
  circuit: ['#ff3d9a', [0.9, 0.85, 1.2], [1.0, 0.4, 0.62], [0.3, 0.14, 0.52], [0.03, 0.03, 0.2]],
}
// Bake soft contact shadows and pool light once per change. Project the
// texture onto the actual deck, including sloped faces, with no decal pass.
function stampPosts(c: CanvasRenderingContext2D, id: MapId) {
  c.fillStyle = 'black'
  c.fillRect(0, 0, 512, 512)
  for (const post of arenaFor(id).posts) {
    const x = 256 + post.x * 2,
      y = 256 - post.z * 2,
      r = post.r * 2,
      extent = r + 19
    const grad = c.createRadialGradient(x, y, r, x, y, extent)
    grad.addColorStop(0, '#ff6900')
    grad.addColorStop(0.14, '#c54e00')
    grad.addColorStop(0.17, '#c5ff00')
    grad.addColorStop(0.21, '#b0ff00')
    grad.addColorStop(0.25, '#a64000')
    grad.addColorStop(0.62, '#411200')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = grad
    c.fillRect(x - extent, y - extent, 2 * extent, 2 * extent)
  }
}
export function bowl(scene: T.Scene) {
  const weather = grain()
  const night = { value: 0 }
  const shared = {
    neon: { value: new T.Vector3() },
    haze: { value: new T.Vector3() },
    skyLow: { value: new T.Vector3() },
    skyMid: { value: new T.Vector3() },
    skyHigh: { value: new T.Vector3() },
    pattern: { value: 0 },
    night,
    time: { value: 0 },
  }
  sky(scene, weather, night, shared)
  skyline(scene, shared)
  const props = arenaProps(scene, shared)
  const arch = new T.Group()
  scene.add(arch)
  arc(arch, weather, shared.time)
  scene.fog = new T.FogExp2(0x252658, 0.00234)
  const g = new T.BufferGeometry(),
    pos: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    faces: number[] = []
  const sides = 256,
    rows = 41,
    ramps = 32
  const p = new T.Vector3(),
    n = new T.Vector3()
  for (let j = -ramps - 2; j <= rows; j++) {
    const a = (Math.max(j, 0) / rows) * Math.PI * 0.5
    for (let i = 0; i <= sides; i++) {
      const phi = (i / sides) * tau,
        s = Math.sin(phi),
        c = Math.cos(phi)
      const u = j === -ramps - 2 ? 0 : PIT + ((LIP - PIT) * (j + ramps + 1)) / ramps
      const r = j < 0 ? u / Math.hypot(s, c * ASPECT) : FLOOR + BANK * Math.sin(a)
      const h = j < 0 ? basin(u) : BANK * (1 - Math.cos(a))
      p.set(r * s, h, r * c)
      surface(p, n)
      pos.push(p.x, p.y, p.z)
      normal.push(n.x, n.y, n.z)
      uv.push(i / sides, a * BANK)
      if (j > -ramps - 2 && i < sides) {
        const k = (j + ramps + 1) * (sides + 1) + i
        faces.push(k, k + sides + 1, k + 1, k + 1, k + sides + 1, k + sides + 2)
      }
    }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(faces)
  // Reuse the bowl vertices, but omit the entire submerged basin for Sumo.
  // Keep the outer wall and its UVs. At this distance the wall needs fewer
  // segments, while a fan of coplanar triangles covers the flat play area.
  const flat = new T.BufferGeometry()
  for (const key of ['position', 'normal', 'uv']) flat.setAttribute(key, g.getAttribute(key))
  const index: number[] = []
  const rim = (ramps + 2) * (sides + 1)
  for (let i = 0; i < sides; i += 2) {
    index.push(i, rim + i, rim + i + 2)
    for (let row = 0; row < rows; row += 2) {
      const a = rim + i + row * (sides + 1),
        b = rim + i + Math.min(row + 2, rows) * (sides + 1)
      index.push(a, b, a + 2, a + 2, b, b + 2)
    }
  }
  flat.setIndex(index)
  function sign(c: CanvasRenderingContext2D, id: MapId) {
    c.save()
    c.clearRect(0, 0, 4096, 384)
    c.translate(4096, 0)
    c.scale(-1, 1)
    c.textBaseline = 'middle'
    for (let sector = 0; sector < 4; sector++) {
      c.fillStyle = '#d6dee1'
      c.font = '900 194px Orbitron, sans-serif'
      c.fillText('0' + (sector + 1), sector * 1024 + 46, 207, 325)
      c.fillStyle = '#0f1923'
      c.fillRect(sector * 1024 + 406, 122, 8, 160)
      c.font = 'italic 900 78px Orbitron, sans-serif'
      c.fillText(id === 'helix' ? 'HELIX' : maps[id][0].toUpperCase(), sector * 1024 + 455, 166, 530)
      c.font = '700 39px Barlow, sans-serif'
      c.fillText(id === 'helix' ? 'B O W L    / /    A R E N A' : 'T R O N   :   3 D', sector * 1024 + 464, 238)
    }
    c.restore()
  }
  let current: MapId = 'helix'
  function paint(id: MapId) {
    const [hex, deck, low, mid, high] = themes[id] ?? themes.helix!
    const col = new T.Color(hex).convertLinearToSRGB()
    shared.neon.value.set(col.r, col.g, col.b)
    shared.skyLow.value.set(...low)
    shared.skyMid.value.set(...mid)
    shared.skyHigh.value.set(...high)
    shared.haze.value
      .set(...low)
      .multiplyScalar(0.2)
      .addScaledVector(shared.skyMid.value, 0.34)
    shared.pattern.value = Math.max(0, order.indexOf(id))
    uniforms.rimLight.value.copy(shared.neon.value)
    uniforms.deckTint.value.set(...deck)
    props.dress(shared.pattern.value)
  }
  const branding = texture(4096, 384, (c) => sign(c, current))
  const footprints = texture(512, 512, (c) => stampPosts(c, current))
  footprints.wrapS = footprints.wrapT = T.ClampToEdgeWrapping
  const uniforms = {
    ...shared,
    rimLight: { value: new T.Vector3(0.23, 0.54, 1) },
    deckTint: { value: new T.Vector3(1, 1, 1) },
    footprints: { value: footprints },
    stacks: { value: false },
    objective: { value: 0 },
    zone: { value: new T.Vector4(0, 0, 0, 0) },
    groundUp: { value: new T.Vector3(0, 1, 0) },
    team: { value: new T.Color() },
    base0: { value: teamLights[0] },
    base1: { value: teamLights[1] },
    weather: { value: weather },
    panels: { value: panels() },
    branding: { value: branding },
    head: { value: new T.Vector3() },
    forward: { value: new T.Vector3() },
    lamp: { value: 0 },
    headAngle: { value: 0 },
    braking: { value: 0 },
  }
  const arena = new T.Mesh(
    g,
    new T.ShaderMaterial({
      uniforms,
      vertexShader: vert,
      fragmentShader: frag,
      side: T.DoubleSide,
    }),
  )
  scene.add(arena)
  paint(current)
  return {
    ...uniforms,
    arch,
    setMap(id: MapId) {
      if (id === current) return
      current = id
      sign(branding.image.getContext('2d')!, id)
      branding.needsUpdate = true
      uniforms.stacks.value = arenaFor(id).posts.length > 0
      if (uniforms.stacks.value) {
        stampPosts(footprints.image.getContext('2d')!, id)
        footprints.needsUpdate = true
      }
      paint(id)
    },
    lite: props.lite,
    setDeck(sumo: boolean) {
      arena.geometry = sumo ? flat : g
    },
  }
}
