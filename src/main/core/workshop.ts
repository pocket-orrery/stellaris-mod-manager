// Steam Workshop metadata: titles, descriptions and preview images, cached on disk.
//
// - Basic details come from the public Steam Web API (no key needed, batched).
// - Localized titles/descriptions come from the Workshop page itself (`?l=schinese` / `?l=english`),
//   because the localized API endpoints need a publisher key.
import { WORKSHOP_TTL } from '../../shared/state'
import type { SteamLanguage, WorkshopInfo } from '../../shared/types'
import { readJson, writeFileAtomic } from './fsutil'

export type FetchFn = (
  url: string,
  init?: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal }
) => Promise<{
  ok: boolean
  status: number
  text(): Promise<string>
}>

/** Parses a JSON response body, throwing `errorCode` on empty or non-JSON (e.g. rate-limit HTML) replies. */
export function parseJsonResponse<T>(text: string, errorCode: string): T {
  if (!text.trim()) throw new Error(errorCode)
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(errorCode)
  }
}

const DETAILS_URL = 'https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/'
const PAGE_URL = (id: string, lang: SteamLanguage) => `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}&l=${lang}`

const CACHE_VERSION = 2

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

export interface WorkshopPage {
  title: string
  descriptionHtml: string
  /** Items the author marked as required ("This item requires all of the following other items"). */
  requiredItems: { id: string; title: string }[]
}

function extractRequiredItems(html: string): { id: string; title: string }[] {
  const start = html.indexOf('id="RequiredItems"')
  if (start === -1) return []
  const end = html.indexOf('<!--', start)
  const block = html.slice(start, end === -1 ? start + 20000 : end)
  const out: { id: string; title: string }[] = []
  const re = /<a[^>]*href="[^"]*filedetails\/\?id=(\d+)"[^>]*>\s*<div class="requiredItem">([\s\S]*?)<\/div>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(block))) out.push({ id: m[1], title: decodeEntities(m[2].replace(/<[^>]*>/g, '').trim()) })
  return out
}

/** Extracts the title, description HTML and required items from a Workshop item page. */
export function extractWorkshopPage(html: string): WorkshopPage | null {
  const t = html.match(/<div class="workshopItemTitle">([\s\S]*?)<\/div>/)
  if (!t) return null
  const title = decodeEntities(t[1].replace(/<[^>]*>/g, '').trim())
  let descriptionHtml = ''
  const marker = html.indexOf('id="highlightContent"')
  if (marker !== -1) {
    const open = html.indexOf('>', marker) + 1
    // Walk forward balancing <div> / </div> to find the matching close tag.
    const re = /<div\b|<\/div>/g
    re.lastIndex = open
    let depth = 1
    let m: RegExpExecArray | null
    while ((m = re.exec(html))) {
      depth += m[0] === '</div>' ? -1 : 1
      if (depth === 0) {
        descriptionHtml = html.slice(open, m.index).trim()
        break
      }
    }
  }
  return { title, descriptionHtml, requiredItems: extractRequiredItems(html) }
}

interface DetailsResponse {
  response?: {
    publishedfiledetails?: {
      publishedfileid: string
      result: number
      title?: string
      description?: string
      preview_url?: string
      time_updated?: number
      subscriptions?: number
      file_size?: string | number
    }[]
  }
}

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++])
  })
  await Promise.all(workers)
}

export class WorkshopCache {
  private items: Record<string, WorkshopInfo> = {}
  private loaded = false
  private dirty = false
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private flushPromise: Promise<void> | null = null

  constructor(
    private readonly file: string,
    private readonly fetchFn: FetchFn
  ) {}

  async all(): Promise<Record<string, WorkshopInfo>> {
    await this.load()
    return this.items
  }

  hasPendingSave(): boolean {
    return this.dirty || this.saveTimer !== null || this.flushPromise !== null
  }

  private async load(): Promise<void> {
    if (this.loaded) return
    const j = await readJson<{ version: number; items: Record<string, WorkshopInfo> }>(this.file)
    this.items = j?.items && typeof j.items === 'object' ? j.items : {}
    // v1 caches lack required items: drop their page data so it is fetched again.
    if ((j?.version ?? 1) < CACHE_VERSION && Object.keys(this.items).length > 0) {
      for (const it of Object.values(this.items)) delete it.localized
      this.dirty = true
    }
    this.loaded = true
  }

  private scheduleSave(): void {
    this.dirty = true
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => void this.flush().catch(() => undefined), 500)
  }

  async flush(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    if (this.flushPromise) {
      await this.flushPromise
      if (!this.dirty) return
    }
    if (!this.dirty) return
    this.dirty = false
    const run = (async () => {
      try {
        await writeFileAtomic(this.file, JSON.stringify({ version: CACHE_VERSION, items: this.items }))
      } catch (err) {
        this.dirty = true
        throw err
      } finally {
        this.flushPromise = null
      }
    })()
    this.flushPromise = run
    await run
    if (this.dirty) await this.flush()
  }

  private async fetchDetails(ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      const body = new URLSearchParams({ itemcount: String(chunk.length) })
      chunk.forEach((id, n) => body.set(`publishedfileids[${n}]`, id))
      const res = await this.fetchFn(DETAILS_URL, {
        method: 'POST',
        body: body.toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      })
      if (!res.ok) throw new Error(`steamApi:${res.status}`)
      const json = parseJsonResponse<DetailsResponse>(await res.text(), 'steamApiRateLimited')
      const now = Date.now()
      for (const d of json.response?.publishedfiledetails ?? []) {
        const prev = this.items[d.publishedfileid] ?? { id: d.publishedfileid }
        this.items[d.publishedfileid] =
          d.result === 1
            ? {
                ...prev,
                id: d.publishedfileid,
                fetchedAt: now,
                title: d.title,
                previewUrl: d.preview_url,
                timeUpdated: d.time_updated,
                subscriptions: d.subscriptions,
                fileSize: d.file_size === undefined ? undefined : Number(d.file_size),
                descriptionBBCode: d.description,
                error: undefined
              }
            : { ...prev, id: d.publishedfileid, fetchedAt: now, error: `result:${d.result}` }
      }
    }
  }

  private async fetchPage(id: string, lang: SteamLanguage): Promise<void> {
    const res = await this.fetchFn(PAGE_URL(id, lang))
    if (!res.ok) throw new Error(`steamPage:${res.status}`)
    const parsed = extractWorkshopPage(await res.text())
    if (!parsed) throw new Error('steamPageUnreadable')
    const prev = this.items[id] ?? { id }
    const { requiredItems, ...loc } = parsed
    this.items[id] = { ...prev, error: undefined, requiredItems, localized: { ...prev.localized, [lang]: { ...loc, fetchedAt: Date.now() } } }
  }

  /**
   * Makes sure `ids` have fresh basic details and a localized page for `lang`.
   * Failures are recorded per item and never throw, so stale data is kept.
   */
  async refresh(ids: string[], lang: SteamLanguage, force = false): Promise<Record<string, WorkshopInfo>> {
    await this.load()
    const now = Date.now()
    const stale = (t?: number) => force || !t || now - t > WORKSHOP_TTL
    const needDetails = ids.filter((id) => stale(this.items[id]?.fetchedAt))
    if (needDetails.length) {
      try {
        await this.fetchDetails(needDetails)
      } catch (e) {
        for (const id of needDetails) this.items[id] = { ...(this.items[id] ?? { id }), error: (e as Error).message }
      }
    }
    const needPages = ids.filter((id) => !this.items[id]?.error?.startsWith('result:') && stale(this.items[id]?.localized?.[lang]?.fetchedAt))
    await mapLimit(needPages, 3, async (id) => {
      try {
        await this.fetchPage(id, lang)
      } catch (e) {
        this.items[id] = { ...(this.items[id] ?? { id }), error: (e as Error).message }
      }
    })
    if (needDetails.length || needPages.length) this.scheduleSave()
    const out: Record<string, WorkshopInfo> = {}
    for (const id of ids) if (this.items[id]) out[id] = this.items[id]
    return out
  }
}
