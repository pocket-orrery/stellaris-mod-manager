// Detection of Steam, the Stellaris install folder, the workshop folder and the user data folder.
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ResolvedPaths, Settings } from '../../shared/types'
import { exists, isDir } from './fsutil'

export const STELLARIS_APP_ID = '281990'

function regQuery(key: string, value: string): Promise<string> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve('')
    execFile('reg', ['query', key, '/v', value], { windowsHide: true }, (err, stdout) => {
      if (err) return resolve('')
      const line = stdout.split(/\r?\n/).find((l) => l.includes(value))
      const m = line?.match(/REG_\w+\s+(.*)$/)
      resolve(m ? m[1].trim() : '')
    })
  })
}

export async function findSteamDir(): Promise<string> {
  const candidates = [
    await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath'),
    await regQuery('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'),
    await regQuery('HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath'),
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam',
    path.join(process.env.HOME ?? '', '.steam', 'steam'),
    path.join(process.env.HOME ?? '', '.local', 'share', 'Steam')
  ]
  for (const c of candidates) {
    if (c && (await isDir(path.join(c, 'steamapps')))) return path.normalize(c)
  }
  return ''
}

/** Parses library paths out of steamapps/libraryfolders.vdf (both old and new formats). */
export function parseLibraryFolders(vdf: string): string[] {
  const out: string[] = []
  const re = /"(?:path|\d+)"\s+"([^"]+)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(vdf))) {
    const p = m[1].replace(/\\\\/g, '\\')
    if (/[\\/]/.test(p)) out.push(p)
  }
  return out
}

export async function findSteamLibraries(steamDir: string): Promise<string[]> {
  if (!steamDir) return []
  const libs = new Set<string>([path.normalize(steamDir)])
  try {
    const vdf = await fs.readFile(path.join(steamDir, 'steamapps', 'libraryfolders.vdf'), 'utf8')
    for (const p of parseLibraryFolders(vdf)) libs.add(path.normalize(p))
  } catch {
    /* no library file */
  }
  return [...libs]
}

export async function findGameDir(libraries: string[]): Promise<string> {
  for (const lib of libraries) {
    const dir = path.join(lib, 'steamapps', 'common', 'Stellaris')
    if (await isDir(dir)) return dir
  }
  const extra = [
    'C:\\GOG Games\\Stellaris',
    'C:\\Program Files (x86)\\GOG Galaxy\\Games\\Stellaris',
    'C:\\XboxGames\\Stellaris\\Content'
  ]
  for (const dir of extra) if (await isDir(dir)) return dir
  return ''
}

export async function findWorkshopDir(libraries: string[], gameDir: string): Promise<string> {
  // The workshop folder lives in the same library as the game.
  if (gameDir) {
    const lib = path.resolve(gameDir, '..', '..', '..')
    const dir = path.join(lib, 'steamapps', 'workshop', 'content', STELLARIS_APP_ID)
    if (await isDir(dir)) return dir
  }
  for (const lib of libraries) {
    const dir = path.join(lib, 'steamapps', 'workshop', 'content', STELLARIS_APP_ID)
    if (await isDir(dir)) return dir
  }
  return ''
}

/** Resolves the user data dir, honouring gameDataPath from launcher-settings.json. */
export async function findUserDir(documentsDir: string, gameDir: string): Promise<string> {
  if (gameDir) {
    try {
      const text = await fs.readFile(path.join(gameDir, 'launcher-settings.json'), 'utf8')
      const json = JSON.parse(text.replace(/^\uFEFF/, '')) as { gameDataPath?: string }
      if (json.gameDataPath) {
        const p = json.gameDataPath
          .replace('%USER_DOCUMENTS%', documentsDir)
          .replace('$LINUX_DATA_HOME', path.join(process.env.HOME ?? '', '.local', 'share'))
        if (await isDir(p)) return path.normalize(p)
      }
    } catch {
      /* fall through */
    }
  }
  const def = path.join(documentsDir, 'Paradox Interactive', 'Stellaris')
  if (await exists(def)) return def
  // Documents may be redirected (OneDrive) or localized; try the usual suspects.
  const home = os.homedir()
  const candidates = [
    path.join(home, 'Documents'),
    path.join(home, 'OneDrive', 'Documents'),
    path.join(home, 'OneDrive', '文档'),
    path.join(home, 'OneDrive', '文件'),
    path.join(home, 'OneDrive', 'Dokumente'),
    path.join(home, 'OneDrive', 'Documenti'),
    path.join(home, 'OneDrive', 'Documentos'),
    path.join(home, '.local', 'share')
  ].map((d) => path.join(d, 'Paradox Interactive', 'Stellaris'))
  for (const c of candidates) if (await exists(c)) return c
  return def // return the default even if missing; the UI will warn
}

export async function resolvePaths(settings: Settings, documentsDir: string): Promise<ResolvedPaths> {
  const steamDir = await findSteamDir()
  const libraries = await findSteamLibraries(steamDir)
  const gameDir = settings.gameDir || (await findGameDir(libraries))
  const workshopDir = settings.workshopDir || (await findWorkshopDir(libraries, gameDir))
  const userDir = settings.userDir || (await findUserDir(documentsDir, gameDir))
  return {
    gameDir,
    userDir,
    workshopDir,
    steamDir,
    detected: {
      gameDir: !settings.gameDir,
      userDir: !settings.userDir,
      workshopDir: !settings.workshopDir
    }
  }
}
