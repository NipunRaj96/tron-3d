import * as T from 'three'
import { cycle, skyLight } from './cycle'
import hangar from './assets/hangar.webp'
import { teamLights } from './palette'

// Render only on menu entry, resize or drag. These textures are released during races.
export class Showroom {
  private stage = new T.Scene()
  private panorama = new T.Texture()
  private model = cycle(0, true, true, false, this.panorama)
  private redraw?: () => void
  private image = new T.WebGLRenderTarget(1, 1, {
    samples: 4,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  private mirror = new T.WebGLRenderTarget(1, 1, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  private quad: T.Mesh
  private uniforms = {
    panorama: { value: this.panorama },
    night: skyLight,
    vehicle: { value: this.image.texture },
    paint: { value: teamLights[0] },
    reflection: { value: this.mirror.texture },
    inv: { value: new T.Matrix4() },
    eye: { value: new T.Vector3() },
    center: { value: new T.Vector2() },
    grain: { value: noiseTexture() },
    aspect: { value: 1 },
  }
  constructor() {
    this.stage.add(this.model)
    // The garage is optional. The menu and bike render even on a slow connection.
    new T.ImageLoader().load(hangar, (image) => {
      this.panorama.image = image
      this.panorama.wrapS = T.RepeatWrapping
      this.panorama.needsUpdate = true
      this.redraw?.()
    })
    this.quad = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms: this.uniforms,
        depthTest: false,
        depthWrite: false,
        vertexShader: `varying vec2 u;
        void main(){u=uv; gl_Position=vec4(position.xy,0.,1.);}`,
        fragmentShader: composite,
      }),
    )
    this.quad.frustumCulled = false
  }
  release() {
    this.redraw = undefined
    this.panorama.dispose()
    this.image.dispose()
    this.mirror.dispose()
  }
  render(renderer: T.WebGLRenderer, c: T.PerspectiveCamera) {
    this.redraw = () => this.render(renderer, c)
    const w = renderer.domElement.width,
      h = renderer.domElement.height
    this.image.setSize(w, h)
    this.mirror.setSize(Math.round(w * 0.65), Math.round(h * 0.65))
    renderer.setClearColor(0x000000, 0)
    renderer.setRenderTarget(this.image)
    renderer.render(this.stage, c)
    this.model.scale.y = -1
    renderer.setRenderTarget(this.mirror)
    renderer.render(this.stage, c)
    this.model.scale.y = 1
    renderer.setRenderTarget(null)
    renderer.setClearColor(0, 1)
    this.uniforms.inv.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse)
    this.uniforms.eye.value.copy(c.position)
    const p = new T.Vector3(0, 0.86, 0).project(c)
    this.uniforms.center.value.set(0.5 + p.x * 0.5, 0.5 + p.y * 0.5)
    this.uniforms.aspect.value = c.aspect

    renderer.render(this.quad, c)
  }
}
function noiseTexture() {
  const data = new Uint8Array(256 * 256 * 4)
  let s = 92851
  for (let i = 0; i < data.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    data[i] = s >>> 24
  }
  const t = new T.DataTexture(data, 256, 256)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.minFilter = t.magFilter = T.LinearFilter
  t.needsUpdate = true
  return t
}
const composite = `
varying vec2 u;
uniform sampler2D vehicle, reflection,grain,panorama;
uniform vec2 center;
uniform mat4 inv;
uniform vec3 eye,paint;
uniform float aspect,night;
float noise(vec2 p){return texture2D(grain,p/256.).r;}
float fog(vec2 p){
 return .48*noise(p)+.23*noise(p*2.1)+.15*noise(p*4.3)+.09*noise(p*9.5)+.05*noise(p*19.);
}
float spot(vec2 p){return exp(-dot(p,p));}
float spread(float level){
 vec3 c=textureLod(vehicle,u,level).rgb;
 vec3 chroma=c-min(min(c.r,c.g),c.b);
 return dot(chroma,paint)/max(.15,dot(paint,paint))*max(max(c.r,c.g),c.b);
}
void main(){
 vec2 xy=(u-center)*vec2(aspect,1.);
 vec4 q=inv*vec4(u*2.-1.,.8,1.);
 vec3 dir=normalize(q.xyz/q.w-eye);
 vec3 rnd=texture2D(grain,gl_FragCoord.xy/256.).rgb-.5;
 float mist=fog(xy*vec2(6.,9.)+12.);
 vec3 cold=vec3(.17,.64,1.);
 vec3 glow=sqrt(paint);
 vec3 warm=mix(vec3(1.,.52,.19),vec3(.28,.54,1.),night);
 // A rectilinear slice of the hangar, with its centre aisle behind the bike.
 // Decode the display-referred image separately from the linear vehicle targets.
 vec2 look=xy*vec2(1.16,1.16)+vec2(.0,-.013);
 vec2 uv=vec2(.60+atan(look.x)*.159155,.5+atan(look.y/sqrt(1.+look.x*look.x))*.31831);
 vec3 hall=textureLod(panorama,uv,.7).rgb;
 float luma=dot(hall,vec3(.27,.65,.08));
 float windowLight=smoothstep(.82,1.,luma);
 vec3 tone=mix(vec3(.90,.74,.55),vec3(.36,.55,.78),night);
 vec3 bg=vec3(.019,.024,.032)+vec3(.19,.215,.235)*luma*luma;
 bg+=mix(hall,vec3(luma),.71)*tone*(windowLight*.48+.20*pow(luma,4.));
 bg*=mix(1.,.64,night);
 // Grazing amber shafts catch dust under the roof trusses.
 float beam=xy.x-.52*xy.y;
 float veil=.44+noise(vec2(beam*5.,.4))*.5+noise(vec2(beam*35.,.5))*.21;
 float key=spot((xy-vec2(.09,.08))*vec2(1.94,2.9));
 bg+=tone*key*veil*(.055+mist*.13);
 bg+=warm*spot(vec2((beam-.17)*5.,(xy.y-.09)*2.5))*veil*mist*.34;
 bg+=vec3(.15,.27,.35)*spot((xy-vec2(-.23,-.032))*vec2(2.,8.))*(.38+mist*.46);
 bg+=warm*spot((xy-vec2(.43,-.027))*vec2(3.,9.))*.52*mist;
 // Recessed work lamps in the pit wall.
 float led=abs(xy.y+.018+.015*xy.x);
 float slats=smoothstep(.4,.46,fract(xy.x*5.4));
 bg+=warm*(.12+.69*slats)*(.28*exp(-led*55.)+.78*exp(-led*390.));
 // Reflect the actual bike across y=0, perturbing the reflection with two scales of surface wear.
 if(dir.y<-.00001){
    float t=-eye.y/dir.y;
    vec2 p=eye.xz+t*dir.xz;
    float dist=length(p);
    vec2 grainUV=p*vec2(7.,11.);
    float rough=fog(grainUV)+rnd.x*.16;
    vec2 ripple=(texture2D(grain,grainUV*.4).gb-.5)*.013+vec2(rnd.y,rnd.z)*.007;
    float blur=clamp((center.y-u.y)*10.-1.,0.,4.);
    vec3 mirror=textureLod(reflection,u+ripple*blur,1.+blur*.54+rough).rgb;
    float reach=spot(p*vec2(.4,.44));
    float contact=spot(vec2((abs(p.x)-1.24)*4.,p.y*2.9));
    float wet=pow(max(.08,rough+.21),2.);
    vec3 floorCol=vec3(.036,.042,.047)+wet*vec3(.23,.24,.26)*spot(vec2(xy.x*1.95,(xy.y+.12)*3.));
    floorCol+=mix(cold,glow,.87)*(spot(vec2((abs(p.x)-1.24)*2.,p.y*.92))*.62+reach*.24)*wet;
    floorCol+=warm*spot((xy-vec2(.48,-.04))*vec2(9.,5.))*.49*wet;
    // Painted parking lines on either side of the damp service bay.
    float stripe=1.-smoothstep(.045,.055+fwidth(p.x),abs(abs(p.x)-2.4));
    floorCol+=tone*(.065+wet*.22)*stripe*smoothstep(.22,.55,rough);
    floorCol*=1.-.75*contact;
    floorCol+=sqrt(mirror)*(.64+.26*rough)*smoothstep(-.65,-.15,xy.y);
    bg=mix(bg,floorCol,1.-smoothstep(3.,19.,dist));
 }
 vec4 bike=texture2D(vehicle,u);
 vec3 col=bg*(1.-bike.a)+pow(bike.rgb,vec3(.4545));
 col+=(.12+glow)*(spread(2.)*.27+spread(4.)*.55+spread(6.)*.8);
 col*=1.-.56*smoothstep(.35,1.15,length(xy));
 col+=.016*rnd.x;
 gl_FragColor=vec4(col,1.);
}`
