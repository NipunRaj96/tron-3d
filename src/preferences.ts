type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// Accessing window.localStorage itself can throw. Keep failed writes and
// removals in this tab while still reading other preferences from the browser.
export function guardedStorage(open: () => Store) {
  const pending = new Map<string, string | null>()
  function getItem(key: string) {
    if (pending.has(key)) return pending.get(key) ?? null
    try {
      return open().getItem(key)
    } catch {
      return null
    }
  }
  function change(key: string, value: string | null) {
    try {
      if (value === null) open().removeItem(key)
      else open().setItem(key, value)
      pending.delete(key)
    } catch {
      pending.set(key, value)
    }
  }
  const methods: Store = {
    getItem,
    setItem: (key, value) => change(key, String(value)),
    removeItem: (key) => change(key, null),
  }
  // Preserve the game's named preferences (e.g. localStorage.sound).
  return new Proxy(methods, {
    get(target, key) {
      if (typeof key !== 'string' || Object.hasOwn(target, key)) return Reflect.get(target, key)
      return getItem(key) ?? undefined
    },
    set(target, key, value) {
      if (typeof key !== 'string' || Object.hasOwn(target, key)) return false
      target.setItem(key, value)
      return true
    },
  }) as Store & Record<string, string | undefined>
}

export const localStorage = guardedStorage(() => window.localStorage)
export const sessionStorage = guardedStorage(() => window.sessionStorage)

// Only a single room code can start a connection from a link.
export function inviteCode(search: string) {
  const rooms = new URLSearchParams(search).getAll('room')
  return rooms.length === 1 && /^[a-fA-F0-9]{8}$/.test(rooms[0]) ? rooms[0].toUpperCase() : ''
}

// Rebuild the resume message from the two allowed fields. The hosted
// service issues 32 hex digits and the WebSocket server issues 48.
export function savedSeat(store: Store) {
  const raw = store.getItem('reservedSeat')
  if (raw === null) return
  try {
    if (raw.length <= 256) {
      const { type, code, ticket } = JSON.parse(raw)
      if (
        type === 'resume' &&
        typeof code === 'string' &&
        /^[A-F0-9]{8}$/.test(code) &&
        typeof ticket === 'string' &&
        /^(?:[a-f0-9]{32}|[a-f0-9]{48})$/.test(ticket)
      )
        return { type: 'resume' as const, code, ticket }
    }
  } catch {
    // Discard interrupted or unreadable saves.
  }
  store.removeItem('reservedSeat')
}
