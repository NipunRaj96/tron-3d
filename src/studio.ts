import * as T from 'three'
import { cycle } from './cycle'
const scene = new T.Scene(),
  bike = cycle(0)
scene.add(bike)
const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
const c = new T.PerspectiveCamera(28, 1, 0.02, 200)
document.body.appendChild(r.domElement)
const bg = document.createElement('canvas')
bg.width = 4
bg.height = 512
const ctx = bg.getContext('2d')!,
  grad = ctx.createLinearGradient(0, 0, 0, 512)
grad.addColorStop(0, '#92b0d1')
grad.addColorStop(0.54, '#f4fcff')
grad.addColorStop(1, '#a0bbd2')
ctx.fillStyle = grad
ctx.fillRect(0, 0, 4, 512)
scene.background = new T.CanvasTexture(bg)
scene.background.colorSpace = T.SRGBColorSpace
const shadow = new T.Mesh(
  new T.PlaneGeometry(5.5, 2.6),
  new T.ShaderMaterial({
    vertexShader:
      'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:
      'varying vec2 u;void main(){vec2 p=(u-.5)*2.;float a=exp(-4.*dot(p,p))*.65+exp(-80.*pow(abs(p.y),2.)-55.*pow(abs(abs(p.x)-.45),2.));gl_FragColor=vec4(.05,.1,.2,a);}',
    transparent: true,
  }),
)
shadow.rotation.x = -Math.PI / 2
scene.add(shadow)
const view = location.search === '?1' ? 1 : location.search === '?2' ? 2 : 0
c.position.set(
  ...([
    [3.1, 1.7, -4.8],
    [-3, 2.25, -5],
    [0, 1.26, -5.7],
  ][view] as [number, number, number]),
)
c.lookAt(0, 0.85, 0)
c.aspect = 1.65
c.updateProjectionMatrix()
r.setSize(1320, 800)
r.render(scene, c)
document.title = 'ready'
