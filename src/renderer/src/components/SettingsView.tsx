import { useEffect, useState } from 'react'
import type { Language, Settings } from '../../../shared/types'
import { api, call } from '../api'
import { useT, type StringKey } from '../i18n'
import { useApp } from '../store'
import { Icon } from './Icon'
import { Button, DensityToggle, Segmented } from './ui'

type PathKey = 'gameDir' | 'userDir' | 'workshopDir'

function PathField({ k, label }: { k: PathKey; label: StringKey }) {
  const t = useT()
  const settings = useApp((s) => s.app.settings)
  const env = useApp((s) => s.env)
  const update = useApp((s) => s.updateSettings)
  const resolved = env?.paths[k] ?? ''
  const detected = env?.paths.detected[k] ?? true
  const [draft, setDraft] = useState(settings[k] || resolved)
  useEffect(() => setDraft(settings[k] || resolved), [settings, resolved, k])

  const browse = async () => {
    try {
      const p = await call(api.pickFolder(draft || undefined))
      if (p) await update({ [k]: p } as Partial<Settings>)
    } catch (e) {
      useApp.getState().fail(e)
    }
  }

  return (
    <div className="field">
      <span>
        {t(label)}{' '}
        {detected ? (
          resolved ? (
            <em className="pill good">{t('autoDetected')}</em>
          ) : (
            <em className="pill bad">{t('notFound')}</em>
          )
        ) : null}
      </span>
      <div className="path-input">
        <input
          className="mono"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft !== (settings[k] || resolved) && update({ [k]: draft } as Partial<Settings>)}
        />
        <Button icon="folder" onClick={browse}>
          {t('browse')}
        </Button>
        {!detected && (
          <Button variant="ghost" onClick={() => update({ [k]: '' } as Partial<Settings>)}>
            {t('reset')}
          </Button>
        )}
      </div>
    </div>
  )
}

export function SettingsView() {
  const t = useT()
  const settings = useApp((s) => s.app.settings)
  const env = useApp((s) => s.env)
  const update = useApp((s) => s.updateSettings)
  const [args, setArgs] = useState(settings.launchArgs)
  const progress = useApp((s) => s.workshopProgress)

  return (
    <div className="single-view">
      <div className="view-head">
        <h2>{t('settingsTitle')}</h2>
      </div>
      <div className="cards">
        <section className="card">
          <h3>
            <Icon name="globe" size={16} /> {t('language')} / Language
          </h3>
          <Segmented<Language>
            value={settings.language}
            onChange={(language) => update({ language })}
            options={[
              { value: 'auto', label: t('languageAuto') },
              { value: 'en', label: 'English' },
              { value: 'zh-CN', label: '简体中文' }
            ]}
          />
        </section>

        <section className="card">
          <h3>
            <Icon name="grid" size={16} /> {t('layoutSection')}
          </h3>
          <p className="muted">{t('layoutHint')}</p>
          <div className="field">
            <span>{t('density')}</span>
            <DensityToggle showLabel={false} />
          </div>
          <div className="card-actions">
            <Button
              icon="undo"
              onClick={() => {
                useApp.getState().resetLayout()
                useApp.getState().toast('success', t('layoutReset'))
              }}
            >
              {t('resetLayout')}
            </Button>
          </div>
        </section>

        <section className="card">
          <h3>
            <Icon name="globe" size={16} /> {t('workshopSection')}
          </h3>
          <label className="check-row">
            <input type="checkbox" checked={settings.workshopInfo} onChange={(e) => update({ workshopInfo: e.target.checked })} />
            <span>{t('workshopInfoAll')}</span>
          </label>
          <div className="card-actions">
            <Button icon="refresh" disabled={!settings.workshopInfo || !!progress} onClick={() => useApp.getState().refreshWorkshop({ force: true })}>
              {progress ? t('workshopProgress', { done: progress.done, total: progress.total }) : t('refreshWorkshop')}
            </Button>
          </div>
        </section>

        <section className="card">
          <h3>
            <Icon name="folder" size={16} /> {t('paths')}
          </h3>
          <PathField k="gameDir" label="gameDir" />
          <PathField k="userDir" label="userDir" />
          <PathField k="workshopDir" label="workshopDir" />
        </section>

        <section className="card">
          <h3>
            <Icon name="play" size={14} /> {t('launchSection')}
          </h3>
          <label className="field">
            <span>{t('launchArgs')}</span>
            <input className="mono" value={args} placeholder={t('launchArgsHint')} onChange={(e) => setArgs(e.target.value)} onBlur={() => update({ launchArgs: args })} />
          </label>
          <label className="check-row">
            <input type="checkbox" checked={settings.launcherSync} onChange={(e) => update({ launcherSync: e.target.checked })} />
            <span>{t('launcherSync')}</span>
          </label>
          <label className="check-row">
            <input type="checkbox" checked={settings.closeOnLaunch} onChange={(e) => update({ closeOnLaunch: e.target.checked })} />
            <span>{t('closeOnLaunch')}</span>
          </label>
        </section>

        <section className="card">
          <h3>
            <Icon name="info" size={16} /> {t('dataSection')}
          </h3>
          <div className="field">
            <span>{t('dataDir')}</span>
            <div className="path-input">
              <input className="mono" readOnly value={env?.dataDir ?? ''} />
              <Button icon="folder" onClick={() => env && api.openPath(env.dataDir)}>
                {t('openDataDir')}
              </Button>
            </div>
          </div>
          <p className="muted small">
            {t('about')}: {t('aboutText', { version: env?.appVersion ?? '' })}
          </p>
          <p className="muted small">{t('aboutDisclaimer')}</p>
        </section>
      </div>
    </div>
  )
}
