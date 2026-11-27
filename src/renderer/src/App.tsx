import { useEffect } from 'react'
import { DEFAULT_LAYOUT } from '../../shared/types'
import { isMock } from './api'
import { ConflictsView } from './components/ConflictsView'
import { DlcView } from './components/DlcView'
import { LibraryView } from './components/LibraryView'
import { PlaysetView } from './components/PlaysetView'
import { SettingsView } from './components/SettingsView'
import { Sidebar } from './components/Sidebar'
import { ToolsView } from './components/ToolsView'
import { TopBar } from './components/TopBar'
import { DialogHost, Resizer, Toasts } from './components/ui'
import { useLang, useT } from './i18n'
import { hasPendingSave, hasUnsavedChanges, useApp } from './store'

let allowClose = false

export function App() {
  const ready = useApp((s) => s.ready)
  const view = useApp((s) => s.view)
  const layout = useApp((s) => s.app.settings.layout)
  const density = useApp((s) => s.app.settings.density)
  const setLayout = useApp((s) => s.setLayout)
  const lang = useLang()
  const t = useT()

  useEffect(() => {
    void useApp.getState().init()
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
    document.title = t('appName')
  }, [lang, t])

  useEffect(() => {
    const root = document.documentElement.style
    root.setProperty('--sidebar-w', `${layout.sidebarWidth}px`)
    root.setProperty('--side-w', `${layout.sidePanelWidth}px`)
  }, [layout])

  // Ask before closing the window while there are unsaved changes, and flush any debounced state.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const s = useApp.getState()
      if (allowClose || isMock) return
      if (!hasUnsavedChanges(s.app)) {
        if (!hasPendingSave()) return
        e.preventDefault()
        e.returnValue = false
        void s.flushPendingState().finally(() => {
          allowClose = true
          window.close()
        })
        return
      }
      e.preventDefault()
      e.returnValue = false
      if (s.dialog) return
      void s.resolveUnsaved('close').then((ok) => {
        if (ok) {
          allowClose = true
          window.close()
        }
      })
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  if (!ready) {
    return (
      <div className="splash">
        <div className="spinner" />
        <span>{t('loading')}</span>
      </div>
    )
  }

  return (
    <div className={`app density-${density}`}>
      <TopBar />
      <div className="body">
        <div className="sidebar-wrap">
          <Sidebar />
          <Resizer
            value={layout.sidebarWidth}
            min={140}
            max={360}
            direction={1}
            cssVar="--sidebar-w"
            title={t('layoutHint')}
            onCommit={(v) => setLayout({ sidebarWidth: v })}
            onReset={() => setLayout({ sidebarWidth: DEFAULT_LAYOUT.sidebarWidth })}
          />
        </div>
        <main className="content">
          {view === 'playset' && <PlaysetView />}
          {view === 'library' && <LibraryView />}
          {view === 'conflicts' && <ConflictsView />}
          {view === 'dlc' && <DlcView />}
          {view === 'tools' && <ToolsView />}
          {view === 'settings' && <SettingsView />}
        </main>
      </div>
      {isMock && <div className="mock-banner">Browser preview · mock data</div>}
      <Toasts />
      <DialogHost />
    </div>
  )
}
