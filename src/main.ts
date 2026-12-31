import {
  BLADE_FINISH,
  bestRamp,
  closestRival,
  DECK,
  EDGE,
  isRunner,
  LOCK_TIME,
  lockTime,
  onDeck,
  RAMP,
  ramps,
  ROUNDS,
  SHELTER,
  shelters,
} from './blade'
import { gpLap, gpLocked, gpOrder, gpTrack, gpTracks, HALF as ROAD, isGp, locate } from './gp'
import { routeRadar } from './routeRadar'
import { parkourSections, parkourAim } from './parkour'
import { maps, mapList, type MapId } from './maps'
import { mapMenu, drawMapDetails } from './mapMenu'
import { checkpoints, deathSections, gateCenter, gates, finishX } from './death'
import { inviteCode, localStorage, savedSeat, sessionStorage } from './preferences'
import { NAME_LIMIT, riderName, visibleName } from './riders'
import { HostedRoom } from './hosted'
import {
  type Format,
  names,
  TARGET,
  CLOCK,
  BASE,
  ARC,
  SECTORS,
  FINISH,
  trailStartHint,
  CIRCUIT_TRAIL_START,
  ROAD_TRAIL_START,
  LAPS,
  OUTER,
  INNER,
  flagPosition,
  atHome,
  home as basePosition,
  barriers,
  progress,
} from './objectives'
import { threat, inside, STAGES, DECK_RADIUS } from './sumo'
import './style.css'
import './menu.css'
import './lesson.css'
import { FirstRide, rideSteps, crashTip, steadyCamera } from './lesson'
import { mountTouch } from './touch'
import { bindInviteButtons, readyMessage, roomCode } from './invites'
import './touch.css'
import { RiderGoals, modeOf } from './goals'
import { botLevel, recordMatch } from './botLevel'
import './goals.css'
import { Replay } from './replay'
import { board, callsign, duration, feed, raceTime, standing } from './results'
import { benchmarkReport, profile } from './benchmark'
import { skyLight } from './cycle'
import { Trial, RoundTrips, Resolution, SUMO_TEST_SEED, TEST_SEED, trialKeys } from './performance'
let trial: Trial | undefined, matchTimes: Trial | undefined
import { View } from './view'
import { Game, Key, LIFE, PARK_LIMIT, rideSpeed, FLOOR, RIM, PIT, LIP, ASPECT } from './sim'
import { choices, savedColour, lineupFor, swatches, teamRGB, teamNames, setPalette } from './palette'
import { icon } from './icons'
import * as audio from './audio'
const $ = (id: string) => document.getElementById(id)!
const click = (id: string, f: () => void) => ($(id).onclick = f)
const show = (id: string, state = true) => ($(id).hidden = !state)
document.querySelectorAll<HTMLElement>('[data-icon]').forEach((e) => (e.innerHTML = icon(e.dataset.icon!)))
const modes = ['1 BOT', 'SOLO', '2 V 2 BOTS', '4 V 4 BOTS', 'ONLINE PLAYERS', 'FRIENDS']
if (import.meta.env.MODE === 'portable') modes.length = 4
const symbols = ['bot', 'solo', 'friends', 'friends', 'friends', 'friends']
let view: View
let mode = 0
let myName = riderName(localStorage.getItem('riderName'))
let hideOthers = localStorage.getItem('hideRiderNames') === 'yes'
let activeLobby: Lobby | undefined
let matchNames: string[] = []
const identity = $('identity') as HTMLDialogElement
const riderInput = $('riderInput') as HTMLInputElement
const hideNames = $('hideNames') as HTMLInputElement
function nameHint() {
  const name = riderName(riderInput.value)
  const invalid = !!riderInput.value.trim() && !name
  text(
    'nameHint',
    invalid
      ? 'Choose a nickname with a letter or number.'
      : name && name !== riderInput.value
        ? 'Will appear as “' + name + '”'
        : 'Up to ' + NAME_LIMIT + ' characters. Saved in this browser.',
  )
  ;($('saveName') as HTMLButtonElement).disabled = invalid
}
function editName() {
  riderInput.value = myName
  hideNames.checked = hideOthers
  nameHint()
  identity.showModal()
  riderInput.select()
}
function saveName(name: string) {
  const renamed = name !== myName
  myName = name
  if (name) localStorage.setItem('riderName', name)
  else localStorage.removeItem('riderName')
  text('myName', myName || 'Add your name')
  identity.close()
  if (hideOthers !== hideNames.checked) {
    hideOthers = hideNames.checked
    localStorage.setItem('hideRiderNames', hideOthers ? 'yes' : 'no')
    // A local preference change must never reset a rider's ready state.
    if (activeLobby && $('editLobbyName')) renderLobby(activeLobby)
  }
  if (renamed && socket && !game) send({ type: 'name', name })
}
text('myName', myName || 'Add your name')
click('profile', editName)
click('cancelName', () => identity.close())
click('resetName', () => saveName(''))
click('randomName', () => {
  const first = [
    'Amber',
    'Brave',
    'Cosmic',
    'Daring',
    'Flying',
    'Golden',
    'Lucky',
    'Neon',
    'Quick',
    'Silver',
    'Solar',
    'Turbo',
  ]
  const last = [
    'Badger',
    'Comet',
    'Falcon',
    'Fox',
    'Koala',
    'Lynx',
    'Otter',
    'Panda',
    'Rocket',
    'Shark',
    'Tiger',
    'Wolf',
  ]
  const n = Math.floor(Math.random() * first.length * last.length)
  const pick = (index: number) => first[Math.floor(index / last.length)] + ' ' + last[index % last.length]
  riderInput.value = pick(n) === riderInput.value ? pick((n + 1) % (first.length * last.length)) : pick(n)
  nameHint()
})
riderInput.oninput = nameHint
$('nameForm').onsubmit = (e) => {
  e.preventDefault()
  saveName(riderName(riderInput.value))
}
let paint = savedColour(localStorage.getItem('bikeColour'))
const paintButtons = choices.map((name) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.title = name
  button.setAttribute('aria-label', name)
  button.style.setProperty('--swatch', swatches[name])
  button.onclick = () => {
    if (mode >= 4 || paint === name) return
    paint = name
    localStorage.bikeColour = paint
    if (applyColours(false)) view.menu()
  }
  $('swatches').append(button)
  return button
})
function applyColours(online: boolean) {
  const changed = setPalette(paint, online)
  teamRGB.forEach((rgb, i) => document.documentElement.style.setProperty('--side' + i, rgb))
  show('bikePaint', !online)
  show('matchPaint', online)
  $('paintName').textContent = paint
  paintButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(choices[i] === paint)))
  for (const [i, id] of ['blue', 'orange'].entries()) $(id).title = teamNames[i]
  return changed
}
const formats = [
  'lives',
  'gp',
  'blade',
  'parkour',
  'death',
  'classic',
  'sumo',
  'ctf',
  'race',
  'practice',
] as const
const events = {
  lives: ['3 Lives', 'lives', 'Make rivals hit your trail. 3 lives each.'],
  gp: ['Tron:GP', 'finish', 'Real racing. Top 3 opens the next track.'],
  blade: ['Blade Run', 'shield', 'Run the bridge or cut it off. Swap every round.'],
  parkour: ['Parkour', 'finish', 'Jump between platforms. First to the end.'],
  classic: ['Elimination', 'shield', 'One life a round. Win 3 rounds.'],
  sumo: ['Sumo', 'dome', 'Push rivals out of the dome. Trails are safe.'],
  ctf: ['Capture the Flag', 'flag', 'Grab their flag and ride it home.'],
  death: ['Death Race', 'finish', 'One long road, moving gates. First to the end.'],
  race: ['Circuit Rush', 'finish', 'Three laps of a ring. First to finish.'],
  practice: ['Free Ride', 'solo', 'Ride and jump with no rivals.'],
}
let eventId: (typeof formats)[number] = 'lives'
let sumo = false,
  threeLives = true,
  objective: Format | undefined
let selectedMap: MapId = 'helix'
function format(key: typeof eventId) {
  eventId = key
  sumo = key === 'sumo'
  threeLives = key === 'lives'
  objective = key === 'lives' || key === 'classic' || key === 'sumo' || key === 'practice' ? undefined : key
  localStorage.format = key
  choose(key === 'practice' ? 1 : mode === 1 ? 0 : mode)
}
function allowedMaps() {
  return mapList(objective, sumo ? 2 : 0)
}
// The furthest Tron:GP track this browser has opened.
const gpLevel = () =>
  Math.min(gpTracks.length - 1, Math.max(0, Math.floor(Number(localStorage.getItem('gpLevel')) || 0)))
// Fastest full race on each track, in ticks.
function gpTimes(): Record<string, number> {
  try {
    const saved = JSON.parse(localStorage.getItem('gpTimes') || '{}')
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}
const bestTimes = () =>
  Object.fromEntries(
    Object.entries(gpTimes())
      .filter(([id, ticks]) => isGp(id) && ticks > 0)
      .map(([id, ticks]) => [id, 'Best ' + raceTime(ticks)]),
  )
function mapPreference() {
  return eventId === 'gp' ? 'gpMap' : sumo ? 'sumoMap' : eventId === 'parkour' ? 'parkourMap' : 'bowlMap'
}
function showMap() {
  const available = allowedMaps()
  const saved = localStorage.getItem(mapPreference())
  selectedMap = available.find((key) => key === saved && !gpLocked(key, gpLevel())) ?? available[0]
  $('mapTitle').textContent = maps[selectedMap][0].toUpperCase()
  ;($('pickMap') as HTMLButtonElement).disabled = available.length < 2
  $('pickMap').setAttribute(
    'aria-label',
    'Choose map for ' + events[eventId][0] + '. Selected ' + maps[selectedMap][0],
  )
}
function pickMap() {
  const available = allowedMaps()
  open(
    events[eventId][0] + ' · Map',
    mapMenu(selectedMap, available, gpLevel(), bestTimes()) + button('changeEvent', 'Change mode'),
  )
  for (const key of available) {
    if (gpLocked(key, gpLevel())) continue
    click('map-' + key, () => {
      if (available.length > 1) localStorage.setItem(mapPreference(), key)
      showMap()
      close()
      $('pickMap').focus()
    })
  }
  click('changeEvent', pickEvent)
  $('map-' + selectedMap).focus()
}
click('pickMap', pickMap)
function eventLabel(key: keyof typeof events) {
  const [label, symbol, blurb] = events[key]
  return icon(symbol) + '<span><b>' + label + '</b><small>' + blurb + '</small></span>'
}
const groups: Record<string, readonly (typeof formats)[number][]> = {
  Battle: ['lives', 'classic', 'sumo', 'ctf', 'blade'],
  Race: ['gp', 'death', 'race', 'parkour'],
  'No rivals': ['practice'],
}
function pickEvent() {
  open(
    'Choose a mode',
    '<div class="eventList">' +
      [['Battle'], ['Race', 'No rivals']]
        .map(
          (column) =>
            '<div>' +
            column
              .map(
                (title) =>
                  '<h3>' + title + '</h3>' + groups[title].map((id) => button(id, eventLabel(id))).join(''),
              )
              .join('') +
            '</div>',
        )
        .join('') +
      '</div>',
  )
  for (const key of formats) {
    $(key).setAttribute('aria-pressed', String(key === eventId))
    click(key, () => {
      format(key)
      if (allowedMaps().length > 1) pickMap()
      else close()
    })
  }
  $(eventId).focus()
}
click('pickEvent', pickEvent)
// Every Tron:GP grid has eight bikes, however many are people.
const rivals = (i: number) => (eventId === 'gp' && i < 4 ? '7 BOTS' : modes[i])
function choose(i: number) {
  mode = i
  showMap()
  if (applyColours(mode >= 4) && view) view.menu()
  $('pickEvent').dataset.event = eventId
  $('pickEvent').innerHTML = eventLabel(eventId) + icon('down')
  $('pickEvent').setAttribute('aria-label', 'Choose mode. Selected ' + events[eventId][0])
  $('play').querySelector('span')!.textContent = mode === 5 ? 'Open room' : mode === 4 ? 'Find players' : 'Play'
  $('select').innerHTML = '<small>Rivals</small><strong>' + rivals(mode) + '</strong>' + icon('down')
  show('mode', mode !== 1)
}
format(formats.find((f) => f === localStorage.format) ?? 'lives')
function muteIcon() {
  $('sound').innerHTML = icon(audio.enabled ? 'volume' : 'muted')
  $('sound').title = audio.enabled ? 'Mute sound' : 'Enable sound'
  $('sound').setAttribute('aria-label', $('sound').title)
}
muteIcon()
async function init() {
  await document.fonts.load('900 30px Orbitron')
  view = new View()
  setSteady(
    steadyCamera(localStorage.getItem('steadyCamera'), matchMedia('(prefers-reduced-motion: reduce)').matches),
  )
  setLighting(localStorage.lighting === 'night')
  show('loading', false)
  view.warm()
  view.renderer.domElement.addEventListener('webglcontextrestored', () => {
    view.resize()
    if (!game) view.menu()
  })
  if (import.meta.env.MODE === 'portable') return
  const code = inviteCode(location.search)
  const visit = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type
  const saved = visit === 'reload' || visit === 'back_forward' ? savedSeat(sessionStorage) : undefined
  if (saved && (!code || saved.code === code)) connect(saved, true)
  else if (code) connect({ type: 'join', code })
}
init().catch((err) => {
  console.error(err)
  $('loading').innerText = 'Unable to start. Enable hardware acceleration and WebGL 2, then refresh.'
})
import { Prediction, teamCount, type Lobby } from './network'
const panel = $('dialog') as HTMLDialogElement
const radar = ($('radar') as HTMLCanvasElement).getContext('2d')!
let game: Game | undefined,
  player = 0,
  angle = 0.62,
  keys = 0,
  paused = false,
  resolution = new Resolution()
let socket: WebSocket | HostedRoom | undefined, predict: Prediction | undefined
let lastFrame = 0,
  accumulator = 0,
  animation = 0,
  frames: number[] = [],
  reportTime = 0
let resumed = false
let tapBoost = false,
  lastMapTick = -2
let lastCount = 0,
  lastBoost = false,
  lastAlive = 0,
  lastStatus = ''
const isInspect = () => !$('studio').hidden
function button(id: string, label: string, primary = false) {
  return '<button id="' + id + '" class="' + (primary ? 'primary' : '') + '">' + label + '</button>'
}
function open(title: string, content: string) {
  panel.scrollTop = 0
  $('caption').textContent = title
  $('content').innerHTML = content
  if (!panel.open) panel.showModal()
  else if (!identity.open) $('close').focus({ preventScroll: true })
}
function close() {
  panel.close()
  paused = false
  lastFrame = 0
}
let ticket: { type: 'resume'; code: string; ticket: string } | undefined
let retry = 0,
  reconnectUntil = 0,
  ping = 0,
  pingTimer = 0
// The site can be hosted apart from the game server. A free server sleeps when
// nobody plays, so wake it while the player is still in the menu.
const server = import.meta.env.VITE_ROOMS || location.origin
const WAKE_MS = 90000
if (server !== location.origin) void fetch(server, { method: 'HEAD', mode: 'no-cors' }).catch(() => {})
function clearTicket() {
  ticket = undefined
  sessionStorage.removeItem('reservedSeat')
}
function reserveSeat(data: { code: string; ticket: string }) {
  reconnectUntil = 0
  ticket = { type: 'resume', code: data.code, ticket: data.ticket }
  sessionStorage.setItem('reservedSeat', JSON.stringify(ticket))
}
function disconnect() {
  activeLobby = undefined
  clearTimeout(retry)
  clearInterval(pingTimer)
  clearTicket()
  ping = reconnectUntil = 0
  send({ type: 'leave' })
  const ws = socket
  socket = undefined
  predict = undefined
  if (ws) {
    ws.onopen = null
    ws.onclose = null
    ws.onmessage = null
    ws.close()
  }
}
function home() {
  identity.close()
  stopReview(false)
  historyBuffer = undefined
  cancelAnimationFrame(animation)
  game = undefined
  lesson = undefined
  matchTimes = undefined
  trial = undefined
  series = undefined
  disconnect()
  audio.motor(0)
  show('home')
  show('hud', false)
  show('studio', false)
  show('fps', false)
  close()
  keys = 0
  applyColours(mode >= 4)
  showMap()
  view.scale = 1
  view.resize()
  view.menu()
  if (location.search) history.replaceState(null, '', location.pathname)
}
let resultsAt = 0,
  skipping = false
// A local rider with no way back in need not watch bots finish the round.
function canSkip(g: Game | undefined) {
  if (!g || socket || trial || g.status !== 'race' || g.practice) return false
  const b = g.bikes[player]
  return !b.alive && !b.respawn
}
function dismiss() {
  // Riders are still mashing keys as the result appears.
  if (game?.status === 'over' && performance.now() - resultsAt < 700) return
  if (reconnectUntil || (socket && !game) || game?.status === 'over') home()
  else close()
}
panel.oncancel = (e) => {
  e.preventDefault()
  if (!activeLobby) dismiss()
}
// After a few cancelled Escapes Chrome closes the dialog regardless, leaving no
// way back to the lobby or the results. Stop the key before it gets that far.
panel.onkeydown = (e) => {
  if (e.key !== 'Escape') return
  if (activeLobby || (game?.status === 'over' && performance.now() - resultsAt < 700)) e.preventDefault()
}
// Only an explicit button leaves a room, or gives up the seat for a rematch.
panel.onclick = (e) => {
  if (e.target === panel && !activeLobby && game?.status !== 'over') dismiss()
}
click('close', dismiss)
const goals = new RiderGoals()
$('records')?.addEventListener('click', () => {
  open('Records', goals.records() + button('backToHome', 'Done', true))
  click('backToHome', close)
})
const rules: Record<keyof typeof events, string> = {
  blade:
    'Six rounds, one life each. Teams swap roles every round. Runners cross the bridge. Defenders jump over it from the ramps and leave a wall of light for four seconds. Safe points protect runners. Get across to win missiles: drop down, aim at a defender for two seconds, then press Space, F or click. Runners ride at 80 km/h. Defenders, and runners who have crossed, ride at 120. Fell off? Ride a ramp back up.',
  gp: 'Eight bikes, no lethal trails. Finish in the top 3 to open the next track. Bots get quicker as you go. Brake in a straight line before the bend, then accelerate out of it. The gravel and the barrier only cost you speed. Every rider brings their own unlocked tracks to a room.',
  parkour:
    'Hold the throttle and aim for the centre of each landing. Use boost to clear long gaps. Line up the next platform before you launch.',
  lives:
    'You have three lives. After a crash you return in three seconds with one second of protection. The last team with lives wins. You can stop, but not hide: eight seconds parked costs a life.',
  classic:
    'One life per round. Keep at least one teammate riding. Win three rounds to take the match. Eight seconds parked knocks you out.',
  sumo: 'Push rivals out of the blue dome. You can leave and come back. The centre of your bike must be inside when time runs out. If everyone is outside, the closest bike wins. Each new dome gets smaller. Trails are safe. Amber arrows warn of a side or rear hit.',
  ctf: 'Ride through the other team’s flag. Bring it back while your own flag is home. Touch a dropped team flag to recover it, or wait 12 seconds. First to three captures or ahead at three minutes wins.',
  death:
    'The first bike to finish wins for its team. Choose the fast left bank or the winding low road, cross over, then aim for the moving openings. Hold the throttle and boost straight over the gap on the left, or take the longer right road. Weave through the combat arena and sprint to the chequered line. A crash sends you back to the last checkpoint.',
  race: 'Follow the green gates through three laps. Trails turn on after four seconds. Dodge the striped barriers. After a crash you return at your last gate. The first rider through all 24 gates wins for their team.',
  practice:
    'Explore on your own. Boost up a ramp to jump. Your own trail can still break your bike. For a safe trail, choose Learn to ride.',
}
click('rules', () => {
  const selected = mode === 1 ? 'practice' : eventId
  const order = [selected, ...Object.keys(rules).filter((id) => id !== selected)] as (keyof typeof events)[]
  open(
    'How to play',
    '<div class="ruleBook">' +
      order
        .map(
          (key, i) =>
            '<details ' +
            (i === 0 ? 'open' : '') +
            '><summary>' +
            events[key][0] +
            '</summary><p>' +
            rules[key] +
            '</p>' +
            (key === 'sumo' || key === 'practice' || key === 'blade' || key === 'parkour' || key === 'gp'
              ? ''
              : '<p>Avoid solid trails, including your own. They fade after four seconds. Dashed teammate trails are safe.</p>') +
            (key === 'race' || key === 'death' || key === 'ctf'
              ? '<p>After a crash, wait three seconds. You can cross trails for one second after you return. You cannot take a flag while protected.</p>'
              : '') +
            '</details>',
        )
        .join('') +
      '</div>' +
      button('tryLesson', icon('learn') + 'Learn to ride', true) +
      button('allControls', icon('keyboard') + 'All controls'),
  )
  click('tryLesson', learn)
  click('allControls', controls)
})
const bindings = [
  ['W / S or ↑ / ↓', 'Throttle / brake'],
  ['A / D or ← / →', 'Steer left / right'],
  ['Brake + steer', 'Drift'],
  ['S in Sumo', 'Stop, press again to reverse'],
  ['W + S in Sumo', 'Hold brake'],
  ['Shift', 'Boost for 0.8 s'],
  ['W / S in air', 'Pitch down / up'],
  ['C', 'Toggle camera'],
  ['Q / E', 'Glance left / right'],
  ['Space', 'Look behind (fires when you have missiles)'],
  ['Tab', 'Hold for standings'],
  ['F or click', 'Fire a missile in Blade Run'],
  ['R', 'Switch spectator'],
  ['Enter', 'Skip to the result once you are out'],
  ['P', 'Performance stats'],
  ['Esc', 'Pause / match menu'],
]
function controls() {
  open(
    'Controls',
    '<p>Hold W or ↑ to accelerate up to 250 km/h. Brake while steering to drift. On a touchscreen, hold Go, tap the arrows to steer and use Brake to slow down. Tap Boost for a burst of speed. Tap the camera to change the view.</p>' +
      bindings
        .map(([key, label]) => '<div class="row"><span>' + label + '</span><kbd>' + key + '</kbd></div>')
        .join(''),
  )
}
click('sound', () => {
  audio.toggle()
  muteIcon()
  audio.fx(580, 740)
})
if (!document.fullscreenEnabled) show('full', false)
click('full', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    open('Full screen', '<p>Open the game directly in a browser tab to use full screen.</p>')
  }
})
function setLighting(night: boolean) {
  localStorage.lighting = night ? 'night' : 'dusk'
  skyLight.value = view.uniforms.night.value = Number(night)
  if (!game) view.menu()
  else if (paused) view.draw(game, player, 0)
}
const tests = [
  ['benchmark', '4v4 combat', 'combat'],
  ['testSumo', 'Sumo · 8 riders', 'sumo'],
  ['testCtf', names.ctf, 'ctf'],
  ['testRace', names.race, 'race'],
] as const
type Scene = (typeof tests)[number][2]
function sceneTitle(g: Game) {
  return g.objective ? names[g.objective.kind] : g.sumo ? 'Sumo' : '4v4'
}
function setSteady(on: boolean) {
  view.steady = on
  document.body.classList.toggle('steady', on)
}
function settings() {
  open(
    'Settings',
    `
 <label class="row">Graphics<select id="preset"><option value="auto">Adaptive • 60 FPS</option><option value="low">Performance</option><option value="high">High</option></select></label>
 <label class="row">Arena light<select id="sky"><option value="dusk">Dusk</option><option value="night">Midnight</option></select></label>
 <label class="row">Default camera<select id="camera"><option value="chase">Third person</option><option value="first">First person</option></select></label>
 <label class="row">Steady camera · less motion<input type="checkbox" id="steadyCamera"></label>
 <label class="row">Sumo collision warnings<input type="checkbox" id="warnings"></label>
 <label class="row">Show performance stats<input type="checkbox" id="stats"></label>
 <label class="row">Sound effects<input type="checkbox" id="audio"></label>
 <p>Adaptive mode adjusts resolution to keep frame times near 16.7 ms. Press P during a ride to see the current reading.</p>
 ${game ? '' : '<div class="testButtons">' + tests.map(([id, title]) => button(id, '<span><small>30s test</small>' + title + '</span>')).join('') + '</div>' + button('benchAll', 'Run all four tests · 2 min')}`,
  )
  if (!game) click('benchAll', runAll)
  if (!game) for (const [id, , scene] of tests) click(id, () => runTrial(scene))
  const preset = $('preset') as HTMLSelectElement,
    cam = $('camera') as HTMLSelectElement,
    stats = $('stats') as HTMLInputElement,
    sound = $('audio') as HTMLInputElement
  const sky = $('sky') as HTMLSelectElement
  sky.value = localStorage.lighting ?? 'dusk'
  sky.onchange = () => setLighting(sky.value === 'night')
  preset.value = localStorage.quality || 'auto'
  cam.value = localStorage.camera || 'chase'
  const steady = $('steadyCamera') as HTMLInputElement
  steady.checked = view.steady
  steady.onchange = () => {
    localStorage.steadyCamera = steady.checked ? 'on' : 'off'
    setSteady(steady.checked)
  }
  const warnings = $('warnings') as HTMLInputElement
  warnings.checked = warnRams
  warnings.onchange = () => {
    warnRams = warnings.checked
    localStorage.ramWarning = warnRams ? 'on' : 'off'
  }
  stats.checked = localStorage.stats === 'yes'
  sound.checked = audio.enabled
  preset.onchange = () => {
    localStorage.quality = preset.value
    if (game) setScale()
  }
  cam.onchange = () => {
    localStorage.camera = cam.value
    view.first = cam.value === 'first'
  }
  stats.onchange = () => {
    localStorage.stats = stats.checked ? 'yes' : 'no'
    show('fps', !!game && stats.checked)
  }
  sound.onchange = () => {
    audio.toggle()
    muteIcon()
  }
}
click('settings', settings)
const opponents = modes.map((_, index) => index).filter((index) => index !== 1)
click('select', () => {
  const options = opponents.filter((i) => eventId !== 'gp' || !i || i > 3)
  open('Who are your rivals?', options.map((i) => button('mode' + i, icon(symbols[i]) + rivals(i))).join(''))
  options.forEach((i) =>
    click('mode' + i, () => {
      choose(i)
      close()
    }),
  )
  $('mode' + mode)?.classList.add('selected')
})
// Draw only when dragged. The bike is also accessible from the View bike button.
const turntable = $('turntable')
let spin: { x: number; start: number; pointer: number } | undefined
let dragFrame = 0
turntable.onpointerdown = (e) => {
  if (!view || spin || e.button !== 0) return
  spin = { x: e.clientX, start: view.garageAngle, pointer: e.pointerId }
  turntable.setPointerCapture(e.pointerId)
}
turntable.onpointermove = (e) => {
  if (!spin || spin.pointer !== e.pointerId) return
  const delta = e.clientX - spin.x
  if (Math.abs(delta) < 4 && spin.start === view.garageAngle) return
  view.garageAngle = spin.start + delta * 0.011
  if (!dragFrame)
    dragFrame = requestAnimationFrame(() => {
      dragFrame = 0
      if (!game && !$('home').hidden) view.menu()
    })
}
turntable.onpointerup = (e) => {
  if (spin?.pointer === e.pointerId && Math.abs(e.clientX - spin.x) < 4 && spin.start === view.garageAngle)
    $('inspect').click()
}
turntable.onlostpointercapture = () => {
  spin = undefined
}
click('inspect', () => {
  show('home', false)
  show('studio')
  angle = view.garageAngle
  view.inspect(angle)
})
click('back', home)
click('spinL', () => view.inspect((angle -= 0.47)))
click('spinR', () => view.inspect((angle += 0.47)))
let drag: number | null = null
$('studio').onpointerdown = (e) => {
  if ((e.target as HTMLElement).closest('button')) return
  drag = e.clientX
  $('studio').setPointerCapture(e.pointerId)
}
$('studio').onpointermove = (e) => {
  if (drag !== null) {
    angle += (e.clientX - drag) * 0.011
    drag = e.clientX
    view.inspect(angle)
  }
}
$('studio').onlostpointercapture = () => (drag = null)
window.onresize = () => {
  if (!view) return
  view.resize()
  if (!game) isInspect() ? view.inspect(angle) : view.menu()
  else if (reviewing) drawReview(0, true)
  else if (paused) view.draw(game, player, 0)
}
type SceneReport = ReturnType<typeof reportData> & NonNullable<ReturnType<Trial['report']>>
let series: SceneReport[] | undefined
let roundTrips = new RoundTrips()
function runAll() {
  series = []
  runTrial(tests[0][2])
}
function runTrial(scene: Scene) {
  trial = new Trial()
  const format = scene === 'ctf' || scene === 'race' ? scene : undefined
  start(8, 0, scene === 'combat', scene === 'sumo' ? 4 : 0, format)
  if (scene !== 'combat') game!.bikes[0].bot = true
  view.first = false
  show('fps')
}
function reportButton() {
  return localStorage.stats === 'yes' && matchTimes?.samples.length
    ? button('saveReport', 'Save frame times')
    : ''
}
function reportData(t: Trial | undefined) {
  // No machine identifiers or room details. The download stays on this device.
  const dome = !!game?.sumo
  const mode =
    t === matchTimes
      ? (socket ? 'Online ' : 'Local ') + game!.bikes.length + ' riders'
      : sceneTitle(game!) + ' test'
  const rules = game?.objective
    ? names[game.objective.kind]
    : dome
      ? 'Sumo'
      : game?.practice
        ? 'Free Ride'
        : game?.threeLives
          ? 'Three Lives'
          : 'Elimination'
  const teams = game?.practice ? 1 : teamCount(game!)
  return {
    version: '0.12',
    map: game?.mapId,
    mode,
    rules,
    teams,
    viewport: [innerWidth, innerHeight],
    pixelRatio: devicePixelRatio,
    graphics: profile(),
    lighting: localStorage.lighting,
    browser: /Firefox\//.test(navigator.userAgent)
      ? 'Firefox'
      : /Edg\//.test(navigator.userAgent)
        ? 'Edge'
        : /Chrom(e|ium)\//.test(navigator.userAgent)
          ? 'Chromium'
          : /Safari\//.test(navigator.userAgent)
            ? 'Safari'
            : 'Other',
    network: socket ? { roundTripMs: ping, ...roundTrips.report() } : undefined,
  }
}
function bindSaveReport(t: Trial | undefined, metadata = reportData(t)) {
  if (!t || !$('saveReport')) return
  click('saveReport', () => {
    const report = t.report()
    if (!report) return
    const data = {
      ...metadata,
      ...report,
    }
    downloadReport(data)
  })
}
function downloadReport(data: object) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  a.download = 'tron-3d-frames.json'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
function finishTrial(t: Trial) {
  if (series) {
    const report = t.report()
    if (!report) {
      home()
      open('Test interrupted', '<p>Keep this tab visible during the test.</p>' + button('options', 'Settings'))
      click('options', settings)
      return
    }
    series.push({ ...reportData(t), ...report })
    if (series.length < tests.length) return runTrial(tests[series.length][2])
    const complete = series
    home()
    const rows = complete
      .map(
        (s, i) =>
          '<tr><td>' +
          tests[i][1] +
          '</td><td>' +
          s.average.toFixed(1) +
          '</td><td>' +
          s.low.toFixed(1) +
          '</td><td>' +
          s.p95.toFixed(1) +
          '</td></tr>',
      )
      .join('')
    open(
      'Performance',
      '<table class="standings"><thead><tr><th>SCENE</th><th>FPS</th><th>1% LOW</th><th>P95 MS</th></tr></thead><tbody>' +
        rows +
        '</tbody></table>' +
        '<p>The 60 FPS target allows 16.7 ms per frame. P95 shows how long 95% of frames took or less.</p>' +
        button('saveReport', 'Save all frame times', true) +
        button('repeat', 'Run again') +
        button('options', 'Settings') +
        button('done', 'Main menu'),
    )
    click('repeat', runAll)
    click('saveReport', () => downloadReport({ scenes: complete }))
    click('options', settings)
    click('done', close)
    return
  }
  const scene =
    game!.objective?.kind === 'race'
      ? 'race'
      : game!.objective?.kind === 'ctf'
        ? 'ctf'
        : game!.sumo
          ? 'sumo'
          : 'combat'
  const title = sceneTitle(game!)
  const html = benchmarkReport(t, title)
  // Capture performance metadata before returning to the showroom.
  const metadata = reportData(t)
  home()
  open((scene === 'ctf' ? 'CTF' : scene === 'race' ? 'Circuit' : title) + ' performance', html)
  bindSaveReport(t, metadata)
  click('repeat', () => runTrial(scene))
  click('options', settings)
  click('done', close)
}
// The optional lesson never joins a room or changes the player's preferred rules.
let lesson: FirstRide | undefined
const coach = document.createElement('div')
coach.id = 'rideCoach'
coach.hidden = true
coach.setAttribute('role', 'status')
coach.setAttribute('aria-atomic', 'true')
coach.innerHTML = '<span id="rideStage"></span><strong id="rideAction"></strong><span id="rideTip"></span>'
const crashNote = document.createElement('div')
crashNote.id = 'crashTip'
crashNote.hidden = true
crashNote.setAttribute('role', 'status')
$('hud').append(coach, crashNote)
function learn() {
  if (!view || socket) return
  start(1, 0, false, 0, undefined, undefined, true)
}
if ($('learn')) click('learn', learn)
function lessonMenu(finished = false) {
  paused = true
  clearKeys()
  audio.motor(0)
  open(
    finished ? 'Ready to ride' : 'Practice paused',
    (finished
      ? '<p>You can turn, brake and boost. In 3 Lives, dodge solid trails, even your own.</p>' +
        '<div id="lessonRecap"><span>Solid trail · dodge it</span><span>Dashed trail · safe to cross</span></div>' +
        button('rookie', 'Play 3 Lives vs Rookie', true)
      : '') +
      button('resume', finished ? 'Keep practising' : 'Resume', !finished) +
      (finished ? '' : button('rookie', 'Skip to 3 Lives vs Rookie')) +
      button('restart', 'Restart lesson') +
      (finished ? '' : button('options', 'Settings')) +
      button('quit', 'Main menu'),
  )
  click('resume', close)
  click('restart', learn)
  click('quit', home)
  if (!finished) click('options', settings)
  click('rookie', () => {
    start(2, 0, true)
    game!.skill = 0
  })
}
let coachState = -1
function updateCoach(g: Game) {
  if (lesson) {
    const touch = document.body.classList.contains('touch')
    const state = lesson.step + Number(touch) * 8 + Number(lesson.complete) * 16 + Number(g.bikes[0].air) * 32
    if (state === coachState) return
    coachState = state
    const cue = rideSteps[lesson.step]
    text(
      'rideStage',
      cue ? 'First ride · ' + (lesson.step + 1) + ' of ' + rideSteps.length : 'First ride · 4 of 4 ✓',
    )
    text(
      'rideAction',
      cue ? (touch ? cue.touch : cue.keys) : lesson.complete ? 'Safe practice' : 'Boost active!',
    )
    text(
      'rideTip',
      cue
        ? lesson.step === 2 && g.bikes[0].air
          ? 'Try it when you land.'
          : cue.tip
        : lesson.complete
          ? 'Your trail is safe here.'
          : 'You did it!',
    )
  } else if (
    !g.bikes[player].alive &&
    (g.practice ||
      g.bikes[player].respawn ||
      g.crashes.some((c) => c.victim === player && g.elapsed - c.at < 300))
  ) {
    const tip = crashTip(g, player)
    if (crashNote.textContent !== tip) {
      crashNote.textContent = tip
      crashNote.hidden = !tip
    }
  } else if (!crashNote.hidden) {
    crashNote.hidden = true
    crashNote.textContent = ''
  }
}
function restartLocal(g: Game) {
  start(g.bikes.length, 0, g.threeLives, g.sumo?.teams, g.objective?.kind, undefined, false, g.mapId)
}
function menu() {
  if (lesson) return lessonMenu()
  if (trial) {
    home()
    return
  }
  if (!game || reconnectUntil || game.status === 'over') return
  paused = !socket
  clearKeys()
  audio.motor(0)
  open(
    paused ? 'Paused' : 'Match menu',
    (paused ? '' : '<p>The online match continues while this menu is open.</p>') +
      goals.summary(game, player) +
      button('resume', 'Resume', true) +
      (paused ? reviewButton() : '') +
      (paused ? button('restart', 'Restart match') : '') +
      reportButton() +
      button('allControls', 'Controls') +
      button('options', 'Settings') +
      button('quit', 'Leave match'),
  )
  bindSaveReport(matchTimes)
  bindReview()
  click('allControls', controls)
  click('resume', close)
  click('quit', home)
  click('options', settings)
  if (paused) click('restart', () => restartLocal(game!))
}
click('pause', menu)
click('callout', () => game && view.nextRider(game, player))
click('skip', () => (skipping = canSkip(game)))
const rideInput = mountTouch(
  $('hud'),
  () => !!game && !trial && !reviewing && !panel.open && !identity.open,
  () => {
    view.first = !view.first
  },
  (mask) => {
    lesson?.press(mask & ~keys)
    if (mask & Key.boost && !(keys & Key.boost)) tapBoost = true
    keys = mask
    updateKeys()
  },
)
function updateKeys() {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'key', keys }))
}
function clearKeys() {
  view.glance = 0
  view.rear = false
  show('board', false)
  tapBoost = false
  rideInput.reset()
  lesson?.clear()
}
const keyMap: Record<string, number> = {
  KeyW: Key.gas,
  KeyA: Key.left,
  KeyS: Key.brake,
  KeyD: Key.right,
  ShiftLeft: Key.boost,
  ShiftRight: Key.boost,
  ArrowUp: 1,
  ArrowLeft: 4,
  ArrowDown: 2,
  ArrowRight: 8,
  KeyF: Key.fire,
}
window.onkeydown = (e) => {
  if (identity.open) return
  if (reviewing) {
    if (e.repeat || e.metaKey || e.altKey || e.ctrlKey) return
    if (e.code === 'Escape') stopReview(true)
    if (e.code === 'Space') {
      e.preventDefault()
      $('toggleReplay').click()
    }
    if (e.code === 'KeyC') $('angle').click()
    if (e.code === 'KeyR') $('follow').click()
    return
  }
  if (game && !panel.open && (e.code === 'Tab' || e.code === 'Space')) e.preventDefault()
  if (!view || panel.open || e.metaKey || e.ctrlKey || e.altKey) return
  // A throttle held since the lobby only sends repeats.
  if (e.repeat && !(game && keyMap[e.code])) return
  if (isInspect()) {
    if (e.key === 'Escape') home()
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      view.inspect((angle += e.key === 'ArrowLeft' ? -0.33 : 0.33))
    return
  }
  if (!game) {
    if (e.key === 'Enter' && e.target === document.body) play()
    return
  }
  if (e.code === 'Escape') {
    e.preventDefault()
    menu()
    return
  }
  if (trial) return
  if (e.code === 'Tab') {
    e.preventDefault()
    show('board')
    $('board').innerHTML = board(game, player, matchNames)
  }
  if (e.code === 'Space') {
    e.preventDefault()
    // With missiles, the big key fires instead of looking back.
    if (armedNow()) rideInput.hold('Space', Key.fire)
    else view.rear = true
  }
  if (e.code === 'KeyQ') view.glance = -1
  if (e.code === 'KeyE') view.glance = 1
  if (e.code === 'KeyR') view.nextRider(game, player)
  if (e.code === 'KeyC') view.first = !view.first
  if (e.code === 'Enter' && canSkip(game)) skipping = true
  if (e.code === 'KeyP') {
    localStorage.stats = localStorage.stats === 'yes' ? 'no' : 'yes'
    show('fps', localStorage.stats === 'yes')
  }
  if (keyMap[e.code]) {
    e.preventDefault()
    rideInput.hold(e.code, keyMap[e.code])
  }
}
const armedNow = () => document.body.classList.contains('armed')
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || e.button || !game || panel.open || !armedNow()) return
  if (!(e.target as HTMLElement).closest('button')) rideInput.hold('mouse', Key.fire)
})
window.addEventListener('pointerup', () => rideInput.hold('mouse', 0))
window.onkeyup = (e) => {
  if (identity.open) return
  if (!view) return
  if (e.code === 'Tab') show('board', false)
  if (e.code === 'Space') {
    view.rear = false
    rideInput.hold('Space', 0)
  }
  if ((e.code === 'KeyQ' && view.glance < 0) || (e.code === 'KeyE' && view.glance > 0)) view.glance = 0
  if (keyMap[e.code]) rideInput.hold(e.code, 0)
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && view && game) clearKeys()
})
window.onblur = () => {
  if (!view) return
  lastFrame = 0
  clearKeys()
  if (reviewing) {
    setRolling(false)
    return
  }
  if (game && !panel.open && !socket) menu()
}
function setScale() {
  const q = localStorage.quality
  view.scale = q === 'low' ? 0.65 : q === 'high' ? 1 : resolution.scale
  view.resize()
}
function start(
  count: number,
  id = 0,
  lives = threeLives,
  teams = 0,
  format?: Format,
  riders?: string[],
  tutorial = false,
  mapId?: MapId,
) {
  identity.close()
  activeLobby = undefined
  matchNames = socket
    ? (riders ?? []).map((name, seat) => visibleName(name, seat, id, hideOthers))
    : Array.from({ length: count }, (_, i) => (i === id ? myName : ''))
  close()
  cancelAnimationFrame(animation)
  view.reset = true
  lastCrash = -1
  lastFeed = ''
  $('events').replaceChildren()
  player = id
  goals.reset()
  applyColours(!!socket)
  historyBuffer = new Replay(count)
  matchTimes = trial ? undefined : new Trial()
  roundTrips = new RoundTrips()
  game = new Game(
    count,
    !socket,
    lives,
    teams,
    trial ? (teams ? SUMO_TEST_SEED : TEST_SEED) : undefined,
    format,
    mapId,
  )
  skipping = false
  lesson = tutorial ? new FirstRide(game) : undefined
  coach.hidden = !tutorial
  coachState = -1
  crashNote.hidden = true
  crashNote.textContent = ''
  loggedDome = -1
  lastGate = 0
  lastFlags = [-1, -1]
  loggedImpact = 0
  lastBeep = -1
  previousImpact = 0
  show('objectiveHud', !!format)
  show('notice', false)
  lastObjective = ''
  document.body.classList.remove('armed')
  noticeUntil = 0
  show('domeHud', !!teams)
  show('approach', !!teams)
  show('normalScore', !teams && !tutorial)
  $('hud').classList.toggle('sumoMode', !!teams)
  // A Tron:GP track sets its own level. Otherwise it follows recent results.
  if (!socket && !trial && format !== 'gp') game.skill = botLevel(localStorage, modeOf(game))
  audio.unlock()
  view.first = localStorage.camera === 'first'
  show('home', false)
  show('hud')
  show('fps', localStorage.stats === 'yes')
  $('hud').style.setProperty('--team', teamRGB[game.bikes[id].team])
  $('fps').textContent = 'Measuring…'
  show('blue', count > 1 && format !== 'gp')
  show('orange', count > 1 && format !== 'gp')
  show('stock', game.threeLives)
  $('pips').style.setProperty('--team', teamRGB[game.bikes[id].team])
  // Keep held keys through a dropped connection. Key repeats are ignored, so
  // clearing them here would leave a rider coasting with the throttle down.
  if (resumed) updateKeys()
  else clearKeys()
  lastFrame = reportTime = accumulator = 0
  frames = []
  resolution = new Resolution(Number(localStorage.getItem('renderScale') ?? NaN))
  setScale()
  lastMapTick = -2
  lastAlive = count
  lastCount = 0
  lastBoost = false
  lastStatus = ''
  animation = requestAnimationFrame(frame)
}
function play() {
  if (!view) return
  audio.unlock()
  audio.fx(390, 740)
  if (sumo && mode !== 1) return setupSumo()
  if (mode < 4)
    start(
      objective === 'gp' ? 8 : [2, 1, 4, 8][mode],
      0,
      threeLives,
      0,
      mode === 1 ? undefined : objective,
      undefined,
      false,
      selectedMap,
    )
  else connectMenu(mode === 5)
}
click('play', play)
show('friends', import.meta.env.MODE !== 'portable')
click('friends', friends)
function stats(delta: number) {
  frames.push(delta)
  reportTime += delta
  if (reportTime < 1000) return
  const avg = reportTime / frames.length
  frames.sort((a, b) => a - b)
  const p95 = frames[Math.floor(frames.length * 0.95)]
  $('fps').textContent =
    Math.round(1000 / avg) +
    ' FPS · ' +
    avg.toFixed(1) +
    ' ms · p95 ' +
    p95.toFixed(1) +
    ' ms · ' +
    view.renderer.domElement.width +
    'px' +
    (socket && ping ? ' · ' + ping + 'ms RTT' : '')
  if (profile() === 'auto' && resolution.observe(avg, p95)) {
    setScale()
    // Start the next match at the level this device has already settled on.
    if (!resolution.capped) localStorage.setItem('renderScale', String(resolution.scale))
  }
  frames = []
  reportTime = 0
}
function map(g: Game) {
  const ctx = radar
  ctx.clearRect(0, 0, 280, 280)
  ctx.save()
  ctx.translate(140, 140)
  const me = g.bikes[view.following] ?? g.bikes[player]
  ctx.rotate(-Math.PI / 2 - Math.atan2(me.d.z, me.d.x))
  // Frame the rider and the whole safe zone together. At the smallest
  // diameter, a full-arena map would make the dome smaller than a rider dot.
  const zone = g.sumo
  const dx = zone ? zone.x - me.p.x : 0,
    dz = zone ? zone.z - me.p.z : 0
  const parkour = g.objective?.kind === 'parkour',
    blade = g.objective?.kind === 'blade',
    gp = g.objective?.kind === 'gp'
  const death = g.objective?.kind === 'death' || parkour
  const centerX = gp
      ? me.p.x + me.d.x * 62
      : blade
        ? me.p.x + me.d.x * 40
        : death
          ? me.p.x + 48
          : zone
            ? me.p.x + dx * 0.62
            : 0,
    centerZ = gp
      ? me.p.z + me.d.z * 62
      : blade
        ? me.p.z * 0.56
        : parkour
          ? me.p.z
          : death
            ? me.p.z * 0.45
            : zone
              ? me.p.z + dz * 0.62
              : 0
  const range =
    blade || gp
      ? 150
      : death
        ? 111
        : zone
          ? Math.max(
              12,
              zone.radius * 1.29,
              0.67 * Math.hypot(dx, dz) + 9,
              zone.radius + 0.39 * Math.hypot(dx, dz) + 4,
            )
          : g.objective?.kind === 'race'
            ? OUTER + 5
            : RIM
  const scale = 129 / range
  ctx.scale(scale, scale)
  ctx.translate(-centerX, -centerZ)
  ctx.strokeStyle = '#ffffff38'
  ctx.lineWidth = 1 / scale
  ctx.beginPath()
  if (!death && !blade && !gp) ctx.arc(0, 0, g.sumo ? DECK_RADIUS : FLOOR, 0, Math.PI * 2)
  ctx.stroke()
  if (g.sumo) {
    const d = g.sumo
    ctx.beginPath()
    ctx.arc(d.x, d.z, d.radius, 0, Math.PI * 2)
    ctx.fillStyle = '#269dff60'
    ctx.fill()
    ctx.strokeStyle = d.deadline - g.tick <= 180 ? '#ff5956' : '#61cfff'
    ctx.lineWidth = 3 / scale
    ctx.stroke()
  } else if (g.objective?.kind === 'race') {
    ctx.beginPath()
    ctx.arc(0, 0, INNER, 0, Math.PI * 2)
    ctx.stroke()
    const line = (a: number, r: number, end: number, color: string, width: number) => {
      ctx.lineWidth = width / scale
      ctx.strokeStyle = color
      ctx.beginPath()
      ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
      ctx.lineTo(Math.cos(a) * end, Math.sin(a) * end)
      ctx.stroke()
    }
    for (let j = 0; j < SECTORS; j++) line(j * ARC, INNER, OUTER, '#ffffff41', 1)
    line(((g.objective.passed[me.id] + 1) % SECTORS) * ARC, INNER, OUTER, '#61ffcf', 5)
    for (const w of barriers) line(w.a, w.lo, w.hi, '#ff9e38', 5)
  } else if (!death && !blade && !gp)
    for (const radius of [PIT, LIP]) {
      ctx.beginPath()
      ctx.ellipse(0, 0, radius, radius / ASPECT, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
  if (parkour || blade || gp) routeRadar(ctx, g, centerX)
  else drawMapDetails(ctx, g, centerX)
  for (const b of g.bikes) {
    ctx.strokeStyle = teamRGB[b.team]
    const x = b.p.x - centerX,
      z = b.p.z - centerZ
    if ((zone || death || blade || gp) && x * x + z * z > range * range) {
      if (b.alive) {
        const edge = range / Math.hypot(x, z)
        ctx.beginPath()
        ctx.arc(centerX + x * edge, centerZ + z * edge, 4 / scale, 0, Math.PI * 2)
        ctx.fillStyle = teamRGB[b.team]
        ctx.fill()
      }
      continue
    }
    ctx.setLineDash(me !== b && b.team === me.team ? [6, 5] : [])
    ctx.lineWidth = 2.8 / scale
    ctx.beginPath()
    for (const point of b.trail) ctx.lineTo(point.p.x, point.p.z)
    ctx.stroke()
    if (!b.alive) continue
    ctx.fillStyle = b === me ? 'white' : teamRGB[b.team]
    ctx.beginPath()
    if ((g.sumo || g.objective) && b === me) {
      ctx.save()
      ctx.translate(b.p.x, b.p.z)
      ctx.rotate(Math.atan2(b.d.z, b.d.x))
      ctx.scale(1 / scale, 1 / scale)
      ctx.moveTo(11, 0)
      ctx.lineTo(-7, -7)
      ctx.lineTo(-4, 0)
      ctx.lineTo(-7, 7)
      ctx.closePath()
      ctx.restore()
      ctx.strokeStyle = '#061422'
      ctx.lineWidth = 2 / scale
      ctx.setLineDash([])
      ctx.stroke()
    } else ctx.arc(b.p.x, b.p.z, (b === me ? 8 : 5) / scale, 0, Math.PI * 2)
    ctx.fill()
  }
  if (g.objective?.kind === 'ctf') {
    ctx.setLineDash([])
    for (let team = 0; team < 2; team++) {
      const f = g.objective.flags[team],
        p = flagPosition(g, f)
      ctx.save()
      ctx.strokeStyle = teamRGB[team]
      ctx.lineWidth = 3 / scale
      ctx.beginPath()
      ctx.arc(team ? BASE : -BASE, 0, 15, 0, 2 * Math.PI)
      ctx.stroke()
      ctx.translate(p.x, p.z)
      ctx.rotate(Math.PI / 2 + Math.atan2(me.d.z, me.d.x))
      ctx.scale(1 / scale, 1 / scale)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, -24)
      ctx.lineTo(17, -17)
      ctx.lineTo(0, -10)
      ctx.lineWidth = 4
      ctx.strokeStyle = '#020b18'
      ctx.stroke()
      ctx.fillStyle = teamRGB[team]
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = 'white'
      ctx.stroke()
      ctx.restore()
    }
  }
  ctx.restore()
}
function text(id: string, t: string) {
  const e = $(id)
  if (e.textContent !== t) e.textContent = t
}
function teamScore(g: Game, side: number) {
  return g.threeLives ? g.bikes.reduce((sum, b) => sum + (b.team === side ? b.lives : 0), 0) : g.score[side]
}
let wasRiding = false
let lastCrash = -1
let lastBoard = -1
let lastFeed = ''
function instruments(g: Game) {
  if (!trial) goals.observe(g, player)
  if (g.sumo) sumoHud(g)
  if (!g.objective) text('clock', duration(g.elapsed))
  const recent = g.crashes.at(-1)
  const eventToken = recent ? recent.at + '-' + g.crashes.length : ''
  if (lastFeed !== eventToken) {
    $('events').innerHTML = feed(g, player, matchNames)
    lastFeed = eventToken
  }
  if (!$('board').hidden && (g.tick < lastBoard || g.tick - lastBoard >= 6)) {
    lastBoard = g.tick
    $('board').innerHTML = board(g, player, matchNames)
  }
  const b = g.bikes[player],
    speed = b.alive && g.status === 'race' ? rideSpeed(b, !!g.sumo) : 0
  const status =
    !b.alive || g.status !== 'race'
      ? ''
      : view.rear
        ? 'REAR VIEW'
        : g.sumo && b.v.dot(b.d) < -1
          ? 'REVERSE'
          : !b.air && b.idle > 180
            ? 'MOVE!  ' + Math.ceil((PARK_LIMIT - b.idle) / 60)
            : !b.air && speed < 0.05
              ? 'STOPPED'
              : !b.air && Math.abs(b.slip) > 0.16
                ? 'DRIFT'
                : !b.air && b.keys & 2
                  ? 'BRAKING'
                  : b.air
                    ? 'AIRBORNE'
                    : b.n.y < 0.71
                      ? 'WALL RIDE'
                      : ''
  text('ride', status)
  show('ride', !!status)
  text('speed', String(Math.round(speed * 3.6)).padStart(3, '0'))
  text(
    'boost',
    b.boost
      ? 'BOOST ACTIVE'
      : b.cooldown
        ? 'RECHARGING  ' + (b.cooldown / 60).toFixed(1) + 's'
        : document.body.classList.contains('touch')
          ? 'BOOST READY'
          : 'SHIFT   •   BOOST READY',
  )
  ;($('meter').firstElementChild as HTMLElement).style.width =
    (b.boost ? b.boost / 48 : Math.max(0, 1 - b.cooldown / 300)) * 100 + '%'
  text('blue', String(teamScore(g, 0)))
  text('orange', String(teamScore(g, 1)))
  const team = teamNames[b.team].toUpperCase()
  if (!g.objective)
    text('round', g.practice ? 'FREE RIDE' : g.threeLives ? 'TEAM LIVES' : team + '  /  FIRST TO 3')
  if (g.objective) objectiveHud(g)
  if (g.threeLives) {
    text('stockLabel', b.phase ? 'PROTECTED' : b.lives ? team + '  /  YOU' : 'OUT OF LIVES')
    $('pips').style.width = b.lives * 21 + 'px'
  }
  const countdown = Math.ceil(g.timer / 60),
    ready = g.status === 'ready'
  if (ready && countdown !== lastCount) {
    audio.fx(520, 490)
    lastCount = countdown
  }
  if (lastStatus === 'ready' && g.status === 'race') audio.fx(780, 1200, 0.28)
  const alive = g.bikes.reduce((count, b) => count + Number(b.alive), 0)
  if (lastAlive > alive) {
    // A short buzz on phones, only for the rider's own crash.
    if (wasRiding && !b.alive && !trial) navigator.vibrate?.(120)
    audio.fx(100, 30, 0.6)
    audio.fx(0, 0, 0.6, true)
  }
  lastAlive = alive
  wasRiding = b.alive
  lastStatus = g.status
  if (b.boost && !lastBoost) audio.fx(108, 495, 0.7)
  lastBoost = !!b.boost
  audio.motor(speed, b.air, b.boost > 0, b.slip)
  const hunt = g.objective?.kind === 'blade' ? g.objective : undefined,
    race = g.objective?.kind === 'gp' ? g.objective : undefined
  const call = ready
    ? hunt
      ? (isRunner(b, hunt) ? 'YOU RUN  ·  ' : 'YOU DEFEND  ·  ') + countdown
      : String(countdown)
    : race && (g.status === 'end' || race.done.includes(player))
      ? 'P' + (race.done.indexOf(player) + 1)
      : hunt && b.alive && b.p.y < 1 && g.status === 'race' && lockTime(b, g, hunt) >= LOCK_TIME
        ? document.body.classList.contains('touch')
          ? 'TAP FIRE'
          : 'FIRE!  ·  PRESS SPACE'
        : hunt && g.status === 'end'
          ? g.winner === b.team
            ? 'ROUND WON'
            : 'ROUND LOST'
          : g.status === 'end'
            ? g.practice
              ? 'CRASHED'
              : g.winner === -1
                ? 'DRAW'
                : g.winner === b.team
                  ? g.threeLives || g.sumo || g.objective
                    ? 'VICTORY'
                    : 'ROUND WON'
                  : g.threeLives || g.sumo || g.objective
                    ? 'DEFEAT'
                    : 'ROUND LOST'
            : b.respawn
              ? 'RESPAWN IN ' + Math.ceil(b.respawn / 60)
              : !b.alive
                ? g.sumo && view.following === player
                  ? 'OUTSIDE AT ZERO'
                  : 'WATCHING  ' +
                    callsign(view.following, player, teamCount(g), matchNames) +
                    (document.body.classList.contains('touch') ? '  ·  TAP' : '  ·  R')
                : g.tick < 30
                  ? 'GO'
                  : ''
  text('callout', call)
  show('callout', !g.lesson && !!call)
  show('skip', canSkip(g) && !skipping)
  updateCoach(g)
  // The goal during the countdown, how to ride if the bike then stands still,
  // and the goal again once it moves.
  const parked = ready || (b.alive && !b.air && speed < 0.05)
  const touch = document.body.classList.contains('touch')
  show('hint', !g.lesson && (!!trial || parked || g.tick < 600 || armedNow()))
  text(
    'hint',
    trial
      ? (series ? series.length + 1 + '/4   ·   ' : '') +
          sceneTitle(g).toUpperCase() +
          ' TEST   /   ' +
          Math.ceil(30 - g.tick / 60) +
          (document.body.classList.contains('touch') ? 's   /   PAUSE TO EXIT' : 's   /   ESC TO EXIT')
      : parked && !ready && !armedNow()
        ? touch
          ? 'HOLD GO TO RIDE   /   ARROWS TO STEER'
          : 'HOLD W TO RIDE   /   A D TO STEER   /   SHIFT TO BOOST'
        : g.sumo
          ? 'BE INSIDE THE DOME AT ZERO   /   RAM RIVALS OUT'
          : g.objective?.kind === 'gp'
            ? 'BRAKE BEFORE THE BEND  /  NO TRAILS  /  TOP 3 OPENS THE NEXT TRACK'
            : g.objective?.kind === 'blade'
              ? isRunner(b, g.objective)
                ? g.objective.done.includes(player)
                  ? 'POINT AT A DEFENDER FOR 2 SECONDS  /  THEN SPACE, F OR CLICK TO FIRE'
                  : 'BRAKE FOR LIGHT WALLS  /  GET ACROSS TO WIN MISSILES'
                : 'JUMP THE BRIDGE  /  YOUR LIGHT STOPS RUNNERS'
              : g.objective?.kind === 'parkour'
                ? 'FULL SPEED OVER YELLOW RAMPS  /  DON’T FALL  /  FIRST BIKE WINS'
                : g.objective?.kind === 'death'
                  ? 'DODGE GATES AND PILLARS   /   FIRST BIKE WINS'
                  : g.objective?.kind === 'race'
                    ? '3 LAPS   /   DODGE STRIPED BARRIERS   /   FIRST BIKE WINS'
                    : g.objective
                      ? 'STEAL THEIR FLAG   /   RETURN WITH YOUR FLAG HOME'
                      : g.practice
                        ? 'RIDE UP THE WALL   /   YOUR TRAIL BREAKS YOU'
                        : 'CUT IN FRONT OF RIVALS   /   DON’T TOUCH SOLID TRAILS',
  )
  // The radar is a 280px canvas. Keep the world at full speed and redraw the map at 30 Hz.
  if (lastMapTick > g.tick || g.tick - lastMapTick >= 2 || g.status !== 'race' || !b.alive) {
    map(g)
    lastMapTick = g.tick
  }
}
let lastGate = 0,
  lastFlags = [-1, -1]
let loggedDome = -1,
  loggedImpact = 0
function frame(now: number) {
  if (!game) return
  animation = requestAnimationFrame(frame)
  if (paused) {
    lastFrame = 0
    return
  }
  const elapsed = lastFrame ? now - lastFrame : 16.667
  if (game.status === 'race' && lastFrame && elapsed > 0 && !document.hidden) {
    const rider = game.bikes[player],
      hit = game.crashes.at(-1)?.at ?? -1
    const phase = !rider.alive
      ? 'out'
      : rider.air
        ? 'air'
        : rider.n.y < 0.71
          ? 'wall'
          : rider.boost
            ? 'boost'
            : 'track'
    const times = trial ?? matchTimes
    if (game.sumo) {
      if (loggedDome !== game.sumo.index) times?.mark('dome ' + (game.sumo.index + 1))
      if (rider.impact > loggedImpact) times?.mark('impact')
      loggedDome = game.sumo.index
      loggedImpact = rider.impact
    }
    const o = game.objective
    if ((o?.kind === 'race' || o?.kind === 'death' || o?.kind === 'parkour') && o.passed[player] !== lastGate) {
      lastGate = o.passed[player]
      times?.mark('gate ' + lastGate)
    } else if (o?.kind === 'ctf') {
      for (let side = 0; side < 2; side++) {
        const f = o.flags[side],
          state = f.back ? -2 : f.rider
        if (state !== lastFlags[side]) {
          times?.mark(teamNames[side] + ' flag ' + (state === -2 ? 'dropped' : state === -1 ? 'home' : 'taken'))
          lastFlags[side] = state
        }
      }
    }
    times?.add(elapsed, view.renderer.domElement.width, phase, hit > lastCrash)
    lastCrash = hit
  }
  const dt = Math.min(0.2, elapsed / 1000)
  lastFrame = now
  if (predict) predict.update(game, player, keys, dt, ping, now)
  else {
    accumulator += dt * 60
    // Out of the fight, with only bots left. Run the rest at full tilt.
    if (skipping) {
      const until = performance.now() + 9
      while (canSkip(game) && performance.now() < until) {
        game.step()
        historyBuffer?.record(game)
      }
      skipping = canSkip(game)
      view.cut = true
      accumulator = 0
    }
    while (accumulator >= 1) {
      if (!trial || !game.bikes[player].bot)
        game.bikes[player].keys = trial ? trialKeys(game.tick) : keys | (tapBoost ? 16 : 0)
      if (lesson) {
        if (lesson.advance()) {
          accumulator = 0
          lessonMenu(true)
          return
        }
      } else {
        game.step()
        historyBuffer?.record(game)
      }
      tapBoost = false
      accumulator--
    }
  }
  if (trial && (game.tick >= 1800 || game.status === 'over')) {
    finishTrial(trial)
    return
  }
  if (elapsed > 0 && game.status === 'race') stats(elapsed)
  // Draw between two physics ticks. Without this, a 75, 120 or 144 Hz display
  // shows bikes standing still on some frames and jumping on others.
  const between = !predict && game.status === 'race' ? game.bikes.filter((b) => b.alive) : []
  const exact = between.map((b) => b.p.clone())
  between.forEach((b, i) => {
    if (b.old.distanceToSquared(b.p) < 9) b.p.lerpVectors(b.old, exact[i], accumulator)
  })
  view.draw(game, player, dt)
  between.forEach((b, i) => b.p.copy(exact[i]))
  instruments(game)
  if (game.status === 'over') {
    clearKeys()
    cancelAnimationFrame(animation)
    audio.motor(0)
    const g = game,
      online = !!socket
    resultsAt = performance.now()
    if (!online && !g.practice && g.objective?.kind !== 'gp')
      recordMatch(localStorage, modeOf(g), g.winner < 0 ? 0 : g.winner === g.bikes[player].team ? 1 : -1)
    const gp = g.objective?.kind === 'gp' ? g.objective : undefined
    const place = gp ? gp.done.indexOf(player) + 1 : 0
    const level = gpLevel(),
      here = isGp(g.mapId) ? gpTracks.indexOf(g.mapId) : -1
    const opened = place > 0 && place < 4 && here === level && level < gpTracks.length - 1
    if (opened) localStorage.setItem('gpLevel', String(level + 1))
    const next = gp && here < gpLevel() ? gpTracks[here + 1] : undefined
    const time = gp?.times[player] ?? 0,
      record = gpTimes()[g.mapId] || 0
    if (time && (!record || time < record))
      localStorage.setItem('gpTimes', JSON.stringify({ ...gpTimes(), [g.mapId]: time }))
    const solo = g.objective && ['death', 'parkour', 'race'].includes(g.objective.kind)
    open(
      gp
        ? place === 1
          ? 'You won'
          : 'You finished ' + ordinal(place)
        : g.winner < 0
          ? 'Draw'
          : g.winner === g.bikes[player].team
            ? 'Victory'
            : 'Defeat',
      '<p>' +
        (gp
          ? opened
            ? 'New track open · ' + maps[gpTracks[level + 1]][0]
            : place > 3 && here === level && level < gpTracks.length - 1
              ? 'Finish in the top 3 to open ' + maps[gpTracks[level + 1]][0]
              : maps[g.mapId][0] + ' · ' + g.bikes.length + ' riders'
          : g.sumo
            ? 'Dome ' +
              (g.sumo.index + 1) +
              ' · ' +
              (g.winner === -1
                ? 'No riders inside'
                : g.bikes.some((b) => b.alive)
                  ? teamNames[g.winner] + ' wins'
                  : 'Nobody inside · ' + teamNames[g.winner] + ' was closest')
            : (g.objective
                ? g.objective.kind === 'ctf'
                  ? 'Captures'
                  : g.objective.kind === 'blade'
                    ? 'Rounds won'
                    : g.objective.kind !== 'race'
                      ? 'Sections cleared'
                      : 'Gates passed'
                : g.threeLives
                  ? 'Lives remaining'
                  : 'Rounds won') +
              ' &nbsp; · &nbsp; ' +
              teamNames[0] +
              ' ' +
              teamScore(g, 0) +
              ' &nbsp; / &nbsp; ' +
              teamNames[1] +
              ' ' +
              teamScore(g, 1)) +
        (time
          ? '<br>Your time ' +
            raceTime(time) +
            (!record
              ? ''
              : time < record
                ? ' · New best, was ' + raceTime(record)
                : ' · Best ' + raceTime(record))
          : '') +
        (solo ? '<br>You came ' + ordinal(standing(g).indexOf(player) + 1) + ' of ' + g.bikes.length : '') +
        '</p>' +
        goals.summary(g, player) +
        board(g, player, matchNames) +
        (next && !online ? button('nextTrack', 'Next · ' + maps[next][0], true) : '') +
        button('again', gp ? 'Race again' : 'Rematch', !next || online) +
        reviewButton() +
        reportButton() +
        button('quit', 'Main menu'),
    )
    bindSaveReport(matchTimes)
    bindReview()
    click('again', () => (online ? send({ type: 'ready' }) : restartLocal(g)))
    if (next && !online)
      click('nextTrack', () => {
        localStorage.setItem('gpMap', next)
        showMap()
        start(8, 0, false, 0, 'gp', undefined, false, next)
      })
    click('quit', home)
    // Releasing Space or Enter must not press whichever button got focus.
    $('caption').focus({ preventScroll: true })
  }
}
const ordinal = (n: number) => n + (n === 2 ? 'nd' : n === 3 ? 'rd' : n === 1 ? 'st' : 'th')
function joinInput() {
  return (
    '<label class="joinLabel" for="code">Got a code or invite link?</label>' +
    '<input id="code" placeholder="Paste here" autocomplete="off" spellcheck="false" enterkeyhint="go" aria-describedby="joinError">' +
    '<div id="joinError" role="alert"></div>' +
    button('join', 'Join lobby')
  )
}
function bindJoin() {
  const input = $('code') as HTMLInputElement
  input.oninput = () => {
    text('joinError', '')
    input.removeAttribute('aria-invalid')
  }
  input.onkeydown = (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault()
      $('join').click()
    }
  }
  click('join', () => {
    const code = roomCode(input.value, location.origin, server)
    if (code) connect({ type: 'join', code })
    else {
      input.setAttribute('aria-invalid', 'true')
      text('joinError', 'Enter the 8-character room code or paste the full invite link.')
      input.focus()
      input.select()
    }
  })
}
function friends() {
  if (mode === 1) {
    open(
      'Play with friends',
      joinInput() +
        '<p>Free ride is solo. Choose a multiplayer mode to host a room.</p>' +
        button('hostMode', 'Choose mode'),
    )
    bindJoin()
    click('hostMode', pickEvent)
  } else if (sumo) setupSumo(true)
  else connectMenu(true)
}
function connectMenu(priv: boolean) {
  open(
    priv ? 'Play with friends' : 'Find match',
    '<div class="hostSetup"><small>' +
      (priv ? 'Start a room' : 'Choose team size') +
      '</small><p>' +
      events[eventId][0] +
      ' · ' +
      maps[selectedMap][0] +
      '</p>' +
      '<div class="sizes">' +
      [1, 2, 4]
        .map((n) =>
          button(
            'size' + n,
            priv
              ? n === 1
                ? '2 players'
                : 'Up to ' + n * 2
              : objective === 'gp'
                ? n * 2 + ' riders'
                : n + ' v ' + n,
          ),
        )
        .join('') +
      '</div>' +
      button('hostMode', 'Change game') +
      '</div>' +
      (priv ? joinInput() : ''),
  )
  for (const n of [1, 2, 4])
    click('size' + n, () =>
      connect({
        type: priv ? 'create' : 'queue',
        format: objective,
        mapId: selectedMap,
        threeLives,
        count: n * 2,
      }),
    )
  click('hostMode', pickEvent)
  if (priv) bindJoin()
}
function send(m: object) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(m))
}
function waiting(l: Lobby) {
  // Another rider requesting a rematch shouldn't steal the results or replay.
  if (game?.status === 'over' && !reconnectUntil && !l.players.find((p) => p.id === l.id)?.ready) {
    const here = l.players.filter((p) => !p.away).length
    if ($('again'))
      text(
        'again',
        'Rematch · ' +
          l.players.filter((p) => p.ready).length +
          ' ready' +
          (here === 1 ? ' · everyone else left' : ''),
      )
    return
  }
  stopReview(false)
  historyBuffer = undefined
  clearTicket()
  if (game) {
    cancelAnimationFrame(animation)
    game = undefined
    audio.motor(0)
    show('hud', false)
    show('fps', false)
    show('home')
    view.scale = 1
    view.resize()
    view.menu()
  }
  activeLobby = l
  renderLobby(l)
}
function renderLobby(l: Lobby) {
  const me = l.players.find((p) => p.id === l.id)!
  // Tron:GP has no teams. Everyone races for themselves.
  const teams = l.format === 'gp' ? 1 : l.teams || 2
  const first = !panel.open || !$('lobbyStatus')
  if (first) {
    const title = l.format ? names[l.format] : l.teams ? 'Sumo' : l.threeLives ? '3 Lives' : 'Elimination'
    const track = maps[l.mapId ?? mapList(l.format, l.teams)[0]][0]
    open(
      l.queue ? 'Finding riders' : 'Room ' + l.code,
      '<div class="roomDetails"><strong>' +
        title +
        ' · ' +
        track +
        '</strong><span id="seatCount"></span></div>' +
        (l.queue
          ? ''
          : '<div class="inviteActions">' +
            button('invite', 'Copy invite link') +
            (typeof navigator.share === 'function' ? button('shareInvite', 'Share') : '') +
            '</div><div id="copyStatus" role="status"></div>' +
            '<input id="inviteLink" aria-label="Invite link" readonly hidden>' +
            '<p class="inviteHelp">Anyone with the link can join. Share it only with friends.</p>') +
        '<div id="roster"></div>' +
        '<p class="primer">' +
        (document.body.classList.contains('touch')
          ? 'Hold Go to ride, arrows to steer. '
          : 'Hold W to ride, A and D to steer. ') +
        events[l.format ?? (l.teams ? 'sumo' : l.threeLives ? 'lives' : 'classic')][2] +
        '</p>' +
        (l.queue
          ? ''
          : '<div class="roomOptions">' +
            button('editLobbyName', 'Edit rider name') +
            button('swap', 'Switch team') +
            '<label id="teamOption">Team<select id="teamChoice">' +
            teamNames
              .slice(0, teams)
              .map((name, i) => '<option value="' + i + '">' + name + '</option>')
              .join('') +
            '</select></label></div>' +
            button('fill', 'Fill empty seats with bots')) +
        '<div class="roomFooter"><div id="lobbyStatus" role="status"></div><div>' +
        button('ready', 'Ready up', true) +
        (l.queue ? button('botsInstead', 'Play bots now') : '') +
        button('quit', 'Leave') +
        '</div></div>',
    )
    click('quit', home)
    click('ready', () => send({ type: 'ready' }))
    if (l.queue)
      click('botsInstead', () => {
        home()
        start(l.count, 0, l.threeLives, l.teams, l.format, undefined, false, l.mapId)
      })
    if (!l.queue) {
      click('fill', () => send({ type: 'fill' }))
      $('teamChoice').onchange = (e) =>
        send({ type: 'side', team: Number((e.target as HTMLSelectElement).value) })
      click('swap', () => send({ type: 'side' }))
      click('editLobbyName', editName)
      bindInviteButtons(l.code, false)
    }
  }
  const full = l.count === l.players.length
  const bots = l.fill ? l.count - l.players.length : 0
  text(
    'seatCount',
    bots
      ? l.players.length +
          (l.players.length === 1 ? ' rider' : ' riders') +
          ' · ' +
          bots +
          (bots === 1 ? ' bot' : ' bots')
      : l.players.length + ' of ' + l.count + ' riders',
  )
  $('roster').innerHTML = Array.from({ length: teams }, (_, team) => {
    const seats = Array.from({ length: l.count / teams }, (_, i) => {
      const member = l.players.find((p) => p.id === i * teams + team)
      if (!member) return '<span class="seat empty">' + (l.fill ? 'Bot' : 'Open') + '</span>'
      const name = visibleName(member.name, member.id, l.id, hideOthers)
      const label = name ? '<bdi>' + name + '</bdi>' : member === me ? 'You' : 'Pilot ' + (member.id + 1)
      const tags = [name && member === me ? 'You' : '', !l.queue && member.id === l.host ? 'Host' : ''].filter(
        Boolean,
      )
      return (
        '<span class="seat">' +
        label +
        (tags.length ? ' (' + tags.join(', ') + ')' : '') +
        (member.away ? ' <em>reconnecting…</em>' : '') +
        (member.ready ? ' <span class="check" role="img" aria-label="Ready">✓</span>' : '') +
        '</span>'
      )
    }).join('')
    return (
      '<div><b class="side' +
      team +
      '">' +
      (teams === 1 ? 'Riders' : teamNames[team]) +
      '</b>' +
      seats +
      '</div>'
    )
  }).join('')
  const readyCount = l.players.filter((p) => p.ready).length
  text('lobbyStatus', (l.queue ? '' : readyCount + '/' + l.players.length + ' ready · ') + readyMessage(l))
  // An unready rider keeps the queue from filling the room, so always offer it.
  show('ready', !l.queue || full || !me.ready)
  text('ready', me.ready ? 'Ready ✓ · Undo' : l.queue ? 'Ready for rematch' : 'Ready up')
  $('ready').setAttribute('aria-pressed', String(me.ready))
  if (!l.queue) {
    show('fill', l.id === l.host && !full)
    text(
      'fill',
      l.fill
        ? 'Wait for players'
        : l.players.every((p) => p.ready)
          ? 'Start now with bots'
          : 'Fill empty seats with bots',
    )
    $('fill').classList.toggle('primary', !l.fill && l.players.every((p) => p.ready))
    const hasSpace = (team: number) => l.players.filter((p) => p.id % teams === team).length < l.count / teams
    show('swap', teams === 2 && hasSpace(1 - (me.id % 2)))
    show('teamOption', teams > 2 && !full && teams < l.count)
    const choice = $('teamChoice') as HTMLSelectElement
    choice.value = String(me.id % teams)
    Array.from(choice.options).forEach((option, i) => (option.disabled = i !== me.id % teams && !hasSpace(i)))
  }
  if (!identity.open && (first || document.activeElement?.closest('[hidden]')))
    $(l.queue ? 'quit' : 'invite').focus({ preventScroll: true })
}
function connect(m: object, resuming = false, wakeBy = 0) {
  // Direct invite links and reloads can enter a room from a local menu.
  if (applyColours(true) && !game) view.menu()
  if (!resuming) {
    disconnect()
    if (!wakeBy) open('Connecting', '<p>Opening match server…</p>')
  } else {
    stopReview(false)
    cancelAnimationFrame(animation)
    audio.motor(0)
    if (!reconnectUntil) reconnectUntil = Date.now() + 19000
    ticket = m as typeof ticket
    open('Reconnecting', '<p>Recovering your seat…</p>' + button('quit', 'Leave match'))
    click('quit', home)
  }
  const ws = (socket =
    import.meta.env.MODE === 'site' ? new HostedRoom() : new WebSocket(server.replace(/^http/, 'ws') + '/play'))
  function error(message: string) {
    home()
    const retryJoin = 'type' in m && m.type === 'join'
    open('Connection ended', '<p></p>' + (retryJoin ? joinInput() : '') + button('ok', 'Main menu'))
    if (retryJoin) {
      bindJoin()
      const input = $('code') as HTMLInputElement
      input.value = 'code' in m ? String(m.code) : ''
      input.focus()
      input.select()
    }
    $('content').querySelector('p')!.textContent = message
    click('ok', close)
  }
  let responseTime = performance.now(),
    reached = false
  const timeout = window.setTimeout(() => {
    if (ws === socket && ws.readyState === 0) ws.close()
  }, 4500)
  ws.onopen = () => {
    reached = true
    clearTimeout(timeout)
    send(resuming ? m : { ...m, name: myName, gp: gpLevel() })
    send({ type: 'ping', sent: performance.now() })
    clearInterval(pingTimer)
    pingTimer = window.setInterval(() => {
      if (performance.now() - responseTime > 7000 && !document.hidden) {
        ws.close()
        return
      }
      send({ type: 'ping', sent: performance.now() })
    }, 2000)
  }
  ws.onclose = () => {
    clearInterval(pingTimer)
    clearTimeout(timeout)
    if (!ticket && game?.status === 'over') {
      socket = undefined
      predict = undefined
      if ($('again')) {
        text('again', 'Connection lost')
        ;($('again') as HTMLButtonElement).disabled = true
      }
      return
    }
    if (!reached && !resuming && navigator.onLine && Date.now() < (wakeBy || Infinity)) {
      if (!wakeBy) {
        open(
          'Waking game server',
          '<p>It sleeps when nobody is playing. This can take up to a minute.</p>' + button('quit', 'Cancel'),
        )
        click('quit', home)
      }
      retry = window.setTimeout(() => connect(m, false, wakeBy || Date.now() + WAKE_MS), 1000)
      return
    }
    if (!ticket || (reconnectUntil && Date.now() >= reconnectUntil)) {
      error('The server connection closed. Local modes are still available.')
      return
    }
    cancelAnimationFrame(animation)
    audio.motor(0)
    if (!reconnectUntil) reconnectUntil = Date.now() + 19000
    retry = window.setTimeout(() => {
      if (ticket) connect(ticket, true)
    }, 650)
  }
  ws.onmessage = (e: { data: string }) => {
    responseTime = performance.now()
    const data = JSON.parse(e.data)
    if (data.type === 'pong') {
      const rtt = Math.round(responseTime - data.sent)
      if (game?.status === 'race') roundTrips.add(rtt)
      // One stalled packet must not throw the predicted bike far ahead.
      const sample = Math.min(rtt, ping ? ping * 2 + 40 : 400)
      ping = ping ? Math.round(0.7 * ping + 0.3 * sample) : sample
    }
    if (data.type === 'error') {
      error(data.message)
      return
    }
    if (data.type === 'lobby') {
      waiting(data)
      if (data.ticket) reserveSeat(data)
    }
    if (data.type === 'start') {
      resumed = reconnectUntil > 0
      reserveSeat(data)
      predict = new Prediction(data.count, data.threeLives, data.teams, data.format, data.mapId)
      predict.base.sumo = data.dome
      start(data.count, data.id, data.threeLives, data.teams, data.format, data.names, false, data.mapId)
      resumed = false
    }
    if (data.type === 'state' && predict) {
      predict.sync(data, responseTime)
      historyBuffer?.record(predict.base)
    }
  }
}

// Replay time advances independently of the simulation. During online play
// it is only available after a result, so the live match is never paused.
let historyBuffer: Replay | undefined
let reviewing = false,
  rolling = false,
  reviewFrame = 0,
  reviewAt = 0,
  reviewLast = 0,
  reviewId = 0,
  slow = false,
  wasFirst = false
const seek = $('seek') as HTMLInputElement
function reviewButton() {
  return historyBuffer && historyBuffer.count > 4 ? button('reviewLast', 'Watch replay') : ''
}
function bindReview() {
  if ($('reviewLast'))
    click('reviewLast', () => {
      const h = historyBuffer!
      wasFirst = view.first
      view.first = false
      panel.close()
      show('hud', false)
      show('fps', false)
      show('review')
      reviewing = true
      view.replaying = true
      reviewId = player
      reviewAt = h.begin
      seek.min = String(h.begin)
      seek.max = String(h.end)
      slow = false
      text('rate', '1×')
      drawReview(0, true)
      setRolling(true)
    })
}
function drawReview(dt: number, cut = false) {
  const h = historyBuffer!
  view.cut = cut
  view.draw(h.read(reviewAt), reviewId, dt)
  seek.value = String(reviewAt)
  text('stamp', ((reviewAt - h.begin) / 60).toFixed(1) + ' / ' + ((h.end - h.begin) / 60).toFixed(1) + ' s')
  text(
    'follow',
    callsign(reviewId, player, teamCount(h.view), matchNames) + (h.view.bikes.length > 1 ? '   ›' : ''),
  )
  $('follow').toggleAttribute('disabled', h.view.bikes.length < 2)
  text('angle', view.first ? 'HELMET' : 'CHASE')
}
function setRolling(play: boolean) {
  cancelAnimationFrame(reviewFrame)
  rolling = play
  text('toggleReplay', play ? 'PAUSE' : 'PLAY')
  if (!play) return
  const h = historyBuffer!
  if (reviewAt >= h.end) {
    reviewAt = h.begin
    drawReview(0, true)
  }
  reviewLast = performance.now()
  function playFrame(now: number) {
    const dt = Math.min(0.2, Math.max(0, (now - reviewLast) / 1000)) * (slow ? 0.5 : 1)
    reviewLast = now
    reviewAt = Math.min(h.end, reviewAt + 60 * dt)
    drawReview(dt)
    if (reviewAt < h.end) reviewFrame = requestAnimationFrame(playFrame)
    else setRolling(false)
  }
  reviewFrame = requestAnimationFrame(playFrame)
}
seek.oninput = () => {
  setRolling(false)
  reviewAt = Number(seek.value)
  drawReview(0, true)
}
click('toggleReplay', () => setRolling(!rolling))
click('rate', () => {
  slow = !slow
  text('rate', slow ? '½×' : '1×')
})
click('angle', () => {
  view.first = !view.first
  drawReview(0, true)
})
click('follow', () => {
  reviewId = (reviewId + 1) % historyBuffer!.view.bikes.length
  drawReview(0, true)
})
function stopReview(restore: boolean) {
  if (!reviewing) return
  reviewing = false
  setRolling(false)
  view.first = wasFirst
  view.replaying = false
  show('review', false)
  if (restore && game) {
    view.cut = true
    view.draw(game, player, 0)
    show('hud')
    show('fps', localStorage.stats === 'yes')
    panel.showModal()
  }
}
click('return', () => stopReview(true))

function setupSumo(priv = mode === 5) {
  const online = !priv && mode === 4
  const preset = mode === 0 ? '2x1' : mode === 2 ? '2x2' : mode === 3 ? '2x4' : localStorage.sumoSize || '4x2'
  const layouts: string[] = []
  for (let n = 2; n <= 8; n++)
    for (let size = 1; size * n <= 8; size++) {
      const key = n + 'x' + size
      const label = size === 1 ? (n === 2 ? '1 vs 1' : n + ' solo riders') : n + ' teams of ' + size
      layouts.push(
        '<option value="' + key + '" ' + (key === preset ? 'selected' : '') + '>' + label + '</option>',
      )
    }
  open(
    priv ? 'Play with friends' : 'Sumo',
    `
    ${priv ? joinInput() + '<div class="hostSetup"><small>Create a Sumo room</small>' : ''}
    <div class="demo"><svg id="diagram" viewBox="0 0 160 160" aria-hidden="true"></svg>
      <div><small>${maps[selectedMap][0].toUpperCase()}</small><h3>Inside at zero</h3><p>Push rivals out. Get back inside before the buzzer. The dome moves and shrinks after each countdown.</p></div>
    </div>
    <label class="row">${priv ? 'Private room' : online ? 'Online match' : 'Local bots'}<select id="lineup">${layouts.join('')}</select></label>
    <p>One life per rider. All trails are harmless. ${document.body.classList.contains('touch') ? 'Hold Go to ride, Brake to stop. Press again to reverse. Tap Boost to ram.' : 'Hold S to stop. Press S again to reverse. Shift boosts your ram.'}</p>
    ${button('beginSumo', priv ? 'Create room' : online ? 'Find match' : 'Start Sumo', true)}
    ${priv ? '</div>' : ''}`,
  )
  const lineup = $('lineup') as HTMLSelectElement
  const layout = () => lineup.value.split('x').map(Number)
  const colors = lineupFor(paint, priv || online).map((name) => swatches[name])
  function diagram() {
    const [teams, size] = layout()
    let svg =
      '<circle cx="80" cy="80" r="75" fill="#071323" stroke="#5c95b4" stroke-opacity=".55"/><circle cx="80" cy="80" r="53" stroke="#405974" fill="none" stroke-dasharray="3 5"/><circle cx="97" cy="60" r="29" fill="#097eff47" stroke="#6fc4ff" stroke-width="2"/><circle cx="97" cy="60" r="24" stroke="#5197ff" stroke-dasharray="2 3" fill="none"/>'
    for (let i = 0; i < teams; i++)
      for (let j = 0; j < size; j++)
        svg +=
          '<path fill="' +
          colors[i] +
          '" transform="rotate(' +
          (i * 360) / teams +
          ' 80 80) translate(17 ' +
          (80 + (j - (size - 1) / 2) * 11) +
          ')" d="M-4 -4L7 0 -4 4 -2 0Z"/>'
    $('diagram').innerHTML = svg
  }
  diagram()
  lineup.onchange = diagram
  click('beginSumo', () => {
    const [teams, size] = layout(),
      count = teams * size
    localStorage.sumoSize = lineup.value
    if (priv || online) connect({ type: priv ? 'create' : 'queue', teams, count, mapId: selectedMap })
    else start(count, 0, false, teams, undefined, undefined, false, selectedMap)
  })
  if (priv) bindJoin()
}
let lastBeep = -1,
  previousImpact = 0
let warnRams = localStorage.ramWarning !== 'off'
const alerts = Array.from({ length: 8 }, () => {
  const mark = document.createElement('i')
  mark.hidden = true
  $('approach').appendChild(mark)
  return mark
})
function alertRider(g: Game) {
  // Align warnings with the view, even during a glance or a shoulder check.
  const front = view.camera.matrixWorld.elements
  const x = -front[8],
    z = -front[10]
  const me = g.bikes[player]
  for (let i = 0; i < alerts.length; i++) {
    const o = g.bikes[i],
      mark = alerts[i]
    const danger = warnRams && o && g.status === 'race' ? threat(me, o) : 0
    if (!danger) {
      if (!mark.hidden) mark.hidden = true
      continue
    }
    const dx = o.p.x - me.p.x,
      dz = o.p.z - me.p.z
    const angle = Math.atan2(dz * x - dx * z, dx * x + dz * z)
    mark.hidden = Math.abs(angle) < 0.98
    if (mark.hidden) continue
    mark.style.transform = 'rotate(' + angle + 'rad) translateY(-16vmin)'
    mark.style.opacity = String(0.5 + 0.5 * danger)
    mark.classList.toggle('close', danger > 0.62)
  }
}
function sumoHud(g: Game) {
  alertRider(g)
  const d = g.sumo!
  const me = g.bikes[player],
    b = me.alive ? me : (g.bikes[view.following] ?? me)
  const ticks = Math.max(0, d.deadline - (predict?.displayTick ?? g.tick))
  const seconds = Math.ceil(ticks / 60)
  const warning = ticks <= 180 && g.status === 'race'
  const size = STAGES[Math.min(d.index, STAGES.length - 1)]
  text('remaining', (Math.ceil(ticks / 6) / 10).toFixed(1))
  text('stage', String(d.index + 1).padStart(2, '0'))
  text('zoneSize', 'Ø ' + d.radius * 2 + ' M')
  text('riders', g.bikes.filter((o) => o.alive).length + ' / ' + g.bikes.length)
  ;($('bar').firstElementChild as HTMLElement).style.transform = 'scaleX(' + ticks / (size[1] * 60) + ')'
  const dx = d.x - b.p.x,
    dz = d.z - b.p.z
  const safe = inside(d, b.p)
  const gap = Math.hypot(dx, dz) - d.radius
  const hud = $('domeHud')
  hud.classList.toggle('urgent', warning)
  hud.classList.toggle('inside', safe)
  const angle = Math.atan2(dz * b.d.x - dx * b.d.z, dx * b.d.x + dz * b.d.z)
  $('bearing').style.display = b.alive ? 'block' : 'none'
  $('bearing').style.transform = 'rotate(' + angle + 'rad)'
  text(
    'zoneState',
    !b.alive
      ? 'ELIMINATED'
      : (me.alive ? '' : teamNames[b.team].toUpperCase() + '  ·  ') +
          (safe ? 'INSIDE  ·  ' + Math.floor(-gap) + ' M CLEAR' : 'GET INSIDE  ·  ' + Math.ceil(gap) + ' M'),
  )
  if (me.impact > previousImpact && me.alive) {
    audio.fx(138, 31, 0.21)
    audio.fx(0, 0, 0.105, true)
  }
  previousImpact = me.impact
  if (seconds !== lastBeep && g.status === 'race') {
    if (warning) audio.fx(840, 510, 0.21)
    else if (lastBeep !== -1 && seconds > lastBeep) audio.fx(330, 890, 0.29)
    lastBeep = seconds
  }
}

let lastObjective = '',
  noticeUntil = 0
function objectiveHud(g: Game) {
  const o = g.objective!,
    b = g.bikes[player]
  const me = b.team,
    rival = 1 - me
  let label = '',
    angle = 0,
    attention = false,
    token = '',
    notice = ''
  if (o.kind === 'ctf') {
    const own = o.flags[me],
      theirs = o.flags[rival]
    const carrying = theirs.rider === player
    let dest = flagPosition(g, theirs)
    label = theirs.back ? 'PICK UP FLAG' : theirs.rider >= 0 ? 'ESCORT CARRIER' : 'STEAL FLAG'
    if (!atHome(own)) {
      dest = flagPosition(g, own)
      attention = true
      label = own.back ? 'RECOVER FLAG · ' + Math.ceil((own.back - g.tick) / 60) + 's' : 'STOP CARRIER'
      // Holding their flag, but it only counts with your own flag at home.
      if (carrying)
        label = own.back
          ? 'GET YOUR FLAG BACK · ' + Math.ceil((own.back - g.tick) / 60) + 's'
          : 'STOP THEIR CARRIER TO SCORE'
    } else if (carrying) {
      dest = basePosition(me)
      label = 'BRING FLAG HOME'
    } else if (theirs.back) label += ' · ' + Math.ceil((theirs.back - g.tick) / 60) + 's'
    const dx = dest.x - b.p.x,
      dz = dest.z - b.p.z
    angle = Math.atan2(dz * b.d.x - dx * b.d.z, dx * b.d.x + dz * b.d.z)
    label += '  ·  ' + Math.ceil(Math.hypot(dx, dz)) + ' M'
    text('round', 'FLAGS  /  FIRST TO ' + TARGET)
    text('clock', duration(Math.ceil(Math.max(0, CLOCK - g.tick) / 60) * 60))
    token = [...g.score, own.rider, own.back, theirs.rider, theirs.back].join('/')
    const prev = lastObjective.split('/').map(Number)
    if (g.score[me] > prev[me]) notice = 'YOUR TEAM SCORED'
    else if (g.score[rival] > prev[rival]) notice = 'RIVALS SCORED'
    else if (own.rider >= 0 && prev[2] !== own.rider) notice = 'YOUR FLAG WAS TAKEN'
    else if (carrying && prev[4] !== player) notice = 'FLAG SECURED'
    else if (own.back && !prev[3]) notice = 'YOUR FLAG DROPPED'
    else if (theirs.back && !prev[5]) notice = 'ENEMY FLAG DROPPED'
    else if (atHome(own) && (prev[2] >= 0 || prev[3] > 0)) notice = 'YOUR FLAG RETURNED'
    else if (theirs.rider >= 0 && prev[4] !== theirs.rider) notice = 'TEAMMATE HAS THE FLAG'
    else if (atHome(theirs)) notice = 'ENEMY FLAG RETURNED'
  } else if (o.kind === 'gp') {
    const t = gpTrack(g.mapId),
      at = locate(t, b.p.x, b.p.z),
      place = gpOrder(g, o).indexOf(player) + 1,
      lap = gpLap(o, player, t.laps)
    const gap = t.length / t.n,
      ahead = (at.i + Math.round((14 + b.speed * 0.4) / gap)) % t.n
    angle = Math.atan2(
      (t.z[ahead] - b.p.z) * b.d.x - (t.x[ahead] - b.p.x) * b.d.z,
      (t.x[ahead] - b.p.x) * b.d.x + (t.z[ahead] - b.p.z) * b.d.z,
    )
    // Call the next bend early enough to brake for it.
    let next = 0
    while (next < 45 && !t.k[(at.i + next) % t.n]) next++
    const bend = t.k[(at.i + next) % t.n],
      radius = 1 / Math.abs(bend)
    label = o.done.includes(player)
      ? 'FINISHED'
      : Math.abs(angle) > 1.9
        ? 'WRONG WAY'
        : Math.abs(at.off) > ROAD + 1
          ? 'OFF THE ROAD'
          : bend
            ? (radius < 20 ? 'HAIRPIN ' : radius < 34 ? 'SHARP ' : '') +
              (bend > 0 ? 'RIGHT' : 'LEFT') +
              (next ? '  ·  ' + Math.round(next * gap) + ' M' : '')
            : 'FLAT OUT'
    attention =
      label === 'WRONG WAY' ||
      label === 'OFF THE ROAD' ||
      (radius < 34 && next > 0 && b.speed * b.speed > 70 * next * gap)
    label = 'P' + place + ' / ' + g.bikes.length + '  ·  ' + label
    text('round', 'TRON:GP  /  ' + maps[g.mapId][0].toUpperCase())
    text('clock', 'LAP ' + lap + ' / ' + t.laps)
    token = String(o.passed[player] < 0 ? 1 : lap) + '/' + o.done.length
    if (o.done.length && lastObjective.endsWith('/0') && !o.done.includes(player))
      notice = 'WINNER IS HOME  ·  FINISH IN 25 S'
    else if (lap > (parseInt(lastObjective) || 1)) notice = lap === t.laps ? 'FINAL LAP' : 'LAP ' + lap
  } else if (o.kind === 'blade') {
    const runs = isRunner(b, o),
      armed = o.done.includes(player),
      high = onDeck(b),
      foe = closestRival(g, b),
      aimedAt = armed ? g.bikes[o.targets[player]] : undefined,
      charge = Math.min(1, lockTime(b, g, o) / LOCK_TIME)
    const inbound = o.shots.some((s) => s.target === player),
      locked = !runs && o.done.some((id) => g.bikes[id].alive && o.targets[id] === player)
    let dest: { x: number; z: number } | undefined = foe?.p
    if (!runs) {
      const plan = bestRamp(g, b, o)
      if (inbound || locked) {
        attention = true
        label = inbound ? 'MISSILE INCOMING' : 'MISSILE LOCK  ·  SWERVE'
      } else if (plan) {
        // Swing out to the foot of the ramp first, then aim at its top.
        const { ramp } = plan
        const lined = Math.abs(b.p.x - ramp.x) < RAMP.half && b.p.z * ramp.side > RAMP.lip
        dest = { x: ramp.x, z: ramp.side * (lined ? 0 : RAMP.foot + 6) }
        // On the run-up, say whether this jump would land in front of the runner.
        const spare = plan.eta - (Math.abs(b.p.z) - RAMP.lip) / Math.max(16, b.speed)
        label =
          lined && b.d.z * ramp.side < -0.5
            ? spare > 1
              ? 'EASY  ·  RUNNER IS ' + Math.ceil(plan.eta) + ' S AWAY'
              : spare > -0.3
                ? 'GO  ·  JUMP NOW'
                : 'TOO LATE  ·  TRY THE NEXT RAMP'
            : 'LINE UP WITH THE RAMP  ·  ' + Math.ceil(Math.max(0, plan.eta)) + ' S'
      } else label = 'CUT ACROSS THE RUNNER'
    } else if (armed && high) {
      dest = { x: b.p.x + 40, z: b.p.z }
      label = 'MISSILES READY  ·  DROP DOWN'
    } else if (armed) {
      if (aimedAt) dest = aimedAt.p
      attention = charge >= 1 && !!aimedAt
      label = !aimedAt
        ? 'POINT AT A DEFENDER'
        : charge < 1
          ? 'LOCKING  ·  ' + Math.floor(charge * 100) + '%'
          : 'LOCKED'
    } else if (!high && !b.air && b.p.y < 1) {
      const back = ramps
        .filter((r) => r.side === (Math.sign(b.p.z) || 1))
        .sort((p, q) => Math.abs(p.x - b.p.x) - Math.abs(q.x - b.p.x))[0]
      dest = { x: back.x, z: back.side * (Math.abs(b.p.x - back.x) < RAMP.half ? 0 : RAMP.foot + 6) }
      label = 'RIDE A RAMP BACK UP'
    } else {
      dest = { x: b.p.x + 40, z: 0 }
      const wall = g.bikes.some(
        (r) =>
          !isRunner(r, o) &&
          r.trail.some(
            (q) =>
              q.p.y > DECK - 0.5 &&
              Math.abs(q.p.z) < EDGE &&
              q.p.x > b.p.x &&
              // Only warn about light that will still be there on arrival.
              q.p.x < b.p.x + 45 &&
              LIFE - (g.tick - q.t) > ((q.p.x - b.p.x) / Math.max(8, b.speed)) * 60,
          ),
      )
      attention = wall
      label = wall
        ? 'LIGHT WALL  ·  BRAKE'
        : shelters.some((x) => Math.abs(b.p.x - x) < SHELTER)
          ? 'SAFE POINT'
          : 'REACH THE MISSILES  ·  ' + Math.ceil(Math.max(0, BLADE_FINISH - b.p.x)) + ' M'
    }
    if (dest) {
      const dx = dest.x - b.p.x,
        dz = dest.z - b.p.z
      angle = Math.atan2(dz * b.d.x - dx * b.d.z, dx * b.d.x + dz * b.d.z)
    }
    document.body.classList.toggle('armed', armed && !high)
    token = [o.round, o.done.length, Number(inbound), o.shots.length, Number(armed)].join('/')
    const [, before, hot, , had] = lastObjective.split('/').map(Number)
    if (armed && !had) notice = 'MISSILES ONLINE'
    else if (o.done.length > before) notice = runs ? 'TEAMMATE HAS MISSILES' : 'RUNNER HAS MISSILES'
    else if (inbound && !hot) notice = 'MISSILE INCOMING'
    text('round', 'ROUND ' + (o.round + 1) + ' / ' + ROUNDS + '  /  ' + (runs ? 'RUN' : 'DEFEND'))
    text('clock', duration(Math.max(0, o.until - g.tick)))
  } else if (o.kind === 'death' || o.kind === 'parkour') {
    const section = o.passed[player],
      x = b.p.x
    const place = g.bikes.reduce((p, v) => p + Number(v.p.x > x + 0.01), 1)
    const parkour = o.kind === 'parkour',
      sections = parkour ? parkourSections(g.mapId) : deathSections
    label = sections[section].toUpperCase()
    let targetX = Math.min(x + 40, finishX + 15),
      targetZ = 0
    if (parkour) targetZ = parkourAim(b, targetX, g.mapId, g.tick)
    else if (section === 3 && x < 723) {
      const i = x < 627 ? 0 : 1
      targetX = gates[i]
      targetZ = gateCenter(i, g.tick)
      label = 'FIND THE GAP'
    } else if (section === 1 || section === 4) {
      targetZ = b.p.z
      if (section === 4 && x < 910) label = b.p.z < 0 ? 'BOOST FOR JUMP' : 'SAFE ROUTE'
      if (section === 1 && x < 430) label = b.p.z < 0 ? 'WALL RIDE' : 'LOW ROAD'
    } else if (section === 0 && x > 80) label = 'LEFT BANK  /  RIGHT LOW'
    else if (section === 3 && x >= 723) label = 'LEFT JUMP  /  RIGHT SAFE'
    angle = Math.atan2(targetZ - b.p.z, Math.max(4, targetX - x)) - Math.atan2(b.d.z, b.d.x)
    text(
      'round',
      (g.status === 'race' && trailStartHint(g.tick, ROAD_TRAIL_START)) || (parkour ? 'PARKOUR' : 'DEATH RACE'),
    )
    text('clock', Math.max(0, Math.ceil(finishX - x)) + ' M')
    label += '  ·  P' + place + ' / ' + g.bikes.length
    token = String(section)
    if (section > 0 && section < checkpoints.length - 1) notice = sections[section].toUpperCase()
  } else {
    const count = o.passed[player],
      gate = (count + 1) % SECTORS
    const lap = Math.min(LAPS, Math.floor(count / SECTORS) + 1)
    const here = progress(b, o)
    const rank = g.bikes.reduce((n, v) => n + Number(progress(v, o) > here + 0.002), 1)
    const a = Math.atan2(b.p.z, b.p.x)
    angle = Math.atan2(Math.cos(a) * b.d.x + Math.sin(a) * b.d.z, Math.cos(a) * b.d.z - Math.sin(a) * b.d.x)
    attention = Math.abs(angle) > 1.95
    label = attention ? 'WRONG WAY' : count + 1 >= FINISH ? 'FINISH' : gate ? 'GATE 0' + gate : 'LAP LINE'
    text(
      'round',
      (g.status === 'race' && trailStartHint(g.tick, CIRCUIT_TRAIL_START)) || 'TEAM GATES  /  ' + FINISH,
    )
    text('clock', 'LAP ' + lap + ' / ' + LAPS)
    label += '  ·  P' + rank + ' / ' + g.bikes.length
    token = String(count)
    if (count > 0 && count < FINISH && count % SECTORS === 0) notice = lap === LAPS ? 'FINAL LAP' : 'LAP ' + lap
  }
  if (lastObjective && token !== lastObjective) {
    if (notice && g.status === 'race') {
      text('notice', notice)
      noticeUntil = g.tick + 86
      audio.fx(attention ? 360 : 600, attention ? 95 : 1150, 0.26)
    } else if (o.kind === 'race') audio.fx(430, 780, 0.1)
  }
  lastObjective = token
  text('target', b.phase ? 'PROTECTED  ·  ' + label : label)
  $('heading').style.transform = 'rotate(' + angle + 'rad)'
  $('route').classList.toggle('danger', attention)
  // The clock restarts every round, which must not revive an old message.
  if (noticeUntil - g.tick > 86) noticeUntil = 0
  show('notice', g.tick < noticeUntil && g.status === 'race')
}
