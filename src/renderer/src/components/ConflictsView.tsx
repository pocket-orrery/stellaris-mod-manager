import { useMemo, useState } from 'react'
import { summarizeConflicts, type ConflictLink } from '../../../shared/conflicts'
import { matchesSearch } from '../analysis'
import { useT } from '../i18n'
import { useActivePlayset, useApp, useModTitle } from '../store'
import { Icon } from './Icon'
import { Button, EmptyState, SearchBox, Segmented, Thumb } from './ui'

type Group = 'mod' | 'pair' | 'file'

/** One "other mod · n files" line that expands to the file list. */
function LinkRow({ link, tone }: { link: ConflictLink; tone: 'win' | 'lose' }) {
  const t = useT()
  const title = useModTitle()
  const mod = useApp((s) => s.modsById.get(link.modId))
  const [open, setOpen] = useState(false)
  return (
    <div className={`cv-link ${tone}`}>
      <button className="cv-link-head" onClick={() => setOpen(!open)}>
        <Thumb mod={mod} size={22} />
        <span className="cv-link-name">{title(link.modId)}</span>
        <span className="cv-count">{t('filesCount', { n: link.files.length })}</span>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={12} />
      </button>
      {open && (
        <ul className="cv-files">
          {link.files.map((f) => (
            <li key={f} className="mono">
              {f}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ConflictsView() {
  const t = useT()
  const conflicts = useApp((s) => s.conflicts)
  const busy = useApp((s) => s.busy)
  const modsById = useApp((s) => s.modsById)
  const title = useModTitle()
  const playset = useActivePlayset()
  const s = useApp.getState
  const [group, setGroup] = useState<Group>('mod')
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)

  const currentOrder = useMemo(() => playset?.mods.filter((m) => m.enabled && modsById.has(m.modId)).map((m) => m.modId) ?? [], [playset, modsById])
  const stale = conflicts && conflicts.orderKey !== currentOrder.join('|')
  const pos = (id: string) => currentOrder.indexOf(id) + 1

  const files = useMemo(() => {
    const q = query.toLowerCase()
    return (conflicts?.report.files ?? []).filter((f) => !q || f.file.includes(q) || f.mods.some((id) => matchesSearch(modsById.get(id), id, query, title(id))))
  }, [conflicts, modsById, query, title])
  const summary = useMemo(() => summarizeConflicts(files, currentOrder), [files, currentOrder])
  const pairs = useMemo(
    () =>
      summary
        .flatMap((m) => m.overrides.map((l) => ({ winner: m.modId, loser: l.modId, files: l.files })))
        .sort((a, b) => b.files.length - a.files.length),
    [summary]
  )
  const allSummary = useMemo(() => summarizeConflicts(conflicts?.report.files ?? []), [conflicts])
  const relationCount = allSummary.reduce((n, m) => n + m.overrides.length, 0)

  return (
    <div className="single-view">
      <div className="view-head">
        <div>
          <h2>{t('conflictsTitle')}</h2>
          <p className="muted hint-wide">{t('conflictsHint')}</p>
          <p className="muted small hint-wide">{t('conflictDisclaimer')}</p>
        </div>
        <div className="head-actions">
          <Button variant="primary" icon="search" disabled={!playset || busy === 'conflicts'} onClick={() => s().analyzeConflicts()}>
            {busy === 'conflicts' ? t('analyzing') : t('analyze')}
          </Button>
        </div>
      </div>

      {!conflicts ? (
        <EmptyState icon="alert" title={t('conflictsTitle')} body={t('conflictsNotRun')} />
      ) : (
        <>
          {stale && <div className="hint-bar">{t('conflictsStale')}</div>}
          <div className="stat-row">
            <div className="stat">
              <span className="stat-value">{allSummary.length}</span>
              <span className="stat-label">{t('statConflictMods')}</span>
            </div>
            <div className="stat">
              <span className="stat-value">{conflicts.report.files.length}</span>
              <span className="stat-label">{t('statConflictFiles')}</span>
            </div>
            <div className="stat">
              <span className="stat-value">{relationCount}</span>
              <span className="stat-label">{t('statRelations')}</span>
            </div>
            <div className="stat-note muted small">
              {t('conflictsSummary', { files: conflicts.report.files.length, mods: conflicts.report.scannedMods })}
              {conflicts.report.skippedArchives.length > 0 && (
                <>
                  <br />
                  {t('conflictsSkippedArchives', { n: conflicts.report.skippedArchives.length })}
                </>
              )}
            </div>
          </div>

          {conflicts.report.files.length === 0 ? (
            <EmptyState icon="check" title={t('conflictsNone')} />
          ) : (
            <>
              <div className="toolbar">
                <Segmented<Group>
                  value={group}
                  onChange={setGroup}
                  options={[
                    { value: 'mod', label: t('groupByMod'), count: summary.length },
                    { value: 'pair', label: t('groupByPair'), count: pairs.length },
                    { value: 'file', label: t('groupByFile'), count: files.length }
                  ]}
                />
                <div className="toolbar-spacer" />
                <SearchBox value={query} onChange={setQuery} placeholder={t('filterFiles')} />
              </div>

              {group === 'mod' && (
                <div className="cv-table">
                  {summary.map((m) => {
                    const open = expanded === m.modId
                    return (
                      <div key={m.modId} className={`cv-row ${open ? 'open' : ''}`}>
                        <div className="cv-row-head" onClick={() => setExpanded(open ? null : m.modId)}>
                          <span className="cv-pos">#{pos(m.modId)}</span>
                          <Thumb mod={modsById.get(m.modId)} size={36} />
                          <span className="cv-name">{title(m.modId)}</span>
                          <span className={`pill ${m.overrides.length ? 'pill-win' : 'pill-off'}`}>
                            {m.overrides.length ? (
                              <>
                                <Icon name="chevronUp" size={11} /> {t('overrides', { n: m.overrides.length })}
                              </>
                            ) : (
                              t('noneShort')
                            )}
                          </span>
                          <span className={`pill ${m.overriddenBy.length ? 'pill-lose' : 'pill-off'}`}>
                            {m.overriddenBy.length ? (
                              <>
                                <Icon name="chevronDown" size={11} /> {t('overridden', { n: m.overriddenBy.length })}
                              </>
                            ) : (
                              t('noneShort')
                            )}
                          </span>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon="list"
                            title={t('locateInLoadOrder')}
                            onClick={() => s().locateMod(m.modId)}
                          />
                          <Icon name={open ? 'chevronUp' : 'chevronDown'} size={14} className="cv-chevron" />
                        </div>
                        {open && (
                          <div className="cv-expand">
                            <div className="cv-col">
                              <h5 className="good">{t('colOverrides')}</h5>
                              {m.overrides.length ? m.overrides.map((l) => <LinkRow key={l.modId} link={l} tone="win" />) : <p className="muted small">{t('noneShort')}</p>}
                            </div>
                            <div className="cv-col">
                              <h5 className="bad">{t('colOverriddenBy')}</h5>
                              {m.overriddenBy.length ? (
                                m.overriddenBy.map((l) => <LinkRow key={l.modId} link={l} tone="lose" />)
                              ) : (
                                <p className="muted small">{t('noneShort')}</p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              {group === 'pair' && (
                <div className="cv-table">
                  {pairs.map((p) => {
                    const key = `${p.winner}>${p.loser}`
                    const open = expanded === key
                    return (
                      <div key={key} className={`cv-row ${open ? 'open' : ''}`}>
                        <div className="cv-row-head pair" onClick={() => setExpanded(open ? null : key)}>
                          <div className="pair-mod">
                            <Thumb mod={modsById.get(p.winner)} size={30} />
                            <span className="cv-name">{title(p.winner)}</span>
                            <span className="cv-pos">#{pos(p.winner)}</span>
                          </div>
                          <span className="pair-arrow">
                            {t('pairOverrides')} <Icon name="forward" size={11} />
                          </span>
                          <div className="pair-mod">
                            <Thumb mod={modsById.get(p.loser)} size={30} />
                            <span className="cv-name lose">{title(p.loser)}</span>
                            <span className="cv-pos">#{pos(p.loser)}</span>
                          </div>
                          <span className="cv-count">{t('filesCount', { n: p.files.length })}</span>
                          <Icon name={open ? 'chevronUp' : 'chevronDown'} size={14} className="cv-chevron" />
                        </div>
                        {open && (
                          <ul className="cv-files wide">
                            {p.files.map((f) => (
                              <li key={f} className="mono">
                                {f}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              {group === 'file' && (
                <div className="cv-table">
                  {files.map((f) => (
                    <div key={f.file} className="cv-file-row">
                      <div className="mono cf-path">{f.file}</div>
                      <div className="cf-mods">
                        {f.mods.map((id, i) => (
                          <span key={id} className={`chip ${i === f.mods.length - 1 ? 'chip-win' : 'chip-lose'}`}>
                            {i === f.mods.length - 1 && <Icon name="star" size={11} />}
                            {title(id)}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
