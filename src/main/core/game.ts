// Game info (version, DLC, continue-game) and launching.
import { execFile, spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { ContinueGameInfo, DlcInfo, GameInfo } from '../../shared/types'
import { getString, parseDescriptor } from './descriptor'
import { exists, readJson } from './fsutil'

interface LauncherSettings {
  version?: string
  rawVersion?: string
  exePath?: string
  exeArgs?: string[]
}

export async function readLauncherSettings(gameDir: string): Promise<LauncherSettings> {
  return (await readJson<LauncherSettings>(path.join(gameDir, 'launcher-settings.json'))) ?? {}
}

export function exeName(): string {
  return process.platform === 'win32' ? 'stellaris.exe' : 'stellaris'
}

export async function listDlcs(gameDir: string): Promise<DlcInfo[]> {
  const dlcDir = path.join(gameDir, 'dlc')
  let folders: string[] = []
  try {
    folders = await fs.readdir(dlcDir)
  } catch {
    return []
  }
  const out: DlcInfo[] = []
  for (const folder of folders.sort()) {
    const full = path.join(dlcDir, folder)
    let files: string[] = []
    try {
      files = (await fs.readdir(full)).filter((f) => f.toLowerCase().endsWith('.dlc'))
    } catch {
      continue
    }
    for (const f of files) {
      let name = folder
      let steamId: string | undefined
      let category: string | undefined
      try {
        const d = parseDescriptor(await fs.readFile(path.join(full, f), 'utf8'))
        name = getString(d, 'name') ?? folder
        steamId = getString(d, 'steam_id') || undefined
        category = getString(d, 'category') || undefined
      } catch {
        /* keep folder name */
      }
      out.push({ id: `dlc/${folder}/${f}`, name, steamId, category })
    }
  }
  return out
}

export async function readContinueGame(userDir: string): Promise<ContinueGameInfo | null> {
  const j = await readJson<{ title?: string; desc?: string; date?: string; isEligibleForContinue?: boolean }>(
    path.join(userDir, 'continue_game.json')
  )
  if (!j || j.isEligibleForContinue === false || !j.title) return null
  return { title: j.title, desc: j.desc ?? '', date: j.date ?? '' }
}

export async function readGameInfo(gameDir: string, userDir: string): Promise<GameInfo> {
  const settings = gameDir ? await readLauncherSettings(gameDir) : {}
  const exePath = gameDir ? path.join(gameDir, settings.exePath ?? exeName()) : ''
  return {
    found: !!exePath && (await exists(exePath)),
    exePath,
    version: settings.version ?? '',
    rawVersion: settings.rawVersion ?? '',
    dlcs: gameDir ? await listDlcs(gameDir) : [],
    continueGame: userDir ? await readContinueGame(userDir) : null
  }
}

/** Splits a user-entered argument string, respecting double quotes. */
export function splitArgs(s: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) out.push(m[1] ?? m[2])
  return out
}

export async function launch(gameDir: string, userArgs: string, continueLastSave: boolean): Promise<void> {
  const settings = await readLauncherSettings(gameDir)
  const exe = path.join(gameDir, settings.exePath ?? exeName())
  if (!(await exists(exe))) throw new Error(`exeNotFound:${exe}`)
  const args = [...(settings.exeArgs ?? []), ...splitArgs(userArgs)]
  if (continueLastSave && !args.includes('--continuelastsave')) args.push('--continuelastsave')
  // Same as the official launcher: run the exe from the install folder (Steam must be running).
  await new Promise<void>((resolve, reject) => {
    const child = spawn(exe, args, { cwd: gameDir, detached: true, stdio: 'ignore', windowsHide: false })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

/** True when the Paradox launcher is running (Windows only; elsewhere always false). */
export function isLauncherRunning(): Promise<boolean> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(false)
    execFile('tasklist', ['/FI', 'IMAGENAME eq Paradox Launcher.exe', '/NH', '/FO', 'CSV'], { windowsHide: true }, (err, stdout) => {
      resolve(!err && /paradox launcher\.exe/i.test(stdout))
    })
  })
}
