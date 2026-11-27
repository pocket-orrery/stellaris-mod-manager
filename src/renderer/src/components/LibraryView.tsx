import { useMemo, useState } from 'react'
import type { ModSource } from '../../../shared/types'
import { checkCompatibility } from '../../../shared/version'
import { api } from '../api'
import { gameVersionOf, LIB_THUMB, matchesSearch, workshopUrl } from '../analysis'
import { useT } from '../i18n'
import { useActivePlayset, useApp, useModTitle } from '../store'
import { Icon } from './Icon'
import { ModDetails } from './ModDetails'
import { SidePanel } from './SidePanel'
import { Button, DensityToggle, EmptyState, SearchBox, Segmented, SourceBadge, Thumb } from './ui'

type Scope = 'all' | 'notIn' | 'incompatible'

export function LibraryView() {
  const t = useT()
  const mods = useApp((s) => s.mods)
  const env = useApp((s) => s.env)
  const scanning = useApp((s) => s.scanning)
  const density = useApp((s) => s.app.settings.density)
  const title = useModTitle()
  const playset = useActivePlayset()
  const s = useApp.getState
  const [query, setQuery] = useState('')
  const [source, setSource] = useState<'' | ModSource>('')
  const [tag, setTag] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [sort, setSort] = useState<'name' | 'updated'>('name')
  const [picked, setPicked] = useState<string[]>([])
  const [focused, setFocused] = useState<string | null>(null)

  const gv = gameVersionOf(env)
  const inPlayset = useMemo(() => new Set(playset?.mods.map((m) => m.modId)), [playset])
  const allTags = useMemo(() => [...new Set(mods.flatMap((m) => m.tags))].sort((a, b) => a.localeCompare(b)), [mods])

  const list = useMemo(() => {
    const l = mods.filter((m) => {
      if (!matchesSearch(m, m.id, query, title(m.id))) return false
      if (source && m.source !== source) return false
      if (tag && !m.tags.includes(tag)) return false
      if (scope === 'notIn' && inPlayset.has(m.id)) return false
      if (scope === 'incompatible' && checkCompatibility(m.supportedVersion, gv) !== 'mismatch') return false
      return true
    })
    if (sort === 'updated') l.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    else l.sort((a, b) => title(a.id).localeCompare(title(b.id), undefined, { sensitivity: 'base' }))
    return l
  }, [mods, query, source, tag, scope, sort, inPlayset, gv, title])

  const incompatibleCount = useMemo(() => mods.filter((m) => checkCompatibility(m.supportedVersion, gv) === 'mismatch').length, [mods, gv])

  if (!mods.length && !scanning) {
    return (
      <EmptyState icon="grid" title={t('libraryTitle')} body={t('noModsInstalled')}>
        <Button icon="settings" onClick={() => s().setView('settings')}>
          {t('navSettings')}
        </Button>
        <Button icon="refresh" onClick={() => s().rescan()}>
          {t('rescan')}
        </Button>
      </EmptyState>
    )
  }

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const pickable = list.filter((m) => !inPlayset.has(m.id)).map((m) => m.id)

  return (
    <div className="playset-view">
      <section className="main-col">
        <div className="view-head">
          <div>
            <h2>{t('libraryTitle')}</h2>
            <p className="muted">{scanning ? t('scanning') : t('libraryHint', { n: mods.length })}</p>
          </div>
          <div className="head-actions">
            <Button icon="refresh" onClick={() => s().rescan()} disabled={scanning}>
              {t('rescan')}
            </Button>
          </div>
        </div>
        <div className="toolbar">
          <SearchBox value={query} onChange={setQuery} placeholder={t('searchPlaceholder')} />
          <Segmented<Scope>
            value={scope}
            onChange={setScope}
            options={[
              { value: 'all', label: t('filterAll'), count: mods.length },
              { value: 'notIn', label: t('onlyNotInPlayset'), count: mods.filter((m) => !inPlayset.has(m.id)).length },
              { value: 'incompatible', label: t('onlyIncompatible'), count: incompatibleCount }
            ]}
          />
          <div className="select-wrap small">
            <select value={source} onChange={(e) => setSource(e.target.value as '' | ModSource)}>
              <option value="">{t('allSources')}</option>
              <option value="steam">{t('sourceSteam')}</option>
              <option value="pdx">{t('sourcePdx')}</option>
              <option value="local">{t('sourceLocal')}</option>
            </select>
            <Icon name="chevronDown" size={12} className="select-caret" />
          </div>
          <div className="select-wrap small">
            <select value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">{t('allTags')}</option>
              {allTags.map((tg) => (
                <option key={tg} value={tg}>
                  {tg}
                </option>
              ))}
            </select>
            <Icon name="chevronDown" size={12} className="select-caret" />
          </div>
          <div className="select-wrap small">
            <select value={sort} onChange={(e) => setSort(e.target.value as 'name' | 'updated')}>
              <option value="name">{t('sortName')}</option>
              <option value="updated">{t('sortUpdated')}</option>
            </select>
            <Icon name="chevronDown" size={12} className="select-caret" />
          </div>
          <div className="toolbar-spacer" />
          <DensityToggle />
        </div>

        {picked.length > 0 && (
          <div className="selection-bar">
            <strong>{t('selectedCount', { n: picked.length })}</strong>
            <Button
              size="sm"
              variant="primary"
              icon="plus"
              onClick={() => {
                s().addToPlayset(picked)
                setPicked([])
              }}
            >
              {t('addSelectedToPlayset', { n: picked.length })}
            </Button>
            <div className="toolbar-spacer" />
            <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
              {t('clearSelection')}
            </Button>
          </div>
        )}

        <div className="lib-table">
          <div className="lib-head">
            <input
              type="checkbox"
              aria-label={t('selectAll')}
              checked={pickable.length > 0 && pickable.every((id) => picked.includes(id))}
              onChange={(e) => setPicked(e.target.checked ? pickable : [])}
            />
            <span />
            <span>{t('colName')}</span>
            <span>{t('colVersion')}</span>
            <span>{t('colSupported')}</span>
            <span>{t('colSource')}</span>
            <span />
          </div>
          {list.length === 0 && <div className="empty-small">{t('noModsFound')}</div>}
          {list.map((m) => {
            const compat = checkCompatibility(m.supportedVersion, gv)
            const isIn = inPlayset.has(m.id)
            return (
              <div key={m.id} className={`lib-row ${focused === m.id ? 'focused' : ''}`} onClick={() => setFocused(m.id)}>
                <input
                  type="checkbox"
                  disabled={isIn}
                  checked={isIn || picked.includes(m.id)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => toggle(m.id)}
                />
                <Thumb mod={m} size={LIB_THUMB[density]} />
                <div className="row-main">
                  <div className="row-name" title={title(m.id)}>
                    {title(m.id)}
                  </div>
                  <div className="row-meta">
                    {m.tags.slice(0, density === 'large' ? 6 : 4).map((tg) => (
                      <span key={tg} className="tag tag-sm">
                        {tg}
                      </span>
                    ))}
                    {m.missingFiles && <span className="badge badge-bad">{t('badgeMissingFiles')}</span>}
                  </div>
                </div>
                <span className="mono">{m.version ?? '—'}</span>
                <span className={compat === 'mismatch' ? 'bad' : compat === 'ok' ? 'good' : 'muted'}>{m.supportedVersion ?? '—'}</span>
                <SourceBadge mod={m} />
                <div className="lib-actions" onClick={(e) => e.stopPropagation()}>
                  {isIn ? (
                    <span className="in-playset">
                      <Icon name="check" size={12} /> {t('inPlayset')}
                    </span>
                  ) : (
                    <Button size="sm" icon="plus" onClick={() => s().addToPlayset([m.id])}>
                      {t('addToPlayset')}
                    </Button>
                  )}
                  {m.source === 'steam' && m.remoteFileId && (
                    <Button size="sm" icon="external" variant="ghost" title={t('openWorkshop')} onClick={() => api.openExternal(workshopUrl(m.remoteFileId!))} />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </section>
      <SidePanel>
        <ModDetails modId={focused} />
      </SidePanel>
    </div>
  )
}
