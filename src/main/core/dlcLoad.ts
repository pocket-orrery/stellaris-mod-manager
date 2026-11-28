// dlc_load.json — the file the game actually reads to decide which mods/DLC are active.
import path from 'node:path'
import { readJson, writeFileAtomic } from './fsutil'

export interface DlcLoadFile {
  enabled_mods: string[]
  disabled_dlcs: string[]
  [key: string]: unknown
}

export function dlcLoadPath(userDir: string): string {
  return path.join(userDir, 'dlc_load.json')
}

export async function readDlcLoad(userDir: string): Promise<DlcLoadFile> {
  const j = await readJson<Partial<DlcLoadFile>>(dlcLoadPath(userDir))
  return {
    ...(j ?? {}),
    enabled_mods: Array.isArray(j?.enabled_mods) ? j!.enabled_mods : [],
    disabled_dlcs: Array.isArray(j?.disabled_dlcs) ? j!.disabled_dlcs : []
  }
}

/** A null mod list keeps the game's current load order. An empty list clears it. */
export async function writeDlcLoad(userDir: string, enabledMods: string[] | null, disabledDlcs: string[]): Promise<DlcLoadFile> {
  const current = await readDlcLoad(userDir)
  const next: DlcLoadFile = { ...current, enabled_mods: enabledMods ?? current.enabled_mods, disabled_dlcs: disabledDlcs }
  await writeFileAtomic(dlcLoadPath(userDir), JSON.stringify(next))
  return next
}
