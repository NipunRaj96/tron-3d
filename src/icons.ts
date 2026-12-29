// Additional pictograms from Lucide. Attribution and licenses in public/NOTICE.txt.
const paths = {
  dome: '<path d="M2 18a10 10 0 0 1 20 0H2Zm6 0a17 17 0 0 1 4-10 17 17 0 0 1 4 10M3 13h18"/>',
  learn:
    '<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z" />  <path d="M22 10v6" />  <path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5" />',
  records:
    '<path d="M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2" />  <path d="M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2" />  <path d="M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3" />  <path d="M4 22h16" />  <path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z" />  <path d="M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3" />',
  down: '<path d="m6 9 6 6 6-6" />',
  dice: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2" />  <path d="M16 8h.01" />  <path d="M8 8h.01" />  <path d="M8 16h.01" />  <path d="M16 16h.01" />  <path d="M12 12h.01" />',
  flag: '<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528" />',
  finish: '<path d="M6 22V2.8a.8.8 0 0 1 1.17-.71l11.38 5.69a.8.8 0 0 1 0 1.44L6 15.5" />',
  lives:
    '<path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5" />  <path d="M3.22 13H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27" />',
  shield:
    '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />  <path d="M12 22V2" />',

  settings:
    '<circle cx="12" cy="12" r="3"/><path d="m10 2-.65 2.45-2 .96-2.48-.69-2.3 3.83 1.93 1.98v2.94l-1.93 1.98 2.3 3.83 2.48-.69 2 .96L10 22h4l.65-2.45 2-.96 2.48.69 2.3-3.83-1.93-1.98v-2.94l1.93-1.98-2.3-3.83-2.48.69-2-.96L14 2z"/>',
  full: '<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
  muted: '<path d="M12 4 6 9H2v6h4l6 5zM17 10l5 5m0-5-5 5"/>',
  volume: '<path d="M11 4 5 9H2v6h3l6 5zm4 5q3 3 0 6m3-10q7 7 0 14"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9 9a3 3 0 1 1 5 2.3q-2 1.2-2 2.7m0 3h.01"/>',
  keyboard:
    '<rect x="1" y="5" width="22" height="14" rx="2"/><path d="M5 9h.01M9 9h.01M13 9h.01M17 9h.01M5 12h.01M9 12h.01M13 12h.01M17 12h.01M8 15.4h8"/>',
  rotate: '<path d="M21 10c4 7-13 9-18 4S8 6 15 7m-3-3 3 3-3 3M3 13l.01.01"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  bot: '<rect x="4" y="7" width="16" height="13" rx="3"/><path d="M12 3v4m-2-4h4M2 12v3m20-3v3M9 12v3m6-3v3"/>',
  friends:
    '<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v2m1-17q6 4 0 8m1 3q4 1 4 6"/>',
  solo: '<path d="M3 16a9 9 0 1 1 18 0l-2 2H5zM12 14l5-5M5 12h1m6-7v1"/><circle cx="12" cy="14" r="1"/>',
  pause: '<path stroke-width="4" d="M8 5v14M16 5v14"/>',
}
export function icon(key: string) {
  return (
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + paths[key as keyof typeof paths] + '</svg>'
  )
}
