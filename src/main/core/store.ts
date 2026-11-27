// Persistence of this app's own data (playsets, settings) as JSON.
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'
import type { AppState, Playset } from '../../shared/types'
import { defaultState, DEFAULT_SETTINGS, normalizeState } from '../../shared/state'
import { readJson, writeFileAtomic } from './fsutil'

export { defaultState, DEFAULT_SETTINGS, normalizeState }

export function newPlayset(name: string, mods: Playset['mods'] = []): Playset {
  const now = Date.now()
  return { id: randomUUID(), name, mods, createdAt: now, updatedAt: now, savedMods: null, savedName: name }
}

// Local app data directory resolution — added by Antigravity (Gemini)
export interface AppDataDirOptions {
  isPackaged: boolean
  appPath: string
  execPath: string
  portableExecDir?: string
  envDataDir?: string
  /** True for installer (NSIS) builds: an uninstaller sits next to the exe. */
  isInstalled?: boolean
  /** Per-user data folder for installer builds, e.g. %APPDATA%\Stellaris Mod Manager. */
  installedDataDir?: string
}

/**
 * Resolves the directory used for all manager data (`data.json`, `backups/`, and Electron runtime files):
 * - `SMM_DATA_DIR` overrides everything if set.
 * - Portable builds (`PORTABLE_EXECUTABLE_DIR`, set by electron-builder) keep `data/` beside the portable `.exe`
 *   rather than inside the ephemeral `%TEMP%` extraction directory.
 * - Installer builds use the per-user AppData folder: the NSIS uninstaller (also run on every update)
 *   deletes the whole install directory, which would wipe a `data/` folder kept there.
 * - Other packaged builds (unpacked folder) use `<exeDir>/data`; dev runs use `<appPath>/data`.
 */
export function resolveAppDataDir(opts: AppDataDirOptions): string {
  const override = opts.envDataDir?.trim()
  if (override) return path.resolve(override)
  const portable = opts.portableExecDir?.trim()
  if (portable) return path.join(path.resolve(portable), 'data')
  if (opts.isPackaged && opts.isInstalled && opts.installedDataDir) return path.resolve(opts.installedDataDir)
  const baseDir = opts.isPackaged ? path.dirname(path.resolve(opts.execPath)) : path.resolve(opts.appPath)
  return path.join(baseDir, 'data')
}

export class Store {
  constructor(private readonly dataDir: string) {}

  get file(): string {
    return path.join(this.dataDir, 'data.json')
  }

  get backupDir(): string {
    return path.join(this.dataDir, 'backups')
  }

  async load(): Promise<{ state: AppState; isNew: boolean }> {
    const raw = await readJson<Partial<AppState>>(this.file)
    return { state: normalizeState(raw), isNew: raw === null }
  }

  async save(state: AppState): Promise<void> {
    await writeFileAtomic(this.file, JSON.stringify(normalizeState(state), null, 2))
  }
}

/** Detects an NSIS installation by the uninstaller electron-builder places next to the exe. */
export function isInstallerBuild(execPath: string): boolean {
  try {
    return readdirSync(path.dirname(execPath)).some((f) => /^uninstall .*\.exe$/i.test(f))
  } catch {
    return false
  }
}

/**
 * One-time move of data an installer build kept in `<installDir>/data` (v0.1–v0.4) to its new
 * location, so updating does not lose playsets. Electron's runtime cache is not copied.
 */
export function migrateLegacyInstallData(legacyDir: string, targetDir: string): boolean {
  if (path.resolve(legacyDir) === path.resolve(targetDir)) return false
  if (!existsSync(path.join(legacyDir, 'data.json')) || existsSync(path.join(targetDir, 'data.json'))) return false
  mkdirSync(targetDir, { recursive: true })
  cpSync(legacyDir, targetDir, {
    recursive: true,
    filter: (src) => path.relative(legacyDir, src).split(path.sep)[0] !== 'electron'
  })
  return true
}
