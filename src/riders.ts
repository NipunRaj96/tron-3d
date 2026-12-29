// Display names are optional. Keep the same alphabet on both transports
// and at the point of display, including when reading older checkpoints.
export const NAME_LIMIT = 16
export function riderName(value: unknown) {
  if (typeof value !== 'string') return ''
  const clean = value
    .slice(0, 128)
    .normalize('NFKC')
    .replace(/[\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(/[^\p{L}\p{M}\p{N}_. -]/gu, '')
    .replace(/ +/g, ' ')
    .trim()
  const name = [...clean].slice(0, NAME_LIMIT).join('').trim()
  if (!/[\p{L}\p{N}]/u.test(name) || /^(you|bot|pilot ?\d+|outside|barrier)$/i.test(name)) return ''
  return name
}

// Empty names fall back to numbered seats or team colours throughout the UI.
export function visibleName(value: unknown, seat: number, player: number, hideOthers: boolean) {
  return hideOthers && seat !== player ? '' : riderName(value)
}

type Rider = { id: number; name?: string }
export function assignName(value: unknown, others: Rider[]) {
  const requested = riderName(value)
  if (!requested) return ''
  const used = new Set(others.map((p) => riderName(p.name).toLowerCase()))
  let candidate = requested
  for (let i = 2; used.has(candidate.toLowerCase()); i++) {
    const suffix = ' ' + i
    candidate =
      [...requested]
        .slice(0, NAME_LIMIT - suffix.length)
        .join('')
        .trimEnd() + suffix
  }
  return candidate
}
export function lineup(count: number, riders: Rider[]) {
  const names = Array<string>(count).fill('')
  for (const p of riders) names[p.id] = riderName(p.name)
  return names
}
