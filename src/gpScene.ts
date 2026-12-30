import * as T from 'three'
import type { Bike, Game } from './sim.ts'
import { gpTrack, gpTracks, HALF, WALL, type GpId, type Track } from './gp.ts'
import { at, clearance, corners, grade, lettering, ROWS, structures, type V3 } from './gpProps.ts'

// Scenery for Tron:GP. Six draws: sky with its distant land, road, barriers,
// terrain, structures and one instanced kind of flora or towers. No lights.
type Theme = {
  a: V3
  b: V3
  // Top and horizon of the sky at dusk, then at midnight.
  sky: [V3, V3, V3, V3]
  soil: V3
  rock: V3
  // Terrain: rise in metres away from the road, and where it starts and ends.
  rise: number
  reach: number
}
const themes: Record<GpId, Theme> = {
  redline: {
    a: [1, 0.2, 0.14],
    b: [1, 0.58, 0.12],
    sky: [
      [0.1, 0.07, 0.22],
      [0.82, 0.36, 0.3],
      [0.018, 0.012, 0.05],
      [0.2, 0.065, 0.11],
    ],
    soil: [0.14, 0.08, 0.11],
    rock: [0.3, 0.14, 0.15],
    rise: 46,
    reach: 110,
  },
  seabreak: {
    a: [0.12, 0.9, 1],
    b: [1, 0.28, 0.66],
    sky: [
      [0.1, 0.13, 0.38],
      [0.82, 0.47, 0.66],
      [0.006, 0.02, 0.07],
      [0.08, 0.14, 0.29],
    ],
    soil: [0.08, 0.12, 0.19],
    rock: [0.21, 0.17, 0.3],
    rise: 14,
    reach: 70,
  },
  northlight: {
    a: [0.25, 1, 0.6],
    b: [0.66, 0.4, 1],
    sky: [
      [0.035, 0.08, 0.2],
      [0.29, 0.38, 0.58],
      [0.004, 0.012, 0.04],
      [0.035, 0.09, 0.15],
    ],
    soil: [0.13, 0.19, 0.29],
    rock: [0.23, 0.3, 0.43],
    rise: 9,
    reach: 130,
  },
  sunhill: {
    a: [1, 0.76, 0.2],
    b: [1, 0.22, 0.74],
    sky: [
      [0.2, 0.1, 0.32],
      [0.94, 0.55, 0.38],
      [0.025, 0.012, 0.065],
      [0.19, 0.09, 0.2],
    ],
    soil: [0.11, 0.07, 0.14],
    rock: [0.22, 0.12, 0.2],
    rise: 42,
    reach: 75,
  },
  starfall: {
    a: [0.3, 0.66, 1],
    b: [0.86, 0.95, 1],
    sky: [
      [0.055, 0.12, 0.34],
      [0.42, 0.6, 0.86],
      [0.004, 0.009, 0.04],
      [0.055, 0.12, 0.27],
    ],
    soil: [0.06, 0.08, 0.15],
    rock: [0.1, 0.13, 0.22],
    rise: 0,
    reach: 100,
  },
  plunge: {
    a: [0.66, 0.36, 1],
    b: [1, 0.17, 0.28],
    sky: [
      [0.12, 0.05, 0.25],
      [0.72, 0.29, 0.45],
      [0.016, 0.006, 0.05],
      [0.15, 0.04, 0.14],
    ],
    soil: [0.14, 0.06, 0.16],
    rock: [0.34, 0.11, 0.2],
    rise: 36,
    reach: 62,
  },
}
// The coast sits this far down.
const SEA = -9

const common = `
uniform float night, clock, theme;
uniform vec3 a, b, soil, rock, top0, low0, top1, low1;
float sat(float x){return clamp(x,0.,1.);}
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f*=f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
// Soft stripe around zero, antialiased, fading once thinner than a pixel.
float stripe(float x,float w){
  float aa=max(.0005,fwidth(x)*.7);
  return sat((w-abs(x))/aa+.5)*min(1.,2.*w/aa);
}
vec3 horizon(vec3 ray){
  float glow=pow(max(0.,dot(normalize(ray.xz+1e-5),vec2(.96,-.28))),6.);
  return mix(low0,low1,night)+mix(vec3(.18,.1,.02),vec3(.02,.04,.07),night)*glow;
}
vec3 haze(vec3 col,vec3 p){
  vec3 ray=p-cameraPosition;
  float far=length(ray);
  return mix(col,horizon(ray/far),smoothstep(60.,820.,far)*.93);
}
`

const skyShader =
  common +
  `
varying vec3 look;
// Height of a distant range in radians, seamless around the compass.
float ridge(float turn,float freq,float seed){
  vec2 c=vec2(cos(turn),sin(turn))*freq+seed;
  return noise(c)*.62+noise(c*2.7)*.27+noise(c*7.)*.11;
}
void main(){
  vec3 d=normalize(look);
  float turn=atan(d.z,d.x),up=max(0.,d.y);
  vec3 low=horizon(d),top=mix(top0,top1,night);
  vec3 col=mix(low,top,smoothstep(0.,.45,up));
  vec2 cell=vec2(turn,d.y)*150.;
  float star=hash(floor(cell));
  col+=step(.983,star)*(1.-smoothstep(.02,.2,length(fract(cell)-.5)))*(.25+.75*night)*smoothstep(.1,.4,up);
  vec3 sun=normalize(vec3(.96,.17,-.28));
  float r=length(d-sun);
  vec3 disc=mix(mix(vec3(1.,.62,.3),a,.25),vec3(.82,.9,1.),night);
  float slats=max(step(.3,fract(d.y*75.)),step(.19,d.y));
  col=mix(col,disc,(1.-smoothstep(.075,.078,r))*mix(slats,1.,night));
  col+=disc*(.22*exp(-r*7.)+.2*exp(-abs(r-.095)*90.));
  if(theme==2.){
    // Aurora curtains over the plain.
    for(float i=0.;i<3.;i++){
      float wave=noise(vec2(cos(turn),sin(turn))*(2.+i)+clock*.035+i*7.);
      float base=.09+.1*i+.16*wave;
      float h=d.y-base;
      float ray=.55+.45*noise(vec2(turn*38.+wave*9.,clock*.18+i));
      float curtain=smoothstep(-.012,.008,h)*exp(-max(0.,h)*11.)*ray*smoothstep(.2,.6,wave);
      col+=mix(a,b,sat(h*8.))*curtain*(.45+.5*night);
    }
  }
  if(theme==1.||theme==4.){
    // A moon, or the ringed world over the port.
    vec3 m=d-normalize(vec3(-.5,.42,.76));
    float q=length(m);
    float face=1.-smoothstep(.06,.062,q);
    col=mix(col,mix(b,vec3(.95),.55)*(.55+.45*noise(m.xy*60.)),face*.85);
    if(theme==4.){
      float ring=length(vec2(m.x*.94-m.y*.34,(m.x*.34+m.y*.94)*4.));
      col+=a*stripe(ring-.11,.008)*.7*(1.-face*step(m.y,0.));
    }
    col+=b*.18*exp(-q*14.);
  }
  // Two layers of land on the skyline.
  for(float i=0.;i<2.;i++){
    float h,rim=0.;
    vec3 land=mix(mix(rock,low,.62-.3*i),mix(soil,low,.5-.34*i),night);
    if(theme==4.){
      float n=turn*(38.+i*24.)+i*3.;
      float id=floor(n);
      h=.015+.13*pow(hash(vec2(id,i)),3.)*(1.2-.5*i);
      h*=step(.08,fract(n))*step(fract(n),.9);
      vec2 w=vec2(n*5.,d.y*260.);
      float lit=step(.72,hash(floor(w)+i))*step(.25,fract(w.x))*step(.3,fract(w.y));
      land+=mix(a,b,hash(vec2(id,4.)))*lit*(.3+.5*night)*(.5+.5*i);
    }else if(theme==1.){
      // Headlands on one side, open water on the other.
      float mask=smoothstep(.1,.7,sin(turn+2.2+i));
      h=(.008+.055*ridge(turn,4.+i*3.,i*9.)-.012*i)*mask-.004;
    }else if(theme==5.){
      float n=ridge(turn,5.+i*4.,i*9.+3.);
      h=.03+(.13-.05*i)*smoothstep(.42,.52,n)+.02*n;
    }else{
      float tall=theme==0.?.21:theme==2.?.075:.06;
      float n=ridge(turn,(theme==3.?2.:4.5)+i*3.,i*9.+theme);
      h=.008+tall*(1.-.45*i)*(theme==3.?n:pow(n,1.5)*1.35);
    }
    float above=h-d.y;
    float aa=fwidth(d.y)+1e-5;
    if(theme==0.||theme==2.) land=mix(land,mix(vec3(.82,.74,.86),vec3(.24,.3,.46),night),smoothstep(.038,.016,above)*smoothstep(.06,.11,h)*.8);
    rim=stripe(above-aa*1.5,aa*1.2);
    land+=mix(a,b,i)*rim*(.3+.3*night)*step(.004,h);
    land=mix(land,low,smoothstep(.04,-.01,d.y)*(.8-.4*i));
    col=mix(col,land,sat(above/aa));
  }
  if(d.y<0.){
    float far=(cameraPosition.y-(${SEA}.))/-d.y;
    vec3 floorCol=mix(soil,low,.25);
    if(theme==1.){
      vec2 p=cameraPosition.xz+d.xz*far;
      float t=clock*.6;
      float swell=noise(p*.035+vec2(t*.5,t*.2))+.5*noise(p*.11-vec2(t*.3,t*.8));
      float calm=smoothstep(900.,60.,far);
      vec3 water=mix(vec3(.04,.09,.24),vec3(.008,.025,.075),night)*(.7+.6*swell*calm+.3*(1.-calm));
      water+=low*pow(1.-sat(-d.y),9.)*.5;
      float glint=pow(max(0.,dot(normalize(d.xz),normalize(sun.xz))),60.);
      water+=disc*glint*smoothstep(.75,1.15,swell+.2*(1.-calm))*.7;
      water+=a*stripe(swell-.95,.012)*calm*.35+b*stripe(swell-.55,.008)*calm*.18;
      floorCol=water;
    }
    col=mix(low,floorCol,smoothstep(.002,theme==1.?.05:.4,-d.y));
  }
  gl_FragColor=vec4(col,1.);
}`

const roadShader =
  common +
  `
uniform float length_;
varying vec3 world;
varying vec2 lane;
varying vec4 mark;
const float H=${HALF}.,W=${WALL}.;
void main(){
  float off=lane.x,s=lane.y,x=abs(off);
  float grit=noise(world.xz*7.),patch_=noise(world.xz*.21);
  float near=smoothstep(70.,10.,length(world-cameraPosition));
  vec3 col=mix(vec3(.115,.12,.165),vec3(.055,.062,.11),night);
  col*=.9+.22*patch_+(grit-.5)*.34*near;
  float away=off-mark.x;
  // Rubber laid down on the racing line, redder where the brakes go on.
  float rubber=exp(-away*away*.3);
  col*=1.-.42*rubber;
  float brake=mark.y*(.35+.65*rubber)*smoothstep(H,H-1.,x);
  float skid=.6+.4*noise(vec2(off*5.,s*.12));
  col=mix(col,vec3(.55,.035,.07)*skid,brake*.55);
  col+=vec3(1.,.1,.12)*mark.y*stripe(mod(s,9.)-4.5,.3)*stripe(away,3.2)*.5;
  col+=(a*.05+.01)*exp(-away*away*2.)*night;
  // Centre dashes.
  col+=vec3(.5,.56,.72)*stripe(off,.07)*step(fract(s/8.),.45)*.6;
  // Grid slots and the chequered line.
  float back=length_-s;
  if(back<60.){
    for(float i=0.;i<8.;i++){
      vec2 q=vec2(off-(mod(i,2.)>.5?3.6:-3.6),back-(7.+5.5*i));
      float cap=stripe(q.y+1.5,.14)*step(abs(q.x),1.4);
      float sides=stripe(abs(q.x)-1.4,.09)*step(abs(q.y+.8),.8);
      col=mix(col,vec3(.9,.95,1.),max(cap,sides));
    }
  }
  float line=min(s,back);
  if(line<1.6&&x<H){
    float check=mod(floor(off/.8)+floor((s>length_*.5?-back:s)/.8),2.);
    col=mix(col,mix(vec3(.02),vec3(.95),check),sat((1.6-line)/max(.001,fwidth(line))));
  }
  // Run-off: a hex field, clearly not for riding on.
  if(x>H-1.){
    vec2 p=vec2(s,off)/1.3;
    vec2 k=vec2(1.,1.732);
    vec2 u=mod(p,k)-k*.5,v=mod(p-k*.5,k)-k*.5;
    vec2 h=dot(u,u)<dot(v,v)?u:v;
    float edge=.5-max(abs(h.x),dot(abs(h),vec2(.5,.866)));
    vec3 field=mix(soil*1.25+.025,soil*.8+.012,night)*(.85+.3*hash(floor((p-h)*3.)));
    field+=mix(a,b,.5)*stripe(edge,.035)*(.3+.1*night)*smoothstep(160.,20.,length(world-cameraPosition));
    field+=a*stripe(x-W+1.6,.12)*.5;
    col=mix(col,field,sat((x-H)/max(.001,fwidth(x))+.5));
  }
  // Curbs on the inside and out of the exit.
  float curb=off<0.?mark.z:mark.w;
  float band=sat((x-H+.15)/max(.001,fwidth(x)))*sat((H+1.5-x)/max(.001,fwidth(x)));
  if(curb>.01){
    float t=abs(fract(s/4.)-.5)*4.;
    float tooth=sat((t-1.)/max(.001,fwidth(s))+.5);
    vec3 paint=mix(vec3(.92,.94,1.),mix(a,vec3(.95,.06,.12),.45),tooth);
    col=mix(col,paint*(.85-.2*night),band*step(.5,curb));
  }
  // Neon edges with their spill on the tarmac.
  float e=x-H;
  vec3 neon=off<0.?a:b;
  col+=neon*(.3*exp(-abs(e)*1.6))*(.65+.35*night);
  col=mix(col,neon+.25,stripe(e+.12,.12));
  col+=neon*stripe(e+.75,.04)*.55;
  gl_FragColor=vec4(haze(col,world),1.);
}`

const wallShader =
  common +
  `
uniform sampler2D words;
varying vec3 world;
varying vec2 lane;
varying vec4 mark;
void main(){
  // lane: metres along, metres up. mark: chevron grade, side, turn.
  float s=lane.x,h=lane.y,side=mark.y;
  vec3 neon=side<0.?a:b;
  vec3 col=mix(vec3(.1,.095,.17),vec3(.04,.042,.092),night);
  col*=.85+.3*step(.5,fract(s/8.));
  col=mix(col,vec3(.008,.01,.03),stripe(mod(s,4.)-2.,.04));
  float top=mark.x>.5?3.8:2.3;
  if(mark.x>.5&&h>.3&&h<top){
    // Chevrons march the way the road turns.
    float mid=(h-2.)/1.5;
    float q=(s+abs(mid)*1.5)/4.5-clock*1.6;
    float f=fract(q);
    float aa=fwidth(s/4.5)+.001;
    float shape=sat((f-.1)/aa)*sat((.55-f)/aa)*sat((1.-abs(mid))*12.);
    vec3 tint=mark.x>2.5?vec3(1.,.13,.2):mark.x>1.5?vec3(1.,.66,.1):vec3(.25,1.,.68);
    float wave=.75+.25*sin(clock*9.-s*.35);
    col=vec3(.012,.012,.035)+tint*(shape*wave*1.15+.07);
    col=mix(col,tint,stripe(h-top+.12,.1));
  }else if(mark.x<.5&&mark.z<.5){
    // Sponsor boards on every other bay.
    float bay=floor(s/16.);
    float u=fract(s/16.)*16.-2.;
    float v=(h-.55)/1.25;
    if(mod(bay,2.)<1.&&u>0.&&u<12.&&v>0.&&v<1.&&gl_FrontFacing==(side<0.)){
      float word=1.+floor(hash(vec2(bay,side))*5.);
      vec2 dir=vec2(side<0.?1.:-1.,1.);
      vec2 uv=vec2(side<0.?u/12.:1.-u/12.,(word+1.-v)/${ROWS}.);
      float ink=textureGrad(words,uv,dFdx(vec2(s/12.,0.))*dir,vec2(0.,fwidth(h)/(1.25*${ROWS}.))).r;
      vec3 tint=mod(bay,4.)<1.?a:b;
      col=mix(tint*(.2+.05*night),vec3(.95,.98,1.),ink);
    }
    col=mix(col,neon,stripe(h-2.12,.09));
    col+=neon*exp(-abs(h-2.12)*3.5)*.25;
    float run=smoothstep(.6,1.,fract(s/48.-clock*.8*step(0.,h)));
    col+=neon*stripe(h-.24,.06)*(.55+run);
  }
  if(mark.z>.5) col=mix(col,neon,stripe(h-.6,.09));
  if(h<0.) col=mix(soil*.8,rock*.7,.5)*(.55+.45*sat(1.+h/14.))+neon*stripe(h+1.2,.06)*.6+neon*stripe(mod(h,6.)-3.,.03)*.2;
  gl_FragColor=vec4(haze(col,world),1.);
}`

const landShader =
  common +
  `
varying vec3 world;
varying vec2 lane;
void main(){
  // The ocean lives in the sky shader. Let it through where the land has sunk.
  if(theme==1.&&world.y<${SEA}.)discard;
  vec3 n=normalize(cross(dFdx(world),dFdy(world)));
  if(n.y<0.)n=-n;
  float steep=1.-n.y;
  float face=.6+.55*max(0.,dot(n,normalize(vec3(.8,.45,-.4))));
  vec2 p=world.xz;
  float far=length(world-cameraPosition);
  float detail=smoothstep(420.,60.,far);
  vec3 col=mix(soil,rock,sat(steep*2.6+noise(p*.03)*.45-.15));
  col*=face*(.85+.3*noise(p*.19))*mix(1.25,.72,night);
  float road=lane.x;
  if(theme==0.){
    // Molten channels on the valley floor, snow on the heights.
    float river=abs(noise(p*.014)+.35*noise(p*.047)-.68);
    float open_=smoothstep(28.,44.,road)*smoothstep(.2,.04,steep);
    col+=mix(vec3(1.,.2,.02),b,.4)*(stripe(river,.012)+.22*exp(-river*30.))*open_;
    col+=a*stripe(mod(world.y,9.)-4.5,.09)*.3*detail*smoothstep(.04,.2,steep);
    col=mix(col,mix(vec3(.66,.56,.72),vec3(.2,.24,.4),night),smoothstep(44.,62.,world.y+noise(p*.08)*9.)*.7);
  }else if(theme==1.){
    float foam=world.y-(${SEA}.)-1.2-sin(clock*1.3+noise(p*.08)*6.)*.6;
    col+=a*stripe(mod(world.y,7.)-3.5,.08)*.4*detail*smoothstep(.1,.3,steep);
    col=mix(col,vec3(.6,.82,1.)*(1.-.4*night),smoothstep(1.3,0.,foam));
  }else if(theme==2.){
    col+=a*stripe(mod(p.x+noise(p*.02)*30.,34.)-17.,.12)*.22*detail;
    col=mix(col,col*1.5+.04,smoothstep(.55,.8,noise(p*.045)));
  }else if(theme==3.){
    // Vineyard rows of light that follow the lie of each field.
    vec2 field=floor(p/70.+noise(p*.02));
    float turn=hash(field)*3.14;
    float row=dot(p,vec2(cos(turn),sin(turn)));
    float beads=.55+.45*step(.4,fract(dot(p,vec2(-sin(turn),cos(turn)))/2.4));
    col+=mix(a,b,step(.62,hash(field+7.)))*stripe(mod(row,6.)-3.,.18)*beads*.55*smoothstep(22.,34.,road)*smoothstep(520.,90.,far);
  }else if(theme==4.){
    vec2 g=abs(mod(p,42.)-21.);
    float street=max(stripe(g.x-19.,.16),stripe(g.y-19.,.16));
    col+=a*street*.55*detail;
    vec2 lot=floor(p/6.);
    col+=b*step(.93,hash(lot))*(1.-smoothstep(.1,.24,length(fract(p/6.)-.5)))*.8*detail;
    col+=vec3(1.,.66,.3)*stripe(mod(p.x-clock*18.,21.)-10.5,.7)*stripe(g.y-20.,.4)*.8*detail;
  }else{
    // Banded canyon rock with lit seams.
    float y=world.y+noise(p*.05)*2.;
    float layer=floor(y/4.5);
    col*=.7+.65*hash(vec2(layer,3.));
    col+=mix(a,b,step(.5,hash(vec2(layer,9.))))*stripe(mod(y,9.)-4.5,.07)*smoothstep(.06,.25,steep)*.75*(.4+.6*detail);
  }
  gl_FragColor=vec4(haze(col,world),1.);
}`

const propShader =
  common +
  `
uniform sampler2D words;
uniform float lamps, go;
varying vec3 world, tint, norm;
varying vec2 coord;
varying float type;
void main(){
  vec3 col=tint;
  if(type<.5){
    vec3 n=normalize(norm);
    col*=(.75+.4*abs(dot(n,normalize(vec3(.8,.4,-.45)))))*mix(1.3,.85,night);
    // Lit windows on anything tall, placed in metres.
    vec2 w=coord/vec2(2.4,3.2);
    vec2 f=abs(fract(w)-.5);
    float lit=step(.72,hash(floor(w)+floor(world.xz*.05)))*step(f.x,.3)*step(f.y,.2);
    col+=mix(a,b,hash(floor(w.yy)))*lit*.55*step(3.5,coord.y)*smoothstep(500.,60.,length(world-cameraPosition));
  }else if(type<1.5){
    col*=1.15;
  }else if(type<2.5){
    col=mix(vec3(.015,.018,.05),tint,texture2D(words,coord).r);
  }else if(type<3.5){
    // A crowd: one head per seat, some holding up lights.
    vec2 seat=coord/vec2(.75,1.15);
    vec2 id=floor(seat);
    float r=hash(id);
    float head=1.-smoothstep(.2,.42,length((fract(seat)-.5)*vec2(1.,1.4)));
    vec3 shirt=r<.33?a:r<.66?b:vec3(.6,.66,.8);
    float wink=pow(max(0.,sin(clock*(1.5+3.*hash(id+5.))+r*40.)),24.)*step(.86,hash(id+9.));
    float far=sat(fwidth(seat.x)-.4);
    col=vec3(.05,.045,.09)+mix(shirt*head*(.32+.2*r),shirt*.14,far)+wink*head*(1.-far)*.9;
    col+=a*stripe(mod(coord.y,4.6)-.2,.08)*.5;
  }else{
    float on=step(tint.r+.5,lamps);
    col=mix(vec3(.09,.02,.03),vec3(1.,.08,.1)*1.3,on);
    col=mix(col,vec3(.2,1.,.45)*1.2,go);
  }
  gl_FragColor=vec4(haze(col,world),1.);
}`

const floraShader =
  common +
  `
varying vec3 world, norm, local;
varying vec2 size;
varying float key;
void main(){
  vec3 n=normalize(norm);
  float face=.65+.55*max(0.,dot(n,normalize(vec3(.8,.4,-.45))));
  vec3 glow=mix(a,b,step(.5,key));
  vec3 col=rock*face*(.55+.5*key);
  float h=local.y+.5;
  if(theme==4.){
    vec2 w=vec2((abs(n.x)>.5?local.z:local.x)*size.x,h*size.y)/vec2(2.2,3.4);
    vec2 f=abs(fract(w)-.5);
    float lit=step(.6,hash(floor(w)+key*91.))*step(f.x,.32)*step(f.y,.22);
    float calm=smoothstep(520.,120.,length(world-cameraPosition));
    col=vec3(.045,.06,.13)*face*(1.+.5*(1.-night))+glow*mix(.12,lit*.75,calm);
    col+=glow*stripe((1.-h)*size.y-.8,.3)+glow*.5*stripe((abs(n.x)>.5?abs(local.z):abs(local.x))-.46,.02);
  }else if(theme==5.){
    col*=.8+.5*hash(vec2(floor(world.y/4.5),2.));
    col+=glow*stripe(mod(world.y,9.)-4.5,.08)*.7;
  }else if(theme==3.){
    col=mix(vec3(.08,.04,.09),glow*.7,h*h)*face;
    vec3 c=local*17.;
    float bead=step(.78,hash(floor(c.xy)+floor(c.z)*7.+key*50.))*(1.-smoothstep(.25,.6,length(fract(c)-.5)));
    float calm=smoothstep(300.,60.,length(world-cameraPosition));
    col+=glow*mix(.12,bead*1.3,calm)*(.7+.3*sin(clock*2.+key*30.));
  }else{
    // Pines with a lit tip on each tier.
    col=mix(soil,glow*.34,h)*face;
    col+=glow*stripe(fract(h*3.)-.06,.04)*.5*smoothstep(260.,40.,length(world-cameraPosition));
    col+=glow*smoothstep(.82,1.,h)*.7;
  }
  gl_FragColor=vec4(haze(col,world),1.);
}`

const floraVertex = `
varying vec3 world, norm, local;
varying vec2 size;
varying float key;
void main(){
  vec4 p=instanceMatrix*vec4(position,1.);
  world=p.xyz;
  local=position;
  norm=normalize(mat3(instanceMatrix)*normal);
  size=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
  key=fract(sin(float(gl_InstanceID)*12.9898)*43758.5453);
  gl_Position=projectionMatrix*viewMatrix*p;
}`

function mulberry(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let v = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296
  }
}

// Whether a point lies within the loop of the circuit.
function inside(t: Track, x: number, z: number) {
  let odd = false
  for (let i = 0, j = t.n - 1; i < t.n; j = i++)
    if (t.z[i] > z !== t.z[j] > z && x < ((t.x[j] - t.x[i]) * (z - t.z[i])) / (t.z[j] - t.z[i]) + t.x[i])
      odd = !odd
  return odd
}

// Road ribbon and both barriers, built along the samples.
// The coast's rail is low on the sea side, so the water shows over it.
function circuit(t: Track, coast: boolean) {
  const list = corners(t),
    n = t.n,
    gap = t.length / n
  const wrap = (i: number) => ((i % n) + n) % n
  // Per sample: racing line, braking paint, left and right curbs, chevrons.
  const line = new Float64Array(n),
    brake = new Float64Array(n),
    curb = [new Float64Array(n), new Float64Array(n)],
    chevron = [new Float64Array(n), new Float64Array(n)]
  for (let i = 0; i < n; i++) {
    let bend = 0
    for (let j = -7; j <= 7; j++) bend += t.k[wrap(i + j)] / 15
    line[i] = Math.max(-6, Math.min(6, bend * 200))
  }
  for (const c of list) {
    const size = c.to - c.from,
      level = grade(c.r)
    if (level > 1) {
      const run = Math.round((level === 3 ? 100 : 70) / gap)
      for (let j = 0; j < run; j++) {
        const i = wrap(c.from - j)
        brake[i] = Math.max(brake[i], (level === 3 ? 1 : 0.65) * Math.min(1, (1 - j / run) * 2.5))
      }
    }
    if (c.r > 75) continue
    const inside = c.side > 0 ? 1 : 0
    for (let i = c.from; i <= c.to; i++) curb[inside][wrap(i)] = 1
    for (let i = c.from + (size >> 1); i <= c.to + 6; i++) curb[1 - inside][wrap(i)] = 1
    if (c.r <= 60) for (let i = c.from - 4; i <= c.to + 1; i++) chevron[1 - inside][wrap(i)] = level
  }

  const road = { pos: [] as number[], lane: [] as number[], mark: [] as number[] }
  const wall = { pos: [] as number[], lane: [] as number[], mark: [] as number[] }
  // Where a corner is tighter than the run-off, the inside closes on its centre.
  const reach = (i: number, off: number) => {
    const k = t.k[i]
    return k * off > 0 ? Math.sign(off) * Math.min(Math.abs(off), 1 / Math.abs(k)) : off
  }
  const cross = [-WALL, -HALF, 0, HALF, WALL]
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    for (let c = 1; c < cross.length; c++) {
      const corners_: [number, number][] = [
        [i, cross[c - 1]],
        [i, cross[c]],
        [j, cross[c - 1]],
        [j, cross[c]],
      ]
      for (const q of [0, 1, 2, 2, 1, 3]) {
        const [s, off] = corners_[q]
        const o = reach(s, off)
        road.pos.push(...at(t, s, o))
        road.lane.push(o, s === 0 && i === n - 1 ? t.length : s * gap)
        road.mark.push(line[s], brake[s], curb[0][s], curb[1][s])
      }
    }
    for (const [index, side] of [-1, 1].entries()) {
      // No barrier where it would cross another part of the road.
      const p = at(t, i, side * WALL),
        r = at(t, j, side * WALL)
      if (clearance(t, (p[0] + r[0]) / 2, (p[2] + r[2]) / 2) < WALL - 1.2) continue
      const level = chevron[index][i]
      const low = coast && !level && !inside(t, (p[0] * 3 - t.x[i] * 1) / 2, (p[2] * 3 - t.z[i] * 1) / 2)
      const top = level ? 3.8 : low ? 0.7 : 2.3
      // The skirt below doubles as a retaining wall on the hills.
      const drop = Math.max(5, t.y[i] + 6)
      const s0 = i * gap,
        s1 = (i + 1) * gap
      const quad = [
        [p[0], p[1] - drop, p[2], s0, -drop],
        [r[0], r[1] - drop, r[2], s1, -drop],
        [p[0], p[1] + top, p[2], s0, top],
        [r[0], r[1] + top, r[2], s1, top],
      ]
      for (const q of [0, 1, 2, 2, 1, 3]) {
        const v = quad[q]
        wall.pos.push(v[0], v[1], v[2])
        wall.lane.push(v[3], v[4])
        wall.mark.push(level, side, low ? 1 : 0, 0)
      }
    }
  }
  return [road, wall].map((data) => {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(data.pos, 3))
    g.setAttribute('lane_', new T.Float32BufferAttribute(data.lane, 2))
    g.setAttribute('mark_', new T.Float32BufferAttribute(data.mark, 4))
    return g
  })
}

const ribbonVertex = `
attribute vec2 lane_;
attribute vec4 mark_;
varying vec3 world;
varying vec2 lane;
varying vec4 mark;
void main(){
  world=position;lane=lane_;mark=mark_;
  gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}`

// Ground that follows the nearby road heights and always stays under the road.
function terrain(t: Track, id: GpId, look: Theme) {
  const CELL = 8,
    EDGE = 320
  const x0 = Math.min(...t.x) - EDGE,
    z0 = Math.min(...t.z) - EDGE
  const nx = Math.ceil((Math.max(...t.x) + EDGE - x0) / CELL),
    nz = Math.ceil((Math.max(...t.z) + EDGE - z0) / CELL)
  const coast = id === 'seabreak'
  const bump = (x: number, z: number) => {
    const wave = (u: number, v: number) =>
      Math.sin(u + 1.7 * Math.sin(v * 0.73)) * Math.sin(v + Math.sin(u * 0.61))
    return 0.5 + 0.34 * wave(x * 0.021, z * 0.024) + 0.16 * wave(x * 0.067, z * 0.059)
  }
  const height = new Float32Array((nx + 1) * (nz + 1)),
    road = new Float32Array(height.length),
    pos = new Float32Array(height.length * 3)
  const NEAR = (WALL + 1.5 * CELL) ** 2
  for (let j = 0, v = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++, v++) {
      const x = x0 + i * CELL,
        z = z0 + j * CELL
      let best = Infinity,
        sum = 0,
        weight = 0,
        under = Infinity
      for (let s = 0; s < t.n; s++) {
        const d = (t.x[s] - x) ** 2 + (t.z[s] - z) ** 2
        if (d < best) best = d
        if (d < NEAR && t.y[s] < under) under = t.y[s]
        const w = 1 / (d + 400) ** 2
        sum += w * t.y[s]
        weight += w
      }
      const far = Math.sqrt(best),
        u = Math.max(0, Math.min(1, (far - WALL - 12) / look.reach)),
        away = u * u * (3 - 2 * u)
      let y = sum / weight - 0.8
      if (id === 'plunge') y += away * look.rise * (0.45 + 0.9 * Math.round(bump(x, z) * 4) * 0.25)
      else if (id === 'redline') y += away * look.rise * bump(x, z) ** 1.6 * 1.5
      else y += away * look.rise * (bump(x, z) - 0.25)
      if (coast && far > WALL + 14 && !inside(t, x, z)) y += (SEA - 8 - y) * Math.min(1, (far - WALL - 14) / 16)
      if (under < Infinity) y = Math.min(y, under - 0.8)
      height[v] = y
      road[v] = far
      pos.set([x, y, z], v * 3)
    }
  const index: number[] = []
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const p = j * (nx + 1) + i
      index.push(p, p + nx + 1, p + 1, p + 1, p + nx + 1, p + nx + 2)
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(pos, 3))
  g.setAttribute(
    'lane_',
    new T.BufferAttribute(
      Float32Array.from({ length: height.length * 2 }, (_, i) => (i % 2 ? 0 : road[i >> 1])),
      2,
    ),
  )
  g.setIndex(index)
  const ground = (x: number, z: number) => {
    const i = Math.round((x - x0) / CELL),
      j = Math.round((z - z0) / CELL)
    return height[j * (nx + 1) + i] ?? 0
  }
  return { geometry: g, ground, box: [x0, z0, nx * CELL, nz * CELL] }
}

// Trees, spires or towers, scattered clear of every part of the road.
function flora(t: Track, id: GpId, land: ReturnType<typeof terrain>, material: T.Material) {
  const shape =
    id === 'starfall'
      ? new T.BoxGeometry()
      : id === 'sunhill'
        ? new T.IcosahedronGeometry(0.5, 1)
        : id === 'plunge' || id === 'seabreak'
          ? new T.CylinderGeometry(0.22, 0.5, 1, 6)
          : new T.ConeGeometry(0.5, 1, 6)
  const want = { redline: 700, seabreak: 110, northlight: 800, sunhill: 900, starfall: 420, plunge: 190 }[id]
  const mesh = new T.InstancedMesh(shape, material, want)
  const random = mulberry(gpTracks.indexOf(id) + 11),
    m = new T.Matrix4()
  const [x0, z0, w, d] = land.box
  let count = 0
  for (let tries = 0; tries < want * 5 && count < want; tries++) {
    // Half hug the road, so there is something to rush past.
    let x = x0 + random() * w,
      z = z0 + random() * d
    if (tries % 2) {
      const i = Math.floor(random() * t.n)
      const p = at(t, i, (random() < 0.5 ? -1 : 1) * (WALL + 9 + random() * 55))
      x = p[0]
      z = p[2]
    }
    const far = clearance(t, x, z)
    let tall = 4 + random() * 7,
      wide = tall * (0.45 + random() * 0.2)
    if (id === 'starfall') {
      wide = 9 + random() * 16
      tall = 10 + random() ** 2 * Math.min(95, far * 1.1)
    } else if (id === 'sunhill') {
      tall = 6 + random() * 6
      wide = tall * 0.8
    } else if (id === 'northlight') {
      tall = 8 + random() * 12
      wide = tall * 0.45
    } else if (id === 'plunge' || id === 'seabreak') {
      tall = 9 + random() * 24
      wide = 5 + random() * 8
    }
    if (far < WALL + 4 + wide * 0.75) continue
    const y = land.ground(x, z)
    if (y < SEA + 1 && id !== 'seabreak') continue
    const foot = y < SEA + 1 ? SEA - 2 : y - 1.5
    m.makeScale(wide, tall, wide).setPosition(x, foot + tall / 2, z)
    mesh.setMatrixAt(count++, m)
  }
  mesh.count = count
  mesh.frustumCulled = false
  return mesh
}

function stage(id: GpId, night: { value: number }) {
  const t = gpTrack(id),
    look = themes[id]
  const words = lettering()
  const vec = (v: V3) => ({ value: new T.Vector3(...v) })
  const uniforms = {
    night,
    clock: { value: 0 },
    lamps: { value: 0 },
    go: { value: 0 },
    theme: { value: gpTracks.indexOf(id) },
    length_: { value: t.length },
    words: { value: words },
    a: vec(look.a),
    b: vec(look.b),
    soil: vec(look.soil),
    rock: vec(look.rock),
    top0: vec(look.sky[0]),
    low0: vec(look.sky[1]),
    top1: vec(look.sky[2]),
    low1: vec(look.sky[3]),
  }
  const shader = (vertexShader: string, fragmentShader: string, side: T.Side = T.DoubleSide) =>
    new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side })
  const group = new T.Group()
  function add(mesh: T.Mesh, order = 0) {
    mesh.renderOrder = order
    mesh.matrixAutoUpdate = false
    group.add(mesh)
  }

  const [road, wall] = circuit(t, id === 'seabreak')
  add(new T.Mesh(road, shader(ribbonVertex, roadShader)), 2)
  add(new T.Mesh(wall, shader(ribbonVertex, wallShader)), 1)
  const land = terrain(t, id, look)
  add(
    new T.Mesh(
      land.geometry,
      shader(
        `attribute vec2 lane_; varying vec3 world; varying vec2 lane;
        void main(){world=position;lane=lane_;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
        landShader,
      ),
    ),
    3,
  )
  add(
    new T.Mesh(
      structures(t, look.a, look.b, id === 'starfall'),
      shader(
        `attribute vec3 col; attribute float kind;
        varying vec3 world, tint, norm; varying vec2 coord; varying float type;
        void main(){world=position;tint=col;norm=normal;coord=uv;type=kind;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
        propShader,
      ),
    ),
  )
  add(flora(t, id, land, shader(floraVertex, floraShader, T.FrontSide)), 1)
  const backdrop = new T.Mesh(
    new T.BoxGeometry(2, 2, 2),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms,
      vertexShader: `varying vec3 look;
      void main(){look=position;gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*look,1.)).xyww;}`,
      fragmentShader: skyShader,
    }),
  )
  backdrop.frustumCulled = false
  add(backdrop, 20)

  function update(g: Game) {
    uniforms.clock.value = performance.now() / 1000
    // Five lamps come on one by one, then turn green and go dark.
    const ready = g.status === 'ready'
    uniforms.lamps.value = ready ? Math.min(5, Math.floor((150 - g.timer) / 27) + 1) : 0
    uniforms.go.value = g.status === 'race' && g.tick < 120 ? 1 : 0
  }
  function dispose() {
    group.removeFromParent()
    for (const mesh of group.children as T.Mesh[]) {
      mesh.geometry.dispose()
      ;(mesh.material as T.Material).dispose()
      if ((mesh as T.InstancedMesh).isInstancedMesh) (mesh as T.InstancedMesh).dispose()
    }
    words.dispose()
  }
  return { id, group, update, dispose }
}

export function gpScene(scene: T.Scene, night: { value: number }): (g: Game, b: Bike) => void {
  let built: ReturnType<typeof stage> | undefined
  return (g) => {
    if (g.objective?.kind !== 'gp') {
      if (built) built.group.visible = false
      return
    }
    if (built?.id !== g.mapId) {
      built?.dispose()
      built = stage(g.mapId as GpId, night)
      scene.add(built.group)
    }
    built.group.visible = true
    built.update(g)
  }
}
