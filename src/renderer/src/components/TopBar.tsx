import { useT } from '../i18n'
import { isDirty, isDlcDirty, useActivePlayset, useApp } from '../store'
import { BrandMark } from './BrandMark'
import { Icon } from './Icon'
import { Button, Menu } from './ui'

export function TopBar() {
  const t = useT()
  const app = useApp((s) => s.app)
  const env = useApp((s) => s.env)
  const busy = useApp((s) => s.busy)
  const scanning = useApp((s) => s.scanning)
  const s = useApp.getState
  const playset = useActivePlayset()
  const dirty = isDirty(playset)
  const dlcDirty = isDlcDirty(app)
  const anyDirty = dirty || dlcDirty
  const enabledCount = playset?.mods.filter((m) => m.enabled).length ?? 0
  const game = env?.game

  const newPlayset = async () => {
    if (!(await s().resolveUnsaved('switch'))) return
    const name = await s().prompt({ title: t('newPlayset'), label: t('playsetName'), value: t('defaultPlaysetName') })
    if (name) {
      s().createPlayset(name)
      s().setView('playset')
      s().toast('success', t('playsetCreated', { name }))
    }
  }

  const rename = async () => {
    if (!playset) return
    const name = await s().prompt({ title: t('renamePlayset'), label: t('playsetName'), value: playset.name })
    if (name) s().renamePlayset(playset.id, name)
  }

  const duplicate = async () => {
    if (!playset || !(await s().resolveUnsaved('switch'))) return
    s().duplicatePlayset(playset.id)
  }

  const remove = async () => {
    if (!playset) return
    const ok = await s().confirm({
      title: t('deletePlayset'),
      message: t('confirmDeletePlayset', { name: playset.name }),
      danger: true,
      okLabel: t('deletePlayset')
    })
    if (ok) {
      await s().deletePlayset(playset.id)
      s().toast('info', t('playsetDeleted', { name: playset.name }))
    }
  }

  return (
    <header className="topbar">
      <div className="brand">
        <BrandMark size={34} />
        <div className="brand-text">
          <strong>{t('appName')}</strong>
          <span className={game?.found ? 'muted' : 'warn'}>
            {game?.found ? t('gameVersion', { version: game.rawVersion || game.version || t('unknown') }) : t('gameNotFound')}
          </span>
        </div>
      </div>

      <div className="playset-picker">
        <label className="picker-label" htmlFor="playset-select">
          {t('playset')}
        </label>
        <div className={`select-wrap ${dirty ? 'dirty' : ''}`}>
          <select id="playset-select" value={app.activePlaysetId ?? ''} onChange={(e) => void s().switchPlayset(e.target.value || null)}>
            {app.playsets.length === 0 && <option value="">{t('noPlayset')}</option>}
            {app.playsets.map((p) => (
              <option key={p.id} value={p.id}>
                {isDirty(p) ? '● ' : ''}
                {p.name} ({p.mods.filter((m) => m.enabled).length})
              </option>
            ))}
          </select>
          <Icon name="chevronDown" size={14} className="select-caret" />
        </div>
        {anyDirty && (
          <span className="unsaved-pill" title={dlcDirty && !dirty ? t('unsavedDlcBannerBody') : t('unsavedBannerBody')}>
            <Icon name="alert" size={12} /> {t('unsavedBadge')}
          </span>
        )}
        <Button icon="plus" title={t('newPlayset')} onClick={newPlayset} variant="ghost" />
        <Menu
          title={t('morePlaysetActions')}
          align="left"
          items={[
            { label: t('renamePlayset'), icon: 'edit', disabled: !playset, onClick: rename },
            { label: t('duplicatePlayset'), icon: 'copy', disabled: !playset, onClick: duplicate },
            'sep',
            { label: t('exportPlaysetFile'), icon: 'upload', disabled: !playset, onClick: () => playset && s().exportPlaysetFile(playset.id) },
            { label: t('importPlaysetFile'), icon: 'download', onClick: () => s().importPlaysetFile() },
            { label: t('copyModList'), icon: 'copy', disabled: !playset, onClick: () => playset && s().copyModList(playset.id) },
            { label: t('syncNow'), icon: 'refresh', disabled: !env?.launcherDbExists || !app.settings.launcherSync, onClick: () => s().syncFromLauncher() },
            'sep',
            { label: t('deletePlayset'), icon: 'trash', danger: true, disabled: !playset, onClick: remove }
          ]}
        />
      </div>

      <div className="topbar-actions">
        <Button icon="refresh" title={t('rescanHint')} onClick={() => s().rescan()} disabled={scanning} variant="ghost" className={scanning ? 'spin' : ''} />
        <Button
          icon="check"
          title={t('saveHint')}
          onClick={() => s().saveActive()}
          disabled={!!busy || (!playset && !dlcDirty)}
          variant={anyDirty ? 'save' : 'default'}
          className={anyDirty ? 'pulse' : ''}
        >
          {busy === 'save' ? t('saving') : t('save')}
        </Button>
        {game?.continueGame && (
          <Button
            icon="forward"
            title={t('continueTitle', { title: `${game.continueGame.title} ${game.continueGame.date}` })}
            onClick={() => s().launch(true)}
            disabled={!!busy || !game.found}
          >
            {t('continueGame')}
          </Button>
        )}
        <button className="btn btn-play" onClick={() => s().launch(false)} disabled={!!busy || !game?.found}>
          <Icon name="play" size={18} />
          <span className="play-text">
            <strong>{busy === 'launch' ? t('launching') : enabledCount ? t('play') : t('playVanilla')}</strong>
            {enabledCount > 0 && <small>{t('modsCount', { enabled: enabledCount, total: playset?.mods.length ?? 0 })}</small>}
          </span>
        </button>
      </div>
    </header>
  )
}
