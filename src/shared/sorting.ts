// Load-order helpers shared by the main process and the renderer (pure functions, no Node APIs).

export interface SortableMod {
  id: string
  name: string
  dependencies: string[]
  /** Optional Steam Workshop ID (used to resolve Workshop required items). */
  steamId?: string
  /** Optional Steam Workshop IDs of required items. */
  requiredSteamIds?: string[]
}

/**
 * Reorders `order` so every mod loads after the mods it depends on, while keeping the
 * existing order wherever the dependencies allow it (stable topological sort).
 * Dependencies are matched by mod name (case-insensitive), like the game does, plus
 * optional Steam Workshop required-item IDs.
 * Returns the new order and the ids that are part of a dependency cycle (left in place).
 */
export function sortByDependencies(
  order: string[],
  mods: Map<string, SortableMod>
): { order: string[]; cycles: string[] } {
  const byName = new Map<string, string[]>()
  const bySteamId = new Map<string, string[]>()
  for (const id of order) {
    const m = mods.get(id)
    if (!m) continue
    const key = m.name.trim().toLowerCase()
    byName.set(key, [...(byName.get(key) ?? []), id])
    if (m.steamId) bySteamId.set(m.steamId, [...(bySteamId.get(m.steamId) ?? []), id])
  }
  const index = new Map(order.map((id, i) => [id, i]))
  const deps = new Map<string, Set<string>>()
  for (const id of order) {
    const set = new Set<string>()
    const m = mods.get(id)
    for (const depName of m?.dependencies ?? []) {
      for (const depId of byName.get(depName.trim().toLowerCase()) ?? []) {
        if (depId !== id) set.add(depId)
      }
    }
    for (const reqId of m?.requiredSteamIds ?? []) {
      for (const depId of bySteamId.get(reqId) ?? []) {
        if (depId !== id) set.add(depId)
      }
    }
    deps.set(id, set)
  }

  // Walk the current order; before placing a mod, pull its unplaced dependencies up
  // (depth first, in their current relative order). Mods that are already fine stay put,
  // and patches that sit at the bottom stay at the bottom.
  const result: string[] = []
  const placed = new Set<string>()
  const visiting = new Set<string>()
  const cycles = new Set<string>()
  const visit = (id: string) => {
    if (placed.has(id)) return
    visiting.add(id)
    const ds = [...deps.get(id)!].sort((a, b) => index.get(a)! - index.get(b)!)
    for (const d of ds) {
      if (visiting.has(d)) {
        cycles.add(d)
        cycles.add(id)
        continue
      }
      visit(d)
    }
    visiting.delete(id)
    placed.add(id)
    result.push(id)
  }
  for (const id of order) visit(id)
  return { order: result, cycles: order.filter((id) => cycles.has(id)) }
}

/**
 * Moves the given ids (keeping their relative order) so the first of them lands at
 * `targetIndex` in the resulting list.
 */
export function moveIds(order: string[], ids: string[], targetIndex: number): string[] {
  const moving = new Set(ids)
  const picked = order.filter((id) => moving.has(id))
  const rest = order.filter((id) => !moving.has(id))
  const idx = Math.max(0, Math.min(targetIndex, rest.length))
  return [...rest.slice(0, idx), ...picked, ...rest.slice(idx)]
}

export interface DependencyIssue {
  modId: string
  /** Dependency names that are not present (or not enabled) in the playset. */
  missing: string[]
  /** Dependency names that are present but load after this mod. */
  wrongOrder: string[]
}

export function findDependencyIssues(
  enabledOrder: string[],
  mods: Map<string, SortableMod>
): DependencyIssue[] {
  const position = new Map<string, number>()
  enabledOrder.forEach((id, i) => {
    const m = mods.get(id)
    if (m) position.set(m.name.trim().toLowerCase(), Math.min(position.get(m.name.trim().toLowerCase()) ?? i, i))
  })
  const issues: DependencyIssue[] = []
  enabledOrder.forEach((id, i) => {
    const m = mods.get(id)
    if (!m || !m.dependencies.length) return
    const missing: string[] = []
    const wrongOrder: string[] = []
    for (const dep of m.dependencies) {
      const p = position.get(dep.trim().toLowerCase())
      if (p === undefined) missing.push(dep)
      else if (p > i) wrongOrder.push(dep)
    }
    if (missing.length || wrongOrder.length) issues.push({ modId: id, missing, wrongOrder })
  })
  return issues
}
