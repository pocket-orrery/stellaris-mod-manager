import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SmmApi } from '../src/shared/api'
import { defaultState } from '../src/shared/state'
import type { AppState, LauncherPlayset, ModInfo, WorkshopInfo } from '../src/shared/types'
import { resolveDependency } from '../src/renderer/src/analysis'
import { unwrapSteamLink } from '../src/renderer/src/html'

function makeMod(id: string, name: string, steamId?: string): ModInfo {
  return {
    id,
    name,
    tags: [],
    dependencies: [],
    path: `/mods/${id}`,
    descriptorPath: `/user/${id}`,
    descriptorMissing: false,
    source: steamId ? 'steam' : 'local',
    remoteFileId: steamId,
    missingFiles: false,
    isArchive: false
  }
}

interface FakeBackend {
  api: SmmApi
  savedStates: AppState[]
  appliedIds: (string | null)[]
  exportedCalls: { id: string; setActive: boolean }[]
  refreshCalls: { ids: string[]; lang: string; force: boolean }[]
  setState: (next: AppState) => void
  setMods: (mods: ModInfo[]) => void
  setLauncherPlaysets: (list: LauncherPlayset[]) => void
  setExportError: (err: string | null) => void
  setRefreshHandler: (fn: ((ids: string[], lang: string, force: boolean) => Promise<Record<string, WorkshopInfo>>) | null) => void
}

function createFakeBackend(): FakeBackend {
  let state: AppState = defaultState()
  let mods: ModInfo[] = []
  let launcherPlaysets: LauncherPlayset[] = []
  let exportError: string | null = null
  let refreshHandler: ((ids: string[], lang: string, force: boolean) => Promise<Record<string, WorkshopInfo>>) | null = null
  const savedStates: AppState[] = []
  const appliedIds: (string | null)[] = []
  const exportedCalls: { id: string; setActive: boolean }[] = []
  const refreshCalls: { ids: string[]; lang: string; force: boolean }[] = []

  const api: SmmApi = {
    getEnvironment: async () => ({
      ok: true,
      value: {
        platform: 'win32',
        appVersion: '0.4.0',
        dataDir: '/app/data',
        launcherDbExists: true,
        paths: { gameDir: '/game', userDir: '/user', workshopDir: '/ws', steamDir: '/steam', detected: { gameDir: true, userDir: true, workshopDir: true } },
        game: { found: true, exePath: '/game/stellaris.exe', version: 'v3.12.4', rawVersion: 'v3.12.4', dlcs: [], continueGame: null }
      }
    }),
    loadState: async () => ({ ok: true, value: structuredClone(state) }),
    saveState: async (s) => {
      state = structuredClone(s)
      savedStates.push(structuredClone(s))
      return { ok: true, value: undefined }
    },
    scanMods: async () => ({ ok: true, value: { mods: structuredClone(mods), warnings: [] } }),
    applyPlayset: async (id) => {
      appliedIds.push(id)
      const p = state.playsets.find((x) => x.id === id)
      return { ok: true, value: { enabledCount: p?.mods.filter((m) => m.enabled).length ?? 0, generatedDescriptors: 0, backupPath: '' } }
    },
    launchGame: async (opts) => {
      const p = state.playsets.find((x) => x.id === opts.playsetId)
      return { ok: true, value: { enabledCount: p?.mods.filter((m) => m.enabled).length ?? 0, generatedDescriptors: 0, backupPath: '' } }
    },
    readCurrentGameMods: async () => ({ ok: true, value: [] }),
    listLauncherPlaysets: async () => ({
      ok: true,
      value: launcherPlaysets.map((p) => ({ id: p.id, name: p.name, isActive: p.isActive, modCount: p.mods.length }))
    }),
    readLauncherPlaysets: async (ids) => ({ ok: true, value: structuredClone(launcherPlaysets.filter((p) => ids.includes(p.id))) }),
    exportToLauncher: async (id, setActive) => {
      exportedCalls.push({ id, setActive })
      if (exportError) return { ok: false, error: exportError }
      const p = state.playsets.find((x) => x.id === id)
      const targetId = p?.launcherId ?? 'l-new'
      if (p) {
        const updated: LauncherPlayset = {
          id: targetId,
          name: p.name,
          isActive: setActive,
          mods: p.mods.map((e) => {
            const m = mods.find((x) => x.id === e.modId)
            return { gameRegistryId: e.modId, steamId: m?.remoteFileId ?? '', name: m?.name ?? e.modId, dirPath: m?.path ?? '', enabled: e.enabled }
          })
        }
        const idx = launcherPlaysets.findIndex((lp) => lp.id === targetId)
        if (idx === -1) launcherPlaysets.push(updated)
        else launcherPlaysets[idx] = updated
      }
      return { ok: true, value: { playsetId: targetId, written: p?.mods.length ?? 0, missing: [], backupPath: '' } }
    },
    deleteLauncherPlaysets: async () => ({ ok: true, value: '' }),
    getWorkshopCache: async () => ({ ok: true, value: {} }),
    getDlcStoreInfo: async () => ({ ok: true, value: {} }),
    refreshWorkshop: async (ids, lang, force) => {
      refreshCalls.push({ ids, lang, force })
      if (refreshHandler) return { ok: true, value: await refreshHandler(ids, lang, force) }
      const now = Date.now()
      const out: Record<string, WorkshopInfo> = {}
      for (const id of ids) {
        out[id] = { id, fetchedAt: now, title: `WS ${id}`, localized: { [lang]: { title: `Loc ${id}`, descriptionHtml: '', fetchedAt: now } } }
      }
      return { ok: true, value: out }
    },
    analyzeConflicts: async () => ({ ok: true, value: { files: [], scannedMods: 0, skippedArchives: [] } }),
    exportPlaysetFile: async () => ({ ok: true, value: null }),
    importPlaysetFile: async () => ({ ok: true, value: null }),
    createLocalMod: async () => ({ ok: false, error: 'notImpl' }),
    pickFolder: async () => ({ ok: true, value: null }),
    openPath: async () => ({ ok: true, value: undefined }),
    openExternal: async () => ({ ok: true, value: undefined }),
    imageUrl: (p) => p
  }

  return {
    api,
    savedStates,
    appliedIds,
    exportedCalls,
    refreshCalls,
    setState: (next) => {
      state = structuredClone(next)
    },
    setMods: (m) => {
      mods = m
    },
    setLauncherPlaysets: (l) => {
      launcherPlaysets = l
    },
    setExportError: (e) => {
      exportError = e
    },
    setRefreshHandler: (fn) => {
      refreshHandler = fn
    }
  }
}

let backend: FakeBackend

beforeEach(() => {
  vi.resetModules()
  backend = createFakeBackend()
  ;(globalThis as { window?: unknown }).window = { api: backend.api }
})

afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})

describe('renderer store', () => {
  it('saveActive flushes savedMods, savedName and savedDisabledDlcs immediately', async () => {
    const { isDirty, isDlcDirty, useApp } = await import('../src/renderer/src/store')
    const modA = makeMod('mod/a.mod', 'Mod A')
    backend.setMods([modA])
    backend.setState({
      ...defaultState(),
      activePlaysetId: 'p1',
      playsets: [
        {
          id: 'p1',
          name: 'Playset 1',
          mods: [],
          savedMods: [],
          savedName: 'Playset 1',
          createdAt: 1,
          updatedAt: 1
        }
      ]
    })

    await useApp.getState().init()
    useApp.getState().addToPlayset(['mod/a.mod'])
    useApp.getState().toggleDlc('dlc/test.dlc')
    expect(isDirty(useApp.getState().app.playsets[0])).toBe(true)
    expect(isDlcDirty(useApp.getState().app)).toBe(true)

    const ok = await useApp.getState().saveActive({ quiet: true })
    expect(ok).toBe(true)
    expect(isDirty(useApp.getState().app.playsets[0])).toBe(false)
    expect(isDlcDirty(useApp.getState().app)).toBe(false)

    const lastSaved = backend.savedStates[backend.savedStates.length - 1]
    expect(lastSaved.playsets[0].savedMods).toEqual([{ modId: 'mod/a.mod', enabled: true }])
    expect(lastSaved.savedDisabledDlcs).toEqual(['dlc/test.dlc'])
  })

  it('discardChanges flushes reverted mods and deletes never-saved playsets', async () => {
    const { useApp } = await import('../src/renderer/src/store')
    const modA = makeMod('mod/a.mod', 'Mod A')
    backend.setMods([modA])
    backend.setState({
      ...defaultState(),
      activePlaysetId: 'p1',
      playsets: [
        {
          id: 'p1',
          name: 'Saved',
          mods: [],
          savedMods: [],
          savedName: 'Saved',
          createdAt: 1,
          updatedAt: 1
        }
      ]
    })

    await useApp.getState().init()
    useApp.getState().addToPlayset(['mod/a.mod'])
    await useApp.getState().discardChanges()
    expect(useApp.getState().app.playsets[0].mods).toEqual([])
    expect(backend.savedStates[backend.savedStates.length - 1].playsets[0].mods).toEqual([])

    const newId = useApp.getState().createPlayset('Never Saved', [{ modId: 'mod/a.mod', enabled: true }], false)
    expect(useApp.getState().app.playsets.some((p) => p.id === newId)).toBe(true)
    await useApp.getState().discardChanges()
    expect(useApp.getState().app.playsets.some((p) => p.id === newId)).toBe(false)
    expect(useApp.getState().app.activePlaysetId).toBe('p1')
  })

  it('targeted refreshWorkshop does not abort background refresh and clears workshopProgress', async () => {
    const { useApp } = await import('../src/renderer/src/store')
    const mods = Array.from({ length: 8 }, (_, i) => makeMod(`mod/ugc_${100 + i}.mod`, `Mod ${i}`, String(100 + i)))
    backend.setMods(mods)
    backend.setState({ ...defaultState(), settings: { ...defaultState().settings, launcherSync: false } })

    let releaseChunk1!: () => void
    const chunk1Gate = new Promise<void>((r) => {
      releaseChunk1 = r
    })
    let chunk1Entered = false

    backend.setRefreshHandler(async (ids, lang) => {
      if (ids.length === 6) {
        chunk1Entered = true
        await chunk1Gate
      }
      const now = Date.now()
      return Object.fromEntries(ids.map((id) => [id, { id, fetchedAt: now, localized: { [lang]: { title: `T${id}`, descriptionHtml: '', fetchedAt: now } } }]))
    })

    useApp.setState({ mods, modsById: new Map(mods.map((m) => [m.id, m])) })
    const fullPromise = useApp.getState().refreshWorkshop()
    while (!chunk1Entered) await new Promise((r) => setTimeout(r, 5))

    expect(useApp.getState().workshopProgress).toEqual({ done: 0, total: 8 })
    await useApp.getState().refreshWorkshop({ ids: ['107'] })
    expect(useApp.getState().workshop['107']).toBeDefined()
    expect(useApp.getState().workshopProgress).toEqual({ done: 0, total: 8 })

    releaseChunk1()
    await fullPromise

    expect(useApp.getState().workshopProgress).toBeNull()
    expect(Object.keys(useApp.getState().workshop)).toHaveLength(8)
    // 107 was already fetched on demand, so chunk 2 only needed 106.
    const chunk2Call = backend.refreshCalls.find((c) => c.ids.includes('106'))
    expect(chunk2Call?.ids).toEqual(['106'])
  })

  it('syncFromLauncher retries launcherPending edits instead of overwriting them', async () => {
    const { useApp } = await import('../src/renderer/src/store')
    const modA = makeMod('mod/a.mod', 'Mod A')
    const modB = makeMod('mod/b.mod', 'Mod B')
    backend.setMods([modA, modB])
    backend.setLauncherPlaysets([
      { id: 'L1', name: 'Main', isActive: true, mods: [{ gameRegistryId: 'mod/b.mod', steamId: '', name: 'Mod B', dirPath: '', enabled: true }] }
    ])
    backend.setState({
      ...defaultState(),
      activePlaysetId: 'p1',
      playsets: [
        {
          id: 'p1',
          name: 'Main',
          mods: [{ modId: 'mod/a.mod', enabled: true }],
          savedMods: [{ modId: 'mod/a.mod', enabled: true }],
          savedName: 'Main',
          launcherId: 'L1',
          launcherHash: 'old-hash',
          launcherPending: true,
          createdAt: 1,
          updatedAt: 1
        }
      ]
    })

    backend.setExportError('launcherDbBusy')
    await useApp.getState().init()
    expect(useApp.getState().app.playsets[0].mods).toEqual([{ modId: 'mod/a.mod', enabled: true }])
    expect(useApp.getState().app.playsets[0].launcherPending).toBe(true)

    backend.setExportError(null)
    await useApp.getState().syncFromLauncher({ silent: true })
    expect(backend.exportedCalls.some((c) => c.id === 'p1')).toBe(true)
    expect(useApp.getState().app.playsets[0].launcherPending).toBeUndefined()
    expect(useApp.getState().app.playsets[0].mods).toEqual([{ modId: 'mod/a.mod', enabled: true }])
  })

  it('syncFromLauncher does not push unsaved edits of a launcherPending playset', async () => {
    const { useApp } = await import('../src/renderer/src/store')
    const modA = makeMod('mod/a.mod', 'Mod A')
    const modB = makeMod('mod/b.mod', 'Mod B')
    backend.setMods([modA, modB])
    backend.setLauncherPlaysets([
      { id: 'L1', name: 'Main', isActive: true, mods: [{ gameRegistryId: 'mod/b.mod', steamId: '', name: 'Mod B', dirPath: '', enabled: true }] }
    ])
    backend.setState({
      ...defaultState(),
      activePlaysetId: 'p1',
      playsets: [
        {
          id: 'p1',
          name: 'Main',
          // Saved while the launcher was running, then edited again without saving.
          mods: [
            { modId: 'mod/a.mod', enabled: true },
            { modId: 'mod/b.mod', enabled: true }
          ],
          savedMods: [{ modId: 'mod/a.mod', enabled: true }],
          savedName: 'Main',
          launcherId: 'L1',
          launcherHash: 'old-hash',
          launcherPending: true,
          createdAt: 1,
          updatedAt: 1
        }
      ]
    })

    await useApp.getState().init()
    expect(backend.exportedCalls.some((c) => c.id === 'p1')).toBe(false)
    const p = useApp.getState().app.playsets[0]
    expect(p.launcherPending).toBe(true)
    expect(p.mods).toHaveLength(2) // local edits kept, not replaced by the launcher copy
  })

  it('autoSort orders by Workshop requiredItems via Steam ID', async () => {
    const { useApp } = await import('../src/renderer/src/store')
    const modPatch = makeMod('mod/ugc_100.mod', 'Patch', '100')
    const modBase = makeMod('mod/ugc_200.mod', 'Base', '200')
    useApp.setState({
      mods: [modPatch, modBase],
      modsById: new Map([
        [modPatch.id, modPatch],
        [modBase.id, modBase]
      ]),
      workshop: {
        '100': { id: '100', requiredItems: [{ id: '200', title: 'Base Localized' }] }
      },
      app: {
        ...defaultState(),
        activePlaysetId: 'p1',
        playsets: [
          {
            id: 'p1',
            name: 'P',
            mods: [
              { modId: modPatch.id, enabled: true },
              { modId: modBase.id, enabled: true }
            ],
            savedMods: [],
            savedName: 'P',
            createdAt: 1,
            updatedAt: 1
          }
        ]
      }
    })

    useApp.getState().autoSort()
    expect(useApp.getState().app.playsets[0].mods.map((m) => m.modId)).toEqual([modBase.id, modPatch.id])
  })

  it('tracks and saves standalone DLC changes without an active playset', async () => {
    const { isDlcDirty, useApp } = await import('../src/renderer/src/store')
    useApp.setState({ app: defaultState() })
    useApp.getState().toggleDlc('dlc/x.dlc')
    expect(isDlcDirty(useApp.getState().app)).toBe(true)

    await useApp.getState().discardDlcChanges()
    expect(isDlcDirty(useApp.getState().app)).toBe(false)
    expect(useApp.getState().app.disabledDlcs).toEqual([])

    useApp.getState().toggleDlc('dlc/x.dlc')
    expect(await useApp.getState().saveActive({ quiet: true })).toBe(true)
    expect(backend.appliedIds).toContain(null)
    expect(isDlcDirty(useApp.getState().app)).toBe(false)
  })

  it('leaves DLC edits made during a save pending until the next save', async () => {
    let finishApply!: () => void
    const applying = new Promise<void>((resolve) => { finishApply = resolve })
    const originalApply = backend.api.applyPlayset
    const apply = vi.spyOn(backend.api, 'applyPlayset').mockImplementationOnce(async (id, disabledDlcs) => {
      await applying
      return originalApply(id, disabledDlcs)
    })
    const { isDlcDirty, useApp } = await import('../src/renderer/src/store')
    useApp.setState({ app: defaultState() })
    useApp.getState().toggleDlc('dlc/first.dlc')

    const firstSave = useApp.getState().saveActive({ quiet: true })
    await vi.waitFor(() => expect(apply).toHaveBeenCalledWith(null, ['dlc/first.dlc']))
    useApp.getState().toggleDlc('dlc/second.dlc')
    expect(await useApp.getState().saveActive({ quiet: true })).toBe(false)
    finishApply()

    expect(await firstSave).toBe(true)
    expect(backend.savedStates.at(-1)?.savedDisabledDlcs).toEqual(['dlc/first.dlc'])
    expect(isDlcDirty(useApp.getState().app)).toBe(true)

    expect(await useApp.getState().saveActive({ quiet: true })).toBe(true)
    expect(apply).toHaveBeenLastCalledWith(null, ['dlc/first.dlc', 'dlc/second.dlc'])
    expect(backend.savedStates.at(-1)?.savedDisabledDlcs).toEqual(['dlc/first.dlc', 'dlc/second.dlc'])
    expect(isDlcDirty(useApp.getState().app)).toBe(false)
  })

  it('switches saved playsets using the saved DLC settings and keeps DLC edits pending', async () => {
    const apply = vi.spyOn(backend.api, 'applyPlayset')
    const { isDlcDirty, useApp } = await import('../src/renderer/src/store')
    const savedDlc = 'dlc/saved.dlc'
    const draftDlc = 'dlc/draft.dlc'
    const playsets = ['p1', 'p2'].map((id) => ({
      id, name: id, mods: [], savedMods: [], savedName: id, createdAt: 1, updatedAt: 1
    }))
    useApp.setState({
      app: { ...defaultState(), playsets, activePlaysetId: 'p1', disabledDlcs: [savedDlc], savedDisabledDlcs: [savedDlc] }
    })
    useApp.getState().toggleDlc(savedDlc)
    useApp.getState().toggleDlc(draftDlc)

    expect(await useApp.getState().switchPlayset('p2')).toBe(true)
    expect(apply).toHaveBeenCalledExactlyOnceWith('p2', [savedDlc])
    expect(useApp.getState().app.activePlaysetId).toBe('p2')
    expect(useApp.getState().app.disabledDlcs).toEqual([draftDlc])
    expect(isDlcDirty(useApp.getState().app)).toBe(true)

    await useApp.getState().discardDlcChanges()
    expect(useApp.getState().app.disabledDlcs).toEqual([savedDlc])
    expect(isDlcDirty(useApp.getState().app)).toBe(false)
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('updates shortcut settings, persists toggle state, and restores default bindings', async () => {
    const { useApp } = await import('../src/renderer/src/store')
    await useApp.getState().init()

    const cur = useApp.getState().app.settings.shortcuts
    expect(cur.enabled).toBe(true)
    expect(cur.bindings.save).toBe('Ctrl+S')

    await useApp.getState().updateSettings({
      shortcuts: {
        enabled: false,
        bindings: { ...cur.bindings, save: 'Ctrl+Shift+S', remove: '' }
      }
    })
    expect(useApp.getState().app.settings.shortcuts.enabled).toBe(false)
    expect(useApp.getState().app.settings.shortcuts.bindings.save).toBe('Ctrl+Shift+S')
    expect(useApp.getState().app.settings.shortcuts.bindings.remove).toBe('')

    useApp.getState().resetShortcuts()
    expect(useApp.getState().app.settings.shortcuts.enabled).toBe(false)
    expect(useApp.getState().app.settings.shortcuts.bindings.save).toBe('Ctrl+S')
    expect(useApp.getState().app.settings.shortcuts.bindings.remove).toBe('Delete')
  })

  it('undoes and redoes toggle/remove/move edits and clears focus on setSelection([])', async () => {
    const { useApp } = await import('../src/renderer/src/store')
    const modA = makeMod('mod/a.mod', 'Mod A')
    const modB = makeMod('mod/b.mod', 'Mod B')
    backend.setMods([modA, modB])
    backend.setState({
      ...defaultState(),
      activePlaysetId: 'p1',
      playsets: [
        {
          id: 'p1',
          name: 'P',
          mods: [
            { modId: modA.id, enabled: true },
            { modId: modB.id, enabled: true }
          ],
          savedMods: [
            { modId: modA.id, enabled: true },
            { modId: modB.id, enabled: true }
          ],
          savedName: 'P',
          createdAt: 1,
          updatedAt: 1
        }
      ]
    })

    await useApp.getState().init()

    useApp.getState().setEnabled([modA.id], false)
    expect(useApp.getState().app.playsets[0].mods[0].enabled).toBe(false)
    useApp.getState().undo()
    expect(useApp.getState().app.playsets[0].mods[0].enabled).toBe(true)
    useApp.getState().redo()
    expect(useApp.getState().app.playsets[0].mods[0].enabled).toBe(false)

    useApp.getState().moveBy([modA.id], 1)
    expect(useApp.getState().app.playsets[0].mods.map((m) => m.modId)).toEqual([modB.id, modA.id])
    useApp.getState().undo()
    expect(useApp.getState().app.playsets[0].mods.map((m) => m.modId)).toEqual([modA.id, modB.id])

    useApp.getState().removeFromPlayset([modA.id])
    expect(useApp.getState().app.playsets[0].mods.map((m) => m.modId)).toEqual([modB.id])
    useApp.getState().undo()
    expect(useApp.getState().app.playsets[0].mods.map((m) => m.modId)).toEqual([modA.id, modB.id])

    useApp.getState().select(modA.id, 'single', [modA.id, modB.id])
    expect(useApp.getState().focused).toBe(modA.id)
    useApp.getState().setSelection([])
    expect(useApp.getState().selection).toEqual([])
    expect(useApp.getState().focused).toBeNull()
    expect(useApp.getState().anchor).toBeNull()
  })
})

describe('analysis and html helpers', () => {
  it('resolves dependencies by steamId and localized title, and unwraps Steam linkfilter URLs', () => {
    const mods = [makeMod('mod/ugc_222.mod', 'Original Name', '222')]
    const playsetMods = [{ modId: 'mod/ugc_222.mod', enabled: false }]
    const title = (id: string) => (id === 'mod/ugc_222.mod' ? '中文名称' : id)

    expect(resolveDependency({ steamId: '222', name: 'Renamed On Workshop' }, mods, playsetMods, title)).toEqual({
      kind: 'disabled',
      modId: 'mod/ugc_222.mod'
    })
    expect(resolveDependency({ name: '中文名称' }, mods, [], title)).toEqual({
      kind: 'installed',
      modId: 'mod/ugc_222.mod'
    })
    expect(unwrapSteamLink('https://steamcommunity.com/linkfilter/?u=https%3A%2F%2Fexample.com%2Fguide')).toBe('https://example.com/guide')
    expect(unwrapSteamLink('https://github.com/example')).toBe('https://github.com/example')
  })
})
