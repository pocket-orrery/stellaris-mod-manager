import { promises as fs } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import initSqlJs from 'sql.js'

const require = createRequire(import.meta.url)
export const WASM_PATH = require.resolve('sql.js/dist/sql-wasm.wasm')

export async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'smm-test-'))
}

export async function write(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, content, 'utf8')
}

export interface Fixture {
  root: string
  userDir: string
  workshopDir: string
  gameDir: string
}

/** Builds a fake Stellaris installation with two workshop mods and one local mod. */
export async function buildFixture(): Promise<Fixture> {
  const root = await tempDir()
  const userDir = path.join(root, 'Documents', 'Paradox Interactive', 'Stellaris')
  const workshopDir = path.join(root, 'Steam', 'steamapps', 'workshop', 'content', '281990')
  const gameDir = path.join(root, 'Steam', 'steamapps', 'common', 'Stellaris')

  // Workshop mod 111 has a .mod file; 222 has none yet (launcher never ran).
  await write(
    path.join(workshopDir, '111', 'descriptor.mod'),
    'name="UI Overhaul Dynamic"\nversion="1.2"\nsupported_version="v3.12.*"\ntags={\n\t"Graphics"\n\t"Interface"\n}\npicture="thumbnail.png"\nremote_file_id="111"\n'
  )
  await write(path.join(workshopDir, '111', 'thumbnail.png'), 'png')
  await write(path.join(workshopDir, '111', 'interface', 'main.gui'), 'a')
  await write(path.join(workshopDir, '111', 'common', 'defines', 'x.txt'), 'a')
  await write(
    path.join(userDir, 'mod', 'ugc_111.mod'),
    `name="UI Overhaul Dynamic"\nversion="1.0"\npath="${path.join(workshopDir, '111').replace(/\\/g, '/')}"\nremote_file_id="111"\n`
  )

  await write(
    path.join(workshopDir, '222', 'descriptor.mod'),
    'name="UIOD Patch"\nversion="0.9"\nsupported_version="v3.11.*"\ndependencies={\n\t"UI Overhaul Dynamic"\n}\n'
  )
  await write(path.join(workshopDir, '222', 'interface', 'main.gui'), 'b')

  // Local mod with a relative path.
  await write(path.join(userDir, 'mod', 'my_local', 'descriptor.mod'), 'name="My Local Mod"\nversion="1"\n')
  await write(path.join(userDir, 'mod', 'my_local', 'common', 'defines', 'x.txt'), 'c')
  await write(path.join(userDir, 'mod', 'my_local.mod'), 'name="My Local Mod"\npath="mod/my_local"\n')

  // Broken descriptor pointing nowhere.
  await write(path.join(userDir, 'mod', 'gone.mod'), 'name="Gone Mod"\npath="C:/nowhere/gone"\n')

  await write(
    path.join(gameDir, 'launcher-settings.json'),
    JSON.stringify({ gameDataPath: '%USER_DOCUMENTS%/Paradox Interactive/Stellaris', version: 'Andromeda v3.12.4', rawVersion: 'v3.12.4', exePath: 'stellaris.exe', exeArgs: ['-gdpr-compliant'] })
  )
  await write(path.join(gameDir, 'dlc', 'dlc001_symbols_of_domination', 'dlc001.dlc'), 'name = "Symbols of Domination"\n')
  await write(path.join(gameDir, 'dlc', 'dlc004_leviathans', 'dlc004.dlc'), 'name="Leviathans Story Pack"\n')
  await write(path.join(userDir, 'dlc_load.json'), JSON.stringify({ enabled_mods: ['mod/ugc_111.mod'], disabled_dlcs: [], extra: 1 }))
  return { root, userDir, workshopDir, gameDir }
}

/** Creates a launcher-v2.sqlite resembling the real schema. */
export async function buildLauncherDb(
  userDir: string,
  positionStyle: 'int' | 'padded',
  workshopDir: string
): Promise<void> {
  const SQL = await initSqlJs({ wasmBinary: (await fs.readFile(WASM_PATH)).buffer as ArrayBuffer })
  const db = new SQL.Database()
  db.run(`CREATE TABLE playsets (id char(36) PRIMARY KEY NOT NULL, name varchar(255) NOT NULL, isActive boolean,
    loadOrder varchar(255), pdxId varchar(255), createdOn datetime NOT NULL, updatedOn datetime, syncedOn datetime,
    isRemoved boolean NOT NULL DEFAULT 0, syncState varchar(255))`)
  db.run(`CREATE TABLE mods (id char(36) PRIMARY KEY NOT NULL, pdxId varchar(255), steamId varchar(255),
    gameRegistryId text, name varchar(255), displayName varchar(255), thumbnailUrl text, version varchar(255),
    requiredVersion varchar(255), dirPath text, archivePath text, status varchar(255) NOT NULL, source varchar(255) NOT NULL,
    timeUpdated bigint, isNew boolean, createdOn datetime NOT NULL)`)
  db.run(`CREATE TABLE playsets_mods (playsetId char(36) NOT NULL REFERENCES playsets(id) ON DELETE CASCADE,
    modId char(36) NOT NULL REFERENCES mods(id) ON DELETE CASCADE, enabled boolean DEFAULT 1,
    position ${positionStyle === 'int' ? 'integer' : 'text'}, PRIMARY KEY(playsetId, modId))`)
  const now = '2024-01-01T00:00:00.000Z'
  db.run(`INSERT INTO playsets VALUES ('p1','Main',1,'custom','cloud-1',?,?,NULL,0,'synced')`, [now, now])
  db.run(`INSERT INTO playsets VALUES ('p2','Empty',0,'custom',NULL,?,?,NULL,0,NULL)`, [now, now])
  db.run(`INSERT INTO mods VALUES ('m1',NULL,'111','mod/ugc_111.mod','UI Overhaul Dynamic','UI Overhaul Dynamic',NULL,'1.2','v3.12.*',?,NULL,'ready_to_play','steam',NULL,0,?)`, [
    path.join(workshopDir, '111'),
    now
  ])
  db.run(`INSERT INTO mods VALUES ('m2',NULL,NULL,'mod/my_local.mod','My Local Mod','My Local Mod',NULL,'1',NULL,'x',NULL,'ready_to_play','local',NULL,0,?)`, [now])
  const pos = (i: number) => (positionStyle === 'int' ? i : String(i).padStart(10, '0'))
  db.run(`INSERT INTO playsets_mods VALUES ('p1','m2',0,?)`, [pos(1)])
  db.run(`INSERT INTO playsets_mods VALUES ('p1','m1',1,?)`, [pos(0)])
  await fs.writeFile(path.join(userDir, 'launcher-v2.sqlite'), db.export())
  db.close()
}

export async function openDb(file: string) {
  const SQL = await initSqlJs({ wasmBinary: (await fs.readFile(WASM_PATH)).buffer as ArrayBuffer })
  return new SQL.Database(new Uint8Array(await fs.readFile(file)))
}
