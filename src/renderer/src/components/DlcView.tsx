import { useEffect } from 'react'
import { useT } from '../i18n'
import { isDlcDirty, useApp } from '../store'
import { Icon } from './Icon'
import { Button, EmptyState } from './ui'

export function DlcView() {
  const t = useT()
  const dlcs = useApp((s) => s.env?.game.dlcs ?? [])
  const disabled = useApp((s) => s.app.disabledDlcs)
  const dlcDirty = useApp((s) => isDlcDirty(s.app))
  const busy = useApp((s) => s.busy)
  const store = useApp((s) => s.dlcStore)
  const status = useApp((s) => s.dlcStoreStatus)
  const online = useApp((s) => s.app.settings.workshopInfo)
  const s = useApp.getState
  const enabledCount = dlcs.filter((d) => !disabled.includes(d.id)).length

  useEffect(() => {
    if (online && useApp.getState().dlcStoreStatus === 'idle') void useApp.getState().loadDlcStore()
  }, [online])

  return (
    <div className="single-view">
      <div className="view-head">
        <div>
          <h2>{t('dlcTitle')}</h2>
          <p className="muted">
            {dlcs.length ? `${t('dlcEnabledCount', { enabled: enabledCount, total: dlcs.length })} · ` : ''}
            {t('dlcHint')}
          </p>
        </div>
        {dlcs.length > 0 && (
          <div className="head-actions">
            <Button onClick={() => s().setAllDlc(true)}>{t('enableAll')}</Button>
            <Button onClick={() => s().setAllDlc(false)}>{t('disableAll')}</Button>
          </div>
        )}
      </div>
      {dlcDirty && (
        <div className="unsaved-banner" role="alert">
          <Icon name="alert" size={20} />
          <div className="ub-text">
            <strong>{t('unsavedDlcBannerTitle')}</strong>
            <span>{t('unsavedDlcBannerBody')}</span>
          </div>
          <Button variant="ghost" onClick={() => void s().discardDlcChanges()} disabled={!!busy}>
            {t('discard')}
          </Button>
          <Button variant="save" icon="check" onClick={() => void s().saveActive()} disabled={!!busy}>
            {busy === 'save' ? t('saving') : t('save')}
          </Button>
        </div>
      )}
      {online && dlcs.length > 0 && (
        <div className="hint-bar hint-row info">
          <span>
            {status === 'loading' ? (
              <>
                <span className="mini-spinner" /> {t('dlcStoreLoading')}
              </>
            ) : status === 'error' ? (
              t('dlcStoreFailed')
            ) : (
              t('dlcStoreNote')
            )}
          </span>
          {status !== 'loading' && (
            <Button size="sm" icon="refresh" variant="ghost" onClick={() => s().loadDlcStore(true)}>
              {status === 'error' ? t('retry') : ''}
            </Button>
          )}
        </div>
      )}
      {dlcs.length === 0 ? (
        <EmptyState icon="puzzle" title={t('dlcNone')} />
      ) : (
        <div className="dlc-grid">
          {dlcs.map((d) => {
            const on = !disabled.includes(d.id)
            const info = store[d.id]
            return (
              <label key={d.id} className={`dlc-card ${on ? 'on' : 'off'}`}>
                <div className="dlc-cover">
                  {info?.headerUrl ? (
                    <img src={info.headerUrl} alt="" loading="lazy" />
                  ) : (
                    <div className="dlc-cover-empty">
                      <Icon name="puzzle" size={28} />
                    </div>
                  )}
                  <span className={`dlc-state ${on ? 'on' : 'off'}`}>{on ? t('dlcEnabled') : t('dlcDisabled')}</span>
                </div>
                <div className="dlc-body">
                  <div className="dlc-title-row">
                    <div className="dlc-name">{d.name}</div>
                    <input type="checkbox" className="toggle" checked={on} onChange={() => s().toggleDlc(d.id)} />
                  </div>
                  {info?.description && <p className="dlc-desc" title={info.description}>{info.description}</p>}
                  <div className="mono muted small">{d.id.split('/')[1]}</div>
                </div>
              </label>
            )
          })}
        </div>
      )}
    </div>
  )
}
