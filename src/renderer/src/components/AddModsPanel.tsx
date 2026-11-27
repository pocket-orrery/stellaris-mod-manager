import { useMemo, useState } from 'react'
import { checkCompatibility } from '../../../shared/version'
import { gameVersionOf, matchesSearch } from '../analysis'
import { useT } from '../i18n'
import { useActivePlayset, useApp, useModTitle } from '../store'
import { Icon } from './Icon'
import { Button, SearchBox, SourceBadge, Thumb } from './ui'

/** Side panel listing installed mods that are not in the active playset yet. */
export function AddModsPanel() {
  const t = useT()
  const mods = useApp((s) => s.mods)
  const env = useApp((s) => s.env)
  const playset = useActivePlayset()
  const add = useApp((s) => s.addToPlayset)
  const title = useModTitle()
  const close = () => useApp.getState().setShowAdd(false)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])

  const inPlayset = useMemo(() => new Set(playset?.mods.map((m) => m.modId)), [playset])
  const list = useMemo(
    () =>
      mods
        .filter((m) => !inPlayset.has(m.id) && matchesSearch(m, m.id, query, title(m.id)))
        .sort((a, b) => title(a.id).localeCompare(title(b.id), undefined, { sensitivity: 'base' })),
    [mods, inPlayset, query, title]
  )
  const gv = gameVersionOf(env)

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  return (
    <div className="add-panel">
      <div className="side-head">
        <h3>{t('addMods')}</h3>
        <Button icon="x" variant="ghost" title={t('close')} onClick={close} />
      </div>
      <SearchBox value={query} onChange={setQuery} placeholder={t('searchPlaceholder')} />
      <div className="add-list">
        {list.length === 0 && <div className="empty-small">{t('noModsFound')}</div>}
        {list.map((m) => {
          const compat = checkCompatibility(m.supportedVersion, gv)
          const on = picked.includes(m.id)
          return (
            <div key={m.id} className={`add-row ${on ? 'on' : ''}`} onClick={() => toggle(m.id)} onDoubleClick={() => add([m.id])}>
              <input type="checkbox" checked={on} readOnly tabIndex={-1} />
              <Thumb mod={m} size={28} />
              <div className="row-main">
                <div className="row-name" title={title(m.id)}>
                  {title(m.id)}
                </div>
                <div className="row-meta">
                  <SourceBadge mod={m} />
                  {m.supportedVersion && <span className={compat === 'mismatch' ? 'bad' : 'muted'}>{m.supportedVersion}</span>}
                </div>
              </div>
              <button
                className="btn btn-ghost btn-icon btn-sm"
                title={t('addToPlayset')}
                onClick={(e) => {
                  e.stopPropagation()
                  add([m.id])
                  setPicked((p) => p.filter((x) => x !== m.id))
                }}
              >
                <Icon name="plus" size={14} />
              </button>
            </div>
          )
        })}
      </div>
      <div className="add-foot">
        <Button size="sm" variant="ghost" onClick={() => setPicked(picked.length ? [] : list.map((m) => m.id))}>
          {picked.length ? t('clearSelection') : t('selectAll')}
        </Button>
        <Button
          variant="primary"
          icon="plus"
          disabled={!picked.length}
          onClick={() => {
            add(picked)
            setPicked([])
          }}
        >
          {t('addSelectedToPlayset', { n: picked.length })}
        </Button>
      </div>
    </div>
  )
}
