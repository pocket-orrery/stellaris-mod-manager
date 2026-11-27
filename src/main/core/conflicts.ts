// File-level conflict analysis: which files are provided by more than one enabled mod.
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { ConflictReport, ModInfo } from '../../shared/types'

/** Files that every mod has and that the game does not merge (not real conflicts). */
const IGNORED_ROOT_FILES = /^(descriptor\.mod|thumbnail\.(png|jpg|jpeg)|readme.*|changelog.*|license.*|.*\.md|.*\.txt)$/i

async function walk(dir: string, base: string, out: string[]): Promise<void> {
  let entries: import('node:fs').Dirent[]
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (e.name.startsWith('.')) continue
      await walk(full, base, out)
    } else if (e.isFile()) {
      const rel = path.relative(base, full).replace(/\\/g, '/')
      if (!rel.includes('/') && IGNORED_ROOT_FILES.test(rel)) continue
      out.push(rel.toLowerCase())
    }
  }
}

/** `mods` must be in load order. The last mod listed for a file is the one the game uses. */
export async function analyzeConflicts(mods: ModInfo[]): Promise<ConflictReport> {
  const owners = new Map<string, string[]>()
  const skippedArchives: string[] = []
  let scannedMods = 0
  for (const m of mods) {
    if (m.isArchive || m.missingFiles) {
      if (m.isArchive) skippedArchives.push(m.id)
      continue
    }
    const files: string[] = []
    await walk(m.path, m.path, files)
    scannedMods++
    for (const f of files) {
      const list = owners.get(f)
      if (list) list.push(m.id)
      else owners.set(f, [m.id])
    }
  }
  const files = [...owners.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([file, list]) => ({ file, mods: list }))
    .sort((a, b) => a.file.localeCompare(b.file))
  return { files, scannedMods, skippedArchives }
}
