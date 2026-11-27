import type { ConflictFile } from './types'

export interface ConflictLink {
  modId: string
  files: string[]
}

export interface ModConflictSummary {
  modId: string
  /** Mods whose files this mod replaces (this mod loads later and wins). */
  overrides: ConflictLink[]
  /** Mods that replace files of this mod. */
  overriddenBy: ConflictLink[]
}

/**
 * Turns the per-file conflict list into a mod-to-mod summary. For each file the last mod in
 * load order wins; every other mod providing that file is overridden by the winner.
 * Results are ordered by `order` (load order).
 */
export function summarizeConflicts(files: ConflictFile[], order: string[] = []): ModConflictSummary[] {
  const map = new Map<string, { overrides: Map<string, string[]>; overriddenBy: Map<string, string[]> }>()
  const get = (id: string) => {
    let e = map.get(id)
    if (!e) map.set(id, (e = { overrides: new Map(), overriddenBy: new Map() }))
    return e
  }
  const push = (m: Map<string, string[]>, k: string, f: string) => m.set(k, [...(m.get(k) ?? []), f])
  for (const f of files) {
    const winner = f.mods[f.mods.length - 1]
    for (const loser of new Set(f.mods.slice(0, -1))) {
      if (loser === winner) continue
      push(get(winner).overrides, loser, f.file)
      push(get(loser).overriddenBy, winner, f.file)
    }
  }
  const pos = new Map(order.map((id, i) => [id, i]))
  const byPos = (a: string, b: string) => (pos.get(a) ?? 1e9) - (pos.get(b) ?? 1e9)
  const links = (m: Map<string, string[]>) =>
    [...m.entries()].sort((a, b) => byPos(a[0], b[0])).map(([modId, fs]) => ({ modId, files: fs }))
  return [...map.entries()]
    .sort((a, b) => byPos(a[0], b[0]))
    .map(([modId, e]) => ({ modId, overrides: links(e.overrides), overriddenBy: links(e.overriddenBy) }))
}
