import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { parseDescriptor, serializeDescriptor } from '../src/main/core/descriptor'
import { readDlcLoad, writeDlcLoad } from '../src/main/core/dlcLoad'
import { analyzeConflicts } from '../src/main/core/conflicts'
import { writeFileAtomic } from '../src/main/core/fsutil'
import { listDlcs, readGameInfo, splitArgs } from '../src/main/core/game'
import {
  configureSqlJs,
  deleteLauncherPlaysets,
  exportPlaysetToLauncher,
  listLauncherPlaysets,
  readLauncherPlaysets
} from '../src/main/core/launcherDb'
import { parseLibraryFolders } from '../src/main/core/paths'
import { ensureDescriptors, scanMods } from '../src/main/core/scanner'
import { isInstallerBuild, migrateLegacyInstallData, normalizeState, resolveAppDataDir, Store } from '../src/main/core/store'
import { findDependencyIssues, moveIds, sortByDependencies } from '../src/shared/sorting'
import { summarizeConflicts } from '../src/shared/conflicts'
import { DEFAULT_SHORTCUTS, formatShortcut, matchesShortcut, normalizeShortcut, shortcutFromEvent } from '../src/shared/shortcuts'
import { playsetHash, sameEntries, sameStringSet } from '../src/shared/state'
import { extractWorkshopPage, parseJsonResponse, WorkshopCache } from '../src/main/core/workshop'
import { DlcStoreCache, matchDlc, normalizeDlcName } from '../src/main/core/steamStore'
import { checkCompatibility, extractVersion } from '../src/shared/version'
import { buildFixture, buildLauncherDb, openDb, WASM_PATH, type Fixture } from './helpers'

beforeAll(() => configureSqlJs(WASM_PATH))

describe('descriptor', () => {
  it('parses strings, lists, comments and escaped quotes', () => {
    const d = parseDescriptor(
      '# comment\nname="A \\"quoted\\" mod"\ntags={\n "Gameplay" "Balance"\n}\nversion=1.0\nsupported_version="v3.*"\ndependencies={ "Other" }'
    )
    expect(d.name).toBe('A "quoted" mod')
    expect(d.tags).toEqual(['Gameplay', 'Balance'])
    expect(d.version).toBe('1.0')
    expect(d.dependencies).toEqual(['Other'])
  })

  it('round-trips through serialize', () => {
    const d = { name: 'X', tags: ['a', 'b'], path: 'C:/x/y', remote_file_id: '1' }
    expect(parseDescriptor(serializeDescriptor(d))).toEqual(d)
  })

  it('tolerates BOM and garbage', () => {
    expect(parseDescriptor('\uFEFFname="ok"\n}}}= =\nversion="2"').name).toBe('ok')
  })
})

describe('version', () => {
  it('extracts versions', () => {
    expect(extractVersion('Andromeda v3.12.4 (e3b1)')).toBe('3.12.4')
    expect(extractVersion('v3.12.*')).toBe('3.12.*')
  })
  it('checks compatibility', () => {
    expect(checkCompatibility('v3.12.*', 'v3.12.4')).toBe('ok')
    expect(checkCompatibility('v3.*', 'v3.12.4')).toBe('ok')
    expect(checkCompatibility('v3.12', 'v3.12.4')).toBe('ok')
    expect(checkCompatibility('v3.11.*', 'v3.12.4')).toBe('mismatch')
    expect(checkCompatibility('3.12.3', 'v3.12.4')).toBe('mismatch')
    expect(checkCompatibility(undefined, 'v3.12.4')).toBe('unknown')
  })
})

describe('sorting', () => {
  const mods = new Map(
    [
      { id: 'a', name: 'Patch', dependencies: ['Base'] },
      { id: 'b', name: 'Base', dependencies: [] },
      { id: 'c', name: 'Other', dependencies: [] },
      { id: 'd', name: 'Patch2', dependencies: ['Patch', 'Missing'] }
    ].map((m) => [m.id, m])
  )
  it('pulls dependencies up and keeps order otherwise', () => {
    expect(sortByDependencies(['d', 'a', 'c', 'b'], mods).order).toEqual(['b', 'a', 'd', 'c'])
    expect(sortByDependencies(['b', 'a', 'c', 'd'], mods).order).toEqual(['b', 'a', 'c', 'd'])
    // A framework at the bottom moves up to just before its first dependent.
    expect(sortByDependencies(['c', 'a', 'b'], mods).order).toEqual(['c', 'b', 'a'])
  })
  it('handles cycles without losing mods', () => {
    const cyc = new Map([
      ['x', { id: 'x', name: 'X', dependencies: ['Y'] }],
      ['y', { id: 'y', name: 'Y', dependencies: ['X'] }],
      ['z', { id: 'z', name: 'Z', dependencies: [] }]
    ])
    const r = sortByDependencies(['x', 'y', 'z'], cyc)
    expect([...r.order].sort()).toEqual(['x', 'y', 'z'])
    expect(r.order[2]).toBe('z')
    expect(r.cycles).toEqual(['x', 'y'])
  })
  it('moves multiple ids', () => {
    expect(moveIds(['a', 'b', 'c', 'd', 'e'], ['b', 'd'], 0)).toEqual(['b', 'd', 'a', 'c', 'e'])
    expect(moveIds(['a', 'b', 'c', 'd', 'e'], ['a', 'c'], 99)).toEqual(['b', 'd', 'e', 'a', 'c'])
  })
  it('finds dependency issues', () => {
    const issues = findDependencyIssues(['a', 'b', 'd'], mods)
    expect(issues).toEqual([
      { modId: 'a', missing: [], wrongOrder: ['Base'] },
      { modId: 'd', missing: ['Missing'], wrongOrder: [] }
    ])
  })
  it('pulls up Workshop requiredSteamIds when descriptor dependencies are empty', () => {
    const wsMods = new Map([
      ['p', { id: 'p', name: 'Patch', dependencies: [], steamId: '100', requiredSteamIds: ['200'] }],
      ['b', { id: 'b', name: 'Base (CN)', dependencies: [], steamId: '200' }]
    ])
    expect(sortByDependencies(['p', 'b'], wsMods).order).toEqual(['b', 'p'])
  })
})

describe('paths', () => {
  it('parses libraryfolders.vdf', () => {
    const vdf = `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"D:\\\\SteamLibrary"\n\t\t"apps"\n\t\t{\n\t\t\t"281990"\t\t"123"\n\t\t}\n\t}\n}`
    expect(parseLibraryFolders(vdf)).toEqual(['C:\\Program Files (x86)\\Steam', 'D:\\SteamLibrary'])
  })
  it('splits launch args', () => {
    expect(splitArgs('-debug_mode "--foo bar" -x')).toEqual(['-debug_mode', '--foo bar', '-x'])
  })
})

describe('with fixture', () => {
  let fx: Fixture
  beforeAll(async () => {
    fx = await buildFixture()
  })

  it('scans mods from .mod files and the workshop folder', async () => {
    const { mods } = await scanMods({ userDir: fx.userDir, workshopDir: fx.workshopDir })
    const byId = new Map(mods.map((m) => [m.id, m]))
    expect([...byId.keys()].sort()).toEqual(['mod/gone.mod', 'mod/my_local.mod', 'mod/ugc_111.mod', 'mod/ugc_222.mod'])
    const uiod = byId.get('mod/ugc_111.mod')!
    expect(uiod.source).toBe('steam')
    expect(uiod.version).toBe('1.2') // inner descriptor wins over stale .mod
    expect(uiod.tags).toEqual(['Graphics', 'Interface'])
    expect(uiod.picture).toMatch(/thumbnail\.png$/)
    const patch = byId.get('mod/ugc_222.mod')!
    expect(patch.descriptorMissing).toBe(true)
    expect(patch.dependencies).toEqual(['UI Overhaul Dynamic'])
    expect(byId.get('mod/my_local.mod')!.source).toBe('local')
    expect(byId.get('mod/my_local.mod')!.missingFiles).toBe(false)
    expect(byId.get('mod/gone.mod')!.missingFiles).toBe(true)
  })

  it('generates missing descriptors', async () => {
    const { mods } = await scanMods({ userDir: fx.userDir, workshopDir: fx.workshopDir })
    const n = await ensureDescriptors(mods, fx.userDir)
    expect(n).toBe(1)
    const text = await fs.readFile(path.join(fx.userDir, 'mod', 'ugc_222.mod'), 'utf8')
    const d = parseDescriptor(text)
    expect(d.name).toBe('UIOD Patch')
    expect(d.remote_file_id).toBe('222')
    expect(d.path).toBe(path.join(fx.workshopDir, '222').replace(/\\/g, '/'))
    const again = await scanMods({ userDir: fx.userDir, workshopDir: fx.workshopDir })
    expect(again.mods.filter((m) => m.id === 'mod/ugc_222.mod')).toHaveLength(1)
    expect(again.mods.find((m) => m.id === 'mod/ugc_222.mod')!.descriptorMissing).toBe(false)
  })

  it('reads and writes dlc_load.json preserving extra keys', async () => {
    expect((await readDlcLoad(fx.userDir)).enabled_mods).toEqual(['mod/ugc_111.mod'])
    await writeDlcLoad(fx.userDir, ['mod/my_local.mod', 'mod/ugc_111.mod'], ['dlc/dlc004_leviathans/dlc004.dlc'])
    const j = JSON.parse(await fs.readFile(path.join(fx.userDir, 'dlc_load.json'), 'utf8'))
    expect(j).toEqual({ enabled_mods: ['mod/my_local.mod', 'mod/ugc_111.mod'], disabled_dlcs: ['dlc/dlc004_leviathans/dlc004.dlc'], extra: 1 })
  })

  it('preserves the existing mod order for a DLC-only save and supports explicitly clearing it', async () => {
    const enabledMods = ['mod/ugc_111.mod', 'mod/my_local.mod']
    await writeDlcLoad(fx.userDir, enabledMods, [])

    await writeDlcLoad(fx.userDir, null, ['dlc/test.dlc'])
    expect(await readDlcLoad(fx.userDir)).toEqual({
      enabled_mods: enabledMods,
      disabled_dlcs: ['dlc/test.dlc'],
      extra: 1
    })

    await writeDlcLoad(fx.userDir, [], ['dlc/test.dlc'])
    expect((await readDlcLoad(fx.userDir)).enabled_mods).toEqual([])
  })

  it('reads game info and DLC', async () => {
    const info = await readGameInfo(fx.gameDir, fx.userDir)
    expect(info.version).toBe('Andromeda v3.12.4')
    expect(info.found).toBe(false) // no exe in fixture
    const dlcs = await listDlcs(fx.gameDir)
    expect(dlcs.map((d) => d.name)).toEqual(['Symbols of Domination', 'Leviathans Story Pack'])
    expect(dlcs[0].id).toBe('dlc/dlc001_symbols_of_domination/dlc001.dlc')
  })

  it('finds file conflicts in load order', async () => {
    const { mods } = await scanMods({ userDir: fx.userDir, workshopDir: fx.workshopDir })
    const byId = new Map(mods.map((m) => [m.id, m]))
    const report = await analyzeConflicts(['mod/ugc_111.mod', 'mod/ugc_222.mod', 'mod/my_local.mod', 'mod/gone.mod'].map((id) => byId.get(id)!))
    expect(report.files).toEqual([
      { file: 'common/defines/x.txt', mods: ['mod/ugc_111.mod', 'mod/my_local.mod'] },
      { file: 'interface/main.gui', mods: ['mod/ugc_111.mod', 'mod/ugc_222.mod'] }
    ])
    expect(report.scannedMods).toBe(3)
  })
})

describe.each(['int', 'padded'] as const)('launcher db (%s positions)', (style) => {
  let fx: Fixture
  beforeAll(async () => {
    fx = await buildFixture()
    await buildLauncherDb(fx.userDir, style, fx.workshopDir)
  })

  it('lists and reads playsets in position order', async () => {
    const list = await listLauncherPlaysets(fx.userDir)
    expect(list).toEqual([
      { id: 'p2', name: 'Empty', isActive: false, modCount: 0 },
      { id: 'p1', name: 'Main', isActive: true, modCount: 2 }
    ])
    const [main] = await readLauncherPlaysets(fx.userDir, ['p1'])
    expect(main.mods.map((m) => [m.gameRegistryId, m.enabled])).toEqual([
      ['mod/ugc_111.mod', true],
      ['mod/my_local.mod', false]
    ])
  })

  it('exports a new playset, inserting unknown mods and keeping value formats', async () => {
    const backupDir = path.join(fx.root, 'backups')
    const res = await exportPlaysetToLauncher(
      fx.userDir,
      {
        name: 'From SMM',
        mods: [
          { gameRegistryId: 'mod/my_local.mod', name: 'My Local Mod', dirPath: '', source: 'local', enabled: true },
          { gameRegistryId: 'mod/ugc_222.mod', steamId: '222', name: 'UIOD Patch', dirPath: path.join(fx.workshopDir, '222'), source: 'steam', enabled: true },
          { gameRegistryId: 'mod/ugc_111.mod', steamId: '111', name: 'UI Overhaul Dynamic', dirPath: '', source: 'steam', enabled: false }
        ]
      },
      true,
      backupDir
    )
    expect(res.written).toBe(3)
    expect(res.missing).toEqual([])
    expect(res.backupPath).toContain('launcher-v2.sqlite')

    const [ps] = await readLauncherPlaysets(fx.userDir, [res.playsetId])
    expect(ps.isActive).toBe(true)
    expect(ps.mods.map((m) => [m.gameRegistryId, m.enabled])).toEqual([
      ['mod/my_local.mod', true],
      ['mod/ugc_222.mod', true],
      ['mod/ugc_111.mod', false]
    ])
    const list = await listLauncherPlaysets(fx.userDir)
    expect(list.filter((p) => p.isActive).map((p) => p.name)).toEqual(['From SMM'])

    const db = await openDb(path.join(fx.userDir, 'launcher-v2.sqlite'))
    const positions = db.exec(`SELECT position FROM playsets_mods WHERE playsetId = '${res.playsetId}' ORDER BY position`)[0].values.map((v) => v[0])
    expect(positions).toEqual(style === 'int' ? [0, 1, 2] : ['0000000000', '0000000001', '0000000002'])
    const newRow = db.exec(`SELECT pdxId, syncState, isRemoved FROM playsets WHERE id = '${res.playsetId}'`)[0].values[0]
    expect(newRow).toEqual([null, null, 0]) // cloud ids are not cloned from the template row
    const insertedMod = db.exec(`SELECT steamId, status, source FROM mods WHERE gameRegistryId = 'mod/ugc_222.mod'`)[0].values[0]
    expect(insertedMod).toEqual(['222', 'ready_to_play', 'steam'])
    db.close()
  })

  it('updates an existing playset by name', async () => {
    const res = await exportPlaysetToLauncher(
      fx.userDir,
      { name: 'Main', mods: [{ gameRegistryId: 'mod/my_local.mod', name: 'My Local Mod', dirPath: '', source: 'local', enabled: true }] },
      false,
      path.join(fx.root, 'backups')
    )
    expect(res.playsetId).toBe('p1')
    const [main] = await readLauncherPlaysets(fx.userDir, ['p1'])
    expect(main.mods.map((m) => m.gameRegistryId)).toEqual(['mod/my_local.mod'])
  })

  it('refuses to write while the launcher has a WAL file', async () => {
    await fs.writeFile(path.join(fx.userDir, 'launcher-v2.sqlite-wal'), 'x')
    await expect(exportPlaysetToLauncher(fx.userDir, { name: 'X', mods: [] }, false, path.join(fx.root, 'b'))).rejects.toThrow('launcherDbBusy')
    await fs.rm(path.join(fx.userDir, 'launcher-v2.sqlite-wal'))
  })
})

describe('store', () => {
  it('normalizes partial state', () => {
    const s = normalizeState({ playsets: [{ id: 'x', name: 'A', mods: [{ modId: 'm', enabled: false }, { bad: 1 } as never] } as never] })
    expect(s.activePlaysetId).toBe('x')
    expect(s.playsets[0].mods).toEqual([{ modId: 'm', enabled: false }])
    expect(s.settings.language).toBe('auto')
  })

  it('resolves local app data directory for dev, packaged, portable and env override', () => {
    // Absolute roots that work on any OS (Windows-style drive letters only resolve on Windows).
    const drive = (d: string) => path.resolve(path.sep, `drive-${d}`)
    const devDir = resolveAppDataDir({
      isPackaged: false,
      appPath: path.join(drive('E'), 'stellaris-mod-manager'),
      execPath: path.join(drive('E'), 'stellaris-mod-manager', 'node_modules', 'electron', 'dist', 'electron.exe')
    })
    expect(devDir).toBe(path.join(drive('E'), 'stellaris-mod-manager', 'data'))

    const packagedDir = resolveAppDataDir({
      isPackaged: true,
      appPath: path.join(drive('D'), 'Games', 'SMM', 'resources', 'app.asar'),
      execPath: path.join(drive('D'), 'Games', 'SMM', 'Stellaris Mod Manager.exe')
    })
    expect(packagedDir).toBe(path.join(drive('D'), 'Games', 'SMM', 'data'))

    const portableDir = resolveAppDataDir({
      isPackaged: true,
      appPath: path.join(drive('C'), 'Users', 'me', 'AppData', 'Local', 'Temp', '2abc', 'resources', 'app.asar'),
      execPath: path.join(drive('C'), 'Users', 'me', 'AppData', 'Local', 'Temp', '2abc', 'Stellaris Mod Manager.exe'),
      portableExecDir: path.join(drive('D'), 'Tools', 'SMM')
    })
    expect(portableDir).toBe(path.join(drive('D'), 'Tools', 'SMM', 'data'))

    const customDir = resolveAppDataDir({
      isPackaged: true,
      appPath: path.join(drive('D'), 'Games', 'SMM', 'resources', 'app.asar'),
      execPath: path.join(drive('D'), 'Games', 'SMM', 'Stellaris Mod Manager.exe'),
      portableExecDir: path.join(drive('D'), 'Tools', 'SMM'),
      envDataDir: path.join(drive('F'), 'CustomData')
    })
    expect(customDir).toBe(path.join(drive('F'), 'CustomData'))
  })

  it('persists data.json and backups inside the resolved dataDir', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'smm-store-'))
    try {
      const dataDir = path.join(tmpRoot, 'data')
      const store = new Store(dataDir)
      expect(store.file).toBe(path.join(dataDir, 'data.json'))
      expect(store.backupDir).toBe(path.join(dataDir, 'backups'))

      const initial = await store.load()
      expect(initial.isNew).toBe(true)

      await store.save({
        ...initial.state,
        activePlaysetId: 'p1',
        playsets: [{ id: 'p1', name: 'Local Test', mods: [{ modId: 'mod/test.mod', enabled: true }], createdAt: 1, updatedAt: 2 }]
      })
      const reloaded = await store.load()
      expect(reloaded.isNew).toBe(false)
      expect(reloaded.state.playsets[0].name).toBe('Local Test')
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true })
    }
  })
})

describe('launcher sync helpers', () => {
  let fx: Fixture
  beforeAll(async () => {
    fx = await buildFixture()
    await buildLauncherDb(fx.userDir, 'padded', fx.workshopDir)
  })

  it('matches by linked id and renames the launcher playset', async () => {
    const res = await exportPlaysetToLauncher(
      fx.userDir,
      { name: 'Main (renamed)', launcherId: 'p1', mods: [{ gameRegistryId: 'mod/ugc_111.mod', name: 'UI', dirPath: '', source: 'steam', enabled: true }] },
      false,
      path.join(fx.root, 'b')
    )
    expect(res.playsetId).toBe('p1')
    const list = await listLauncherPlaysets(fx.userDir)
    expect(list.map((p) => p.name).sort()).toEqual(['Empty', 'Main (renamed)'])
  })

  it('falls back to name when the linked id no longer exists', async () => {
    const res = await exportPlaysetToLauncher(fx.userDir, { name: 'Empty', launcherId: 'gone', mods: [] }, false, path.join(fx.root, 'b'))
    expect(res.playsetId).toBe('p2')
  })

  it('deletes playsets and moves the active flag', async () => {
    const backup = await deleteLauncherPlaysets(fx.userDir, ['p1'], path.join(fx.root, 'b'))
    expect(backup).toContain('launcher-v2.sqlite')
    const list = await listLauncherPlaysets(fx.userDir)
    expect(list).toEqual([{ id: 'p2', name: 'Empty', isActive: true, modCount: 0 }])
    const db = await openDb(path.join(fx.userDir, 'launcher-v2.sqlite'))
    expect(db.exec(`SELECT COUNT(*) FROM playsets_mods WHERE playsetId = 'p1'`)[0].values[0][0]).toBe(0)
    db.close()
  })

  it('ignores soft-deleted (isRemoved = 1) playsets when listing and exporting', async () => {
    const db = await openDb(path.join(fx.userDir, 'launcher-v2.sqlite'))
    db.run(`INSERT INTO playsets VALUES ('p-del','Ghost',0,'custom',NULL,'2024-01-01','2024-01-01',NULL,1,NULL)`)
    await fs.writeFile(path.join(fx.userDir, 'launcher-v2.sqlite'), db.export())
    db.close()

    const list = await listLauncherPlaysets(fx.userDir)
    expect(list.some((p) => p.id === 'p-del')).toBe(false)

    const res = await exportPlaysetToLauncher(fx.userDir, { name: 'Ghost', launcherId: 'p-del', mods: [] }, false, path.join(fx.root, 'b'))
    expect(res.playsetId).not.toBe('p-del')
    const listAfter = await listLauncherPlaysets(fx.userDir)
    expect(listAfter.some((p) => p.name === 'Ghost')).toBe(true)
  })
})

describe('state migration and hashing', () => {
  it('treats playsets from older versions as saved and keeps new fields', () => {
    const s = normalizeState({
      settings: { syncLauncherOnLaunch: true, density: 'huge', layout: { sidebarWidth: 9999 } } as never,
      disabledDlcs: ['dlc/a.dlc'],
      playsets: [
        { id: 'old', name: 'Old', mods: [{ modId: 'a', enabled: true }] } as never,
        { id: 'new', name: 'New', mods: [], savedMods: null, launcherId: 'L1', launcherHash: 'h' } as never
      ]
    })
    expect(s.playsets[0].savedMods).toEqual([{ modId: 'a', enabled: true }])
    expect(s.playsets[0].savedName).toBe('Old')
    expect(s.playsets[1].savedMods).toBeNull()
    expect(s.playsets[1].launcherId).toBe('L1')
    expect(s.settings.density).toBe('medium')
    expect(s.settings.layout.sidebarWidth).toBe(360)
    expect(s.settings.launcherSync).toBe(true)
    expect('syncLauncherOnLaunch' in s.settings).toBe(false)
    expect(s.pendingLauncherDeletes).toEqual([])
    expect(s.savedDisabledDlcs).toEqual(['dlc/a.dlc'])
  })

  it('hashes name and entries', () => {
    const a = playsetHash('A', [{ modId: 'x', enabled: true }])
    expect(playsetHash('A', [{ modId: 'x', enabled: true }])).toBe(a)
    expect(playsetHash('A', [{ modId: 'x', enabled: false }])).not.toBe(a)
    expect(playsetHash('B', [{ modId: 'x', enabled: true }])).not.toBe(a)
    expect(sameEntries([{ modId: 'x', enabled: true }], [{ modId: 'x', enabled: true }])).toBe(true)
    expect(sameEntries(null, [])).toBe(false)
    expect(sameStringSet(['a', 'b'], ['b', 'a'])).toBe(true)
    expect(sameStringSet(['a'], ['a', 'b'])).toBe(false)
  })

  it('writes files atomically in parallel without leaving .tmp files', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'smm-atomic-'))
    try {
      const target = path.join(dir, 'state.json')
      await Promise.all(Array.from({ length: 10 }, (_, i) => writeFileAtomic(target, JSON.stringify({ i }))))
      const files = await fs.readdir(dir)
      expect(files).toEqual(['state.json'])
      expect(JSON.parse(await fs.readFile(target, 'utf8')).i).toBeTypeOf('number')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})

describe('conflict summary', () => {
  it('builds overrides / overridden-by per mod in load order', () => {
    const s = summarizeConflicts(
      [
        { file: 'a.txt', mods: ['m1', 'm2', 'm3'] },
        { file: 'b.txt', mods: ['m1', 'm3'] },
        { file: 'c.txt', mods: ['m2', 'm1'] }
      ],
      ['m1', 'm2', 'm3']
    )
    expect(s.map((x) => x.modId)).toEqual(['m1', 'm2', 'm3'])
    const m3 = s[2]
    expect(m3.overrides).toEqual([
      { modId: 'm1', files: ['a.txt', 'b.txt'] },
      { modId: 'm2', files: ['a.txt'] }
    ])
    expect(m3.overriddenBy).toEqual([])
    expect(s[0].overriddenBy).toEqual([{ modId: 'm3', files: ['a.txt', 'b.txt'] }])
    expect(s[0].overrides).toEqual([{ modId: 'm2', files: ['c.txt'] }])
  })
})

describe('workshop', () => {
  const page = (title: string, desc: string) =>
    `<html><div class="workshopItemTitle">${title}</div><div class="x"><div class="workshopItemDescription" id="highlightContent">${desc}</div></div><div>after</div></html>`

  it('extracts title and nested description html', () => {
    const r = extractWorkshopPage(page('Mod &amp; More', 'Hi<br><div class="bb_table"><div>cell</div></div><b>end</b>'))
    expect(r).toEqual({ title: 'Mod & More', descriptionHtml: 'Hi<br><div class="bb_table"><div>cell</div></div><b>end</b>', requiredItems: [] })
    expect(extractWorkshopPage('<html>error</html>')).toBeNull()
  })

  it('fetches details in a batch, pages per language, and caches them', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'smm-ws-'))
    const calls: string[] = []
    const fetchFn = async (url: string, init?: { body?: string }) => {
      calls.push(url + (init?.body ? `?${init.body}` : ''))
      if (url.includes('GetPublishedFileDetails')) {
        const ids = [...(init!.body!.matchAll(/publishedfileids%5B\d+%5D=(\d+)/g))].map((m) => m[1])
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              response: {
                publishedfiledetails: ids.map((id) =>
                  id === '404' ? { publishedfileid: id, result: 9 } : { publishedfileid: id, result: 1, title: `T${id}`, preview_url: `https://img/${id}` }
                )
              }
            })
        }
      }
      const id = url.match(/id=(\d+)/)![1]
      const zh = url.includes('l=schinese')
      return { ok: true, status: 200, text: async () => page(zh ? `中文${id}` : `EN${id}`, zh ? '简介' : 'About') }
    }
    const cache = new WorkshopCache(path.join(dir, 'cache.json'), fetchFn)
    const r = await cache.refresh(['1', '2', '404'], 'schinese')
    expect(r['1'].title).toBe('T1')
    expect(r['1'].previewUrl).toBe('https://img/1')
    expect(r['2'].localized?.schinese?.title).toBe('中文2')
    expect(r['404'].error).toBe('result:9')
    expect(calls.filter((c) => c.includes('GetPublishedFileDetails'))).toHaveLength(1)
    expect(calls.filter((c) => c.includes('filedetails/?id='))).toHaveLength(2) // not for the missing item

    // Cached: a second refresh makes no calls; another language only fetches pages.
    calls.length = 0
    await cache.refresh(['1', '2'], 'schinese')
    expect(calls).toHaveLength(0)
    await cache.refresh(['1'], 'english')
    expect(calls).toEqual(['https://steamcommunity.com/sharedfiles/filedetails/?id=1&l=english'])

    await cache.flush()
    expect(cache.hasPendingSave()).toBe(false)
    expect((await fs.readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([])
    const again = new WorkshopCache(path.join(dir, 'cache.json'), fetchFn)
    expect((await again.all())['1'].localized?.english?.title).toBe('EN1')
  })

  it('records rate-limit HTML responses cleanly without throwing', async () => {
    expect(() => parseJsonResponse('', 'steamApiRateLimited')).toThrow('steamApiRateLimited')
    expect(() => parseJsonResponse('<html>Rate Limit</html>', 'steamApiRateLimited')).toThrow('steamApiRateLimited')

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'smm-ws-rl-'))
    const cache = new WorkshopCache(path.join(dir, 'cache.json'), async (url) => {
      if (url.includes('GetPublishedFileDetails')) return { ok: true, status: 200, text: async () => '<html>Rate Limit</html>' }
      return { ok: true, status: 200, text: async () => page('Fallback Title', 'Still works') }
    })
    const r = await cache.refresh(['1'], 'english')
    expect(r['1'].localized?.english?.title).toBe('Fallback Title')
    expect(cache.hasPendingSave()).toBe(true)
    await cache.flush()
    expect(cache.hasPendingSave()).toBe(false)
  })
})

describe('workshop required items', () => {
  it('extracts required items from the item page', () => {
    const html = `<div class="workshopItemTitle">Patch</div><div class="workshopItemDescription" id="highlightContent">x</div>
      <div class="requiredItemsContainer" id="RequiredItems">
        <a href="https://steamcommunity.com/workshop/filedetails/?id=3834413452" target="_blank" data-subscribed="0">
          <div class="requiredItem">
            Omen&#39;s Stealth Overhaul
          </div>
        </a>
        <a href="https://steamcommunity.com/workshop/filedetails/?id=1623423360" target="_blank" data-subscribed="0"><div class="requiredItem"> UI Overhaul Dynamic </div></a>
      </div> </div> <!-- created by -->`
    expect(extractWorkshopPage(html)?.requiredItems).toEqual([
      { id: '3834413452', title: "Omen's Stealth Overhaul" },
      { id: '1623423360', title: 'UI Overhaul Dynamic' }
    ])
  })
})

describe('DLC store matching', () => {
  const english = {
    '716670': { appid: 716670, name: 'Stellaris: Apocalypse', description: '' },
    '461460': { appid: 461460, name: 'Stellaris: Leviathans Story Pack', description: '' },
    '1140000': { appid: 1140000, name: 'Stellaris: Plantoids Species Pack', description: '' }
  }
  it('normalizes names', () => {
    expect(normalizeDlcName('Stellaris: Leviathans Story Pack')).toBe(normalizeDlcName('Leviathans Story Pack'))
  })
  it('matches by steam id, exact name, then closest containment', () => {
    const withOst = {
      ...english,
      '999999': { appid: 999999, name: 'Stellaris: Apocalypse Original Soundtrack', description: '' }
    }
    expect(matchDlc({ id: 'a', name: 'whatever', steamId: '716670' }, english)?.appid).toBe(716670)
    expect(matchDlc({ id: 'b', name: 'Leviathans Story Pack' }, english)?.appid).toBe(461460)
    expect(matchDlc({ id: 'c', name: 'Plantoids' }, english)?.appid).toBe(1140000)
    expect(matchDlc({ id: 'e', name: 'Apocalypse Story Pack' }, withOst)?.appid).toBe(716670)
    expect(matchDlc({ id: 'd', name: 'Symbols of Domination' }, english)).toBeUndefined()
  })
  it('throws steamStoreRateLimited on HTML rate-limit responses in items()', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'smm-dlc-rl-'))
    const cache = new DlcStoreCache(path.join(dir, 'dlc.json'), async (url) => {
      if (url.includes('appdetails')) return { ok: true, status: 200, text: async () => JSON.stringify({ '281990': { success: true, data: { dlc: [716670] } } }) }
      return { ok: true, status: 200, text: async () => '<html>Too Many Requests</html>' }
    })
    await expect(cache.get([{ id: 'dlc/a/a.dlc', name: 'Apocalypse', steamId: '716670' }], 'english')).rejects.toThrow('steamStoreRateLimited')
  })
  it('fetches DLC list and localized items once, then serves the cache', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'smm-dlc-'))
    const calls: string[] = []
    const fetchFn = async (url: string) => {
      calls.push(url)
      if (url.includes('appdetails')) return { ok: true, status: 200, text: async () => JSON.stringify({ '281990': { success: true, data: { dlc: [716670, 461460] } } }) }
      const lang = decodeURIComponent(url).includes('"schinese"') ? 'schinese' : 'english'
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            response: {
              store_items: [
                { appid: 716670, name: 'Stellaris: Apocalypse', basic_info: { short_description: lang === 'schinese' ? '启示录简介' : 'About' }, assets: { asset_url_format: 'steam/apps/716670/${FILENAME}?t=1', header: 'header.jpg' } },
                { appid: 461460, name: 'Stellaris: Leviathans Story Pack', basic_info: { short_description: lang === 'schinese' ? '利维坦简介' : 'About' } }
              ]
            }
          })
      }
    }
    const cache = new DlcStoreCache(path.join(dir, 'dlc.json'), fetchFn)
    const dlcs = [
      { id: 'dlc/dlc004_leviathans/dlc004.dlc', name: 'Leviathans Story Pack' },
      { id: 'dlc/dlc999_x/x.dlc', name: 'Apocalypse', steamId: '716670' },
      { id: 'dlc/dlc001_symbols/dlc001.dlc', name: 'Symbols of Domination' }
    ]
    const r = await cache.get(dlcs, 'schinese')
    expect(r['dlc/dlc004_leviathans/dlc004.dlc'].description).toBe('利维坦简介')
    expect(r['dlc/dlc999_x/x.dlc'].headerUrl).toBe('https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/716670/header.jpg?t=1')
    expect(r['dlc/dlc001_symbols/dlc001.dlc']).toBeUndefined()
    expect(calls).toHaveLength(3)
    calls.length = 0
    await cache.get(dlcs, 'schinese')
    expect(calls).toHaveLength(0)
  })
})

describe('installer data location', () => {
  it('uses the AppData folder for installer builds but not for portable ones', () => {
    const base = path.resolve(path.sep, 'apps', 'SMM')
    const appData = path.resolve(path.sep, 'users', 'me', 'AppData', 'Roaming', 'Stellaris Mod Manager')
    const common = { isPackaged: true, appPath: path.join(base, 'resources', 'app.asar'), execPath: path.join(base, 'Stellaris Mod Manager.exe'), installedDataDir: appData }
    expect(resolveAppDataDir({ ...common, isInstalled: true })).toBe(appData)
    expect(resolveAppDataDir({ ...common, isInstalled: false })).toBe(path.join(base, 'data'))
    expect(resolveAppDataDir({ ...common, isInstalled: true, portableExecDir: path.join(base, 'portable') })).toBe(path.join(base, 'portable', 'data'))
    expect(resolveAppDataDir({ ...common, isInstalled: true, envDataDir: path.join(base, 'custom') })).toBe(path.join(base, 'custom'))
  })

  it('detects the NSIS uninstaller and migrates legacy data once, without the Electron cache', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'smm-install-'))
    try {
      const installDir = path.join(root, 'Programs', 'SMM')
      await fs.mkdir(installDir, { recursive: true })
      const exe = path.join(installDir, 'Stellaris Mod Manager.exe')
      expect(isInstallerBuild(exe)).toBe(false)
      await fs.writeFile(path.join(installDir, 'Uninstall Stellaris Mod Manager.exe'), '')
      expect(isInstallerBuild(exe)).toBe(true)

      const legacy = path.join(installDir, 'data')
      await fs.mkdir(path.join(legacy, 'backups'), { recursive: true })
      await fs.mkdir(path.join(legacy, 'electron', 'Cache'), { recursive: true })
      await fs.writeFile(path.join(legacy, 'data.json'), '{"version":1}')
      await fs.writeFile(path.join(legacy, 'backups', 'dlc_load.json.bak'), 'x')
      await fs.writeFile(path.join(legacy, 'electron', 'Cache', 'blob'), 'x')

      const target = path.join(root, 'AppData', 'Stellaris Mod Manager')
      expect(migrateLegacyInstallData(legacy, target)).toBe(true)
      expect(await fs.readFile(path.join(target, 'data.json'), 'utf8')).toBe('{"version":1}')
      expect(await fs.readFile(path.join(target, 'backups', 'dlc_load.json.bak'), 'utf8')).toBe('x')
      await expect(fs.access(path.join(target, 'electron'))).rejects.toThrow()

      // Never overwrites existing data.
      await fs.writeFile(path.join(legacy, 'data.json'), '{"version":1,"newer":true}')
      expect(migrateLegacyInstallData(legacy, target)).toBe(false)
      expect(await fs.readFile(path.join(target, 'data.json'), 'utf8')).toBe('{"version":1}')
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })
})

describe('keyboard shortcuts', () => {
  it('normalizes shortcut strings and formats display labels', () => {
    expect(normalizeShortcut('ctrl + shift + z')).toBe('Ctrl+Shift+Z')
    expect(normalizeShortcut('option + up')).toBe('Alt+ArrowUp')
    expect(normalizeShortcut('del')).toBe('Delete')
    expect(normalizeShortcut('  ')).toBe('')
    expect(normalizeShortcut('ctrl')).toBeNull()
    expect(normalizeShortcut('ctrl+a+b')).toBeNull()

    expect(formatShortcut('Alt+ArrowUp')).toBe('Alt + ↑')
    expect(formatShortcut('Escape')).toBe('Esc')
    expect(formatShortcut('')).toBe('')
  })

  it('captures events and matches against configured bindings', () => {
    expect(shortcutFromEvent({ key: 'Control', ctrlKey: true })).toBeNull()
    expect(shortcutFromEvent({ key: 's', code: 'KeyS', ctrlKey: true })).toBe('Ctrl+S')
    expect(shortcutFromEvent({ key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })).toBe('Ctrl+Shift+Z')
    expect(shortcutFromEvent({ key: ' ', code: 'Space' })).toBe('Space')

    expect(matchesShortcut({ key: 's', code: 'KeyS', ctrlKey: true }, 'Ctrl+S')).toBe(true)
    expect(matchesShortcut({ key: 's', code: 'KeyS', ctrlKey: true, shiftKey: true }, 'Ctrl+S')).toBe(false)
    expect(matchesShortcut({ key: 'Delete' }, '')).toBe(false)
  })

  it('fills defaults and preserves valid custom or unbound shortcuts in normalizeState', () => {
    const legacy = normalizeState({ version: 1, playsets: [] })
    expect(legacy.settings.shortcuts).toEqual({ enabled: true, bindings: DEFAULT_SHORTCUTS })

    const custom = normalizeState({
      version: 1,
      playsets: [],
      settings: {
        language: 'auto',
        gameDir: '',
        userDir: '',
        workshopDir: '',
        launchArgs: '',
        launcherSync: true,
        closeOnLaunch: false,
        workshopInfo: true,
        density: 'medium',
        layout: { sidebarWidth: 184, sidePanelWidth: 360 },
        shortcuts: {
          enabled: false,
          bindings: {
            ...DEFAULT_SHORTCUTS,
            save: 'ctrl + shift + s',
            remove: '',
            undo: 'invalid-garbage'
          }
        }
      }
    })
    expect(custom.settings.shortcuts.enabled).toBe(false)
    expect(custom.settings.shortcuts.bindings.save).toBe('Ctrl+Shift+S')
    expect(custom.settings.shortcuts.bindings.remove).toBe('')
    expect(custom.settings.shortcuts.bindings.undo).toBe(DEFAULT_SHORTCUTS.undo)
  })
})
