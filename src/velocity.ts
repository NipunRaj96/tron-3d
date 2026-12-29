import * as T from 'three'
// Subtle optical flow at the edge of the view, drawn in a single pass.
// The central sightline and HUD remain unobscured. Steady camera bypasses it.
const LINES = 150
export function velocity(scene: T.Scene) {
  const points = new Float32Array(LINES * 6)
  for (let i = 0; i < LINES; i++)
    for (let j = 0; j < 2; j++) {
      const k = i * 6 + j * 3
      points[k] = i * 2.39996
      points[k + 1] = (i * 0.756337) % 1
      points[k + 2] = j
    }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(points, 3))
  const uniforms = { pace: { value: 0 }, travel: { value: 0 }, bend: { value: 0 } }
  const lines = new T.LineSegments(
    geo,
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
    uniform float pace,travel,bend;
    varying float glow;
    void main(){
     float t=fract(position.y+travel*(1.+.4*cos(position.x)));
     float radius=.5+.8*t+position.z*(.12+.34*pace*t)*pace;
     vec2 ray=vec2(cos(position.x),sin(position.x));
     glow=pace*(1.-position.z*.77)*(.35+.65*abs(ray.x))*.8*sin(t*3.14159);
     gl_Position=vec4(ray*radius+vec2(bend*(1.-radius),.03),0.,1.);
    }`,
      fragmentShader: `
    varying float glow;
    void main(){gl_FragColor=vec4(.71,.89,1.,glow);}`,
    }),
  )
  lines.frustumCulled = false
  lines.renderOrder = 200
  scene.add(lines)
  return (speed: number, turn: number, dt: number) => {
    const pace = T.MathUtils.smoothstep(speed, 34, 250 / 3.6)
    lines.visible = pace > 0
    uniforms.pace.value = pace
    uniforms.travel.value += dt * speed * 0.036
    uniforms.bend.value = turn * 0.36
  }
}
