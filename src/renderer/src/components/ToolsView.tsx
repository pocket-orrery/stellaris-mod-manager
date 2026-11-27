import { useState } from 'react'
import { extractVersion } from '../../../shared/version'
import { gameVersionOf } from '../analysis'
import { useT } from '../i18n'
import { useActivePlayset, useApp } from '../store'
import { Icon } from './Icon'
import { Button } from './ui'

export function ToolsView() {
  const t = useT()
  const env = useApp((s) => s.env)
  const playset = useActivePlayset()
  const s = useApp.getState
  const launcherSync = useApp((s) => s.app.settings.launcherSync)
  const syncing = useApp((s) => s.launcherSyncing)

  const gv = extractVersion(gameVersionOf(env))
  const defaultSupported = gv ? `v${gv.split('.').slice(0, 2).join('.')}.*` : 'v3.*'
  const [form, setForm] = useState({ name: '', folderName: '', version: '1.0', supportedVersion: defaultSupported, tags: '' })
  const [folderTouched, setFolderTouched] = useState(false)

  const slug = (n: string) =>
    n
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')

  const create = async () => {
    const ok = await s().createMod({
      name: form.name.trim(),
      folderName: form.folderName.trim(),
      version: form.version.trim(),
      supportedVersion: form.supportedVersion.trim(),
      tags: form.tags
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
    })
    if (ok) {
      setForm({ ...form, name: '', folderName: '', tags: '' })
      setFolderTouched(false)
    }
  }

  return (
    <div className="single-view">
      <div className="view-head">
        <h2>{t('toolsTitle')}</h2>
      </div>
      <div className="cards">
        <section className="card">
          <h3>
            <Icon name="layers" size={16} /> {t('launcherSection')}
          </h3>
          <p className="muted">{t('launcherSectionHint')}</p>
          {!env?.launcherDbExists ? (
            <p className="warn">{t('launcherDbMissing')}</p>
          ) : (
            <>
              <label className="check-row">
                <input type="checkbox" checked={launcherSync} onChange={(e) => s().updateSettings({ launcherSync: e.target.checked })} />
                <span>{t('launcherSync')}</span>
              </label>
              <div className="card-actions">
                <Button icon="refresh" onClick={() => s().syncFromLauncher()} disabled={!launcherSync || syncing}>
                  {syncing ? t('launcherSyncing') : t('syncNow')}
                </Button>
                <Button icon="upload" disabled={!playset} onClick={() => playset && s().exportToLauncher(playset.id)}>
                  {t('exportToLauncher')}
                  {playset ? ` — ${playset.name}` : ''}
                </Button>
              </div>
            </>
          )}
        </section>

        <section className="card">
          <h3>
            <Icon name="download" size={16} /> {t('importCurrent')}
          </h3>
          <p className="muted">{t('importCurrentHint')}</p>
          <div className="card-actions">
            <Button onClick={() => s().importCurrentGameMods()}>{t('importCurrent')}</Button>
            <Button icon="download" onClick={() => s().importPlaysetFile()}>
              {t('importPlaysetFile')}
            </Button>
          </div>
        </section>

        <section className="card">
          <h3>
            <Icon name="plus" size={16} /> {t('createModSection')}
          </h3>
          <p className="muted">{t('createModHint')}</p>
          <div className="form-grid">
            <label className="field">
              <span>{t('modName')}</span>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value, folderName: folderTouched ? form.folderName : slug(e.target.value) })}
              />
            </label>
            <label className="field">
              <span>{t('modFolder')}</span>
              <input
                className="mono"
                value={form.folderName}
                onChange={(e) => {
                  setFolderTouched(true)
                  setForm({ ...form, folderName: e.target.value })
                }}
              />
            </label>
            <label className="field">
              <span>{t('modVersion')}</span>
              <input value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} />
            </label>
            <label className="field">
              <span>{t('modSupportedVersion')}</span>
              <input value={form.supportedVersion} onChange={(e) => setForm({ ...form, supportedVersion: e.target.value })} />
            </label>
            <label className="field span-2">
              <span>{t('modTags')}</span>
              <input value={form.tags} placeholder="Gameplay, Balance" onChange={(e) => setForm({ ...form, tags: e.target.value })} />
            </label>
          </div>
          <div className="card-actions">
            <Button variant="primary" icon="plus" disabled={!form.name.trim() || !form.folderName.trim()} onClick={create}>
              {t('createMod')}
            </Button>
          </div>
          <p className="muted small">
            <Icon name="info" size={12} /> {t('uploadNote')}
          </p>
        </section>
      </div>
    </div>
  )
}
