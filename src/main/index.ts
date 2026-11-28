import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell } from 'electron'
import { mkdirSync, promises as fs } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { IPC } from '../shared/api'
import type {
  AppState,
  ApplyResult,
  EnvironmentInfo,
  ModInfo,
  NewModOptions,
  Result,
  SharedPlaysetFile,
  SteamLanguage
} from '../shared/types'
import { analyzeConflicts } from './core/conflicts'
import { serializeDescriptor, toDescriptorPath } from './core/descriptor'
import { readDlcLoad, writeDlcLoad, dlcLoadPath } from './core/dlcLoad'
import { backupFile, exists } from './core/fsutil'
import { isLauncherRunning, launch, readGameInfo } from './core/game'
import {
  configureSqlJs,
  deleteLauncherPlaysets,
  exportPlaysetToLauncher,
  launcherDbPath,
  listLauncherPlaysets,
  readLauncherPlaysets
} from './core/launcherDb'
import { resolvePaths } from './core/paths'
import { ensureDescriptors, scanMods } from './core/scanner'
import { isInstallerBuild, migrateLegacyInstallData, resolveAppDataDir, Store } from './core/store'
import { DlcStoreCache } from './core/steamStore'
import { WorkshopCache } from './core/workshop'

const IMG_SCHEME = 'smm-img'
protocol.registerSchemesAsPrivileged([
  { scheme: IMG_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

// Portable / unpacked builds keep data next to the program (Antigravity (Gemini)); installer builds use
// %APPDATA%, because the NSIS uninstaller (also run on updates) deletes the install directory.
const installed = app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR && isInstallerBuild(process.execPath)
const appDataDir = resolveAppDataDir({
  isPackaged: app.isPackaged,
  appPath: app.getAppPath(),
  execPath: process.execPath,
  portableExecDir: process.env.PORTABLE_EXECUTABLE_DIR,
  envDataDir: process.env.SMM_DATA_DIR,
  isInstalled: installed,
  installedDataDir: path.join(app.getPath('appData'), 'Stellaris Mod Manager')
})
if (installed && !process.env.SMM_DATA_DIR) {
  try {
    migrateLegacyInstallData(path.join(path.dirname(process.execPath), 'data'), appDataDir)
  } catch (err) {
    console.error('data migration failed', err)
  }
}
const electronDataDir = path.join(appDataDir, 'electron')
mkdirSync(electronDataDir, { recursive: true })
app.setPath('userData', electronDataDir)
app.setPath('sessionData', electronDataDir)
app.setPath('crashDumps', path.join(electronDataDir, 'Crashpad'))

const store = new Store(appDataDir)
// net.fetch goes through Chromium's network stack, so it honours the system proxy (often needed for Steam).
const steamFetch = (url: string, init?: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal }) =>
  net.fetch(url, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(15_000),
    headers: { 'Accept-Language': 'en-US,en;q=0.8', ...(init?.headers ?? {}) }
  })
const workshop = new WorkshopCache(path.join(appDataDir, 'workshop-cache.json'), steamFetch)
const dlcStore = new DlcStoreCache(path.join(appDataDir, 'dlc-cache.json'), steamFetch)
let state: AppState | null = null
let modsCache: ModInfo[] | null = null
let mainWindow: BrowserWindow | null = null

async function getState(): Promise<AppState> {
  if (!state) state = (await store.load()).state
  return state
}

// Path detection runs registry queries on Windows, so cache it (the image protocol calls this per thumbnail).
let pathsCache: ReturnType<typeof resolvePaths> | null = null
async function getPaths() {
  if (!pathsCache) {
    const settings = (await getState()).settings
    pathsCache = resolvePaths(settings, app.getPath('documents'))
    pathsCache.catch(() => (pathsCache = null))
  }
  return pathsCache
}

async function getMods(): Promise<ModInfo[]> {
  if (!modsCache) {
    const p = await getPaths()
    modsCache = (await scanMods({ userDir: p.userDir, workshopDir: p.workshopDir })).mods
  }
  return modsCache
}

function handle<A extends unknown[], T>(channel: string, fn: (...args: A) => Promise<T> | T): void {
  ipcMain.handle(channel, async (_e, ...args: unknown[]): Promise<Result<T>> => {
    try {
      return { ok: true, value: await fn(...(args as A)) }
    } catch (err) {
      console.error(`[${channel}]`, err)
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}

async function applyPlayset(
  playsetId: string | null,
  { disabledDlcs, clearMods = false }: { disabledDlcs?: string[]; clearMods?: boolean } = {}
): Promise<ApplyResult> {
  const s = await getState()
  const paths = await getPaths()
  if (!paths.userDir) throw new Error('userDirMissing')
  const playset = s.playsets.find((p) => p.id === playsetId)
  if (playsetId !== null && !playset) throw new Error('playsetNotFound')
  const mods = playset ? await getMods() : []
  const byId = new Map(mods.map((m) => [m.id, m]))
  const enabled = (playset?.mods ?? []).filter((e) => e.enabled && byId.has(e.modId)).map((e) => byId.get(e.modId)!)
  const generatedDescriptors = await ensureDescriptors(enabled, paths.userDir)
  const backupPath = await backupFile(dlcLoadPath(paths.userDir), store.backupDir)
  const enabledMods = playset || clearMods ? enabled.map((m) => m.id) : null
  const applied = await writeDlcLoad(paths.userDir, enabledMods, disabledDlcs ?? s.disabledDlcs)
  return { enabledCount: applied.enabled_mods.length, generatedDescriptors, backupPath }
}

async function exportToLauncher(playsetId: string, setActive: boolean) {
  const s = await getState()
  const paths = await getPaths()
  const playset = s.playsets.find((p) => p.id === playsetId)
  if (!playset) throw new Error('playsetNotFound')
  if (await isLauncherRunning()) throw new Error('launcherDbBusy')
  const mods = await getMods()
  const byId = new Map(mods.map((m) => [m.id, m]))
  const entries = playset.mods.filter((e) => byId.has(e.modId))
  await ensureDescriptors(
    entries.map((e) => byId.get(e.modId)!),
    paths.userDir
  )
  return exportPlaysetToLauncher(
    paths.userDir,
    {
      name: playset.name,
      launcherId: playset.launcherId,
      mods: entries.map((e) => {
        const m = byId.get(e.modId)!
        return {
          gameRegistryId: m.id,
          steamId: m.source === 'steam' ? m.remoteFileId : undefined,
          name: m.name,
          dirPath: m.path,
          source: m.source,
          version: m.version,
          requiredVersion: m.supportedVersion,
          enabled: e.enabled
        }
      })
    },
    setActive,
    store.backupDir
  )
}

function registerIpc(): void {
  handle(IPC.getEnvironment, async (): Promise<EnvironmentInfo> => {
    const paths = await getPaths()
    return {
      platform: process.platform,
      paths,
      game: await readGameInfo(paths.gameDir, paths.userDir),
      appVersion: app.getVersion(),
      dataDir: appDataDir,
      launcherDbExists: !!paths.userDir && (await exists(launcherDbPath(paths.userDir)))
    }
  })

  handle(IPC.loadState, async () => getState())

  handle(IPC.saveState, async (next: AppState) => {
    const prev = state
    state = next
    await store.save(next)
    const s0 = prev?.settings
    const s1 = next.settings
    if (!s0 || s0.userDir !== s1.userDir || s0.workshopDir !== s1.workshopDir || s0.gameDir !== s1.gameDir) {
      modsCache = null
      pathsCache = null
    }
  })

  handle(IPC.scanMods, async () => {
    const p = await getPaths()
    const result = await scanMods({ userDir: p.userDir, workshopDir: p.workshopDir })
    modsCache = result.mods
    return result
  })

  handle(IPC.applyPlayset, (id: string | null, disabledDlcs?: string[]) => applyPlayset(id, { disabledDlcs }))

  handle(IPC.launchGame, async (opts: { playsetId: string | null; continueLastSave: boolean }) => {
    const s = await getState()
    const paths = await getPaths()
    const result = await applyPlayset(opts.playsetId, { clearMods: opts.playsetId === null })
    await launch(paths.gameDir, s.settings.launchArgs, opts.continueLastSave)
    if (s.settings.closeOnLaunch) setTimeout(() => app.quit(), 1500)
    return result
  })

  handle(IPC.readCurrentGameMods, async () => {
    const p = await getPaths()
    return (await readDlcLoad(p.userDir)).enabled_mods
  })

  handle(IPC.listLauncherPlaysets, async () => listLauncherPlaysets((await getPaths()).userDir))
  handle(IPC.readLauncherPlaysets, async (ids: string[]) => readLauncherPlaysets((await getPaths()).userDir, ids))
  handle(IPC.exportToLauncher, (id: string, setActive: boolean) => exportToLauncher(id, setActive))
  handle(IPC.deleteLauncherPlaysets, async (ids: string[]) => {
    if (await isLauncherRunning()) throw new Error('launcherDbBusy')
    return deleteLauncherPlaysets((await getPaths()).userDir, ids, store.backupDir)
  })

  handle(IPC.getWorkshopCache, () => workshop.all())
  handle(IPC.getDlcStoreInfo, async (lang: SteamLanguage, force: boolean) => {
    const paths = await getPaths()
    const game = await readGameInfo(paths.gameDir, paths.userDir)
    return dlcStore.get(game.dlcs, lang === 'schinese' ? 'schinese' : 'english', !!force)
  })
  handle(IPC.refreshWorkshop, (ids: string[], lang: SteamLanguage, force: boolean) =>
    workshop.refresh(
      ids.filter((id) => /^\d+$/.test(id)),
      lang === 'schinese' ? 'schinese' : 'english',
      !!force
    )
  )

  handle(IPC.analyzeConflicts, async (ids: string[]) => {
    const byId = new Map((await getMods()).map((m) => [m.id, m]))
    return analyzeConflicts(ids.map((id) => byId.get(id)).filter((m): m is ModInfo => !!m))
  })

  handle(IPC.exportPlaysetFile, async (data: SharedPlaysetFile) => {
    const res = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: `${data.name.replace(/[\\/:*?"<>|]/g, '_')}.playset.json`,
      filters: [{ name: 'Playset', extensions: ['json'] }]
    })
    if (res.canceled || !res.filePath) return null
    await fs.writeFile(res.filePath, JSON.stringify(data, null, 2), 'utf8')
    return res.filePath
  })

  handle(IPC.importPlaysetFile, async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      filters: [{ name: 'Playset', extensions: ['json'] }]
    })
    if (res.canceled || !res.filePaths[0]) return null
    const json = JSON.parse((await fs.readFile(res.filePaths[0], 'utf8')).replace(/^﻿/, '')) as SharedPlaysetFile
    if (json?.format !== 'stellaris-mod-manager-playset' || !Array.isArray(json.mods)) throw new Error('invalidPlaysetFile')
    return json
  })

  handle(IPC.createLocalMod, async (opts: NewModOptions) => {
    const paths = await getPaths()
    const folder = opts.folderName.replace(/[\\/:*?"<>|]/g, '_').trim()
    if (!folder) throw new Error('invalidFolderName')
    const modRoot = path.join(paths.userDir, 'mod')
    const dir = path.join(modRoot, folder)
    const outer = path.join(modRoot, `${folder}.mod`)
    if ((await exists(dir)) || (await exists(outer))) throw new Error('modAlreadyExists')
    await fs.mkdir(path.join(dir, 'common'), { recursive: true })
    const desc = {
      version: opts.version || '1.0',
      tags: opts.tags,
      name: opts.name,
      supported_version: opts.supportedVersion
    }
    await fs.writeFile(path.join(dir, 'descriptor.mod'), serializeDescriptor(desc), 'utf8')
    await fs.writeFile(outer, serializeDescriptor({ ...desc, path: toDescriptorPath(dir) }), 'utf8')
    const result = await scanMods({ userDir: paths.userDir, workshopDir: paths.workshopDir })
    modsCache = result.mods
    const created = result.mods.find((m) => m.id === `mod/${folder}.mod`)
    if (!created) throw new Error('modCreateFailed')
    return created
  })

  handle(IPC.pickFolder, async (defaultPath?: string) => {
    const res = await dialog.showOpenDialog(mainWindow!, { defaultPath, properties: ['openDirectory'] })
    return res.canceled ? null : (res.filePaths[0] ?? null)
  })

  handle(IPC.openPath, async (p: string) => {
    const err = await shell.openPath(p)
    if (err) throw new Error(err)
  })

  handle(IPC.openExternal, async (url: string) => {
    if (!/^(https?:|steam:)/i.test(url)) throw new Error('blockedUrl')
    await shell.openExternal(url)
  })
}

function isWithinAnyRoot(targetPath: string, roots: string[]): boolean {
  const norm = (x: string) => (process.platform === 'win32' ? path.resolve(x).toLowerCase() : path.resolve(x))
  const target = norm(targetPath)
  return roots.some((r) => {
    if (!r) return false
    const root = norm(r)
    const prefix = root.endsWith(path.sep) ? root : root + path.sep
    return target === root || target.startsWith(prefix)
  })
}

function registerImageProtocol(): void {
  protocol.handle(IMG_SCHEME, async (request) => {
    const p = decodeURIComponent(new URL(request.url).pathname.replace(/^\//, ''))
    if (!/\.(png|jpe?g|gif|webp|bmp)$/i.test(p)) {
      return new Response(null, { status: 404 })
    }
    const [paths, mods] = await Promise.all([getPaths(), getMods()])
    const allowedRoots = [paths.userDir, paths.workshopDir, ...mods.map((m) => m.path)].filter(Boolean)
    if (!isWithinAnyRoot(p, allowedRoots)) {
      return new Response(null, { status: 403 })
    }
    return net.fetch(pathToFileURL(p).toString())
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#0b1020',
    title: 'Stellaris Mod Manager',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
  app.whenReady().then(() => {
    app.setAppUserModelId('com.stellaris-mod-manager')
    Menu.setApplicationMenu(null)
    configureSqlJs(require.resolve('sql.js/dist/sql-wasm.wasm'))
    registerImageProtocol()
    registerIpc()
    createWindow()
  })
  app.on('window-all-closed', () => app.quit())
  let quitting = false
  app.on('before-quit', (e) => {
    if (quitting || !workshop.hasPendingSave()) return
    e.preventDefault()
    quitting = true
    void workshop
      .flush()
      .catch(() => undefined)
      .finally(() => app.quit())
  })
}
