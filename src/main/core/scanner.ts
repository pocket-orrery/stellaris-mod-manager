// Finds every installed mod: descriptor files in <user dir>/mod plus Steam workshop folders.
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { ModInfo, ModSource, ScanResult } from '../../shared/types'
import { Descriptor, getList, getString, parseDescriptor, serializeDescriptor, toDescriptorPath } from './descriptor'
import { exists, isDir } from './fsutil'

function isAbsoluteAnyOs(p: string): boolean {
  return path.isAbsolute(p) || /^[a-zA-Z]:[\\/]/.test(p)
}

function resolveModPath(p: string, userDir: string): string {
  if (!p) return ''
  const native = p.replace(/[\\/]/g, path.sep)
  return path.normalize(isAbsoluteAnyOs(p) ? native : path.join(userDir, native))
}

function normKey(p: string): string {
  return path.normalize(p).replace(/[\\/]+$/, '').toLowerCase()
}

async function readDescriptorFile(file: string): Promise<{ desc: Descriptor; text: string } | null> {
  try {
    const text = await fs.readFile(file, 'utf8')
    return { desc: parseDescriptor(text), text }
  } catch {
    return null
  }
}

async function findPicture(dir: string, desc: Descriptor | undefined): Promise<string | undefined> {
  const names = [getString(desc ?? {}, 'picture'), 'thumbnail.png', 'thumbnail.jpg']
  for (const n of names) {
    if (!n) continue
    const p = path.join(dir, n)
    if (await exists(p)) return p
  }
  return undefined
}

async function mtime(p: string): Promise<number | undefined> {
  try {
    return (await fs.stat(p)).mtimeMs
  } catch {
    return undefined
  }
}

function buildInfo(
  id: string,
  outer: Descriptor,
  inner: Descriptor | undefined,
  fields: Pick<ModInfo, 'path' | 'descriptorPath' | 'descriptorMissing' | 'source' | 'isArchive' | 'missingFiles'>
): ModInfo {
  // The descriptor.mod inside the mod folder is the freshest source of metadata
  // (Steam updates it); the outer .mod file may be stale.
  const pick = (k: string) => getString(inner ?? {}, k) ?? getString(outer, k)
  const pickList = (k: string) => (inner && inner[k] !== undefined ? getList(inner, k) : getList(outer, k))
  return {
    id,
    name: pick('name') ?? path.basename(id, '.mod'),
    version: pick('version'),
    supportedVersion: pick('supported_version'),
    tags: pickList('tags'),
    dependencies: pickList('dependencies'),
    remoteFileId: getString(outer, 'remote_file_id') ?? getString(inner ?? {}, 'remote_file_id'),
    ...fields
  }
}

export interface ScanOptions {
  userDir: string
  workshopDir: string
}

export async function scanMods({ userDir, workshopDir }: ScanOptions): Promise<ScanResult> {
  const warnings: string[] = []
  const mods: ModInfo[] = []
  const seenPaths = new Set<string>()
  const seenSteamIds = new Set<string>()
  const modDir = path.join(userDir, 'mod')

  let files: string[] = []
  try {
    files = (await fs.readdir(modDir)).filter((f) => f.toLowerCase().endsWith('.mod'))
  } catch {
    warnings.push(`modDirMissing:${modDir}`)
  }

  for (const file of files.sort()) {
    const descriptorPath = path.join(modDir, file)
    const read = await readDescriptorFile(descriptorPath)
    if (!read) {
      warnings.push(`unreadable:${descriptorPath}`)
      continue
    }
    const outer = read.desc
    const rawPath = getString(outer, 'path')
    const rawArchive = getString(outer, 'archive')
    const isArchive = !rawPath && !!rawArchive
    const contentPath = resolveModPath(rawPath ?? rawArchive ?? '', userDir)
    const found = contentPath ? await exists(contentPath) : false
    const inner = !isArchive && found ? (await readDescriptorFile(path.join(contentPath, 'descriptor.mod')))?.desc : undefined

    const lowerFile = file.toLowerCase()
    const inWorkshop = workshopDir && contentPath && normKey(contentPath).startsWith(normKey(workshopDir))
    let source: ModSource = 'local'
    if (lowerFile.startsWith('pdx_')) source = 'pdx'
    else if (lowerFile.startsWith('ugc_') || inWorkshop) source = 'steam'

    const info = buildInfo(`mod/${file}`, outer, inner, {
      path: contentPath,
      descriptorPath,
      descriptorMissing: false,
      source,
      isArchive,
      missingFiles: !found
    })
    if (found && !isArchive) info.picture = await findPicture(contentPath, inner ?? outer)
    info.updatedAt = found ? await mtime(contentPath) : undefined
    mods.push(info)
    if (contentPath) seenPaths.add(normKey(contentPath))
    if (source === 'steam' && info.remoteFileId) seenSteamIds.add(info.remoteFileId)
  }

  // Workshop items the launcher has not generated a .mod file for yet.
  if (workshopDir && (await isDir(workshopDir))) {
    const entries = await fs.readdir(workshopDir, { withFileTypes: true })
    for (const e of entries) {
      if (!e.isDirectory() || !/^\d+$/.test(e.name)) continue
      const dir = path.join(workshopDir, e.name)
      if (seenPaths.has(normKey(dir)) || seenSteamIds.has(e.name)) continue
      const read = await readDescriptorFile(path.join(dir, 'descriptor.mod'))
      if (!read) {
        warnings.push(`noDescriptor:${dir}`)
        continue
      }
      const info = buildInfo(`mod/ugc_${e.name}.mod`, {}, read.desc, {
        path: dir,
        descriptorPath: path.join(modDir, `ugc_${e.name}.mod`),
        descriptorMissing: true,
        source: 'steam',
        isArchive: false,
        missingFiles: false
      })
      info.remoteFileId = e.name
      info.picture = await findPicture(dir, read.desc)
      info.updatedAt = await mtime(dir)
      mods.push(info)
    }
  }

  // Names are what users search for; keep a stable, friendly default order.
  mods.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  return { mods, warnings }
}

/**
 * Writes the <user dir>/mod/ugc_<id>.mod files the game needs for workshop mods that
 * only exist in the workshop folder (what the official launcher does on startup).
 */
export async function ensureDescriptors(mods: ModInfo[], userDir: string): Promise<number> {
  let count = 0
  for (const m of mods) {
    if (!m.descriptorMissing) continue
    const inner = (await readDescriptorFile(path.join(m.path, 'descriptor.mod')))?.desc ?? { name: m.name }
    const out: Descriptor = { ...inner }
    delete out.archive
    out.path = toDescriptorPath(m.path)
    if (m.remoteFileId) out.remote_file_id = m.remoteFileId
    const target = path.join(userDir, 'mod', path.basename(m.id))
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, serializeDescriptor(out), 'utf8')
    m.descriptorMissing = false
    m.descriptorPath = target
    count++
  }
  return count
}
