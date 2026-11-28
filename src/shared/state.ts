// Default app state and normalization, shared by the main process and the renderer.
import { DEFAULT_SHORTCUTS, SHORTCUT_ACTIONS, defaultShortcutSettings, normalizeShortcut } from './shortcuts'
import { DEFAULT_LAYOUT, type AppState, type Density, type PlaysetEntry, type Settings, type ShortcutMap } from './types'

export const DEFAULT_SETTINGS: Settings = {
  language: 'auto',
  gameDir: '',
  userDir: '',
  workshopDir: '',
  launchArgs: '',
  launcherSync: true,
  closeOnLaunch: false,
  workshopInfo: true,
  density: 'medium',
  layout: { ...DEFAULT_LAYOUT },
  shortcuts: defaultShortcutSettings()
}

export function defaultState(): AppState {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS, layout: { ...DEFAULT_LAYOUT }, shortcuts: defaultShortcutSettings() },
    playsets: [],
    activePlaysetId: null,
    disabledDlcs: [],
    savedDisabledDlcs: [],
    pendingLauncherDeletes: []
  }
}

function normEntries(list: unknown): PlaysetEntry[] {
  if (!Array.isArray(list)) return []
  return list
    .filter((m): m is PlaysetEntry => !!m && typeof (m as PlaysetEntry).modId === 'string')
    .map((m) => ({ modId: m.modId, enabled: m.enabled !== false }))
}

const clamp = (v: unknown, min: number, max: number, def: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
}

/** Fills in missing fields so older or hand-edited files still load. */
export function normalizeState(raw: Partial<AppState> | null): AppState {
  const base = defaultState()
  if (!raw || typeof raw !== 'object') return base
  const playsets = Array.isArray(raw.playsets)
    ? raw.playsets
        .filter((p) => !!p && typeof p.id === 'string')
        .map((p) => {
          const mods = normEntries(p.mods)
          return {
            id: p.id,
            name: String(p.name ?? 'Playset'),
            notes: p.notes,
            createdAt: Number(p.createdAt) || Date.now(),
            updatedAt: Number(p.updatedAt) || Date.now(),
            mods,
            // Playsets from older versions had no snapshot: treat them as saved.
            savedMods: p.savedMods === undefined ? mods : p.savedMods === null ? null : normEntries(p.savedMods),
            savedName: typeof p.savedName === 'string' ? p.savedName : String(p.name ?? 'Playset'),
            launcherId: typeof p.launcherId === 'string' ? p.launcherId : undefined,
            launcherHash: typeof p.launcherHash === 'string' ? p.launcherHash : undefined,
            launcherPending: p.launcherPending === true || undefined
          }
        })
    : []
  const active = playsets.find((p) => p.id === raw.activePlaysetId)?.id ?? playsets[0]?.id ?? null
  const s = { ...(raw.settings ?? {}) } as Partial<Settings> & { syncLauncherOnLaunch?: unknown }
  delete s.syncLauncherOnLaunch
  const density: Density = s.density === 'small' || s.density === 'large' ? s.density : 'medium'
  const disabledDlcs = Array.isArray(raw.disabledDlcs) ? raw.disabledDlcs.filter((d) => typeof d === 'string') : []
  const savedDisabledDlcs = Array.isArray(raw.savedDisabledDlcs)
    ? raw.savedDisabledDlcs.filter((d) => typeof d === 'string')
    : [...disabledDlcs]
  const rawBindings = (s.shortcuts?.bindings ?? {}) as Partial<Record<string, unknown>>
  const bindings = {} as ShortcutMap
  for (const action of SHORTCUT_ACTIONS) {
    const val = rawBindings[action]
    const norm = typeof val === 'string' ? normalizeShortcut(val) : null
    bindings[action] = norm !== null ? norm : DEFAULT_SHORTCUTS[action]
  }
  return {
    version: 1,
    settings: {
      ...base.settings,
      ...s,
      density,
      layout: {
        sidebarWidth: clamp(s.layout?.sidebarWidth, 140, 360, base.settings.layout.sidebarWidth),
        sidePanelWidth: clamp(s.layout?.sidePanelWidth, 260, 720, base.settings.layout.sidePanelWidth)
      },
      shortcuts: {
        enabled: s.shortcuts?.enabled !== false,
        bindings
      }
    },
    playsets,
    activePlaysetId: active,
    disabledDlcs,
    savedDisabledDlcs,
    pendingLauncherDeletes: Array.isArray(raw.pendingLauncherDeletes) ? raw.pendingLauncherDeletes.filter((d) => typeof d === 'string') : []
  }
}

export function sameStringSet(a: string[] | undefined, b: string[] | undefined): boolean {
  const sa = new Set(a ?? [])
  const sb = new Set(b ?? [])
  if (sa.size !== sb.size) return false
  for (const x of sa) if (!sb.has(x)) return false
  return true
}

export function sameEntries(a: PlaysetEntry[] | null | undefined, b: PlaysetEntry[] | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i].modId !== b[i].modId || a[i].enabled !== b[i].enabled) return false
  return true
}

/** Fingerprint of a playset's name + mods, used to detect changes made in the Paradox launcher. */
export function playsetHash(name: string, entries: PlaysetEntry[]): string {
  const s = JSON.stringify([name, entries.map((e) => [e.modId, e.enabled ? 1 : 0])])
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return `${s.length.toString(36)}-${(h >>> 0).toString(36)}`
}

/** How long cached Steam Workshop metadata stays fresh. */
export const WORKSHOP_TTL = 3 * 24 * 3600 * 1000
