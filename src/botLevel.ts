// The game picks how good the bots are, separately in every mode. The first two
// matches are against Rookies. After that, two wins in a row move the bots up a
// level and two losses in a row move them down.
type Store = Pick<Storage, 'getItem' | 'setItem'>
type Form = { played: number; level: number; streak: number }
const key = 'botForm',
  WARMUP = 2,
  TOP = 2

function load(store: Store): Record<string, Form> {
  try {
    const saved = JSON.parse(store.getItem(key) || '{}')
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  } catch {
    return {}
  }
}
function form(all: Record<string, Form>, mode: string): Form {
  const { played, level, streak } = all[mode] ?? {}
  return Number.isInteger(played) && Number.isInteger(level) && Number.isInteger(streak)
    ? { played: played!, level: Math.min(TOP, Math.max(0, level!)), streak: streak! }
    : { played: 0, level: 0, streak: 0 }
}
export function botLevel(store: Store, mode: string) {
  return form(load(store), mode).level
}
// Result is 1 for a win, -1 for a loss and 0 for a draw.
export function recordMatch(store: Store, mode: string, result: number) {
  const all = load(store),
    f = form(all, mode)
  f.played++
  f.streak = !result ? 0 : Math.sign(f.streak) === Math.sign(result) ? f.streak + result : result
  if (f.played === WARMUP) {
    // Someone who lost both keeps the Rookies. Everyone else meets Standard bots.
    f.level = f.streak <= -WARMUP ? 0 : 1
    f.streak = 0
  } else if (f.played > WARMUP && Math.abs(f.streak) >= 2) {
    f.level = Math.min(TOP, Math.max(0, f.level + Math.sign(f.streak)))
    f.streak = 0
  }
  store.setItem(key, JSON.stringify({ ...all, [mode]: f }))
}
