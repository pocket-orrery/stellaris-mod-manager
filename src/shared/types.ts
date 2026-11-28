// Types shared by the main process, preload script and renderer.
import type { ShortcutSettings } from './shortcuts'

export * from './shortcuts'

export type ModSource = 'local' | 'steam' | 'pdx'

export interface ModInfo {
  /** Game registry id, exactly as written to dlc_load.json, e.g. "mod/ugc_123456.mod". */
  id: string
  name: string
  version?: string
  supportedVersion?: string
  tags: string[]
  /** Dependency mod names, as listed in the descriptor. */
  dependencies: string[]
  /** Absolute folder containing the mod's files (or the archive path for zipped mods). */
  path: string
  /** Absolute path of the .mod file in <user dir>/mod. Empty when it does not exist yet. */
  descriptorPath: string
  /** True when the .mod file in <user dir>/mod is missing and will be generated on apply. */
  descriptorMissing: boolean
  source: ModSource
  remoteFileId?: string
  /** Absolute path to the thumbnail picture, if any. */
  picture?: string
  /** True when `path` does not exist on disk. */
  missingFiles: boolean
  isArchive: boolean
  /** Last modified time of the mod folder (ms). */
  updatedAt?: number
}

export interface PlaysetEntry {
  modId: string
  enabled: boolean
}

export interface Playset {
  id: string
  name: string
  /** Load order: earlier entries load first, later entries override earlier ones. */
  mods: PlaysetEntry[]
  notes?: string
  createdAt: number
  updatedAt: number
  /** Mods as they were at the last save; null = never saved. Used for the "unsaved changes" state. */
  savedMods?: PlaysetEntry[] | null
  savedName?: string
  /** Id of the linked playset in the Paradox launcher database. */
  launcherId?: string
  /** Fingerprint of the launcher's copy at the last sync, to detect changes made in the launcher. */
  launcherHash?: string
  /** True when the last save could not be written to the launcher (e.g. it was running). */
  launcherPending?: boolean
}

export type Language = 'auto' | 'en' | 'zh-CN'
export type Density = 'small' | 'medium' | 'large'

export interface LayoutSettings {
  sidebarWidth: number
  sidePanelWidth: number
}

export const DEFAULT_LAYOUT: LayoutSettings = { sidebarWidth: 184, sidePanelWidth: 360 }

export interface Settings {
  language: Language
  /** Manual overrides; empty string means auto-detect. */
  gameDir: string
  userDir: string
  workshopDir: string
  launchArgs: string
  /** Read playsets from the Paradox launcher on start and write saved playsets back to it. */
  launcherSync: boolean
  closeOnLaunch: boolean
  /** Fetch titles, descriptions and previews from the Steam Workshop. */
  workshopInfo: boolean
  density: Density
  layout: LayoutSettings
  shortcuts: ShortcutSettings
}

export interface AppState {
  version: 1
  settings: Settings
  playsets: Playset[]
  activePlaysetId: string | null
  disabledDlcs: string[]
  /** Disabled DLCs as they were at the last save to dlc_load.json. */
  savedDisabledDlcs?: string[]
  /** Launcher playset ids still to delete (the launcher was running when they were deleted here). */
  pendingLauncherDeletes: string[]
}

export interface ResolvedPaths {
  gameDir: string
  userDir: string
  workshopDir: string
  steamDir: string
  /** Which paths were found automatically vs. configured. */
  detected: { gameDir: boolean; userDir: boolean; workshopDir: boolean }
}

export interface DlcInfo {
  /** Registry path as used in dlc_load.json, e.g. "dlc/dlc001_symbols_of_domination.dlc". */
  id: string
  name: string
  /** Steam app id, when the .dlc file declares one. */
  steamId?: string
  category?: string
}

/** Store data for a DLC (cover image, description in the UI language). */
export interface DlcStoreInfo {
  appid: number
  /** Official store name (Paradox does not localize Stellaris DLC names). */
  name: string
  description: string
  headerUrl?: string
}

export interface ContinueGameInfo {
  title: string
  desc: string
  date: string
}

export interface GameInfo {
  found: boolean
  exePath: string
  version: string
  rawVersion: string
  dlcs: DlcInfo[]
  continueGame: ContinueGameInfo | null
}

export interface EnvironmentInfo {
  platform: string
  paths: ResolvedPaths
  game: GameInfo
  appVersion: string
  dataDir: string
  launcherDbExists: boolean
}

export interface ScanResult {
  mods: ModInfo[]
  warnings: string[]
}

export interface ConflictFile {
  /** Relative path inside the mod, lower-case, forward slashes. */
  file: string
  /** Mod ids in load order; the last one wins. */
  mods: string[]
}

export interface ConflictReport {
  files: ConflictFile[]
  scannedMods: number
  skippedArchives: string[]
}

export interface LauncherPlaysetSummary {
  id: string
  name: string
  isActive: boolean
  modCount: number
}

export interface LauncherPlayset {
  id: string
  name: string
  isActive: boolean
  mods: {
    gameRegistryId: string
    steamId: string
    name: string
    dirPath: string
    enabled: boolean
  }[]
}

export interface LauncherExportResult {
  playsetId: string
  written: number
  missing: string[]
  backupPath: string
}

export type SteamLanguage = 'english' | 'schinese'

export interface WorkshopLocalized {
  title: string
  /** Description HTML as rendered by Steam (sanitized again in the renderer before display). */
  descriptionHtml: string
  fetchedAt: number
}

export interface WorkshopInfo {
  id: string
  /** When the basic details (Steam Web API) were fetched. */
  fetchedAt?: number
  title?: string
  previewUrl?: string
  timeUpdated?: number
  subscriptions?: number
  fileSize?: number
  /** Plain BBCode description in the item's primary language (fallback when the page can't be read). */
  descriptionBBCode?: string
  /** Workshop items the author marked as required (from the item page). */
  requiredItems?: { id: string; title: string }[]
  localized?: Partial<Record<SteamLanguage, WorkshopLocalized>>
  error?: string
}

export interface LaunchOptions {
  playsetId: string | null
  continueLastSave: boolean
}

export interface ApplyResult {
  enabledCount: number
  generatedDescriptors: number
  backupPath: string
}

/** A playset in a portable format, shared between machines / users. */
export interface SharedPlaysetFile {
  format: 'stellaris-mod-manager-playset'
  version: 1
  name: string
  mods: { id: string; name: string; steamId?: string; enabled: boolean }[]
}

export interface NewModOptions {
  name: string
  folderName: string
  version: string
  supportedVersion: string
  tags: string[]
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }
