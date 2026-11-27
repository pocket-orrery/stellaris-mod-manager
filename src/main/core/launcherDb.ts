// Read/write access to the official Paradox launcher database (launcher-v2.sqlite).
//
// The schema is not documented by Paradox, so this module is defensive: it inspects
// the columns that actually exist, copies value formats from existing rows, and never
// writes while the launcher may hold uncommitted data (a non-empty -wal file).
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import initSqlJs, { type Database, type SqlJsStatic, type SqlValue } from 'sql.js'
import type { LauncherExportResult, LauncherPlayset, LauncherPlaysetSummary } from '../../shared/types'
import { backupFile, exists, writeFileAtomic } from './fsutil'

let wasmPath = ''
let sqlPromise: Promise<SqlJsStatic> | null = null

export function configureSqlJs(pathToWasm: string): void {
  wasmPath = pathToWasm
  sqlPromise = null
}

function getSql(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      if (!wasmPath) throw new Error('sql.js wasm path not configured')
      const wasmBinary = await fs.readFile(wasmPath)
      return initSqlJs({ wasmBinary: wasmBinary.buffer.slice(wasmBinary.byteOffset, wasmBinary.byteOffset + wasmBinary.byteLength) as ArrayBuffer })
    })()
  }
  return sqlPromise
}

export function launcherDbPath(userDir: string): string {
  return path.join(userDir, 'launcher-v2.sqlite')
}

type Row = Record<string, SqlValue>

function all(db: Database, sql: string, params: SqlValue[] = []): Row[] {
  const stmt = db.prepare(sql)
  try {
    stmt.bind(params)
    const rows: Row[] = []
    while (stmt.step()) rows.push(stmt.getAsObject() as Row)
    return rows
  } finally {
    stmt.free()
  }
}

interface ColumnInfo {
  name: string
  type: string
  notnull: number
  dflt_value: SqlValue
  pk: number
}

function columns(db: Database, table: string): ColumnInfo[] {
  return all(db, `PRAGMA table_info("${table}")`) as unknown as ColumnInfo[]
}

async function openDb(file: string): Promise<Database> {
  const SQL = await getSql()
  const data = await fs.readFile(file)
  return new SQL.Database(new Uint8Array(data))
}

function truthy(v: SqlValue): boolean {
  if (typeof v === 'string') return v === '1' || v.toLowerCase() === 'true'
  return !!v
}

/** Returns a value meaning true/false in the same representation as `sample`. */
function boolLike(sample: SqlValue | undefined, value: boolean): SqlValue {
  if (typeof sample === 'string') return sample === '1' || sample === '0' ? (value ? '1' : '0') : value ? 'true' : 'false'
  return value ? 1 : 0
}

function positionSortKey(v: SqlValue): number {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? ''), 10)
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER
}

export async function listLauncherPlaysets(userDir: string): Promise<LauncherPlaysetSummary[]> {
  const db = await openDb(launcherDbPath(userDir))
  try {
    const hasIsRemoved = columns(db, 'playsets').some((c) => c.name === 'isRemoved')
    const where = hasIsRemoved
      ? "WHERE p.isRemoved IS NULL OR p.isRemoved = 0 OR p.isRemoved = '0' OR LOWER(CAST(p.isRemoved AS TEXT)) = 'false'"
      : ''
    return all(
      db,
      `SELECT p.id AS id, p.name AS name, p.isActive AS isActive,
              (SELECT COUNT(*) FROM playsets_mods pm WHERE pm.playsetId = p.id) AS modCount
       FROM playsets p ${where} ORDER BY p.name`
    ).map((r) => ({
      id: String(r.id),
      name: String(r.name ?? ''),
      isActive: truthy(r.isActive),
      modCount: Number(r.modCount ?? 0)
    }))
  } finally {
    db.close()
  }
}

export async function readLauncherPlaysets(userDir: string, ids: string[]): Promise<LauncherPlayset[]> {
  const db = await openDb(launcherDbPath(userDir))
  try {
    const out: LauncherPlayset[] = []
    for (const id of ids) {
      const p = all(db, 'SELECT id, name, isActive FROM playsets WHERE id = ?', [id])[0]
      if (!p) continue
      const rows = all(
        db,
        `SELECT pm.enabled AS enabled, pm.position AS position, m.gameRegistryId AS gameRegistryId,
                m.steamId AS steamId, m.name AS name, m.displayName AS displayName, m.dirPath AS dirPath
         FROM playsets_mods pm JOIN mods m ON m.id = pm.modId
         WHERE pm.playsetId = ?`,
        [id]
      ).sort((a, b) => positionSortKey(a.position) - positionSortKey(b.position))
      out.push({
        id: String(p.id),
        name: String(p.name ?? ''),
        isActive: truthy(p.isActive),
        mods: rows.map((r) => ({
          gameRegistryId: String(r.gameRegistryId ?? ''),
          steamId: r.steamId == null ? '' : String(r.steamId),
          name: String(r.displayName || r.name || ''),
          dirPath: String(r.dirPath ?? ''),
          enabled: truthy(r.enabled)
        }))
      })
    }
    return out
  } finally {
    db.close()
  }
}

export interface ExportModInput {
  gameRegistryId: string
  steamId?: string
  name: string
  dirPath: string
  source: string
  version?: string
  requiredVersion?: string
  enabled: boolean
}

export interface ExportPlaysetInput {
  name: string
  /** Id of the linked launcher playset; when missing (or deleted) the playset is matched by name. */
  launcherId?: string
  mods: ExportModInput[]
}

/** Throws launcherDbMissing / launcherDbBusy when the database must not be written now. */
async function assertWritable(file: string): Promise<void> {
  if (!(await exists(file))) throw new Error('launcherDbMissing')
  try {
    const wal = await fs.stat(file + '-wal')
    if (wal.size > 0) throw new Error('launcherDbBusy')
  } catch (e) {
    if ((e as Error).message === 'launcherDbBusy') throw e
  }
}

const NULL_ON_CLONE = /pdx|sync|checksum|remote|thumbnail|archive|cause|timeUpdated/i

/** Builds a new row for `table`, cloning value formats from `template` when available. */
function newRow(cols: ColumnInfo[], template: Row | undefined, overrides: Row): Row {
  const row: Row = {}
  for (const c of cols) {
    if (c.name in overrides) {
      row[c.name] = overrides[c.name]
      continue
    }
    const t = template?.[c.name]
    if (template && NULL_ON_CLONE.test(c.name) && !c.notnull) {
      row[c.name] = null
    } else if (template && /^(createdOn|updatedOn)$/i.test(c.name)) {
      row[c.name] = typeof t === 'number' ? Date.now() : new Date().toISOString()
    } else if (template && t !== undefined) {
      row[c.name] = t
    } else if (c.notnull && c.dflt_value == null) {
      row[c.name] = /INT|BOOL|REAL|NUM/i.test(c.type) ? 0 : ''
    }
  }
  return row
}

function insert(db: Database, table: string, row: Row): void {
  const keys = Object.keys(row)
  const sql = `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`
  db.run(sql, keys.map((k) => row[k]))
}

/** Detects how positions are stored (integer, plain text, or zero-padded text). */
function positionFormatter(db: Database): (i: number) => SqlValue {
  const samples = all(db, 'SELECT position FROM playsets_mods LIMIT 200').map((r) => r.position)
  const col = columns(db, 'playsets_mods').find((c) => c.name === 'position')
  if (samples.length === 0) {
    if (col && /INT/i.test(col.type)) return (i) => i
    return (i) => String(i).padStart(10, '0')
  }
  if (samples.every((s) => typeof s === 'number')) return (i) => i
  const strings = samples.map((s) => String(s))
  const padded = strings.some((s) => s.length > 1 && s.startsWith('0'))
  const width = Math.max(...strings.map((s) => s.length))
  return padded ? (i) => String(i).padStart(width, '0') : (i) => String(i)
}

function norm(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

export async function exportPlaysetToLauncher(
  userDir: string,
  input: ExportPlaysetInput,
  setActive: boolean,
  backupDir: string
): Promise<LauncherExportResult> {
  const file = launcherDbPath(userDir)
  await assertWritable(file)
  const backupPath = await backupFile(file, backupDir)
  const db = await openDb(file)
  try {
    const playsetCols = columns(db, 'playsets')
    const pmCols = columns(db, 'playsets_mods')
    const modCols = columns(db, 'mods')
    if (!playsetCols.length || !pmCols.length || !modCols.length) throw new Error('launcherDbUnknownSchema')
    const modColNames = new Set(modCols.map((c) => c.name))

    // Index existing mods.
    const modRows = all(db, 'SELECT * FROM mods')
    const byRegistry = new Map<string, string>()
    const bySteam = new Map<string, string>()
    const byDir = new Map<string, string>()
    for (const r of modRows) {
      const id = String(r.id)
      if (r.gameRegistryId) byRegistry.set(String(r.gameRegistryId).toLowerCase(), id)
      if (r.steamId) bySteam.set(String(r.steamId), id)
      if (r.dirPath) byDir.set(norm(String(r.dirPath)), id)
    }
    const modTemplate = modRows[0]

    const missing: string[] = []
    const modIds: { id: string; enabled: boolean }[] = []
    for (const m of input.mods) {
      let id =
        byRegistry.get(m.gameRegistryId.toLowerCase()) ??
        (m.steamId ? bySteam.get(m.steamId) : undefined) ??
        (m.dirPath ? byDir.get(norm(m.dirPath)) : undefined)
      if (!id) {
        try {
          id = randomUUID()
          const overrides: Row = { id }
          const set = (k: string, v: SqlValue) => {
            if (modColNames.has(k)) overrides[k] = v
          }
          set('gameRegistryId', m.gameRegistryId)
          set('name', m.name)
          set('displayName', m.name)
          set('dirPath', m.dirPath)
          set('steamId', m.steamId || null)
          set('source', m.source)
          set('status', 'ready_to_play')
          set('version', m.version ?? null)
          set('requiredVersion', m.requiredVersion ?? null)
          set('isNew', boolLike(modTemplate?.isNew, false))
          insert(db, 'mods', newRow(modCols, modTemplate, overrides))
          byRegistry.set(m.gameRegistryId.toLowerCase(), id)
        } catch {
          missing.push(m.name)
          continue
        }
      }
      modIds.push({ id, enabled: m.enabled })
    }

    // Find or create the playset (by linked id, then by name), ignoring soft-deleted rows.
    const playsetRows = all(db, 'SELECT * FROM playsets')
    const liveRows = playsetRows.filter((r) => !truthy(r.isRemoved))
    const existing =
      (input.launcherId ? liveRows.find((r) => String(r.id) === input.launcherId) : undefined) ??
      liveRows.find((r) => String(r.name) === input.name)
    const activeSample = playsetRows[0]?.isActive
    let playsetId: string
    if (existing) {
      playsetId = String(existing.id)
      if (String(existing.name) !== input.name) db.run('UPDATE playsets SET name = ? WHERE id = ?', [input.name, playsetId])
      if (playsetCols.some((c) => c.name === 'updatedOn')) {
        db.run('UPDATE playsets SET updatedOn = ? WHERE id = ?', [
          typeof existing.updatedOn === 'number' ? Date.now() : new Date().toISOString(),
          playsetId
        ])
      }
    } else {
      playsetId = randomUUID()
      const overrides: Row = { id: playsetId, name: input.name, isActive: boolLike(activeSample, false) }
      if (playsetCols.some((c) => c.name === 'loadOrder')) overrides.loadOrder = playsetRows[0]?.loadOrder ?? 'custom'
      if (playsetCols.some((c) => c.name === 'isRemoved')) overrides.isRemoved = boolLike(playsetRows[0]?.isRemoved, false)
      insert(db, 'playsets', newRow(playsetCols, playsetRows[0], overrides))
    }

    const pmTemplate = all(db, 'SELECT * FROM playsets_mods LIMIT 1')[0]
    const formatPos = positionFormatter(db)
    db.run('DELETE FROM playsets_mods WHERE playsetId = ?', [playsetId])
    const seen = new Set<string>()
    let pos = 0
    for (const m of modIds) {
      if (seen.has(m.id)) continue
      seen.add(m.id)
      insert(
        db,
        'playsets_mods',
        newRow(pmCols, pmTemplate, {
          playsetId,
          modId: m.id,
          enabled: boolLike(pmTemplate?.enabled, m.enabled),
          position: formatPos(pos++)
        })
      )
    }

    if (setActive) {
      db.run('UPDATE playsets SET isActive = ?', [boolLike(activeSample, false)])
      db.run('UPDATE playsets SET isActive = ? WHERE id = ?', [boolLike(activeSample, true), playsetId])
    }

    await writeFileAtomic(file, db.export())
    return { playsetId, written: seen.size, missing, backupPath }
  } finally {
    db.close()
  }
}

/** Deletes playsets (and their mod links) from the launcher database. Returns the backup path. */
export async function deleteLauncherPlaysets(userDir: string, ids: string[], backupDir: string): Promise<string> {
  const file = launcherDbPath(userDir)
  await assertWritable(file)
  if (!ids.length) return ''
  const backupPath = await backupFile(file, backupDir)
  const db = await openDb(file)
  try {
    const rows = all(db, 'SELECT id, isActive FROM playsets')
    const sample = rows[0]?.isActive
    const deletingActive = rows.some((r) => ids.includes(String(r.id)) && truthy(r.isActive))
    for (const id of ids) {
      db.run('DELETE FROM playsets_mods WHERE playsetId = ?', [id])
      db.run('DELETE FROM playsets WHERE id = ?', [id])
    }
    // The launcher expects an active playset; hand the flag to another one if needed.
    if (deletingActive) {
      const next = all(db, 'SELECT id FROM playsets ORDER BY name LIMIT 1')[0]
      if (next) db.run('UPDATE playsets SET isActive = ? WHERE id = ?', [boolLike(sample, true), next.id])
    }
    await writeFileAtomic(file, db.export())
    return backupPath
  } finally {
    db.close()
  }
}
