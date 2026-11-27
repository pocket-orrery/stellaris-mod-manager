// In-browser fake backend used by `npm run preview:web`, so the UI can be developed and
// tested without Electron or a Stellaris installation. All names below are made up.
import type { SmmApi } from '../../shared/api'
import { defaultState, normalizeState } from '../../shared/state'
import type { AppState, ConflictReport, DlcStoreInfo, ModInfo, Result, WorkshopInfo } from '../../shared/types'

const ok = <T>(value: T): Promise<Result<T>> => Promise.resolve({ ok: true, value })
const delay = <T>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms))

const NAMES: [string, string[], string, string[]?][] = [
  ['Galactic Core Framework', ['Utilities'], 'v3.12.*'],
  ['Expanded Interface', ['Interface', 'Graphics'], 'v3.12.*'],
  ['Expanded Interface — Compatibility Patch', ['Interface'], 'v3.12.*', ['Expanded Interface', 'Galactic Core Framework']],
  ['Brighter Nebulae', ['Graphics'], 'v3.10.*'],
  ['Deep Space Events', ['Events', 'Gameplay'], 'v3.12.*', ['Galactic Core Framework']],
  ['More Megastructures', ['Buildings', 'Gameplay'], 'v3.12.*'],
  ['Better Planet Views', ['Graphics'], 'v3.*'],
  ['Ancient Precursors Reborn', ['Events'], 'v3.11.*'],
  ['Diplomacy Plus', ['Diplomacy', 'Gameplay'], 'v3.12.*'],
  ['Starbase Logistics', ['Gameplay'], 'v3.12.*'],
  ['Clean Galaxy Map', ['Interface'], 'v3.12.*'],
  ['Species Portraits Pack', ['Species', 'Graphics'], 'v3.12.*'],
  ['Species Portraits Pack — Extra Hair', ['Species'], 'v3.12.*', ['Species Portraits Pack', 'Hair Library']],
  ['Ship Sets Collection', ['Graphics', 'Spaceships'], 'v3.12.*'],
  ['Economy Rebalance', ['Balance', 'Economy'], 'v3.12.*'],
  ['Pop Growth Tweaks', ['Balance'], 'v3.9.*'],
  ['AI Behaviour Improvements', ['AI'], 'v3.12.*'],
  ['Music of the Void', ['Sound'], 'v3.*'],
  ['Leader Traits Expanded', ['Gameplay', 'Leaders'], 'v3.12.*'],
  ['Origins Overhaul', ['Gameplay'], 'v3.12.*', ['Galactic Core Framework']],
  ['Quality of Life Pack', ['Utilities', 'Interface'], 'v3.12.*'],
  ['Hyperlane Variety', ['Galaxy Generation'], 'v3.12.*'],
  ['My Personal Tweaks', ['Fixes'], 'v3.12.4']
]

const COLORS = ['#3b6fd8', '#7b4bd8', '#d8763b', '#2fa58c', '#c9425a', '#c9a23b', '#4b8ad8']

function thumb(i: number, name: string): string {
  const c1 = COLORS[i % COLORS.length]
  const c2 = COLORS[(i + 3) % COLORS.length]
  const letters = name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="128" height="128" fill="url(#g)"/><circle cx="96" cy="30" r="10" fill="#fff" opacity=".35"/><text x="64" y="80" font-family="sans-serif" font-size="44" font-weight="700" fill="#fff" text-anchor="middle">${letters}</text></svg>`
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
}

const MODS: ModInfo[] = NAMES.map(([name, tags, sv, deps], i) => {
  const local = i === NAMES.length - 1
  const steamId = String(2_100_000_000 + i * 7919)
  return {
    id: local ? 'mod/my_tweaks.mod' : `mod/ugc_${steamId}.mod`,
    name,
    version: `${1 + (i % 3)}.${i % 10}`,
    supportedVersion: sv,
    tags,
    dependencies: deps ?? [],
    path: local ? 'C:/Users/me/Documents/Paradox Interactive/Stellaris/mod/my_tweaks' : `D:/SteamLibrary/steamapps/workshop/content/281990/${steamId}`,
    descriptorPath: '',
    descriptorMissing: i % 6 === 5,
    source: local ? 'local' : 'steam',
    remoteFileId: local ? undefined : steamId,
    picture: thumb(i, name),
    missingFiles: false,
    isArchive: false,
    updatedAt: Date.now() - i * 86_400_000 * 3
  }
})

const DLC_LIST: [string, string][] = [
  ['dlc001_symbols_of_domination', 'Symbols of Domination'],
  ['dlc004_leviathans', 'Leviathans Story Pack'],
  ['dlc012_utopia', 'Utopia'],
  ['dlc017_synthetic_dawn', 'Synthetic Dawn'],
  ['dlc020_megacorp', 'MegaCorp'],
  ['dlc025_federations', 'Federations'],
  ['dlc030_nemesis', 'Nemesis'],
  ['dlc035_overlord', 'Overlord']
]

function cover(i: number, name: string): string {
  const c1 = COLORS[i % COLORS.length]
  const c2 = COLORS[(i + 2) % COLORS.length]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="215"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="#0b1020"/></linearGradient><radialGradient id="p" cx=".75" cy=".4" r=".35"><stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${c2}" stop-opacity="0"/></radialGradient></defs><rect width="460" height="215" fill="url(#g)"/><rect width="460" height="215" fill="url(#p)"/><text x="24" y="185" font-family="sans-serif" font-size="30" font-weight="700" fill="#fff">${name.toUpperCase()}</text></svg>`
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
}

const KEY = 'smm-mock-state'

/** Made-up localized titles to demonstrate title localization in the preview. */
const ZH_TITLES: Record<string, string> = {
  'Galactic Core Framework': '银河核心框架',
  'Expanded Interface': '扩展界面',
  'Deep Space Events': '深空事件',
  'More Megastructures': '更多巨型建筑',
  'Diplomacy Plus': '外交增强',
  'Economy Rebalance': '经济再平衡'
}

function loadMockState(): AppState | null {
  try {
    const s = localStorage.getItem(KEY)
    return s ? (JSON.parse(s) as AppState) : null
  } catch {
    return null
  }
}

export function createMockApi(): SmmApi {
  let state: AppState = normalizeState(
    loadMockState() ?? {
      ...defaultState(),
      disabledDlcs: ['dlc/dlc004_leviathans/dlc004.dlc'],
      savedDisabledDlcs: ['dlc/dlc004_leviathans/dlc004.dlc']
    }
  )
  const launcherPlaysets = [
    { id: 'l1', name: 'Launcher: Vanilla+', isActive: true, mods: MODS.slice(0, 6) },
    { id: 'l2', name: 'Launcher: Graphics only', isActive: false, mods: MODS.filter((m) => m.tags.includes('Graphics')) }
  ]
  return {
    getEnvironment: () =>
      ok({
        platform: 'win32',
        appVersion: '0.1.0-preview',
        dataDir: 'D:/Apps/Stellaris Mod Manager/data',
        launcherDbExists: true,
        paths: {
          gameDir: state.settings.gameDir || 'D:/SteamLibrary/steamapps/common/Stellaris',
          userDir: state.settings.userDir || 'C:/Users/me/Documents/Paradox Interactive/Stellaris',
          workshopDir: state.settings.workshopDir || 'D:/SteamLibrary/steamapps/workshop/content/281990',
          steamDir: 'C:/Program Files (x86)/Steam',
          detected: { gameDir: !state.settings.gameDir, userDir: !state.settings.userDir, workshopDir: !state.settings.workshopDir }
        },
        game: {
          found: true,
          exePath: 'D:/SteamLibrary/steamapps/common/Stellaris/stellaris.exe',
          version: 'Andromeda v3.12.4',
          rawVersion: 'v3.12.4',
          continueGame: { title: 'United Nations of Earth', desc: 'Ironman', date: '2287.03.14' },
          dlcs: DLC_LIST.map(([f, n]) => ({ id: `dlc/${f}/${f.split('_')[0]}.dlc`, name: n }))
        }
      }),
    loadState: () => ok(structuredClone(state)),
    saveState: (s) => {
      state = structuredClone(s)
      try {
        localStorage.setItem(KEY, JSON.stringify(state))
      } catch {
        /* ignore */
      }
      return ok(undefined)
    },
    scanMods: () => delay(250, { ok: true as const, value: { mods: structuredClone(MODS), warnings: [] } }),
    applyPlayset: (id) => {
      const p = state.playsets.find((x) => x.id === id)
      return ok({ enabledCount: p?.mods.filter((m) => m.enabled).length ?? 0, generatedDescriptors: 0, backupPath: '' })
    },
    launchGame: async (o) => {
      const p = state.playsets.find((x) => x.id === o.playsetId)
      return delay(600, { ok: true as const, value: { enabledCount: p?.mods.filter((m) => m.enabled).length ?? 0, generatedDescriptors: 0, backupPath: '' } })
    },
    readCurrentGameMods: () => ok(MODS.slice(0, 12).map((m) => m.id)),
    listLauncherPlaysets: () => ok(launcherPlaysets.map((p) => ({ id: p.id, name: p.name, isActive: p.isActive, modCount: p.mods.length }))),
    readLauncherPlaysets: (ids) =>
      ok(
        launcherPlaysets
          .filter((p) => ids.includes(p.id))
          .map((p) => ({
            id: p.id,
            name: p.name,
            isActive: p.isActive,
            mods: p.mods.map((m) => ({ gameRegistryId: m.id, steamId: m.remoteFileId ?? '', name: m.name, dirPath: m.path, enabled: true }))
          }))
      ),
    exportToLauncher: (id) => {
      const p = state.playsets.find((x) => x.id === id)
      if (!p) return ok({ playsetId: 'x', written: 0, missing: [], backupPath: '' })
      let lp = launcherPlaysets.find((x) => x.id === p.launcherId) ?? launcherPlaysets.find((x) => x.name === p.name)
      if (!lp) launcherPlaysets.push((lp = { id: `l${launcherPlaysets.length + 1}`, name: p.name, isActive: false, mods: [] }))
      lp.name = p.name
      lp.mods = p.mods.map((e) => MODS.find((m) => m.id === e.modId)).filter((m): m is ModInfo => !!m)
      return ok({ playsetId: lp.id, written: lp.mods.length, missing: [], backupPath: 'D:/Apps/Stellaris Mod Manager/data/backups/launcher-v2.sqlite.bak' })
    },
    deleteLauncherPlaysets: (ids) => {
      for (const id of ids) {
        const i = launcherPlaysets.findIndex((p) => p.id === id)
        if (i >= 0) launcherPlaysets.splice(i, 1)
      }
      return ok('')
    },
    getWorkshopCache: () => ok({}),
    getDlcStoreInfo: (lang) =>
      delay(400, {
        ok: true as const,
        value: Object.fromEntries(
          DLC_LIST.map(([f, n], i): [string, DlcStoreInfo] => [
            `dlc/${f}/${f.split('_')[0]}.dlc`,
            {
              appid: 700000 + i,
              name: `Stellaris: ${n}`,
              description:
                lang === 'schinese'
                  ? `《Stellaris: ${n}》为银河带来全新的玩法、事件与选择，让你的帝国以前所未有的方式成长。（示例简介）`
                  : `Stellaris: ${n} brings new mechanics, events and choices to the galaxy. (example description)`,
              headerUrl: cover(i, n)
            }
          ])
        )
      }),
    refreshWorkshop: (ids, lang) =>
      delay(
        300,
        {
          ok: true as const,
          value: Object.fromEntries(
            ids.map((id): [string, WorkshopInfo] => {
              const i = MODS.findIndex((m) => m.remoteFileId === id)
              const m = MODS[i]
              const zh = ZH_TITLES[m?.name ?? '']
              const title = lang === 'schinese' && zh ? zh : (m?.name ?? id)
              return [
                id,
                {
                  id,
                  fetchedAt: Date.now(),
                  title: m?.name,
                  subscriptions: 1000 + i * 48_311,
                  timeUpdated: Math.floor(Date.now() / 1000) - i * 86_400,
                  fileSize: 1_000_000 * (i + 3),
                  requiredItems:
                    m?.name === 'Deep Space Events'
                      ? [
                          { id: MODS[0].remoteFileId!, title: MODS[0].name },
                          { id: '2999999999', title: lang === 'schinese' ? '星云素材库' : 'Nebula Assets Library' }
                        ]
                      : undefined,
                  localized: {
                    [lang]: {
                      title,
                      fetchedAt: Date.now(),
                      descriptionHtml:
                        lang === 'schinese'
                          ? `<b>${title}</b> 是一个示例 mod。<br><br><div class="bb_h2">功能</div><ul class="bb_ul"><li>新增内容与平衡调整</li><li>兼容最新版本</li></ul><br>请把它放在 <i>Galactic Core Framework</i> 之后加载。<br><a class="bb_link" href="https://steamcommunity.com/linkfilter/?u=https%3A%2F%2Fexample.com">更多信息</a>`
                          : `<b>${title}</b> is an example mod.<br><br><div class="bb_h2">Features</div><ul class="bb_ul"><li>New content and balance changes</li><li>Compatible with the latest version</li></ul><br>Load it after <i>Galactic Core Framework</i>.<br><a class="bb_link" href="https://steamcommunity.com/linkfilter/?u=https%3A%2F%2Fexample.com">More info</a>`
                    }
                  }
                }
              ]
            })
          )
        }
      ),
    analyzeConflicts: async (ids) => {
      const files = ['interface/main.gui', 'interface/topbar.gui', 'common/defines/00_defines.txt', 'gfx/interface/icons/resources.dds', 'localisation/english/l_english.yml']
      const report: ConflictReport = { files: [], scannedMods: ids.length, skippedArchives: [] }
      const ui = ids.filter((id) => MODS.find((m) => m.id === id)?.tags.includes('Interface'))
      if (ui.length > 1) {
        report.files.push({ file: files[0], mods: ui }, { file: files[1], mods: ui.slice(0, 2) }, { file: files[3], mods: ui.slice(-2) })
      }
      const bal = ids.filter((id) => MODS.find((m) => m.id === id)?.tags.some((t) => t === 'Balance' || t === 'Gameplay'))
      if (bal.length > 1) report.files.push({ file: files[2], mods: bal.slice(0, 3) })
      return delay(500, { ok: true as const, value: report })
    },
    exportPlaysetFile: (d) => ok(`C:/Users/me/Downloads/${d.name}.playset.json`),
    importPlaysetFile: () =>
      ok({
        format: 'stellaris-mod-manager-playset' as const,
        version: 1 as const,
        name: 'Shared by a friend',
        mods: [...MODS.slice(3, 9).map((m) => ({ id: m.id, name: m.name, steamId: m.remoteFileId, enabled: true })), { id: 'mod/ugc_1.mod', name: 'Some mod you do not have', steamId: '1', enabled: true }]
      }),
    createLocalMod: (o) => {
      const m: ModInfo = { ...MODS[MODS.length - 1], id: `mod/${o.folderName}.mod`, name: o.name, version: o.version, supportedVersion: o.supportedVersion, tags: o.tags, picture: undefined }
      MODS.push(m)
      return ok(m)
    },
    pickFolder: () => ok(null),
    openPath: () => ok(undefined),
    openExternal: (url) => {
      window.open(url, '_blank', 'noopener')
      return ok(undefined)
    },
    imageUrl: (p) => p
  }
}
