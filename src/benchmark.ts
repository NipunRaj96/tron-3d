import { localStorage } from './preferences.ts'
import { pacing, summary, type Trial } from './performance'
const previous = new Map<string, { preset: string; score: ReturnType<typeof summary> }>()
const names = { auto: 'Adaptive', low: 'Performance', high: 'High' }
export function profile() {
  return localStorage.quality === 'low' ? 'low' : localStorage.quality === 'high' ? 'high' : 'auto'
}
function chart(samples: number[]) {
  const data = pacing(samples)
  const height = (ms: number) => Math.min(60, ms * 1.8)
  const bars = data.map(({ mean, worst }, i) => {
    const y = 60 - height(mean),
      x = i * 6
    const color = mean > 20 ? '#ff935b' : '#39d6ff'
    return (
      `<rect x="${x}" y="${y}" width="4" height="${60 - y}" fill="${color}"/>` +
      (worst > 20 ? `<rect x="${x}" y="${60 - height(worst)}" width="4" height="2" fill="#ffa36d"/>` : '')
    )
  })
  return `<svg class="trace" role="img" aria-label="Frame times in milliseconds. Orange marks frames over 20 milliseconds." viewBox="0 0 360 60" preserveAspectRatio="none">
    ${bars.join('')}<path d="M0 30H360" stroke="#fff" stroke-dasharray="3,3" stroke-opacity=".7"/>
  </svg>`
}
export function benchmarkReport(t: Trial, scene: string) {
  const result = summary(t.samples)
  const key = [scene, localStorage.lighting, innerWidth, innerHeight, devicePixelRatio].join('-')
  const last = previous.get(key)
  const preset = names[profile()]
  previous.set(key, { preset, score: result })
  const range = t.minWidth === t.maxWidth ? t.maxWidth : t.minWidth + '–' + t.maxWidth
  const compare = last
    ? `<div class="lastTest">Previous · ${last.preset} &nbsp; ${last.score.average.toFixed(1)} FPS &nbsp; / &nbsp; ${last.score.low.toFixed(1)} low</div>`
    : ''
  const advice =
    result.average >= 59 && result.p95 <= 17.5
      ? result.low < 48
        ? 'Most frames met the target. The slowest 1% show occasional stutter.'
        : 'Frame times stayed close to the 60 FPS target or faster.'
      : profile() === 'low'
        ? 'Try a smaller browser window and close other GPU-heavy tabs.'
        : 'Try Performance for steadier frame times, then compare the 1% low.'
  const span = t.samples.reduce((a, b) => a + b, 0)
  return `<div class="bench">
    <div class="profile">${preset} &nbsp; / &nbsp; ${range} px wide &nbsp; / &nbsp; ${(span / 1000).toFixed(1)} s</div>
    <div class="numbers">
      <div>AVG FPS<b>${result.average.toFixed(1)}</b></div>
      <div>1% low<b>${result.low.toFixed(1)}</b></div>
      <div>P95 · MS<b>${result.p95.toFixed(1)}</b></div>
    </div>
    ${chart(t.samples)}
    <div class="chartKey"><span>– – &nbsp;16.7 ms target</span><span>${result.long} of ${t.samples.length} over 20 ms</span></div>
    ${compare}
    <p>${advice}</p>
    <button id="repeat" class="primary">Run again · ${preset}</button>
    <div class="testButtons">
      <button id="saveReport">Save frame times</button><button id="options">Settings</button>
    </div>
    <button id="done">Main menu</button>
  </div>`
}
