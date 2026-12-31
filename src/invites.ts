import type { Lobby } from './network.ts'

// Parse a pasted invite locally. Never follow an arbitrary link or forward
// its other query parameters to the room service.
export function roomCode(raw: string, ...origins: string[]) {
  // Shared text can wrap the link in a sentence.
  let value = /https?:\/\/\S+/i.exec(raw)?.[0] ?? raw.trim()
  if (/^https?:\/\//i.test(value)) {
    try {
      const link = new URL(value)
      if (!origins.includes(link.origin) || link.pathname !== '/' || link.username || link.password) return ''
      value = link.searchParams.get('room') ?? ''
    } catch {
      return ''
    }
  }
  value = value.replace(/[\s-]/g, '').toUpperCase()
  return /^[A-F0-9]{8}$/.test(value) ? value : ''
}

export function readyMessage(lobby: Lobby) {
  const open = lobby.count - lobby.players.length
  if (lobby.queue && open) return 'The match starts when everyone joins.'
  if (open && !lobby.fill) {
    const players = open + (open === 1 ? ' more rider' : ' more riders')
    return lobby.host === lobby.id
      ? 'Invite ' + players + ' or fill with bots.'
      : 'Waiting for ' + players + ' or the host to add bots.'
  }
  const waiting = lobby.players.filter((p) => !p.ready)
  if (!waiting.length) return 'Starting the match…'
  if (waiting.some((p) => p.id === lobby.id))
    return lobby.queue ? 'Choose Ready for rematch to play again.' : 'Choose Ready up to start.'
  return 'Waiting for ' + waiting.length + (waiting.length === 1 ? ' rider' : ' riders') + ' to get ready.'
}

export function bindInviteButtons(code: string, wasVisible: boolean) {
  const url = location.origin + '/?room=' + code
  const copy = document.getElementById('invite')!
  const share = document.getElementById('shareInvite')
  const field = document.getElementById('inviteLink') as HTMLInputElement
  const status = document.getElementById('copyStatus')!
  field.value = url
  field.hidden = !wasVisible
  field.onclick = () => field.select()
  function manual() {
    // A teammate may have arrived while the OS share sheet was open.
    const active = document.getElementById('inviteLink') as HTMLInputElement | null
    if (active?.value !== url) return
    active.hidden = false
    document.getElementById('copyStatus')!.textContent = 'Select and copy this link.'
    active.focus()
    active.select()
  }
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url)
      status.textContent = 'Invite link copied.'
      field.hidden = true
      copy.textContent = 'Copied!'
      setTimeout(() => {
        copy.textContent = 'Copy invite link'
        status.textContent = ''
      }, 2400)
    } catch {
      manual()
    }
  }
  if (share) {
    share.onclick = async () => {
      try {
        await navigator.share({ title: 'Tron:3D', url })
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) manual()
      }
    }
  }
}
