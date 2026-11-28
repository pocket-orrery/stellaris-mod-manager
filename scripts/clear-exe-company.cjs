// Clears Electron's built-in "GitHub, Inc." CompanyName from the Windows .exe PE VersionInfo.
const { existsSync } = require('node:fs')
const { readFile, writeFile } = require('node:fs/promises')
const path = require('node:path')
const { NtExecutable, NtExecutableResource, Resource } = require('resedit')

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return
  const candidates = [`${context.packager.appInfo.productFilename}.exe`, 'electron.exe']
  const exePath = candidates.map((f) => path.join(context.appOutDir, f)).find((p) => existsSync(p))
  if (!exePath) return

  const executable = NtExecutable.from(await readFile(exePath))
  const res = NtExecutableResource.from(executable)
  const viList = Resource.VersionInfo.fromEntries(res.entries)
  if (!viList.length) return
  const vi = viList[0]
  const langs = vi.getAllLanguagesForStringValues()
  const lang = langs.length ? langs[0] : { lang: 0x0409, codepage: 1200 }
  vi.setStringValues(lang, { CompanyName: '', LegalCopyright: '' })
  vi.outputToResourceEntries(res.entries)
  res.outputResource(executable)
  await writeFile(exePath, Buffer.from(executable.generate()))
}
