import { useMemo } from 'react'
import { create } from 'zustand'
import { moveIds, sortByDependencies } from '../../shared/sorting'
import { defaultState, playsetHash, sameEntries, sameStringSet, WORKSHOP_TTL } from '../../shared/state'
import {
  DEFAULT_LAYOUT,
  DEFAULT_SHORTCUTS,
  type AppState,
  type DlcStoreInfo,
  type ConflictReport,
  type Density,
  type EnvironmentInfo,
  type LayoutSettings,
  type ModInfo,
  type NewModOptions,
  type Playset,
  type PlaysetEntry,
  type Settings,
  type SharedPlaysetFile,
  type SteamLanguage,
  type WorkshopInfo
} from '../../shared/types'
import { api, call } from './api'
import { resolveLanguage, translate, translateError, type StringKey } from './i18n'

export type View = 'playset' | 'library' | 'conflicts' | 'dlc' | 'tools' | 'settings'

export interface Toast {
  id: number
  kind: 'info' | 'success' | 'error'
  text: string
}

export interface ChoiceOption {
  value: string
  label: string
  variant?: 'primary' | 'danger' | 'default'
}

export type DialogRequest =
  | { kind: 'confirm'; title: string; message: string; danger?: boolean; okLabel?: string; resolve: (v: boolean) => void }
  | { kind: 'prompt'; title: string; label: string; value: string; resolve: (v: string | null) => void }
  | { kind: 'choice'; title: string; message: string; options: ChoiceOption[]; resolve: (v: string | null) => void }

interface History {
  past: PlaysetEntry[][]
  future: PlaysetEntry[][]
}

const HISTORY_LIMIT = 100

function uuid(): string {
  return crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)
}

/** True when the playset differs from what was last saved (or was never saved). */
export function isDirty(p: Playset | undefined): boolean {
  if (!p) return false
  return p.savedMods == null || p.name !== p.savedName || !sameEntries(p.mods, p.savedMods)
}

/** True when disabled DLCs differ from what was last saved to dlc_load.json. */
export function isDlcDirty(app: AppState): boolean {
  return !sameStringSet(app.disabledDlcs, app.savedDisabledDlcs)
}

export function hasUnsavedChanges(app: AppState): boolean {
  const active = app.playsets.find((p) => p.id === app.activePlaysetId)
  return isDirty(active) || isDlcDirty(app)
}

export function hasPendingSave(): boolean {
  return saveTimer !== null || saveInFlight !== null
}

export function steamLanguage(lang: 'en' | 'zh-CN'): SteamLanguage {
  return lang === 'zh-CN' ? 'schinese' : 'english'
}

export interface AppStore {
  ready: boolean
  env: EnvironmentInfo | null
  app: AppState
  mods: ModInfo[]
  modsById: Map<string, ModInfo>
  scanning: boolean
  busy: 'launch' | 'save' | 'conflicts' | null
  launcherSyncing: boolean
  workshop: Record<string, WorkshopInfo>
  workshopProgress: { done: number; total: number } | null
  dlcStore: Record<string, DlcStoreInfo>
  dlcStoreStatus: 'idle' | 'loading' | 'ok' | 'error'
  view: View
  selection: string[]
  anchor: string | null
  focused: string | null
  showAdd: boolean
  history: Record<string, History>
  conflicts: { report: ConflictReport; orderKey: string } | null
  toasts: Toast[]
  dialog: DialogRequest | null

  init(): Promise<void>
  rescan(): Promise<void>
  refreshEnv(): Promise<void>
  setView(v: View): void
  setShowAdd(v: boolean): void
  toast(kind: Toast['kind'], text: string): void
  dismissToast(id: number): void
  confirm(opts: { title: string; message: string; danger?: boolean; okLabel?: string }): Promise<boolean>
  prompt(opts: { title: string; label: string; value?: string }): Promise<string | null>
  choose(opts: { title: string; message: string; options: ChoiceOption[] }): Promise<string | null>
  closeDialog(): void
  t(key: StringKey, vars?: Record<string, string | number>): string
  fail(err: unknown): void

  // Playsets
  createPlayset(name: string, mods?: PlaysetEntry[], saved?: boolean): string
  renamePlayset(id: string, name: string): void
  duplicatePlayset(id: string): void
  deletePlayset(id: string): Promise<void>
  /** Switches the active playset, asking what to do with unsaved changes first. */
  switchPlayset(id: string | null): Promise<boolean>

  // Saving
  saveActive(opts?: { quiet?: boolean }): Promise<boolean>
  discardChanges(): Promise<void>
  discardDlcChanges(): Promise<void>
  flushPendingState(): Promise<void>
  /** Asks to save/discard when the active playset has unsaved changes. Returns false if cancelled. */
  resolveUnsaved(reason: 'switch' | 'close'): Promise<boolean>

  // Active playset editing
  updateMods(fn: (mods: PlaysetEntry[]) => PlaysetEntry[]): void
  undo(): void
  redo(): void
  addToPlayset(modIds: string[], opts?: { before?: string }): void
  /** Moves `modId` to just below the last of `afterIds`. */
  moveAfter(modId: string, afterIds: string[]): void
  /** Shows a mod in the load order view. */
  locateMod(modId: string): void
  removeFromPlayset(modIds: string[]): void
  setEnabled(modIds: string[], enabled: boolean): void
  moveTo(modIds: string[], index: number): void
  moveBy(modIds: string[], delta: number): void
  autoSort(): void
  sortByName(): void
  scrollToFocused(): void

  // Selection
  select(id: string, mode: 'single' | 'toggle' | 'range', visible: string[]): void
  setSelection(ids: string[]): void
  focus(id: string | null): void

  // Game
  toggleDlc(id: string): void
  setAllDlc(enabled: boolean): void
  updateSettings(patch: Partial<Settings>): Promise<void>
  setDensity(d: Density): void
  setLayout(patch: Partial<LayoutSettings>): void
  resetLayout(): void
  resetShortcuts(): void
  launch(continueLastSave: boolean): Promise<void>
  analyzeConflicts(): Promise<void>

  // Paradox launcher
  syncFromLauncher(opts?: { silent?: boolean }): Promise<void>
  exportToLauncher(id: string): Promise<void>

  // Steam Workshop
  refreshWorkshop(opts?: { force?: boolean; ids?: string[] }): Promise<void>
  modTitle(id: string): string
  loadDlcStore(force?: boolean): Promise<void>

  // Import / export
  exportPlaysetFile(id: string): Promise<void>
  importPlaysetFile(): Promise<void>
  copyModList(id: string): Promise<void>
  importCurrentGameMods(): Promise<void>
  createMod(opts: NewModOptions): Promise<boolean>
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
let saveInFlight: Promise<unknown> | null = null
let toastId = 0
let initStarted = false
let workshopGen = 0
const inFlightWorkshop = new Map<string, Promise<void>>()

export const useApp = create<AppStore>((set, get) => {
  let savingActive = false

  /** Updates the persisted app state and schedules a save of data.json. */
  const setApp = (fn: (s: AppState) => AppState) => {
    set((st) => ({ app: fn(st.app) }))
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = null
      const run = api.saveState(get().app).then((r) => {
        if (!r.ok) get().fail(new Error(r.error))
      })
      const tracked: Promise<unknown> = run.finally(() => {
        if (saveInFlight === tracked) saveInFlight = null
      })
      saveInFlight = tracked
    }, 250)
  }
  const flushState = async () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = null
    if (saveInFlight) await saveInFlight.catch(() => undefined)
    const r = await api.saveState(get().app)
    if (!r.ok) throw new Error(r.error)
  }

  const activeId = () => get().app.activePlaysetId
  const active = () => get().app.playsets.find((p) => p.id === activeId())
  const lang = () => resolveLanguage(get().app.settings.language)

  const patchPlayset = (id: string, fn: (p: Playset) => Playset) =>
    setApp((s) => ({ ...s, playsets: s.playsets.map((p) => (p.id === id ? { ...fn(p), updatedAt: Date.now() } : p)) }))

  /** Resolves entries from another source (file, launcher) to installed mods. */
  const matchMods = (entries: { id: string; name: string; steamId?: string; enabled: boolean }[]) => {
    const { modsById, mods } = get()
    const bySteam = new Map(mods.filter((m) => m.remoteFileId).map((m) => [m.remoteFileId!, m.id]))
    const byName = new Map(mods.map((m) => [m.name.toLowerCase(), m.id]))
    let missing = 0
    const out: PlaysetEntry[] = []
    const seen = new Set<string>()
    for (const e of entries) {
      const id =
        (modsById.has(e.id) ? e.id : undefined) ??
        (e.steamId ? bySteam.get(e.steamId) : undefined) ??
        byName.get(e.name.toLowerCase())
      if (!id) missing++
      const finalId = id ?? e.id
      if (!finalId || seen.has(finalId)) continue
      seen.add(finalId)
      out.push({ modId: finalId, enabled: e.enabled })
    }
    return { entries: out, found: out.length - missing, missing }
  }

  const launcherEnabled = () => get().app.settings.launcherSync && !!get().env?.launcherDbExists

  return {
    ready: false,
    env: null,
    app: defaultState(),
    mods: [],
    modsById: new Map(),
    scanning: false,
    busy: null,
    launcherSyncing: false,
    workshop: {},
    workshopProgress: null,
    dlcStore: {},
    dlcStoreStatus: 'idle',
    view: 'playset',
    selection: [],
    anchor: null,
    focused: null,
    showAdd: false,
    history: {},
    conflicts: null,
    toasts: [],
    dialog: null,

    t: (key, vars) => translate(lang(), key, vars),

    fail: (err) => {
      const msg = err instanceof Error ? err.message : String(err)
      get().toast('error', translateError(lang(), msg))
    },

    async init() {
      if (initStarted) return
      initStarted = true
      try {
        const [state, env, cache] = await Promise.all([
          call(api.loadState()),
          call(api.getEnvironment()),
          call(api.getWorkshopCache()).catch(() => ({}))
        ])
        set({ app: state, env, workshop: cache })
        await get().rescan()
        const firstRun = get().app.playsets.length === 0
        await get().syncFromLauncher({ silent: true })
        const t = get().t
        if (firstRun && get().app.playsets.length > 0) {
          // Imported from the launcher: start on the playset the launcher had active.
          const list = await call(api.listLauncherPlaysets()).catch(() => [])
          const activeLauncher = list.find((p) => p.isActive)
          const local = get().app.playsets.find((p) => p.launcherId === activeLauncher?.id)
          if (local) setApp((s) => ({ ...s, activePlaysetId: local.id }))
          get().toast('success', t('welcomeLauncher', { n: get().app.playsets.length }))
        } else if (get().app.playsets.length === 0) {
          const current = await call(api.readCurrentGameMods()).catch(() => [] as string[])
          if (current.length) {
            const name = t('currentModsPlayset')
            get().createPlayset(
              name,
              current.map((id) => ({ modId: id, enabled: true })),
              true
            )
            get().toast('success', t('welcomeBody', { name }))
          } else {
            get().createPlayset(t('defaultPlaysetName'))
          }
        }
      } catch (e) {
        get().fail(e)
      } finally {
        set({ ready: true })
      }
      void get().refreshWorkshop()
    },

    async rescan() {
      set({ scanning: true })
      try {
        const res = await call(api.scanMods())
        set({ mods: res.mods, modsById: new Map(res.mods.map((m) => [m.id, m])) })
      } catch (e) {
        get().fail(e)
      } finally {
        set({ scanning: false })
      }
    },

    async refreshEnv() {
      try {
        set({ env: await call(api.getEnvironment()) })
      } catch (e) {
        get().fail(e)
      }
    },

    setView: (view) => set({ view }),
    setShowAdd: (showAdd) => set({ showAdd }),

    toast(kind, text) {
      const id = ++toastId
      set((s) => ({ toasts: [...s.toasts.slice(-4), { id, kind, text }] }))
      setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4500)
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    confirm: (opts) => new Promise((resolve) => set({ dialog: { kind: 'confirm', ...opts, resolve } })),
    prompt: (opts) => new Promise((resolve) => set({ dialog: { kind: 'prompt', value: '', ...opts, resolve } })),
    choose: (opts) => new Promise((resolve) => set({ dialog: { kind: 'choice', ...opts, resolve } })),
    closeDialog: () => set({ dialog: null }),

    createPlayset(name, mods = [], saved = false) {
      const now = Date.now()
      const p: Playset = { id: uuid(), name, mods, createdAt: now, updatedAt: now, savedMods: saved ? mods : null, savedName: name }
      setApp((s) => ({ ...s, playsets: [...s.playsets, p], activePlaysetId: p.id }))
      set({ selection: [], focused: null, conflicts: null })
      return p.id
    },

    renamePlayset: (id, name) => patchPlayset(id, (p) => ({ ...p, name })),

    duplicatePlayset(id) {
      const src = get().app.playsets.find((p) => p.id === id)
      if (!src) return
      get().createPlayset(`${src.name} ${get().t('copySuffix')}`, src.mods.map((m) => ({ ...m })))
    },

    async deletePlayset(id) {
      const p = get().app.playsets.find((x) => x.id === id)
      if (!p) return
      setApp((s) => {
        const playsets = s.playsets.filter((x) => x.id !== id)
        return { ...s, playsets, activePlaysetId: s.activePlaysetId === id ? (playsets[0]?.id ?? null) : s.activePlaysetId }
      })
      set({ selection: [], focused: null, conflicts: null })
      if (p.launcherId && launcherEnabled()) {
        try {
          await call(api.deleteLauncherPlaysets([p.launcherId]))
        } catch {
          setApp((s) => ({ ...s, pendingLauncherDeletes: [...s.pendingLauncherDeletes, p.launcherId!] }))
          get().toast('info', get().t('launcherDeletePending'))
        }
      }
    },

    async switchPlayset(id) {
      if (id === activeId()) return true
      if (!(await get().resolveUnsaved('switch'))) return false
      setApp((s) => ({ ...s, activePlaysetId: id }))
      set({ selection: [], anchor: null, focused: null, conflicts: null })
      // Like the official launcher: selecting a (saved) playset makes it the one the game loads.
      const target = get().app.playsets.find((p) => p.id === id)
      if (target && !isDirty(target)) {
        await flushState()
        const r = await api.applyPlayset(id, get().app.savedDisabledDlcs ?? [])
        if (!r.ok) get().fail(new Error(r.error))
      }
      return true
    },

    async resolveUnsaved(reason) {
      const p = active()
      const dirtyPlayset = isDirty(p)
      const dirtyDlc = reason === 'close' && isDlcDirty(get().app)
      if (!dirtyPlayset && !dirtyDlc) return true
      const t = get().t
      const message =
        reason === 'close' && !dirtyPlayset
          ? t('unsavedCloseDlcMessage')
          : t(reason === 'close' ? 'unsavedCloseMessage' : 'unsavedSwitchMessage', { name: p?.name ?? '' })
      const choice = await get().choose({
        title: t('unsavedTitle'),
        message,
        options: [
          { value: 'cancel', label: t('cancel') },
          { value: 'discard', label: t(reason === 'close' ? 'quitWithoutSaving' : 'discardAndContinue'), variant: 'danger' },
          { value: 'save', label: t(reason === 'close' ? 'saveAndQuit' : 'saveAndContinue'), variant: 'primary' }
        ]
      })
      if (choice === 'save') {
        if (!(await get().saveActive())) return false
        return reason === 'close' ? !hasUnsavedChanges(get().app) : !isDirty(active())
      }
      if (choice === 'discard') {
        if (dirtyPlayset) await get().discardChanges()
        if (dirtyDlc) await get().discardDlcChanges()
        return true
      }
      return false
    },

    async saveActive(opts = {}) {
      if (savingActive) return false
      const p = active()
      const app = get().app
      if (!p && !isDlcDirty(app)) return true
      const disabledDlcs = [...app.disabledDlcs]
      const t = get().t
      savingActive = true
      set({ busy: 'save' })
      try {
        await flushState()
        const r = await call(api.applyPlayset(p?.id ?? null, disabledDlcs))
        if (p && launcherEnabled()) {
          try {
            const ex = await call(api.exportToLauncher(p.id, true))
            const installed = p.mods.filter((e) => get().modsById.has(e.modId))
            patchPlayset(p.id, (x) => ({ ...x, launcherId: ex.playsetId, launcherHash: playsetHash(p.name, installed), launcherPending: undefined }))
            if (ex.missing.length) get().toast('error', t('exportedToLauncherMissing', { n: ex.missing.length, names: ex.missing.join(', ') }))
          } catch (e) {
            patchPlayset(p.id, (x) => ({ ...x, launcherPending: true }))
            get().toast('error', t('launcherSyncFailed', { reason: translateError(lang(), (e as Error).message) }))
          }
        }
        if (p) patchPlayset(p.id, (x) => ({ ...x, savedMods: p.mods, savedName: p.name }))
        setApp((s) => ({ ...s, savedDisabledDlcs: disabledDlcs }))
        await flushState()
        if (!opts.quiet) get().toast('success', p ? t('saved', { name: p.name, n: r.enabledCount }) : t('savedDlc'))
        if (r.generatedDescriptors) get().toast('info', t('generatedDescriptors', { n: r.generatedDescriptors }))
        return true
      } catch (e) {
        get().fail(e)
        return false
      } finally {
        savingActive = false
        if (get().busy === 'save') set({ busy: null })
      }
    },

    async discardChanges() {
      const p = active()
      if (!p) return
      if (p.savedMods == null) {
        setApp((s) => {
          const playsets = s.playsets.filter((x) => x.id !== p.id)
          return { ...s, playsets, activePlaysetId: playsets[0]?.id ?? null }
        })
        set((s) => {
          const history = { ...s.history }
          delete history[p.id]
          return { selection: [], anchor: null, focused: null, conflicts: null, history }
        })
      } else {
        const saved = p.savedMods
        get().updateMods(() => saved)
        if (p.savedName !== undefined && p.name !== p.savedName) patchPlayset(p.id, (x) => ({ ...x, name: x.savedName ?? x.name }))
      }
      await flushState()
    },

    async discardDlcChanges() {
      setApp((s) => ({ ...s, disabledDlcs: [...(s.savedDisabledDlcs ?? [])] }))
      await flushState()
    },

    async flushPendingState() {
      await flushState()
    },

    updateMods(fn) {
      const p = active()
      if (!p) return
      const next = fn(p.mods)
      if (next === p.mods) return
      const h = get().history[p.id] ?? { past: [], future: [] }
      set((s) => ({
        history: { ...s.history, [p.id]: { past: [...h.past, p.mods].slice(-HISTORY_LIMIT), future: [] } }
      }))
      patchPlayset(p.id, (pl) => ({ ...pl, mods: next }))
    },

    undo() {
      const p = active()
      const h = p && get().history[p.id]
      if (!p || !h?.past.length) return
      const prev = h.past[h.past.length - 1]
      set((s) => ({ history: { ...s.history, [p.id]: { past: h.past.slice(0, -1), future: [p.mods, ...h.future] } } }))
      patchPlayset(p.id, (pl) => ({ ...pl, mods: prev }))
    },

    redo() {
      const p = active()
      const h = p && get().history[p.id]
      if (!p || !h?.future.length) return
      const [next, ...rest] = h.future
      set((s) => ({ history: { ...s.history, [p.id]: { past: [...h.past, p.mods], future: rest } } }))
      patchPlayset(p.id, (pl) => ({ ...pl, mods: next }))
    },

    addToPlayset(modIds, opts = {}) {
      const target = active()
      if (!target) {
        get().toast('error', get().t('noPlaysetToAdd'))
        return
      }
      const existing = new Set(target.mods.map((m) => m.modId))
      const add = modIds.filter((id) => !existing.has(id)).map((id) => ({ modId: id, enabled: true }))
      if (!add.length) return
      get().updateMods((mods) => {
        const at = opts.before ? mods.findIndex((m) => m.modId === opts.before) : -1
        return at === -1 ? [...mods, ...add] : [...mods.slice(0, at), ...add, ...mods.slice(at)]
      })
      get().toast('success', get().t('addedMods', { n: add.length, name: target.name }))
    },

    removeFromPlayset(modIds) {
      const ids = new Set(modIds)
      get().updateMods((mods) => mods.filter((m) => !ids.has(m.modId)))
      set((s) => ({ selection: s.selection.filter((id) => !ids.has(id)), focused: s.focused && ids.has(s.focused) ? null : s.focused }))
    },

    setEnabled(modIds, enabled) {
      const ids = new Set(modIds)
      get().updateMods((mods) =>
        mods.some((m) => ids.has(m.modId) && m.enabled !== enabled) ? mods.map((m) => (ids.has(m.modId) ? { ...m, enabled } : m)) : mods
      )
    },

    moveTo(modIds, index) {
      get().updateMods((mods) => {
        const byId = new Map(mods.map((m) => [m.modId, m]))
        const order = moveIds(
          mods.map((m) => m.modId),
          modIds,
          index
        )
        const next = order.map((id) => byId.get(id)!)
        return next.every((m, i) => m === mods[i]) ? mods : next
      })
    },

    moveAfter(modId, afterIds) {
      const p = active()
      if (!p) return
      const rest = p.mods.map((m) => m.modId).filter((id) => id !== modId)
      const last = Math.max(...afterIds.map((id) => rest.indexOf(id)))
      if (last >= 0) get().moveTo([modId], last + 1)
    },

    locateMod(modId) {
      set({ view: 'playset', showAdd: false, selection: [modId], anchor: modId, focused: modId })
      setTimeout(() => get().scrollToFocused(), 50)
    },

    moveBy(modIds, delta) {
      const p = active()
      if (!p || !modIds.length) return
      const order = p.mods.map((m) => m.modId)
      const ids = new Set(modIds)
      const indices = order.map((id, i) => (ids.has(id) ? i : -1)).filter((i) => i >= 0)
      if (!indices.length) return
      const rest = order.filter((id) => !ids.has(id))
      const firstRestIndex = indices[0] - order.slice(0, indices[0]).filter((id) => ids.has(id)).length
      get().moveTo(modIds, Math.max(0, Math.min(rest.length, firstRestIndex + delta)))
    },

    autoSort() {
      const p = active()
      if (!p) return
      const { modsById, workshop, app } = get()
      const workshopOn = app.settings.workshopInfo
      const { order, cycles } = sortByDependencies(
        p.mods.map((m) => m.modId),
        new Map(
          p.mods.map((e) => {
            const m = modsById.get(e.modId)
            const requiredSteamIds =
              workshopOn && m?.remoteFileId ? (workshop[m.remoteFileId]?.requiredItems ?? []).map((r) => r.id) : undefined
            return [
              e.modId,
              m
                ? { id: m.id, name: m.name, dependencies: m.dependencies, steamId: m.remoteFileId, requiredSteamIds }
                : { id: e.modId, name: e.modId, dependencies: [] }
            ]
          })
        )
      )
      const byId = new Map(p.mods.map((m) => [m.modId, m]))
      get().updateMods((mods) => {
        const next = order.map((id) => byId.get(id)!)
        return next.every((m, i) => m === mods[i]) ? mods : next
      })
      get().toast(cycles.length ? 'info' : 'success', cycles.length ? get().t('autoSortCycles', { n: cycles.length }) : get().t('autoSortDone'))
    },

    sortByName() {
      const title = get().modTitle
      get().updateMods((mods) => [...mods].sort((a, b) => title(a.modId).localeCompare(title(b.modId), undefined, { sensitivity: 'base' })))
    },

    scrollToFocused() {
      const id = get().focused
      if (id) requestAnimationFrame(() => document.getElementById(`row-${id}`)?.scrollIntoView({ block: 'nearest' }))
    },

    select(id, mode, visible) {
      const { selection, anchor } = get()
      if (mode === 'single') {
        set({ selection: [id], anchor: id, focused: id })
      } else if (mode === 'toggle') {
        set({
          selection: selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id],
          anchor: id,
          focused: id
        })
      } else {
        const a = anchor ? visible.indexOf(anchor) : -1
        const b = visible.indexOf(id)
        if (a === -1 || b === -1) return set({ selection: [id], anchor: id, focused: id })
        const [lo, hi] = a < b ? [a, b] : [b, a]
        set({ selection: visible.slice(lo, hi + 1), focused: id })
      }
    },
    setSelection: (ids) => set(ids.length ? { selection: ids } : { selection: [], focused: null, anchor: null }),
    focus: (id) => set({ focused: id }),

    toggleDlc(id) {
      setApp((s) => ({
        ...s,
        disabledDlcs: s.disabledDlcs.includes(id) ? s.disabledDlcs.filter((d) => d !== id) : [...s.disabledDlcs, id]
      }))
    },
    setAllDlc(enabled) {
      setApp((s) => ({ ...s, disabledDlcs: enabled ? [] : (get().env?.game.dlcs ?? []).map((d) => d.id) }))
    },

    async updateSettings(patch) {
      const before = get().app.settings
      setApp((s) => ({ ...s, settings: { ...s.settings, ...patch } }))
      const pathsChanged = ['gameDir', 'userDir', 'workshopDir'].some((k) => k in patch && patch[k as keyof Settings] !== before[k as keyof Settings])
      if (pathsChanged) {
        await flushState()
        await get().refreshEnv()
        await get().rescan()
        await get().syncFromLauncher({ silent: true })
      }
      if ((patch.language && patch.language !== before.language) || (patch.workshopInfo && !before.workshopInfo)) {
        void get().refreshWorkshop()
        if (get().dlcStoreStatus !== 'idle') {
          set({ dlcStoreStatus: 'idle' })
          void get().loadDlcStore()
        }
      }
      if (patch.launcherSync && !before.launcherSync) void get().syncFromLauncher()
    },

    setDensity: (density) => setApp((s) => ({ ...s, settings: { ...s.settings, density } })),
    setLayout: (patch) => setApp((s) => ({ ...s, settings: { ...s.settings, layout: { ...s.settings.layout, ...patch } } })),
    resetLayout: () => setApp((s) => ({ ...s, settings: { ...s.settings, density: 'medium', layout: { ...DEFAULT_LAYOUT } } })),
    resetShortcuts: () => setApp((s) => ({ ...s, settings: { ...s.settings, shortcuts: { ...s.settings.shortcuts, bindings: { ...DEFAULT_SHORTCUTS } } } })),

    async launch(continueLastSave) {
      if (hasUnsavedChanges(get().app)) {
        if (!(await get().saveActive({ quiet: true })) || hasUnsavedChanges(get().app)) return
      }
      set({ busy: 'launch' })
      try {
        await flushState()
        const r = await call(api.launchGame({ playsetId: activeId(), continueLastSave }))
        get().toast('success', get().t('launched', { n: r.enabledCount }))
      } catch (e) {
        get().fail(e)
      } finally {
        set({ busy: null })
      }
    },

    async analyzeConflicts() {
      const p = active()
      if (!p) return
      const ids = p.mods.filter((m) => m.enabled && get().modsById.has(m.modId)).map((m) => m.modId)
      set({ busy: 'conflicts' })
      try {
        const report = await call(api.analyzeConflicts(ids))
        set({ conflicts: { report, orderKey: ids.join('|') } })
        const mods = new Set(report.files.flatMap((f) => f.mods)).size
        get().toast(report.files.length ? 'info' : 'success', report.files.length ? get().t('conflictsFound', { files: report.files.length, mods }) : get().t('conflictsNone'))
      } catch (e) {
        get().fail(e)
      } finally {
        set({ busy: null })
      }
    },

    async syncFromLauncher(opts = {}) {
      if (!launcherEnabled()) return
      const t = get().t
      set({ launcherSyncing: true })
      try {
        const pending = get().app.pendingLauncherDeletes
        if (pending.length) {
          try {
            await call(api.deleteLauncherPlaysets(pending))
            setApp((s) => ({ ...s, pendingLauncherDeletes: s.pendingLauncherDeletes.filter((id) => !pending.includes(id)) }))
          } catch {
            /* still running; try again next time */
          }
        }
        // Retry saves that could not reach the launcher, but never push edits that are not saved yet.
        const pendingExports = get().app.playsets.filter((p) => p.launcherPending && !isDirty(p))
        if (pendingExports.length) {
          await flushState()
          for (const p of pendingExports) {
            try {
              const ex = await call(api.exportToLauncher(p.id, p.id === activeId()))
              const installed = p.mods.filter((e) => get().modsById.has(e.modId))
              patchPlayset(p.id, (x) => ({
                ...x,
                launcherId: ex.playsetId,
                launcherHash: playsetHash(p.name, installed),
                launcherPending: undefined
              }))
            } catch {
              /* still running; keep launcherPending and do not overwrite local changes below */
            }
          }
        }
        const list = await call(api.listLauncherPlaysets())
        const full = await call(api.readLauncherPlaysets(list.map((p) => p.id)))
        const playsets = [...get().app.playsets]
        const seen = new Set<string>()
        let imported = 0
        let updated = 0
        let conflicts = 0
        let removed = 0
        for (const lp of full) {
          if (get().app.pendingLauncherDeletes.includes(lp.id)) continue
          seen.add(lp.id)
          const { entries } = matchMods(lp.mods.map((m) => ({ id: m.gameRegistryId, name: m.name, steamId: m.steamId, enabled: m.enabled })))
          const hash = playsetHash(lp.name, entries)
          let idx = playsets.findIndex((p) => p.launcherId === lp.id)
          if (idx === -1) idx = playsets.findIndex((p) => !p.launcherId && p.name === lp.name)
          const linked = { launcherId: lp.id, launcherHash: hash, launcherPending: undefined }
          if (idx === -1) {
            const now = Date.now()
            playsets.push({ id: uuid(), name: lp.name, mods: entries, createdAt: now, updatedAt: now, savedMods: entries, savedName: lp.name, ...linked })
            imported++
            continue
          }
          const local = playsets[idx]
          if (local.launcherId === lp.id && local.launcherHash === hash) continue // launcher unchanged
          if (!isDirty(local) && !local.launcherPending) {
            if (!sameEntries(local.mods, entries) || local.name !== lp.name) updated++
            playsets[idx] = { ...local, name: lp.name, mods: entries, savedMods: entries, savedName: lp.name, ...linked, updatedAt: Date.now() }
          } else {
            // Both sides changed (or local push is still pending): keep the local copy.
            playsets[idx] = { ...local, launcherId: lp.id }
            conflicts++
          }
        }
        for (let i = 0; i < playsets.length; i++) {
          const p = playsets[i]
          if (p.launcherId && !seen.has(p.launcherId)) {
            playsets[i] = { ...p, launcherId: undefined, launcherHash: undefined }
            removed++
          }
        }
        setApp((s) => ({
          ...s,
          playsets,
          activePlaysetId: playsets.some((p) => p.id === s.activePlaysetId) ? s.activePlaysetId : (playsets[0]?.id ?? null)
        }))
        if (imported || updated) get().toast('success', t('launcherSynced', { imported, updated }))
        if (conflicts) get().toast('info', t('launcherConflicts', { n: conflicts }))
        if (removed) get().toast('info', t('launcherRemoved', { n: removed }))
        if (!opts.silent && !imported && !updated && !conflicts && !removed) get().toast('success', t('launcherUpToDate'))
      } catch (e) {
        if (!opts.silent) get().fail(e)
        else get().toast('error', t('launcherReadFailed', { reason: translateError(lang(), (e as Error).message) }))
      } finally {
        set({ launcherSyncing: false })
      }
    },

    async exportToLauncher(id) {
      if (id === activeId()) {
        await get().saveActive()
        return
      }
      const p = get().app.playsets.find((x) => x.id === id)
      if (!p) return
      try {
        await flushState()
        const r = await call(api.exportToLauncher(id, false))
        const installed = p.mods.filter((e) => get().modsById.has(e.modId))
        patchPlayset(id, (x) => ({ ...x, launcherId: r.playsetId, launcherHash: playsetHash(p.name, installed), launcherPending: undefined }))
        get().toast('success', get().t('exportedToLauncher', { name: p.name, n: r.written }))
      } catch (e) {
        get().fail(e)
      }
    },

    async refreshWorkshop(opts = {}) {
      const { app, mods } = get()
      if (!app.settings.workshopInfo) return
      const steamLang = steamLanguage(lang())
      const now = Date.now()
      const fresh = (id: string) => {
        const w = get().workshop[id]
        const loc = w?.localized?.[steamLang]
        return !!w?.fetchedAt && now - w.fetchedAt < WORKSHOP_TTL && ((!!loc && now - loc.fetchedAt < WORKSHOP_TTL) || !!w.error?.startsWith('result:'))
      }

      if (opts.ids) {
        const targetIds = [...new Set(opts.ids)].filter((id) => opts.force || !fresh(id))
        if (!targetIds.length) return
        const batch: string[] = []
        const waits: Promise<void>[] = []
        for (const id of targetIds) {
          const key = `${steamLang}:${id}`
          const existing = inFlightWorkshop.get(key)
          if (existing && !opts.force) waits.push(existing)
          else batch.push(id)
        }
        if (batch.length) {
          const req = api.refreshWorkshop(batch, steamLang, !!opts.force).then((r) => {
            if (r.ok) set((s) => ({ workshop: { ...s.workshop, ...r.value } }))
          })
          for (const id of batch) {
            const key = `${steamLang}:${id}`
            const done = req.finally(() => {
              if (inFlightWorkshop.get(key) === done) inFlightWorkshop.delete(key)
            })
            inFlightWorkshop.set(key, done)
            waits.push(done)
          }
        }
        await Promise.all(waits)
        return
      }

      const gen = ++workshopGen
      const all = [...new Set(mods.filter((m) => m.source === 'steam' && m.remoteFileId).map((m) => m.remoteFileId!))]
      // Mods of the active playset first, so what the user is looking at fills in quickly.
      const inPlayset = new Set((active()?.mods ?? []).map((e) => get().modsById.get(e.modId)?.remoteFileId).filter(Boolean))
      const ids = all.filter((id) => opts.force || !fresh(id)).sort((a, b) => Number(inPlayset.has(b)) - Number(inPlayset.has(a)))
      if (!ids.length) {
        set({ workshopProgress: null })
        return
      }
      set({ workshopProgress: { done: 0, total: ids.length } })
      try {
        for (let i = 0; i < ids.length; i += 6) {
          if (gen !== workshopGen) return
          const chunk = ids.slice(i, i + 6)
          const toFetch = opts.force ? chunk : chunk.filter((id) => !fresh(id))
          if (toFetch.length) {
            const r = await api.refreshWorkshop(toFetch, steamLang, !!opts.force)
            if (r.ok) set((s) => ({ workshop: { ...s.workshop, ...r.value } }))
          }
          if (gen === workshopGen) set({ workshopProgress: { done: Math.min(ids.length, i + chunk.length), total: ids.length } })
        }
      } finally {
        if (gen === workshopGen) set({ workshopProgress: null })
      }
    },

    async loadDlcStore(force = false) {
      if (!get().app.settings.workshopInfo || get().dlcStoreStatus === 'loading') return
      set({ dlcStoreStatus: 'loading' })
      const r = await api.getDlcStoreInfo(steamLanguage(lang()), force)
      if (r.ok) set({ dlcStore: r.value, dlcStoreStatus: 'ok' })
      else set({ dlcStoreStatus: 'error' })
    },

    modTitle(id) {
      const m = get().modsById.get(id)
      if (!m) return id
      if (get().app.settings.workshopInfo && m.remoteFileId && m.source === 'steam') {
        const loc = get().workshop[m.remoteFileId]?.localized?.[steamLanguage(lang())]
        if (loc?.title) return loc.title
      }
      return m.name
    },

    async exportPlaysetFile(id) {
      const p = get().app.playsets.find((x) => x.id === id)
      if (!p) return
      const { modsById } = get()
      const data: SharedPlaysetFile = {
        format: 'stellaris-mod-manager-playset',
        version: 1,
        name: p.name,
        mods: p.mods.map((e) => {
          const m = modsById.get(e.modId)
          return { id: e.modId, name: m?.name ?? e.modId, steamId: m?.remoteFileId, enabled: e.enabled }
        })
      }
      try {
        const path = await call(api.exportPlaysetFile(data))
        if (path) get().toast('success', get().t('playsetExported', { path }))
      } catch (e) {
        get().fail(e)
      }
    },

    async importPlaysetFile() {
      try {
        if (!(await get().resolveUnsaved('switch'))) return
        const data = await call(api.importPlaysetFile())
        if (!data) return
        const { entries, found, missing } = matchMods(data.mods)
        get().createPlayset(data.name, entries)
        get().toast(missing ? 'info' : 'success', get().t('playsetImported', { name: data.name, found, missing }))
      } catch (e) {
        get().fail(e)
      }
    },

    async copyModList(id) {
      const p = get().app.playsets.find((x) => x.id === id)
      if (!p) return
      const { modsById, modTitle } = get()
      const lines = p.mods.map((e, i) => {
        const m = modsById.get(e.modId)
        const link = m?.remoteFileId ? ` — https://steamcommunity.com/sharedfiles/filedetails/?id=${m.remoteFileId}` : ''
        return `${i + 1}. ${e.enabled ? '' : '(off) '}${modTitle(e.modId)}${link}`
      })
      try {
        await navigator.clipboard.writeText(`${p.name}\n${lines.join('\n')}\n`)
        get().toast('success', get().t('copiedModList'))
      } catch (e) {
        get().fail(e)
      }
    },

    async importCurrentGameMods() {
      try {
        if (!(await get().resolveUnsaved('switch'))) return
        const ids = await call(api.readCurrentGameMods())
        get().createPlayset(
          get().t('currentModsPlayset'),
          ids.map((id) => ({ modId: id, enabled: true }))
        )
        get().setView('playset')
      } catch (e) {
        get().fail(e)
      }
    },

    async createMod(opts) {
      try {
        const mod = await call(api.createLocalMod(opts))
        await get().rescan()
        get().toast('success', get().t('modCreated', { name: mod.name }))
        return true
      } catch (e) {
        get().fail(e)
        return false
      }
    }
  }
})

export function useActivePlayset(): Playset | undefined {
  return useApp((s) => s.app.playsets.find((p) => p.id === s.app.activePlaysetId))
}

/** Returns a function giving the display title of a mod (localized Workshop title when available). */
export function useModTitle(): (id: string) => string {
  // A new function whenever anything the title depends on changes, so memoized lists refresh.
  const workshop = useApp((s) => s.workshop)
  const modsById = useApp((s) => s.modsById)
  const language = useApp((s) => s.app.settings.language)
  const enabled = useApp((s) => s.app.settings.workshopInfo)
  return useMemo(() => (id: string) => useApp.getState().modTitle(id), [workshop, modsById, language, enabled])
}
