import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { summarizeConflicts } from '../../../shared/conflicts'
import type { ModInfo } from '../../../shared/types'
import { api } from '../api'
import { resolveDependency, workshopSearchUrl, workshopUrl, type ModIssues } from '../analysis'
import { useT, type Translate } from '../i18n'
import { useActivePlayset, useApp, useModTitle } from '../store'
import { Icon, type IconName } from './Icon'
import { ConflictSummary } from './ModDetails'
import { Button } from './ui'

export type IssueKind = 'version' | 'deps' | 'order' | 'conflicts' | 'notInstalled' | 'missingFiles'

export interface OpenIssue {
  modId: string
  kind: IssueKind
  rect: DOMRect
}

interface BadgeDef {
  kind: IssueKind
  tone: 'bad' | 'warn' | 'info'
  icon: IconName
  text: string
}

/** The clickable problem badges shown on a load-order row, with full wording. */
export function issueBadges(
  mod: ModInfo | undefined,
  issues: ModIssues | undefined,
  gameVersion: string,
  t: Translate,
  depTitle: (dep: { name: string; steamId?: string }) => string = (d) => d.name
): BadgeDef[] {
  const out: BadgeDef[] = []
  if (!issues) return out
  if (issues.notInstalled) out.push({ kind: 'notInstalled', tone: 'bad', icon: 'alert', text: t('badgeNotInstalled') })
  if (mod?.missingFiles) out.push({ kind: 'missingFiles', tone: 'bad', icon: 'alert', text: t('badgeMissingFiles') })
  const missing = [
    ...issues.missingDeps.map((name) => depTitle({ name })),
    ...issues.missingRequired.map((r) => depTitle({ name: r.title, steamId: r.id }))
  ]
  if (missing.length) {
    out.push({
      kind: 'deps',
      tone: 'bad',
      icon: 'puzzle',
      text: missing.length === 1 ? t('badgeMissingOne', { name: missing[0] }) : t('badgeMissingMore', { name: missing[0], n: missing.length })
    })
  }
  if (issues.wrongOrder.length) {
    const w = issues.wrongOrder.map((d) => depTitle(d))
    out.push({
      kind: 'order',
      tone: 'warn',
      icon: 'sort',
      text: w.length === 1 ? t('badgeOrderOne', { name: w[0] }) : t('badgeOrderMore', { name: w[0], n: w.length })
    })
  }
  if (issues.compat === 'mismatch') {
    out.push({
      kind: 'version',
      tone: 'warn',
      icon: 'info',
      text: t('badgeVersion', { supported: mod?.supportedVersion ?? '?', game: gameVersion || t('unknown') })
    })
  }
  if (issues.overrides || issues.overriddenBy) {
    const text =
      issues.overrides && issues.overriddenBy
        ? t('badgeConflictBoth', { a: issues.overrides, b: issues.overriddenBy })
        : issues.overriddenBy
          ? t('badgeOverriddenBy', { n: issues.overriddenBy })
          : t('badgeOverridesN', { n: issues.overrides })
    out.push({ kind: 'conflicts', tone: 'info', icon: 'layers', text })
  }
  return out
}

export function IssueBadge({ def, onOpen }: { def: BadgeDef; onOpen: (kind: IssueKind, rect: DOMRect) => void }) {
  const t = useT()
  return (
    <button
      type="button"
      className={`badge badge-${def.tone} badge-btn`}
      title={`${def.text} — ${t('badgeClickHint')}`}
      onClick={(e) => {
        e.stopPropagation()
        onOpen(def.kind, e.currentTarget.getBoundingClientRect())
      }}
    >
      <Icon name={def.icon} size={11} />
      <span>{def.text}</span>
      <Icon name="chevronDown" size={10} />
    </button>
  )
}

const WIDTH = 380

export function IssuePopover({ open, issues, gameVersion, onClose }: { open: OpenIssue; issues: ModIssues | undefined; gameVersion: string; onClose: () => void }) {
  const t = useT()
  const title = useModTitle()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number }>({ left: open.rect.left })
  const mod = useApp((s) => s.modsById.get(open.modId))
  const mods = useApp((s) => s.mods)
  const conflicts = useApp((s) => s.conflicts)
  const playset = useActivePlayset()
  const s = useApp.getState

  // Place below the badge, or above when there is no room.
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 260
    const left = Math.max(8, Math.min(open.rect.left, window.innerWidth - WIDTH - 8))
    if (open.rect.bottom + 6 + h > window.innerHeight - 8 && open.rect.top - 6 - h > 8) setPos({ left, bottom: window.innerHeight - open.rect.top + 6 })
    else setPos({ left, top: Math.min(open.rect.bottom + 6, window.innerHeight - h - 8) })
  }, [open])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onScroll = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  const summary = useMemo(
    () => summarizeConflicts(conflicts?.report.files ?? []).find((x) => x.modId === open.modId),
    [conflicts, open.modId]
  )
  const order = playset?.mods.filter((e) => e.enabled).map((e) => e.modId) ?? []
  const position = (id: string) => order.indexOf(id) + 1
  const name = title(open.modId)

  const subscribeButtons = (steamId: string | undefined, label: string) => (
    <>
      {steamId ? (
        <>
          <Button size="sm" icon="download" variant="primary" onClick={() => api.openExternal(`steam://url/CommunityFilePage/${steamId}`)}>
            {t('subscribeInSteam')}
          </Button>
          <Button size="sm" icon="external" variant="ghost" title={t('openWorkshop')} onClick={() => api.openExternal(workshopUrl(steamId))} />
        </>
      ) : (
        <Button size="sm" icon="search" onClick={() => api.openExternal(workshopSearchUrl(label))}>
          {t('searchWorkshop')}
        </Button>
      )}
    </>
  )

  let head: { icon: IconName; title: string; tone: string }
  let body: ReactNode

  switch (open.kind) {
    case 'version':
      head = { icon: 'info', title: t('issueVersionTitle'), tone: 'warn' }
      body = (
        <>
          <dl className="ip-kv">
            <dt>{t('issueVersionMod')}</dt>
            <dd className="bad">{mod?.supportedVersion ?? '?'}</dd>
            <dt>{t('issueVersionGame')}</dt>
            <dd className="good">{gameVersion || t('unknown')}</dd>
            {mod?.version && (
              <>
                <dt>{t('issueVersionModVersion')}</dt>
                <dd>{mod.version}</dd>
              </>
            )}
          </dl>
          <p className="ip-help">{t('issueVersionHelp')}</p>
          {mod?.remoteFileId && mod.source === 'steam' && (
            <div className="ip-actions">
              <Button size="sm" icon="external" onClick={() => api.openExternal(workshopUrl(mod.remoteFileId!))}>
                {t('openWorkshop')}
              </Button>
            </div>
          )}
        </>
      )
      break
    case 'deps': {
      head = { icon: 'puzzle', title: t('issueDepsTitle'), tone: 'bad' }
      const items: { label: string; dep: { name: string; steamId?: string }; sourceKey: string; source: string }[] = [
        ...(issues?.missingDeps ?? []).map((n) => ({ label: n, dep: { name: n }, sourceKey: 'desc', source: t('depFromDescriptor') })),
        ...(issues?.missingRequired ?? []).map((r) => ({ label: r.title, dep: { name: r.title, steamId: r.id }, sourceKey: 'ws', source: t('depFromWorkshop') }))
      ]
      body = (
        <>
          <p className="ip-help">{t('issueDepsHelp')}</p>
          <ul className="ip-list">
            {items.map((it, idx) => {
              const st = resolveDependency(it.dep, mods, playset?.mods ?? [], title)
              return (
                <li key={`${it.sourceKey}-${it.dep.steamId ?? it.label}-${idx}`}>
                  <div className="ip-item-head">
                    <strong>{st.kind === 'missing' ? it.label : title(st.modId)}</strong>
                    <small className="muted">{it.source}</small>
                  </div>
                  <div className="ip-item-state">
                    <span className={st.kind === 'missing' ? 'bad' : 'warn'}>
                      {st.kind === 'missing' ? t('depStateMissing') : st.kind === 'disabled' ? t('depStateDisabled') : t('depStateInstalled')}
                    </span>
                    <div className="ip-actions">
                      {st.kind === 'disabled' && (
                        <Button size="sm" icon="check" variant="primary" onClick={() => s().setEnabled([st.modId], true)}>
                          {t('enable')}
                        </Button>
                      )}
                      {st.kind === 'installed' && (
                        <Button size="sm" icon="plus" variant="primary" onClick={() => s().addToPlayset([st.modId], { before: open.modId })}>
                          {t('addToPlaysetBefore')}
                        </Button>
                      )}
                      {st.kind === 'missing' && subscribeButtons(st.steamId, it.label)}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          {items.some((it) => resolveDependency(it.dep, mods, playset?.mods ?? [], title).kind === 'missing') && (
            <p className="ip-help small">{t('afterSubscribeHint')}</p>
          )}
          <p className="ip-help small muted">{t('depDisclaimer')}</p>
        </>
      )
      break
    }
    case 'order': {
      head = { icon: 'sort', title: t('issueOrderTitle'), tone: 'warn' }
      const deps = (issues?.wrongOrder ?? []).map((w) => {
        const st = resolveDependency({ name: w.name, steamId: w.steamId }, mods, playset?.mods ?? [], title)
        const id = st.kind === 'missing' ? undefined : st.modId
        return { name: id ? title(id) : w.name, id, source: w.source }
      })
      const ids = deps.map((d) => d.id).filter((x): x is string => !!x)
      body = (
        <>
          <p className="ip-help">{t('issueOrderHelp', { mod: name })}</p>
          <ul className="ip-list compact">
            {deps.map((d, idx) => (
              <li key={`${d.source}-${d.id ?? d.name}-${idx}`}>
                <strong>{d.name}</strong>
                {d.id && <small className="muted"> · {t('positionOf', { n: position(d.id) })}</small>}
                <small className="muted"> · {d.source === 'workshop' ? t('depFromWorkshop') : t('depFromDescriptor')}</small>
              </li>
            ))}
          </ul>
          <p className="ip-help small">{t('thisModPosition', { n: position(open.modId) })}</p>
          <div className="ip-actions">
            {ids.length > 0 && (
              <Button size="sm" icon="bottom" variant="primary" onClick={() => s().moveAfter(open.modId, ids)}>
                {t('moveAfterDeps')}
              </Button>
            )}
            <Button size="sm" icon="link" onClick={() => s().autoSort()}>
              {t('autoSort')}
            </Button>
          </div>
          <p className="ip-help small muted">{t('depDisclaimer')}</p>
        </>
      )
      break
    }
    case 'conflicts':
      head = { icon: 'layers', title: t('issueConflictsTitle'), tone: 'info' }
      body = (
        <>
          <p className="ip-help">{t('issueConflictsHelp')}</p>
          <p className="ip-help small muted">{t('conflictDisclaimer')}</p>
          {summary && <ConflictSummary overrides={summary.overrides} overriddenBy={summary.overriddenBy} />}
          <div className="ip-actions">
            <Button size="sm" icon="alert" onClick={() => s().setView('conflicts')}>
              {t('openConflictsPage')}
            </Button>
          </div>
        </>
      )
      break
    case 'notInstalled': {
      head = { icon: 'alert', title: t('issueNotInstalledTitle'), tone: 'bad' }
      const sid = open.modId.match(/ugc_(\d+)/)?.[1]
      body = (
        <>
          <p className="ip-help">{t('notInstalledHint')}</p>
          <div className="ip-actions">
            {subscribeButtons(sid, open.modId)}
            <Button size="sm" icon="trash" variant="danger" onClick={() => s().removeFromPlayset([open.modId])}>
              {t('removeFromPlayset')}
            </Button>
          </div>
          {sid && <p className="ip-help small">{t('afterSubscribeHint')}</p>}
        </>
      )
      break
    }
    default:
      head = { icon: 'alert', title: t('issueMissingFilesTitle'), tone: 'bad' }
      body = (
        <>
          <p className="ip-help">{t('issueMissingFilesHelp')}</p>
          <p className="mono small ip-path">{mod?.path}</p>
          <div className="ip-actions">
            <Button size="sm" icon="trash" variant="danger" onClick={() => s().removeFromPlayset([open.modId])}>
              {t('removeFromPlayset')}
            </Button>
          </div>
        </>
      )
  }

  return (
    <div ref={ref} className="issue-popover" style={{ ...pos, width: WIDTH }} role="dialog" onClick={(e) => e.stopPropagation()}>
      <div className={`ip-head ${head.tone}`}>
        <Icon name={head.icon} size={15} />
        <strong>{head.title}</strong>
        <span className="ip-mod" title={name}>
          {name}
        </span>
        <button className="ip-close" onClick={onClose} aria-label={t('close')}>
          <Icon name="x" size={13} />
        </button>
      </div>
      <div className="ip-body">{body}</div>
    </div>
  )
}
