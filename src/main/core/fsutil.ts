import { promises as fs } from 'node:fs'
import path from 'node:path'

export async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

export async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory()
  } catch {
    return false
  }
}

export async function readJson<T>(p: string): Promise<T | null> {
  try {
    const text = await fs.readFile(p, 'utf8')
    return JSON.parse(text.replace(/^﻿/, '')) as T
  } catch {
    return null
  }
}

let atomicSeq = 0

/** Writes via a temp file + rename so a crash never leaves a half-written file. */
export async function writeFileAtomic(p: string, data: string | Uint8Array): Promise<void> {
  await fs.mkdir(path.dirname(p), { recursive: true })
  const tmp = `${p}.${process.pid}.${Date.now()}.${++atomicSeq}.tmp`
  try {
    await fs.writeFile(tmp, data)
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined)
    throw err
  }
  try {
    await fs.rename(tmp, p)
  } catch {
    // rename can fail on Windows if the target is locked; fall back to a direct write.
    try {
      await fs.writeFile(p, data)
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => undefined)
    }
  }
}

/** Copies `file` into `backupDir` with a timestamp; keeps the newest `keep` backups per file. */
export async function backupFile(file: string, backupDir: string, keep = 20): Promise<string> {
  if (!(await exists(file))) return ''
  await fs.mkdir(backupDir, { recursive: true })
  const base = path.basename(file)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const target = path.join(backupDir, `${base}.${stamp}.bak`)
  await fs.copyFile(file, target)
  const all = (await fs.readdir(backupDir)).filter((f) => f.startsWith(base + '.') && f.endsWith('.bak')).sort()
  for (const old of all.slice(0, Math.max(0, all.length - keep))) {
    await fs.rm(path.join(backupDir, old), { force: true })
  }
  return target
}
