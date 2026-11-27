import type { ReactNode } from 'react'
import { DEFAULT_LAYOUT } from '../../../shared/types'
import { useT } from '../i18n'
import { useApp } from '../store'
import { Resizer } from './ui'

/** Right-hand panel (details / add mods) with a drag handle on its left edge. */
export function SidePanel({ children }: { children: ReactNode }) {
  const t = useT()
  const width = useApp((s) => s.app.settings.layout.sidePanelWidth)
  const setLayout = useApp((s) => s.setLayout)
  return (
    <aside className="side-col">
      <Resizer
        value={width}
        min={260}
        max={720}
        direction={-1}
        cssVar="--side-w"
        title={t('layoutHint')}
        onCommit={(v) => setLayout({ sidePanelWidth: v })}
        onReset={() => setLayout({ sidePanelWidth: DEFAULT_LAYOUT.sidePanelWidth })}
      />
      <div className="side-inner">{children}</div>
    </aside>
  )
}
