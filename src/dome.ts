import * as T from 'three'
import type { Game } from './sim'

// One translucent shell. Draw only the near face from outside, or the far
// face from inside, so overlapping layers never double the 10% tint.
export function dome(scene: T.Scene, zone: { value: T.Vector4 }) {
  const material = new T.ShaderMaterial({
    uniforms: { zone, pulse: { value: 0 } },
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec3 local;varying vec3 world;
    void main(){
      local=position; world=(modelMatrix*vec4(position,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    }`,
    fragmentShader: `varying vec3 local;varying vec3 world;uniform vec4 zone;uniform float pulse;
    void main(){
      bool inside=distance(cameraPosition,vec3(zone.x,0.,zone.y))<zone.z;
      if(inside==gl_FrontFacing)discard;
      vec3 n=normalize(local);
      vec3 eye=normalize(cameraPosition-world);
      float edge=pow(1.-clamp(abs(dot(eye,n)),0.,1.),3.);
      float angle=atan(n.x,n.z);
      vec2 q=vec2(angle*5.092958,asin(clamp(n.y,0.,1.))*7.64);
      vec2 a=abs(fract(q+.5)-.5);
      vec2 wire=1.-smoothstep(vec2(0.),max(fwidth(q),vec2(.014)),a);
      float grid=max(wire.x,wire.y)*(1.-smoothstep(.92,1.,n.y));
      float base=exp(-world.y*2.3);
      float sweep=exp(-1000.*pow(abs(n.y-pulse),2.))*(1.-pulse);
      vec3 blue=vec3(.075,.5,1.);
      vec3 col=blue+vec3(.16,.32,.38)*edge+vec3(.34,.46,.6)*sweep;
      col=mix(col,mix(vec3(.25,.86,1.),vec3(1.,.085,.09),zone.w),base);
      gl_FragColor=vec4(col,clamp(.10+.56*edge+.14*grid+.72*base+.15*sweep,0.,1.));
    }`,
  })
  material.forceSinglePass = true
  const shell = new T.Mesh(new T.SphereGeometry(1, 80, 32, 0, Math.PI * 2, 0, Math.PI / 2), material)
  scene.add(shell)
  shell.visible = false
  shell.renderOrder = 2
  return (g: Game) => {
    const d = g.sumo
    shell.visible = !!d
    if (!d) {
      zone.value.set(0, 0, 0, 0)
      return
    }
    const remaining = d.deadline - g.tick
    const warning = remaining <= 180 ? 0.67 + 0.33 * Math.cos((remaining * Math.PI) / 15) : 0
    zone.value.set(d.x, d.z, d.radius, warning)
    shell.position.set(d.x, 0, d.z)
    shell.scale.setScalar(d.radius)
    material.uniforms.pulse.value = (g.tick % 150) / 150
  }
}
