import { useMemo } from 'react'
import { summarizeConflicts } from '../../shared/conflicts'
import { findDependencyIssues } from '../../shared/sorting'
import { checkCompatibility, type Compatibility } from '../../shared/version'
import type { ModInfo } from '../../shared/types'
import { useActivePlayset, useApp } from './store'

export interface OrderIssueItem {
  name: string
  steamId?: string
  source: 'descriptor' | 'workshop'
}

export interface ModIssues {
  compat: Compatibility
  /** Dependencies named in the descriptor that are not enabled in the playset. */
  missingDeps: string[]
  /** Items marked as required on the Workshop page that are not enabled in the playset. */
  missingRequired: { id: string; title: string }[]
  /** Dependencies (descriptor or Workshop) that are enabled but load later. */
  wrongOrder: OrderIssueItem[]
  /** Number of mods this mod overrides / is overridden by (from the last conflict analysis). */
  overrides: number
  overriddenBy: number
  notInstalled: boolean
}

export function gameVersionOf(env: ReturnType<typeof useApp.getState>['env']): string {
  return env?.game.rawVersion || env?.game.version || ''
}

/** Per-mod problems for the active playset (version, dependencies, conflicts). */
export function usePlaysetAnalysis(): Map<string, ModIssues> {
  const playset = useActivePlayset()
  const modsById = useApp((s) => s.modsById)
  const env = useApp((s) => s.env)
  const conflicts = useApp((s) => s.conflicts)
  const workshop = useApp((s) => s.workshop)
  const workshopOn = useApp((s) => s.app.settings.workshopInfo)
  return useMemo(() => {
    const out = new Map<string, ModIssues>()
    if (!playset) return out
    const gameVersion = gameVersionOf(env)
    const enabled = playset.mods.filter((m) => m.enabled && modsById.has(m.modId)).map((m) => m.modId)
    const deps = new Map(findDependencyIssues(enabled, modsById).map((i) => [i.modId, i]))
    const summary = new Map(summarizeConflicts(conflicts?.report.files ?? []).map((s) => [s.modId, s]))
    // Position of each enabled mod by Steam id, for Workshop "required items".
    const steamPos = new Map<string, number>()
    enabled.forEach((id, i) => {
      const sid = modsById.get(id)?.remoteFileId
      if (sid && !steamPos.has(sid)) steamPos.set(sid, i)
    })
    const modsBySteamId = new Map<string, ModInfo>()
    const modsByName = new Map<string, ModInfo>()
    for (const mod of modsById.values()) {
      if (mod.remoteFileId && !modsBySteamId.has(mod.remoteFileId)) modsBySteamId.set(mod.remoteFileId, mod)
      const key = mod.name.trim().toLowerCase()
      if (!modsByName.has(key)) modsByName.set(key, mod)
    }
    for (const e of playset.mods) {
      const m = modsById.get(e.modId)
      const c = e.enabled ? summary.get(e.modId) : undefined
      const d = deps.get(e.modId)
      const missingDeps = e.enabled ? (d?.missing ?? []) : []
      const wrongOrder: OrderIssueItem[] = e.enabled
        ? (d?.wrongOrder ?? []).map((name) => ({ name, steamId: modsByName.get(name.trim().toLowerCase())?.remoteFileId, source: 'descriptor' }))
        : []
      const missingRequired: { id: string; title: string }[] = []
      const required = workshopOn && m?.remoteFileId ? workshop[m.remoteFileId]?.requiredItems : undefined
      if (e.enabled && required) {
        const myPos = enabled.indexOf(e.modId)
        const named = new Set([...missingDeps, ...wrongOrder.map((w) => w.name)].map((n) => n.toLowerCase()))
        const wrongSteamIds = new Set(wrongOrder.map((w) => w.steamId).filter((x): x is string => !!x))
        for (const r of required) {
          const installed = modsBySteamId.get(r.id)
          if (
            r.id === m?.remoteFileId ||
            wrongSteamIds.has(r.id) ||
            named.has(r.title.toLowerCase()) ||
            (installed && named.has(installed.name.trim().toLowerCase()))
          ) {
            continue
          }
          const pos = steamPos.get(r.id)
          if (pos === undefined) missingRequired.push(r)
          else if (pos > myPos) wrongOrder.push({ name: r.title, steamId: r.id, source: 'workshop' })
        }
      }
      out.set(e.modId, {
        compat: m ? checkCompatibility(m.supportedVersion, gameVersion) : 'unknown',
        missingDeps,
        missingRequired,
        wrongOrder,
        overrides: c?.overrides.length ?? 0,
        overriddenBy: c?.overriddenBy.length ?? 0,
        notInstalled: !m
      })
    }
    return out
  }, [playset, modsById, env, conflicts, workshop, workshopOn])
}

export function hasIssue(i: ModIssues | undefined, mod: ModInfo | undefined): boolean {
  if (!i) return false
  return (
    i.notInstalled ||
    i.compat === 'mismatch' ||
    i.missingDeps.length > 0 ||
    i.missingRequired.length > 0 ||
    i.wrongOrder.length > 0 ||
    !!mod?.missingFiles
  )
}

/** Matches the search text against the displayed title, the original name, tags and ids. */
export function matchesSearch(m: ModInfo | undefined, id: string, q: string, title?: string): boolean {
  if (!q) return true
  const s = q.toLowerCase()
  if (id.toLowerCase().includes(s)) return true
  if (title && title.toLowerCase().includes(s)) return true
  if (!m) return false
  return (
    m.name.toLowerCase().includes(s) ||
    (m.remoteFileId ?? '').includes(s) ||
    m.tags.some((t) => t.toLowerCase().includes(s))
  )
}

export function workshopUrl(id: string): string {
  return `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`
}

export const ROW_THUMB = { small: 34, medium: 48, large: 72 } as const
export const LIB_THUMB = { small: 30, medium: 44, large: 64 } as const

export function formatCount(n: number, lang: string): string {
  return new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}

export function formatBytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`
}

export type DependencyState =
  | { kind: 'disabled'; modId: string }
  | { kind: 'installed'; modId: string }
  | { kind: 'missing'; steamId?: string }

/**
 * Works out what can be done about a missing dependency: enable it, add it from the library,
 * or subscribe to it on the Workshop.
 */
export function resolveDependency(
  dep: { name?: string; steamId?: string },
  mods: ModInfo[],
  playsetMods: { modId: string; enabled: boolean }[],
  title: (id: string) => string
): DependencyState {
  const n = dep.name?.trim().toLowerCase()
  const mod = mods.find(
    (m) => (dep.steamId && m.remoteFileId === dep.steamId) || (!!n && (m.name.trim().toLowerCase() === n || title(m.id).trim().toLowerCase() === n))
  )
  if (!mod) return { kind: 'missing', steamId: dep.steamId }
  const entry = playsetMods.find((e) => e.modId === mod.id)
  return entry ? { kind: 'disabled', modId: mod.id } : { kind: 'installed', modId: mod.id }
}

export function workshopSearchUrl(text: string): string {
  return `https://steamcommunity.com/workshop/browse/?appid=281990&searchtext=${encodeURIComponent(text)}&browsesort=textsearch`
}
