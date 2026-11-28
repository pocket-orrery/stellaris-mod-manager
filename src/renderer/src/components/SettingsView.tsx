import { useEffect, useRef, useState } from 'react'
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_ACTIONS,
  formatShortcut,
  shortcutFromEvent,
  type Language,
  type Settings,
  type ShortcutAction
} from '../../../shared/types'
import { api, call } from '../api'
import { useT, type StringKey } from '../i18n'
import { useApp } from '../store'
import { Icon } from './Icon'
import { Button, DensityToggle, Segmented } from './ui'

function ShortcutsCard() {
  const t = useT()
  const shortcuts = useApp((s) => s.app.settings.shortcuts)
  const update = useApp((s) => s.updateSettings)
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  const keyRefs = useRef<Partial<Record<ShortcutAction, HTMLButtonElement | null>>>({})

  const applyBinding = (action: ShortcutAction, combo: string) => {
    const next = { ...shortcuts.bindings, [action]: combo }
    if (combo) {
      for (const other of SHORTCUT_ACTIONS) {
        if (other !== action && next[other] === combo) {
          next[other] = ''
          useApp.getState().toast('info', t('shortcutReassigned', { key: formatShortcut(combo), other: t(`shortcut_${other}`) }))
        }
      }
    }
    void update({ shortcuts: { ...shortcuts, bindings: next } })
  }

  useEffect(() => {
    if (!recording || !shortcuts.enabled) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        setRecording(null)
        return
      }
      const combo = shortcutFromEvent(e)
      if (!combo) return
      applyBinding(recording, combo)
      setRecording(null)
    }
    const onMouseDown = (e: MouseEvent) => {
      if (keyRefs.current[recording]?.contains(e.target as Node)) return
      setRecording(null)
    }
    const onBlur = () => setRecording(null)
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('blur', onBlur)
    }
  }, [recording, shortcuts, update, t])

  return (
    <section className="card" id="settings-shortcuts">
      <h3>
        <Icon name="keyboard" size={16} /> {t('shortcutsSection')}
      </h3>
      <label className="check-row">
        <input
          type="checkbox"
          checked={shortcuts.enabled}
          onChange={(e) => {
            if (!e.target.checked) setRecording(null)
            void update({ shortcuts: { ...shortcuts, enabled: e.target.checked } })
          }}
        />
        <span>{t('shortcutsEnable')}</span>
      </label>
      <p className="muted small">{t('shortcutsHint')}</p>
      <div className={`shortcut-list ${shortcuts.enabled ? '' : 'off'}`}>
        {SHORTCUT_ACTIONS.map((action) => {
          const binding = shortcuts.bindings[action]
          const isRec = recording === action && shortcuts.enabled
          const isDefault = binding === DEFAULT_SHORTCUTS[action]
          return (
            <div key={action} className="shortcut-row">
              <span className="shortcut-label">{t(`shortcut_${action}`)}</span>
              <div className="shortcut-controls">
                <button
                  ref={(el) => {
                    keyRefs.current[action] = el
                  }}
                  type="button"
                  disabled={!shortcuts.enabled}
                  className={`kbd-btn ${isRec ? 'recording' : !binding ? 'unbound' : ''}`}
                  onClick={() => setRecording((cur) => (cur === action ? null : action))}
                >
                  {isRec ? t('shortcutRecording') : binding ? formatShortcut(binding) : t('shortcutUnbound')}
                </button>
                <Button
                  icon="x"
                  size="sm"
                  variant="ghost"
                  title={t('shortcutClear')}
                  disabled={!shortcuts.enabled || !binding}
                  onClick={() => applyBinding(action, '')}
                />
                <Button
                  icon="undo"
                  size="sm"
                  variant="ghost"
                  title={t('shortcutResetOne')}
                  disabled={!shortcuts.enabled || isDefault}
                  onClick={() => applyBinding(action, DEFAULT_SHORTCUTS[action])}
                />
              </div>
            </div>
          )
        })}
      </div>
      <div className="card-actions">
        <Button
          icon="undo"
          onClick={() => {
            setRecording(null)
            useApp.getState().resetShortcuts()
            useApp.getState().toast('success', t('shortcutsReset'))
          }}
        >
          {t('resetShortcuts')}
        </Button>
      </div>
    </section>
  )
}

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

        <ShortcutsCard />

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
