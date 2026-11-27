import { usePlaysetAnalysis, hasIssue } from '../analysis'
import { useT, type StringKey } from '../i18n'
import { useApp, type View } from '../store'
import { Icon, type IconName } from './Icon'

const ITEMS: { view: View; icon: IconName; label: StringKey }[] = [
  { view: 'playset', icon: 'list', label: 'navPlayset' },
  { view: 'library', icon: 'grid', label: 'navLibrary' },
  { view: 'conflicts', icon: 'alert', label: 'navConflicts' },
  { view: 'dlc', icon: 'puzzle', label: 'navDlc' },
  { view: 'tools', icon: 'tool', label: 'navTools' },
  { view: 'settings', icon: 'settings', label: 'navSettings' }
]

export function Sidebar() {
  const t = useT()
  const view = useApp((s) => s.view)
  const setView = useApp((s) => s.setView)
  const mods = useApp((s) => s.mods)
  const modsById = useApp((s) => s.modsById)
  const conflicts = useApp((s) => s.conflicts)
  const progress = useApp((s) => s.workshopProgress)
  const syncing = useApp((s) => s.launcherSyncing)
  const analysis = usePlaysetAnalysis()
  const issueCount = [...analysis.entries()].filter(([id, i]) => hasIssue(i, modsById.get(id))).length
  const conflictMods = [...analysis.values()].filter((i) => i.overrides || i.overriddenBy).length

  const count = (v: View): number | undefined => {
    if (v === 'library') return mods.length
    if (v === 'playset') return issueCount || undefined
    if (v === 'conflicts') return conflicts ? conflictMods || undefined : undefined
    return undefined
  }

  return (
    <nav className="sidebar">
      {ITEMS.map((it) => {
        const c = count(it.view)
        return (
          <button key={it.view} className={`nav-item ${view === it.view ? 'on' : ''}`} onClick={() => setView(it.view)}>
            <Icon name={it.icon} size={18} />
            <span>{t(it.label)}</span>
            {c !== undefined && <span className={`nav-count ${it.view === 'playset' ? 'warn' : ''}`}>{c}</span>}
          </button>
        )
      })}
      <div className="sidebar-spacer" />
      {syncing && (
        <div className="sidebar-status">
          <span className="mini-spinner" />
          <span>{t('launcherSyncing')}</span>
        </div>
      )}
      {progress && (
        <div className="sidebar-status" title={t('workshopLoading')}>
          <span className="mini-spinner" />
          <span>{t('workshopProgress', { done: progress.done, total: progress.total })}</span>
          <div className="progress">
            <div style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
          </div>
        </div>
      )}
    </nav>
  )
}
