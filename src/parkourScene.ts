import * as T from 'three'
import type { Game, Bike } from './sim.ts'
import {
  isParkour,
  parkourBounds,
  parkourGap,
  parkourJumps,
  parkourLevel,
  parkourObstacles,
  parkourObstacleZ,
  type ParkourId,
} from './parkour.ts'
import { architecture, centerAt, hazardShape, horizonProps, noise, SEA, traffic } from './parkourProps.ts'

// Distances are in road metres. Both environments share one haze, a flat sea
// of cloud or lava far below the decks, and a hero on the horizon.
const common = `
uniform float night, clock, lava;
uniform vec3 rider;
uniform sampler2D grain;
const vec3 planet = normalize(vec3(1.,.215,-.21));
const vec3 volcano = normalize(vec3(1.,.09,-.27));
const vec3 ice = vec3(.12,.88,1.);
const vec3 violet = vec3(.7,.45,1.);
const vec3 fire = vec3(1.,.42,.1);
const vec3 gold = vec3(1.,.76,.24);
const vec3 amber = vec3(1.,.67,.08);
const vec3 mint = vec3(.26,1.,.66);
float sat(float x){return clamp(x,0.,1.);}
vec3 accent(){return mix(ice,fire,lava);}
vec3 second(){return mix(violet,gold,lava);}
vec3 horizon(vec3 ray){
  float facing=max(0.,dot(ray,mix(planet,volcano,lava)));
  float wide=facing*facing*facing,tight=wide*wide*wide;
  vec3 cold=mix(vec3(.47,.58,.92)+vec3(.2,.1,.02)*wide+vec3(.3,.17,.03)*tight,
                vec3(.055,.095,.235)+vec3(.06,.13,.2)*wide+vec3(.05,.12,.16)*tight,night);
  vec3 hot=mix(vec3(.66,.2,.13)+vec3(.22,.14,.02)*wide+vec3(.12,.18,.08)*tight,
               vec3(.125,.03,.05)+vec3(.13,.035,.01)*wide+vec3(.24,.1,.03)*tight,night);
  return mix(cold,hot,lava);
}
vec3 fog(vec3 p,vec3 col){
  vec3 ray=p-cameraPosition;
  float far=length(ray);
  return mix(col,horizon(ray/far),smoothstep(40.,680.,far)*.94);
}
// A soft-edged stripe. AA is half a pixel in the units of X, so a shader with
// many stripes can work it out once.
float mark(float x,float w,float aa){return sat((w-abs(x))/aa*.5+.5)*min(1.,w/aa);}
float line(float x,float w){return mark(x,w,max(.0001,.65*fwidth(x)));}
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
// Clear the short space between camera and bike.
bool blocked(vec3 p){
  vec3 offset=p-cameraPosition;
  if(dot(offset,offset)>140.)return false;
  vec3 ray=rider-cameraPosition;
  float t=dot(offset,ray)/max(.01,dot(ray,ray));
  return t>0.&&t<.96&&length(offset-ray*t)<1.35+t*.5;
}
vec3 heat(float h){return vec3(1.,.25,.035)*h+vec3(.5,.56,.26)*h*h*h;}
`

// The sea needs explicit mip levels, as it is sampled inside a branch.
const sea = `
vec4 tap(vec2 uv,float px){return textureLod(grain,uv,max(0.,log2(px*256.)));}
vec3 sea(vec2 p,float px){
  if(lava<.5){
    float t=clock*.0011;
    float a=tap(p*.0017+t,px*.0017).r;
    float lit=tap((p+vec2(-26.,17.))*.0017+t,px*.0017).r;
    float b=tap(p*.0075-t*2.2,px*.0075).g;
    float h=a*.7+b*.3;
    float relief=sat(.42+(a-lit)*2.6+(b-.5)*.62);
    vec3 col=mix(mix(vec3(.2,.31,.63),vec3(.86,.89,1.),relief*smoothstep(.02,.55,h)),
                 mix(vec3(.025,.05,.15),vec3(.27,.45,.74),relief*smoothstep(.02,.55,h)),night);
    // City light leaks up where the cloud is thin.
    float thin=smoothstep(.36,.08,h);
    return col+thin*(.22+.42*night)*mix(ice,violet,smoothstep(.3,.7,lit))*(.6+.8*b);
  }
  vec2 warp=(tap(p*.004+clock*.002,px*.004).rg-.5)*.16;
  float flow=tap(p*.0013+warp*.35,px*.0013).r;
  float river=smoothstep(.15,.02,abs(flow-.52));
  float crack=tap(p*.0052+warp+vec2(clock*.0011,0.),px*.0052).b;
  float ripple=tap(p*.011-vec2(clock*.018,clock*.007),px*.011).g;
  float h=exp(-crack*8.5)*(.42+.5*flow)+river*(.55+.62*ripple);
  return mix(vec3(.105,.03,.035),vec3(.045,.012,.02),night)*(.6+.9*crack)+heat(h);
}
`

const skyShader =
  common +
  sea +
  `
varying vec3 look;
void main(){
  vec3 d=normalize(look);
  float turn=atan(d.z,d.x);
  // Hot air bends the light just above the lava.
  d.y+=lava*.0022*sin(turn*170.+clock*5.)*sin(d.y*310.-clock*7.)*exp(-abs(d.y)*13.);
  float up=max(0.,d.y);
  vec3 low=horizon(d);
  vec3 mid=mix(mix(vec3(.27,.26,.74),vec3(.03,.055,.19),night),
               mix(vec3(.4,.085,.15),vec3(.085,.018,.05),night),lava);
  vec3 zenith=mix(mix(vec3(.028,.045,.2),vec3(.006,.01,.045),night),
                  mix(vec3(.1,.03,.105),vec3(.018,.007,.024),night),lava);
  vec3 col=mix(low,mid,smoothstep(.0,.27,up));
  col=mix(col,zenith,smoothstep(.16,.58,up));
  if(d.y>-.012){
    vec2 cell=vec2(turn,d.y)*166.;
    float seed=hash(floor(cell));
    float stars=step(.982,seed)*(1.-smoothstep(.02,.2,length(fract(cell)-.5)))*(.4+.6*night);
    col+=stars*(.5+.5*fract(seed*917.))*smoothstep(.12,.42,d.y)*(1.-.6*lava);
    vec2 bank=vec2(turn*1.2732,d.y*2.1);
    if(lava<.5){
      // A faint band of stars, then the ringed planet.
      float band=dot(d,normalize(vec3(-.34,.72,.61)));
      float dust=textureLod(grain,vec2(turn*.9549,band*1.5),0.).r;
      col+=mix(vec3(.26,.4,.95),vec3(.74,.4,1.),dust)*dust*dust*exp(-band*band*30.)*(.2+.13*night)*smoothstep(.08,.4,d.y);
      vec3 a=d-planet;
      float r=length(a);
      if(r<.62){
      vec2 q=vec2(a.z,a.y);
      vec2 tilt=vec2(q.x*.957-q.y*.289,(q.x*.289+q.y*.957)*4.6);
      float orbit=length(tilt);
      float ring=smoothstep(.198,.206,orbit)*(1.-smoothstep(.306,.314,orbit));
      ring*=.24+.76*textureLod(grain,vec2(orbit*3.7,.31),1.).g;
      ring*=1.-.86*line(orbit-.262,.0042);
      col+=vec3(.27,.62,1.)*(.2*max(0.,exp(-r*5.5)-.033)+.5*exp(-max(0.,r-.142)*46.)*step(.14,r));
      if(r<.143){
        vec3 n=vec3(q/.143,sqrt(max(0.,1.-r*r/.02045)));
        float lat=n.x*.289+n.y*.957;
        float swirl=textureLod(grain,vec2(n.x*.17/(.35+n.z)+clock*.0016,lat*.62),1.).r;
        float bands=textureLod(grain,vec2(.4,lat*.72+swirl*.075),0.).g;
        float day=sat(dot(n,normalize(vec3(-.62,.5,.52)))*1.25+.13);
        vec3 gas=mix(vec3(.1,.27,.72),vec3(.66,.9,1.),bands);
        gas=mix(gas,vec3(.8,.62,1.),smoothstep(.62,.9,swirl)*.45);
        col=mix(zenith*.8+vec3(.01,.03,.08),gas*1.08,day);
        // The rings drop a narrow shadow on the cloud tops.
        col*=1.-.5*smoothstep(.09,.02,abs(lat-.2+.16*n.z))*day;
        col+=vec3(.35,.78,1.)*pow(1.-n.z,3.)*(.22+.9*day);
      }
      if(r>.143||tilt.y<0.)col=mix(col,vec3(.72,.89,1.),ring*(.72+.12*night));
      }
      // The planet sinks into the same haze that swallows the far towers.
      col=mix(col,low,smoothstep(.2,.05,d.y)*.88);
      // Cloud heads break the straight horizon.
      float puff=textureLod(grain,vec2(turn*.6366,.12),0.).r*.055+textureLod(grain,bank+vec2(clock*.0009,0.),0.).g*.045;
      float cover=smoothstep(.008,-.012,d.y-puff+.022);
      col=mix(col,mix(low,mix(vec3(.93,.92,1.),vec3(.2,.34,.58),night),.2+.5*smoothstep(.035,0.,puff-d.y-.02)),cover*.85);
    }else{
      // Smoke, then a volcano with lava streams and a lit plume.
      float smoke=textureLod(grain,bank*vec2(1.,1.7)+vec2(clock*.0022,-clock*.0012),0.).r;
      float veil=smoothstep(.36,.9,smoke)*smoothstep(.52,.05,d.y);
      col=mix(col,mix(vec3(.13,.045,.06),vec3(.035,.012,.022),night)+low*.38*smoothstep(.3,0.,d.y),veil*.7);
      float u=turn+.262;
      float wide=abs(u);
      float rough=textureLod(grain,vec2(turn*1.9099,.4),0.).g;
      float cone=.31*exp(-wide*4.1)-.055+.024*rough;
      float crest=min(cone,.205+.01*rough);
      float plume=d.y-.188;
      float spread=.034+plume*.42;
      float sway=u-plume*plume*1.3+.02*sin(plume*22.-clock*.5);
      if(plume>0.){
        float curl=textureLod(grain,vec2(sway*2.4,plume*2.1-clock*.021),0.).r;
        float body=smoothstep(spread*1.25,spread*.45,abs(sway)+curl*spread*.5)*smoothstep(.55,.2,plume);
        col=mix(col,mix(vec3(.2,.065,.065),vec3(.06,.018,.028),night)*(.5+curl)+heat(.95*exp(-plume*13.)*(.4+curl)),body*.93);
        col+=heat(1.1)*exp(-abs(u)*70.)*exp(-plume*24.);
      }
      col+=fire*.55*exp(-length(vec2(u,(d.y-.2)*1.2))*8.);
      if(d.y<crest){
        float ridge=textureLod(grain,vec2(u*3.1/(.35+wide*3.),d.y*1.3),0.).g;
        vec3 rock=mix(vec3(.125,.04,.055),vec3(.035,.012,.022),night)*(.55+ridge);
        float wander=u+(textureLod(grain,vec2(.2,d.y*1.9),0.).r-.5)*.12*smoothstep(.2,.02,d.y);
        float streams=exp(-abs(wander)*110.)+.8*exp(-abs(wander-.42*(.205-d.y))*160.)+.8*exp(-abs(wander+.6*(.205-d.y))*140.);
        streams*=.72+.28*sin(d.y*260.+clock*2.6);
        rock+=heat(sat(streams)*.95+.22*exp(-wide*18.)*ridge);
        col=mix(rock,low,smoothstep(.1,-.02,d.y)*.72);
      }
      // A dark moon, cracked by the same heat.
      vec3 a=d-normalize(vec3(1.,.31,.3));
      float r=length(a);
      col+=fire*.2*exp(-abs(r-.088)*42.);
      if(r<.088){
        vec3 n=vec3(a.zy/.088,sqrt(max(0.,1.-r*r/.00775)));
        vec2 face=n.xy*.24/(.6+n.z);
        vec4 rock=textureLod(grain,face*1.4+.3,0.);
        float crack=abs(textureLod(grain,face+(rock.gr-.5)*.09+.6,0.).r-.5)*1.7;
        float day=sat(dot(n,normalize(vec3(-.8,-.42,.12)))*1.2);
        col=mix(low*.12+vec3(.03,.012,.02),vec3(.95,.47,.27),day)*(.55+.6*rock.r)+heat(exp(-crack*30.)*.5*(1.-day))+fire*.5*pow(1.-n.z,3.);
      }
    }
  }
  if(d.y<-.004){
    float far=(cameraPosition.y+${-SEA}.)/-d.y;
    vec3 floorCol=sea(cameraPosition.xz+far*d.xz,far*.0018*sqrt(1.+far*.012));
    col=mix(floorCol,low,smoothstep(130.,1150.,far)*.93);
  }
  gl_FragColor=vec4(col,1.);
}`

const deckShader =
  common +
  `
varying vec4 m;
varying float bend;
varying vec3 world;
uniform vec3 hazards[2];
void main(){
  float x=world.x,edge=m.x,inner=m.y-edge;
  vec3 ray=world-cameraPosition;
  vec3 v=-normalize(ray);
  // Shared stripe widths across the road, along it, and for the chevrons.
  float ea=max(.0001,.65*fwidth(edge)),xa=max(.0001,.65*fwidth(x)),ca=xa+.62*ea;
  float route=step(.3,m.z)*step(0.,world.z);
  vec3 tint=mix(accent(),second(),route);
  if(m.w>900.){
    // The underside: ribs, a cable tray and the light of the sea below.
    float rib=abs(mod(x,6.)-3.);
    vec3 col=mix(vec3(.06,.085,.15),vec3(.075,.04,.05),lava)*(.7+.6*mark(rib-2.6,.3,xa));
    col+=mix(vec3(.16,.26,.42)*(1.-.75*night),fire*(.34+.12*sin(x*.13+clock)),lava)*(.55+.45*mark(rib-2.6,.3,xa));
    col+=tint*.8*mark(edge-m.y*.5,.3,ea)*step(.3,fract(x/12.));
    gl_FragColor=vec4(fog(world,col),1.);
    return;
  }
  float dist=mix(edge,min(edge,inner),smoothstep(.01,.45,m.z));
  float side=world.z<0.?-1.:1.;
  vec2 uv=vec2(x,edge*side);
  float brush=texture2D(grain,uv*vec2(.011,.09)).r;
  float fleck=texture2D(grain,uv*vec2(.31,.83)).a;
  float rough=.62+.5*brush+.22*(fleck-.5);
  bool ramp=m.w>.5&&m.w<37.;

  // Staggered plates with a dark joint and one lit bevel.
  vec2 plate=vec2(8.,4.);
  float row=floor(edge/plate.y);
  vec2 cell=vec2(x+4.*mod(row,2.),edge);
  float shade=hash(floor(cell/plate)+side);
  vec2 joint=abs(mod(cell+plate*.5,plate)-plate*.5);
  float cut=max(mark(joint.x,.05,xa),mark(joint.y,.04,ea));
  float bevel=max(mark(joint.x-.11,.03,xa),mark(joint.y-.09,.025,ea));
  vec3 base=mix(mix(vec3(.095,.135,.225),vec3(.115,.082,.1),lava),
                mix(vec3(.036,.055,.112),vec3(.052,.034,.047),lava),night);
  vec3 col=base*(.62+.5*rough+.26*(shade-.5)-.6*cut+.55*bevel);

  // Heat shows through the joints on Magma Run. Skyrail keeps a faint charge.
  col+=tint*cut*mix(.07,.36*smoothstep(.45,.9,brush),lava);

  // Polished deck: a sheen at low angles and a streak under the hero light.
  float fresnel=1.-sat(v.y);
  fresnel*=fresnel*fresnel;
  vec3 mirror=reflect(-v,normalize(vec3((brush-.5)*.07,1.,(fleck-.5)*.05)));
  float glint=max(0.,dot(mirror,mix(planet,volcano,lava)));
  col+=horizon(mirror)*fresnel*rough*(.13+.1*shade);
  glint=pow(glint,44.);
  col+=mix(vec3(.45,.8,1.),vec3(1.,.42,.13),lava)*rough*glint*(.34+.5*glint);

  // A sunken channel on each shoulder: energy on Skyrail, lava on Magma Run.
  float gut=mark(dist-2.75,.62,ea);
  if(gut>0.){
    vec2 below=vec2(x,edge*side)+ray.xz/max(1.5,-ray.y)*vec2(1.,side)*.8;
    vec4 stream=textureLod(grain,below*vec2(.021,.12)-vec2(clock*.13,0.),max(0.,log2(ea*40.)));
    vec3 fluid=lava>.5?heat(.22+.75*smoothstep(.25,.85,stream.r)+.3*exp(-stream.b*8.)):
      tint*(.1+.85*stream.r*stream.r*stream.r)+vec3(.5,.7,.8)*smoothstep(.8,1.,stream.g);
    float grate=1.-.68*mark(mod(x,2.)-1.,.16,xa);
    col=mix(col,fluid*grate,gut*.88);
  }
  col=mix(col,base*2.3,.8*mark(abs(dist-2.75)-.72,.07,ea));

  // Lanes: white dashes, with a pulse of light that runs ahead of the bike.
  // Never a solid line in a team colour, which would read as a deadly trail.
  float lanes=m.y/3.;
  float lane=abs(mod(edge+lanes*.5,lanes)-lanes*.5)+(edge<lanes*.5||(inner<lanes*.5&&m.z>.3)?9.:0.);
  float pulse=fract((x-clock*88.)/66.);
  pulse*=pulse;pulse*=pulse*pulse;
  float dash=step(.5,fract(x/12.));
  col=mix(col,vec3(.8,.9,1.),mark(lane,.1+.05*pulse,ea)*dash*(.6+.4*pulse));
  col+=tint*.17*mark(lane-.24,.05,ea)+vec3(.16,.18,.2)*pulse*dash*exp(-lane*1.5);
  // A double centre line closes up where the two decks join.
  float joined=1.-smoothstep(.02,.12,m.z);
  col=mix(col,mix(tint,vec3(.8,.9,1.),.8),joined*mark(inner-.36,.09,ea)*.6);

  float axis=abs(edge-m.y*.5);
  vec3 trim=tint;
  if(ramp){
    trim=amber;
    float march=mod(x+.62*axis-clock*13.,7.);
    float arrows=mark(march-3.5,1.15,ca)*(1.-smoothstep(6.4,6.7,axis));
    float near=1.-m.w/37.;
    col=mix(col,vec3(.2,.115,.02),.55);
    col=mix(col,amber,arrows*(.62+.33*near));
    col+=amber*.13*near;
  }else if(m.w>36.){
    float arrows=mark(mod(x+.62*axis,14.)-7.,.8,ca)*(1.-smoothstep(4.4,4.7,axis));
    col=mix(col,amber,arrows*(.4+.3*sin(x*.09-clock*7.)));
  }else if(m.w<-.5){
    trim=mint;
    float arrows=mark(mod(x+.62*axis,10.)-5.,.7,ca)*(1.-smoothstep(4.4,4.7,axis));
    col=mix(col,mint,arrows*.6*smoothstep(-44.,-20.,m.w));
    col+=mint*.3*exp((m.w+1.)*.3);
  }else{
    float tight=smoothstep(.1,.3,bend);
    float gap=mix(33.,11.,step(.5,tight));
    float phase=mod(x+.62*axis,gap)-5.;
    float arrows=(mark(phase,.55,ca)+mark(phase-2.1,.55,ca)*(1.-tight))*(1.-smoothstep(3.5,3.8,axis));
    col=mix(col,mix(tint,amber,tight),arrows*(.42+.33*tight));
  }

  // Road edge: hatching, a solid bright strip with a white core, soft spill.
  float hatch=step(.42,fract((x+dist*.8)*.36));
  col=mix(col,trim,.72*mark(dist-1.32,.27,ea)*hatch);
  col=mix(col,trim,mark(dist-.58,.27,ea));
  col+=vec3(.75)*mark(dist-.58,.09,ea)+trim*.3*exp(-dist*.62)*rough;

  // Glow and a contact shadow mark the ground a hazard covers.
  float gap0=distance(world.xz,hazards[0].xy)-hazards[0].z;
  float gap1=distance(world.xz,hazards[1].xy)-hazards[1].z;
  float near=min(gap0,gap1);
  if(near<16.){
    col*=.35+.65*smoothstep(-.5,3.2,near);
    float ring=mark(near-1.15,.26,ea+xa)+mark(near-2.05,.1,ea+xa)+.55*mark(mod(near-clock*4.,4.)-2.,.12,ea+xa)*smoothstep(11.,3.,near);
    col+=vec3(1.,.17,.08)*(ring+.65*exp(-max(0.,near)*.42));
  }
  if(ramp)col=mix(col,vec3(1.,.95,.72),mark(m.w-1.9,1.,xa));
  if(x>1595.&&x<1601.)col=mix(vec3(.05),vec3(.96),mod(floor(x/1.5)+floor(world.z/1.5),2.));
  gl_FragColor=vec4(fog(world,col),1.);
}`

const railShader =
  common +
  `
varying vec3 world;
varying vec2 trim;
void main(){
  float y=trim.x;
  vec3 tint=trim.y<.5?accent():trim.y<1.5?second():trim.y<2.5?amber:mint;
  float post=abs(mod(world.x,4.)-2.);
  vec3 col=mix(vec3(.07,.1,.17),vec3(.09,.06,.075),lava)*(1.-.4*night);
  col*=.8+.9*(line(post,.09)+line(y+.6,.06));
  float slash=step(.42,fract((world.x-.7*y)/3.2));
  float run=fract((world.x-clock*88.)/66.);
  run*=run*run*run;
  col=mix(col,tint,.55*line(y-.18,.2)*slash);
  col+=tint*(line(y-.92,.13)*(.95+run)+.3*exp(-abs(y-.92)*3.4)+line(y+1.55,.14)*(.35+run));
  col+=vec3(.7)*line(y-.96,.05);
  col+=lava*fire*.4*smoothstep(.2,-2.6,y);
  gl_FragColor=vec4(fog(world,col),1.);
}`

const plainVertex = `
varying vec3 world;
varying vec2 trim;
void main(){
  world=position;trim=uv;
  gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}`

const propVertex = `
attribute vec4 paint;
varying vec4 coat;
varying vec2 tile;
varying vec3 world,norm;
void main(){
  coat=paint;tile=uv;norm=normal;world=position;
  gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}`
const propShader =
  common +
  `
varying vec4 coat;
varying vec2 tile;
varying vec3 world,norm;
void main(){
  if(blocked(world))discard;
  vec3 col=coat.rgb;
  float mode=floor(coat.a+.5);
  if(mode<.5){
    vec3 ray=normalize(world-cameraPosition);
    float key=.74+.42*dot(norm,normalize(vec3(-.6,.7,.3)));
    float seam=line(mod(world.y,5.)-2.5,.05)+line(mod(world.x+world.z,7.)-3.5,.05);
    col*=(key-.35*seam)*(1.-.38*night);
    float rim=1.-abs(dot(norm,ray));
    col+=horizon(ray)*.24*rim*rim;
    // Lava lights every lower face, more so close to the surface.
    float below=exp(-max(0.,world.y+${-SEA}.)*.03);
    col+=mix(vec3(.12,.2,.36)*(1.-.7*night)*below,fire*(.17*max(0.,-norm.y)+.62*below),lava);
  }else if(mode<1.5)col=mix(col,vec3(1.),.16);
  else if(mode<2.5){
    float stripes=step(.5,fract((world.z+world.y*1.1)*.3));
    col=mix(vec3(.05,.035,.05),col,stripes);
  }else if(mode<3.5){
    float run=fract((world.x+world.y*.6-clock*62.)/54.);
    run*=run*run;
    col=col*(.3+run)+.45*run*run;
  }else if(mode<4.5){
    float fall=texture2D(grain,vec2((world.z+world.x)*.045,world.y*.012+clock*.11)).r;
    float fine=texture2D(grain,vec2((world.z+world.x)*.16,world.y*.03+clock*.24)).g;
    col=heat(.42+.5*fall+.42*fine*fine);
  }else{
    float u=mode<5.5?tile.x:1.-tile.x;
    float arrow=fract(u*3.+abs(tile.y-.5)*1.1-clock*1.4);
    float w=clamp(fwidth(u)*3.,.01,.3);
    float on=smoothstep(.5-w,.5+w,arrow);
    col=mix(vec3(.08,.045,.02),col,on);
    if(norm.x>-.5)col*=.2;
  }
  gl_FragColor=vec4(fog(world,col),1.);
}`

// Towers standing in cloud, or basalt standing in lava.
const horizonVertex = `
varying vec3 world,norm;
varying vec2 coord,extent;
varying vec3 kind;
void main(){
  kind=instanceColor;
  vec3 p=position;
  p.xz*=mix(1.,kind.x,p.y);
  world=(instanceMatrix*vec4(p,1.)).xyz;
  vec3 size=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
  norm=normalize(normal/size);
  extent=vec2(abs(normal.x)>.5?size.z:size.x,size.y);
  coord=uv*extent;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`
const towerShader =
  common +
  `
varying vec3 world,norm;
varying vec2 coord,extent;
varying vec3 kind;
void main(){
  float key=kind.z;
  float id=floor(key*911.);
  vec3 tint=key<.24?vec3(1.,.72,.42):key>.7?vec3(.78,.5,1.):vec3(.3,.86,1.);
  vec3 glass=mix(vec3(.075,.12,.26),vec3(.022,.036,.095),night);
  float key2=.72+.5*max(0.,dot(norm,normalize(vec3(-.4,.5,.75))))+.3*abs(norm.z);
  vec3 ray=world-cameraPosition;
  float far=length(ray);
  vec3 air=horizon(ray/far);
  vec3 col=glass*key2+air*(.08+.1*coord.y/extent.y);
  vec2 uv=coord/vec2(1.9,3.4);
  vec2 cell=floor(uv);
  float bank=hash(vec2(id,cell.y));
  vec2 tile=abs(fract(uv)-.5);
  vec2 aa=clamp(fwidth(uv)*.6,.001,.45);
  vec2 pane=1.-smoothstep(vec2(.35,.2)-aa,vec2(.35,.2)+aa,tile);
  float window=step(.52,hash(cell+id))*bank*pane.x*pane.y;
  float crown=extent.y-coord.y;
  float side=min(coord.x,extent.x-coord.x);
  col+=tint*window*(.62+.38*night);
  // Edge tubes, a lit crown and one tall sign per tower keep the shapes crisp.
  col+=tint*(.85*line(crown-1.2,.4)+.6*line(side-.7,.22)*step(.45,key)*step(3.,extent.x));
  float sign=line(coord.x-extent.x*.5,.9)*step(.58,fract(key*7.3))*step(coord.y,extent.y-6.)*step(extent.y-44.,coord.y);
  col=mix(col,mix(tint,vec3(1.),.25)*(.45+.55*step(.35,hash(vec2(floor(coord.y/1.7),id)))),sign*step(8.,extent.x));
  col=mix(col,glass*1.6+tint*.05,max(0.,norm.y));
  if(kind.y>.5)col=mix(glass,vec3(1.,.16,.12),(1.-smoothstep(1.,3.2,crown))*(.62+.38*cos(clock*3.6+id)));
  // Cloud wraps the feet with a torn upper edge.
  float mist=texture2D(grain,vec2((world.x+world.z)*.006+clock*.002,world.y*.009)).r;
  float feet=smoothstep(58.,8.,world.y+${-SEA}.-mist*26.);
  col=mix(col,mix(vec3(.62,.72,.95),vec3(.13,.23,.44),night)*(.66+.55*mist),feet);
  gl_FragColor=vec4(mix(col,air,smoothstep(40.,680.,far)*.94),1.);
}`
const basaltShader =
  common +
  `
varying vec3 world,norm;
varying vec2 coord,extent;
varying vec3 kind;
void main(){
  float high=world.y+${-SEA}.;
  float key=kind.z;
  // Six faces share one unwrapped texture. Each keeps its own flat tone.
  float face=fract(coord.x/extent.x*6.);
  float wall=1.-max(0.,norm.y);
  vec3 flatNorm=normalize(cross(dFdx(world),dFdy(world)));
  float tone=.62+.55*max(0.,dot(flatNorm,normalize(vec3(-.55,.6,.5))))+.25*(key-.5);
  float rock=texture2D(grain,vec2((world.x+world.z)*.035,world.y*.021)+key).r;
  vec3 col=mix(vec3(.17,.09,.115),vec3(.06,.032,.05),night)*tone*(.6+.75*rock);
  float seam=texture2D(grain,vec2(floor(coord.x/extent.x*6.)*.17+face*.11,world.y*.0085)+key*3.).b;
  float rise=exp(-high*.026);
  float edge=min(face,1.-face)*extent.x*.5;
  if(kind.y<.5){
    // Joints glow where the heat climbs. Horizontal breaks stay dark.
    col*=1.-.4*line(mod(high+key*9.,11.)-5.5,.22)*wall;
    float glow=exp(-seam*15.)*(.12+1.05*rise)+line(edge,.22)*(.1+.95*rise);
    col+=heat(sat(glow*wall));
    col+=fire*.09*line(extent.y-coord.y-.5,.3)*wall;
  }else{
    float crown=extent.y-coord.y;
    float band=line(mod(crown,26.)-3.,1.);
    col*=.85+.3*line(mod(high,6.)-3.,.2);
    col=mix(col,fire*(.62+.2*sin(clock*2.+key*40.)),wall*band*step(crown,60.));
    vec2 port=abs(fract(vec2(face*3.,high/5.))-.5);
    col+=gold*step(.62,hash(floor(vec2(coord.x/extent.x*18.,high/5.))+key))*step(port.x,.2)*step(port.y,.16)*wall*.75*step(high,70.);
    col+=heat(exp(-crown*.42)*.85+.75*(1.-wall));
  }
  col+=fire*(.55*rise*rise+.12*rise)*wall;
  gl_FragColor=vec4(fog(world,col),1.);
}`

const trafficVertex = `
uniform float clock;
varying vec3 world,local,size,kind;
void main(){
  local=position;kind=instanceColor;
  size=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
  vec3 home=instanceMatrix[3].xyz;
  home.x=mod(home.x+kind.x*clock,2400.)-320.;
  world=home+position*size;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`
const trafficShader =
  common +
  `
varying vec3 world,local,size,kind;
void main(){
  vec3 p=local*size;
  float ahead=local.x*sign(kind.x)+.5;
  vec3 col=mix(vec3(.12,.17,.28),vec3(.13,.08,.09),lava)*(1.-.4*night)*(.8+.5*local.y);
  if(kind.y>.5){
    float coach=abs(mod(p.x,17.2)-8.6);
    float glass=line(p.y-.55,.62)*step(.5,8.6-coach)*step(.24,abs(fract(p.x/2.15)-.5)+.12);
    // Magma carriers haul open ladles of molten metal instead of riders.
    col+=mix(vec3(.72,.95,1.),fire*1.2,lava)*glass*.95+accent()*line(p.y+1.2,.14);
    col+=lava*heat(.95)*smoothstep(.4,.5,local.y)*step(1.,8.6-coach);
    col=mix(col,vec3(1.),smoothstep(.985,1.,ahead)*step(abs(p.y),1.4));
  }else{
    vec3 tail=kind.z<.5?accent():second();
    col=mix(tail*.1,mix(tail,vec3(1.),smoothstep(.8,1.,ahead)),ahead*ahead*.9+.1);
  }
  gl_FragColor=vec4(fog(world,col),1.);
}`

const hazardShader =
  common +
  `
varying vec3 world,local,norm;
void main(){
  vec3 ray=rider-cameraPosition;
  vec3 offset=world-cameraPosition;
  float t=dot(offset,ray)/max(.001,dot(ray,ray));
  if(t>0.&&t<.96&&length(offset-ray*t)<1.32)discard;
  float y=local.y,turn=atan(local.z,local.x)/6.28318;
  float rib=abs(fract(turn*18.)-.5);
  float r=length(local.xz);
  vec3 eye=normalize(-offset);
  float rim=1.-abs(dot(norm,eye));
  vec3 steel=mix(vec3(.15,.19,.3),vec3(.19,.14,.16),lava)*(1.-.35*night);
  vec3 col=steel*(.55+.65*max(0.,dot(norm,normalize(vec3(-.6,.6,.45)))));
  col+=horizon(-eye)*.3*rim*rim;
  float beat=.82+.18*sin(clock*6.);
  if(y<1.03){
    // The striking edge. White hot where it meets the road.
    col=mix(vec3(1.,.93,.7),vec3(1.,.24,.08),smoothstep(.1,.95,y))*beat+.12;
  }else if(y<1.52)col=vec3(.03,.015,.025);
  else if(y<4.5){
    // Warning band: chevrons that meet at the centre of each plate.
    float slash=step(.5,fract(turn*14.+abs(y-3.)*.32));
    col=mix(vec3(.13,.02,.04),vec3(1.,.17,.1),slash)*(.8+.3*dot(norm,eye));
    col+=vec3(1.,.72,.42)*(line(y-1.72,.08)+line(y-4.28,.08));
  }else if(y<10.1&&r>.6){
    col*=.45+.75*smoothstep(.1,.16,rib);
    float vent=smoothstep(.12,.08,rib)*step(4.9,y)*step(y,8.9);
    col+=vec3(1.,.2,.06)*vent*(.55+.45*sin(y*2.-clock*8.));
  }else{
    // Polished ram on Magma Run, lit spire on Skyrail.
    col*=1.3+.5*line(mod(y,2.4)-1.2,.1);
    col+=vec3(1.,.17,.1)*mix(line(mod(y-clock*6.,9.)-4.5,.7)+.12,line(y-23.6,.2)+line(y-10.2,.3),lava);
  }
  gl_FragColor=vec4(fog(world,col),1.);
}`

function makeStage(id: ParkourId, night: { value: number }) {
  const group = new T.Group()
  const magma = id === 'magma'
  const uniforms = {
    night,
    clock: { value: 0 },
    lava: { value: Number(magma) },
    rider: { value: new T.Vector3() },
    grain: { value: noise() },
    hazards: { value: [new T.Vector3(), new T.Vector3()] },
  }
  const shader = (vertexShader: string, fragmentShader: string, side: T.Side = T.FrontSide) =>
    new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side })

  const skyMaterial = shader(
    `
    varying vec3 look;
    void main(){
      look=position;
      gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
    }`,
    skyShader,
    T.BackSide,
  )
  skyMaterial.depthWrite = false
  const sky = new T.Mesh(new T.BoxGeometry(2, 2, 2), skyMaterial)
  sky.frustumCulled = false
  sky.renderOrder = 20
  group.add(sky)

  const jumps = parkourJumps(id)
  // Metres to the lip on the approach, minus metres since the landing after it.
  function zone(x: number, at: number) {
    for (const [lip, land] of jumps) {
      if (x < lip && x > lip - 100) return lip - at + 1
      if (x > land && x < land + 44) return land - at - 1
    }
    return 0
  }
  const positions: number[] = [],
    metrics: number[] = [],
    bends: number[] = [],
    indices: number[] = []
  const railPos: number[] = [],
    railUV: number[] = [],
    railIndex: number[] = []
  // Split the deck into independent strips. The inner edge fades away at
  // merges. Store the transverse distances for antialiased paint in the shader.
  for (const side of [-1, 1])
    for (let x = -35; x < 1660; x++) {
      if (parkourGap(x + 0.5, 0, id)) continue
      const start = positions.length / 3
      const mark = zone(x + 0.5, x + 0.5)
      for (const u of [x, x + 1]) {
        const [lo, hi] = parkourBounds(u, side, id)
        const outside = side < 0 ? lo : hi,
          inside = side < 0 ? hi : lo
        const separation = parkourBounds(u, 1, id)[0] - parkourBounds(u, -1, id)[1]
        const h = parkourLevel(u, outside, id)
        const bend = Math.abs(centerAt(u + 26, id) - centerAt(u + 6, id)) / 20
        for (const [z, drop] of [
          [outside, 0],
          [inside, 0],
          [outside, -2.6],
          [inside, -2.6],
        ]) {
          positions.push(u, h + drop, z)
          metrics.push(Math.abs(z - outside), hi - lo, separation, drop ? 999 : zone(x + 0.5, u))
          bends.push(bend)
        }
        // Edges stay open to fall from, so the rail is a low lit kerb.
        const color = mark > 0 ? 2 : mark < 0 ? 3 : separation > 0.3 && side > 0 ? 1 : 0
        for (const z of [outside, inside])
          for (const height of [-2.6, 1.1]) {
            railPos.push(u, h + height, z)
            railUV.push(height, color)
          }
      }
      for (const j of [start, start + 2]) indices.push(j, j + 1, j + 4, j + 4, j + 1, j + 5)
      const split = parkourBounds(x + 0.5, 1, id)[0] - parkourBounds(x + 0.5, -1, id)[1] > 0.3
      for (const j of split ? [start, start + 2] : [start]) railIndex.push(j, j + 1, j + 4, j + 4, j + 1, j + 5)
    }
  function mesh(vertices: number[], index: number[], material: T.Material) {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    geometry.setIndex(index)
    group.add(new T.Mesh(geometry, material))
    return geometry
  }
  const deck = mesh(
    positions,
    indices,
    shader(
      `
      attribute vec4 metric;
      attribute float curve;
      varying vec4 m;
      varying float bend;
      varying vec3 world;
      void main(){
        m=metric;bend=curve;world=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
      deckShader,
      T.DoubleSide,
    ),
  )
  deck.setAttribute('metric', new T.Float32BufferAttribute(metrics, 4))
  deck.setAttribute('curve', new T.Float32BufferAttribute(bends, 1))
  mesh(railPos, railIndex, shader(plainVertex, railShader, T.DoubleSide)).setAttribute(
    'uv',
    new T.Float32BufferAttribute(railUV, 2),
  )

  group.add(new T.Mesh(architecture(id), shader(propVertex, propShader)))
  const props = horizonProps(id, shader(horizonVertex, magma ? basaltShader : towerShader))
  // Draw behind the road and its frames, which hide most of it.
  props.renderOrder = 10
  group.add(props, traffic(id, shader(trafficVertex, trafficShader)))

  if (magma) {
    // Embers live in a box that wraps around the camera, so a few hundred
    // points fill the whole course.
    const count = 420
    const spots = new Float32Array(count * 3).map(() => Math.random())
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.BufferAttribute(spots, 3))
    const material = shader(
      `
      uniform float clock;
      varying float glow;
      void main(){
        vec3 size=vec3(130.,58.,130.);
        vec3 p=position*size;
        float key=fract(position.x*91.7);
        p.y+=clock*(3.+6.*key);
        p.xz+=vec2(sin(clock*.9+key*40.),cos(clock*.7+key*70.))*2.4;
        vec3 corner=cameraPosition-size*vec3(.5,.38,.5);
        p=mod(p-corner,size)+corner;
        vec4 eye=viewMatrix*vec4(p,1.);
        float far=max(1.,-eye.z);
        glow=(.5+.5*sin(clock*(5.+9.*key)+key*90.))*smoothstep(64.,38.,far)*smoothstep(4.,9.,far);
        gl_PointSize=clamp((90.+120.*key)/far,1.5,9.);
        gl_Position=projectionMatrix*eye;
      }`,
      `
      varying float glow;
      void main(){
        float r=length(gl_PointCoord-.5)*2.;
        float a=max(0.,1.-r);
        gl_FragColor=vec4(vec3(1.,.42,.1)*a+vec3(.6,.5,.3)*a*a*a,1.)*glow;
      }`,
    )
    material.blending = T.AdditiveBlending
    material.transparent = true
    material.depthWrite = false
    const embers = new T.Points(geometry, material)
    embers.frustumCulled = false
    embers.renderOrder = 30
    group.add(embers)
  }

  const obstacles = parkourObstacles(id)
  const columns = new T.InstancedMesh(
    hazardShape(id),
    shader(
      `
      varying vec3 world,local,norm;
      void main(){
        local=position;
        norm=normalize(vec3(position.x,.0001,position.z));
        world=(instanceMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
      hazardShader,
      T.DoubleSide,
    ),
    obstacles.length,
  )
  columns.frustumCulled = false
  group.add(columns)

  // A vent between two split decks reaches from the lower to the upper one.
  const stands = obstacles.map((p) => {
    const a = parkourLevel(p.x, -1, id),
      b = parkourLevel(p.x, 1, id)
    return { y: Math.min(a, b), stretch: 1 + Math.abs(a - b) / 9 }
  })
  const matrix = new T.Matrix4()
  function update(g: Game, b: Bike) {
    uniforms.clock.value = g.tick / 60
    uniforms.rider.value.copy(b.p).addScaledVector(b.n, 1.2)
    let next = 0
    for (let i = 0; i < obstacles.length; i++) {
      const p = obstacles[i],
        z = parkourObstacleZ(p, g.tick)
      matrix.makeScale(p.r, stands[i].stretch, p.r).setPosition(p.x, stands[i].y, z)
      columns.setMatrixAt(i, matrix)
      // Only the next two hazards light the road.
      if (p.x + p.r + 14 > b.p.x && next < 2) uniforms.hazards.value[next++].set(p.x, z, p.r)
    }
    while (next < 2) uniforms.hazards.value[next++].set(1e4, 0, 1)
    columns.instanceMatrix.needsUpdate = true
  }
  return { group, update }
}

export function parkourScene(scene: T.Scene, night: { value: number }) {
  const stages = new Map<ParkourId, ReturnType<typeof makeStage>>()
  return (g: Game, rider: Bike) => {
    const id = g.mapId
    for (const stage of stages.values()) stage.group.visible = false
    if (!isParkour(id) || g.objective?.kind !== 'parkour') return
    let stage = stages.get(id)
    if (!stage) {
      stage = makeStage(id, night)
      stages.set(id, stage)
      scene.add(stage.group)
    }
    stage.group.visible = true
    stage.update(g, rider)
  }
}
