import type {
  AppState,
  ApplyResult,
  ConflictReport,
  EnvironmentInfo,
  LauncherExportResult,
  LauncherPlayset,
  LauncherPlaysetSummary,
  LaunchOptions,
  ModInfo,
  NewModOptions,
  Playset,
  Result,
  ScanResult,
  SharedPlaysetFile,
  SteamLanguage,
  WorkshopInfo,
  DlcStoreInfo
} from './types'

/**
 * The API the main process exposes to the renderer (window.api).
 * Every call returns a Result so errors can be shown to the user instead of crashing.
 */
export interface SmmApi {
  getEnvironment(): Promise<Result<EnvironmentInfo>>
  loadState(): Promise<Result<AppState>>
  saveState(state: AppState): Promise<Result<void>>
  scanMods(): Promise<Result<ScanResult>>

  /** Applies a playset and DLC settings. A null playset ID applies only the DLC settings. */
  applyPlayset(playsetId: string | null, disabledDlcs?: string[]): Promise<Result<ApplyResult>>
  launchGame(options: LaunchOptions): Promise<Result<ApplyResult>>
  /** Reads the mods currently enabled in dlc_load.json. */
  readCurrentGameMods(): Promise<Result<string[]>>

  listLauncherPlaysets(): Promise<Result<LauncherPlaysetSummary[]>>
  readLauncherPlaysets(ids: string[]): Promise<Result<LauncherPlayset[]>>
  exportToLauncher(playsetId: string, setActive: boolean): Promise<Result<LauncherExportResult>>
  deleteLauncherPlaysets(launcherIds: string[]): Promise<Result<string>>

  /** Cached Steam Workshop metadata (no network). */
  getWorkshopCache(): Promise<Result<Record<string, WorkshopInfo>>>
  /** Fetches missing/stale Workshop metadata for the given item ids. */
  refreshWorkshop(ids: string[], lang: SteamLanguage, force: boolean): Promise<Result<Record<string, WorkshopInfo>>>
  /** Steam store info (cover, localized description) per local DLC id. */
  getDlcStoreInfo(lang: SteamLanguage, force: boolean): Promise<Result<Record<string, DlcStoreInfo>>>

  analyzeConflicts(modIds: string[]): Promise<Result<ConflictReport>>

  exportPlaysetFile(data: SharedPlaysetFile): Promise<Result<string | null>>
  importPlaysetFile(): Promise<Result<SharedPlaysetFile | null>>

  createLocalMod(options: NewModOptions): Promise<Result<ModInfo>>

  pickFolder(defaultPath?: string): Promise<Result<string | null>>
  openPath(path: string): Promise<Result<void>>
  openExternal(url: string): Promise<Result<void>>
  /** Returns a URL the renderer can use in <img src>. */
  imageUrl(path: string): string
}

export const IPC = {
  getEnvironment: 'smm:getEnvironment',
  loadState: 'smm:loadState',
  saveState: 'smm:saveState',
  scanMods: 'smm:scanMods',
  applyPlayset: 'smm:applyPlayset',
  launchGame: 'smm:launchGame',
  readCurrentGameMods: 'smm:readCurrentGameMods',
  listLauncherPlaysets: 'smm:listLauncherPlaysets',
  readLauncherPlaysets: 'smm:readLauncherPlaysets',
  exportToLauncher: 'smm:exportToLauncher',
  deleteLauncherPlaysets: 'smm:deleteLauncherPlaysets',
  getWorkshopCache: 'smm:getWorkshopCache',
  refreshWorkshop: 'smm:refreshWorkshop',
  getDlcStoreInfo: 'smm:getDlcStoreInfo',
  analyzeConflicts: 'smm:analyzeConflicts',
  exportPlaysetFile: 'smm:exportPlaysetFile',
  importPlaysetFile: 'smm:importPlaysetFile',
  createLocalMod: 'smm:createLocalMod',
  pickFolder: 'smm:pickFolder',
  openPath: 'smm:openPath',
  openExternal: 'smm:openExternal'
} as const

export type { Playset }
