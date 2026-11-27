// Steam store data for DLC: cover images and descriptions in the UI language.
//
// Uses public, key-less endpoints:
// - store appdetails for the base game -> list of DLC app ids
// - IStoreBrowseService/GetItems (batched) -> name, short description, header image per language
// Note: Paradox does not localize Stellaris DLC *names* on Steam (even the Chinese store shows
// "Stellaris: Apocalypse"), but descriptions are localized.
import type { DlcInfo, DlcStoreInfo, SteamLanguage } from '../../shared/types'
import { readJson, writeFileAtomic } from './fsutil'
import { STELLARIS_APP_ID } from './paths'
import { parseJsonResponse, type FetchFn } from './workshop'

const TTL = 14 * 24 * 3600 * 1000
const ASSET_BASE = 'https://shared.akamai.steamstatic.com/store_item_assets/'

interface CacheFile {
  version: 1
  dlcIdsFetchedAt?: number
  dlcIds?: number[]
  langs: Partial<Record<SteamLanguage, { fetchedAt: number; ids?: number[]; items: Record<string, DlcStoreInfo> }>>
}

interface GetItemsResponse {
  response?: {
    store_items?: {
      appid?: number
      name?: string
      basic_info?: { short_description?: string }
      assets?: { asset_url_format?: string; header?: string }
    }[]
  }
}

/** Normalizes DLC names for matching: "Stellaris: Leviathans Story Pack" ~ "Leviathans Story Pack". */
export function normalizeDlcName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^stellaris\s*[:\-–]\s*/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

/** Finds the store entry for a local DLC (by declared steam id, then by name). */
export function matchDlc(local: DlcInfo, english: Record<string, DlcStoreInfo>): DlcStoreInfo | undefined {
  if (local.steamId && english[local.steamId]) return english[local.steamId]
  const n = normalizeDlcName(local.name)
  if (!n) return undefined
  const all = Object.values(english)
  const exact = all.find((d) => normalizeDlcName(d.name) === n)
  if (exact) return exact
  const candidates = all.filter((d) => {
    const s = normalizeDlcName(d.name)
    return s.length > 3 && (s.includes(n) || n.includes(s))
  })
  candidates.sort((a, b) => Math.abs(normalizeDlcName(a.name).length - n.length) - Math.abs(normalizeDlcName(b.name).length - n.length))
  return candidates[0]
}

export class DlcStoreCache {
  private cache: CacheFile | null = null

  constructor(
    private readonly file: string,
    private readonly fetchFn: FetchFn
  ) {}

  private async load(): Promise<CacheFile> {
    if (!this.cache) {
      const j = await readJson<CacheFile>(this.file)
      this.cache = j?.version === 1 ? j : { version: 1, langs: {} }
    }
    return this.cache
  }

  private async dlcIds(force: boolean): Promise<number[]> {
    const c = await this.load()
    if (!force && c.dlcIds?.length && c.dlcIdsFetchedAt && Date.now() - c.dlcIdsFetchedAt < TTL) return c.dlcIds
    const res = await this.fetchFn(`https://store.steampowered.com/api/appdetails?appids=${STELLARIS_APP_ID}&filters=basic`)
    if (!res.ok) throw new Error(`steamStore:${res.status}`)
    const json = parseJsonResponse<Record<string, { success: boolean; data?: { dlc?: number[] } }>>(await res.text(), 'steamStoreRateLimited')
    const ids = json[STELLARIS_APP_ID]?.data?.dlc ?? []
    if (!ids.length) throw new Error('steamStoreNoDlc')
    c.dlcIds = ids
    c.dlcIdsFetchedAt = Date.now()
    return ids
  }

  private async items(ids: number[], lang: SteamLanguage, force: boolean): Promise<Record<string, DlcStoreInfo>> {
    const c = await this.load()
    const cached = c.langs[lang]
    if (!force && cached && Date.now() - cached.fetchedAt < TTL && ids.every((id) => cached.ids?.includes(id) || cached.items[id])) return cached.items
    const items: Record<string, DlcStoreInfo> = {}
    for (let i = 0; i < ids.length; i += 50) {
      const input = {
        ids: ids.slice(i, i + 50).map((appid) => ({ appid })),
        context: { language: lang, country_code: lang === 'schinese' ? 'CN' : 'US' },
        data_request: { include_basic_info: true, include_assets: true }
      }
      const url = `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`
      const res = await this.fetchFn(url)
      if (!res.ok) throw new Error(`steamStore:${res.status}`)
      const json = parseJsonResponse<GetItemsResponse>(await res.text(), 'steamStoreRateLimited')
      for (const it of json.response?.store_items ?? []) {
        if (!it.appid || !it.name) continue
        const fmt = it.assets?.asset_url_format
        items[it.appid] = {
          appid: it.appid,
          name: it.name,
          description: it.basic_info?.short_description ?? '',
          headerUrl: fmt && it.assets?.header ? ASSET_BASE + fmt.replace('${FILENAME}', it.assets.header) : undefined
        }
      }
    }
    c.langs[lang] = { fetchedAt: Date.now(), ids, items }
    return items
  }

  /** Store info for each local DLC, keyed by the local DLC id. */
  async get(dlcs: DlcInfo[], lang: SteamLanguage, force = false): Promise<Record<string, DlcStoreInfo>> {
    // Steam's DLC list omits some older DLC; also ask for ids the .dlc files declare themselves.
    const declared = dlcs.map((d) => Number(d.steamId)).filter((n) => Number.isInteger(n) && n > 0)
    const ids = [...new Set([...(await this.dlcIds(force)), ...declared])]
    const english = await this.items(ids, 'english', force)
    const localized = lang === 'english' ? english : await this.items(ids, lang, force)
    await writeFileAtomic(this.file, JSON.stringify(this.cache))
    const out: Record<string, DlcStoreInfo> = {}
    for (const d of dlcs) {
      const m = matchDlc(d, english)
      if (m) out[d.id] = localized[m.appid] ?? m
    }
    return out
  }
}
