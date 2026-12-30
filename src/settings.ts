// Preferences. localStorage rather than IndexedDB because index.html needs the theme before the first paint.

export const THEMES = { bolt: 'Bolt', mariana: 'Mariana', monokai: 'Monokai', daylight: 'Daylight' } as const
export type Theme = keyof typeof THEMES
export const LIGHT: Theme = 'daylight'

export interface Settings {
  theme: Theme
  /** The dark theme to go back to from the light one. */
  dark: Theme
  fontSize: number
  wrap: boolean
  minimap: boolean
  sidebar: boolean
  sidebarWidth: number
  /** For new files; opened files are measured (see detectIndent). */
  tabSize: number
  useTabs: boolean
}
export const DEFAULTS: Settings = { theme: 'bolt', dark: 'bolt', fontSize: 14, wrap: false, minimap: true, sidebar: false, sidebarWidth: 230, tabSize: 4, useTabs: false }

const STORE = 'superlite.settings'
function load(): Settings {
  try {
    const s = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) || '{}') }
    if (!(s.theme in THEMES)) s.theme = DEFAULTS.theme
    if (!(s.dark in THEMES) || s.dark === LIGHT) s.dark = DEFAULTS.dark
    if (s.theme !== LIGHT) s.dark = s.theme
    return s
  } catch {
    return { ...DEFAULTS }
  }
}
export const settings = load()

type Listener = (patch: Partial<Settings>) => void
const listeners: Listener[] = []
export const onSettings = (fn: Listener) => void listeners.push(fn)
export function set(patch: Partial<Settings>) {
  Object.assign(settings, patch)
  if (settings.theme !== LIGHT) settings.dark = settings.theme
  try {
    localStorage.setItem(STORE, JSON.stringify(settings))
  } catch { /* storage blocked */ }
  listeners.forEach((f) => f(patch))
}
