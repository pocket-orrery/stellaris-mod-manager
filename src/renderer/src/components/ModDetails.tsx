import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { summarizeConflicts, type ConflictLink } from '../../../shared/conflicts'
import { checkCompatibility } from '../../../shared/version'
import { api } from '../api'
import { formatBytes, formatCount, gameVersionOf, workshopUrl } from '../analysis'
import { bbcodeToHtml, sanitizeHtml, unwrapSteamLink } from '../html'
import { useLang, useT } from '../i18n'
import { steamLanguage, useActivePlayset, useApp, useModTitle } from '../store'
import { Icon } from './Icon'
import { Button, SourceBadge, Thumb } from './ui'

/** "Overrides X / Overridden by Y" chips with an expandable per-file list. */
export function ConflictSummary({ overrides, overriddenBy }: { overrides: ConflictLink[]; overriddenBy: ConflictLink[] }) {
  const t = useT()
  const title = useModTitle()
  const [open, setOpen] = useState(false)
  if (!overrides.length && !overriddenBy.length) return null
  const row = (label: string, links: ConflictLink[], cls: string) =>
    links.length > 0 && (
      <div className="cs-row">
        <span className={`cs-label ${cls}`}>{label}</span>
        <div className="cs-chips">
          {links.map((l) => (
            <span key={l.modId} className={`chip chip-${cls}`} title={t('filesCount', { n: l.files.length })}>
              {title(l.modId)}
              <small>{l.files.length}</small>
            </span>
          ))}
        </div>
      </div>
    )
  return (
    <div className="conflict-summary">
      {row(t('overridesMods'), overrides, 'win')}
      {row(t('overriddenByMods'), overriddenBy, 'lose')}
      <button className="link-btn" onClick={() => setOpen(!open)}>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={12} />
        {open ? t('hideDetails') : t('showDetails')}
      </button>
      {open && (
        <div className="cs-files">
          {[...overrides.map((l) => [l, true] as const), ...overriddenBy.map((l) => [l, false] as const)].map(([l, win]) => (
            <div key={`${win}-${l.modId}`} className="cs-group">
              <div className={win ? 'good' : 'bad'}>
                {win ? '▶ ' : '◀ '}
                {title(l.modId)}
              </div>
              <ul>
                {l.files.map((f) => (
                  <li key={f} className="mono">
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function WorkshopDescription({ steamId }: { steamId: string }) {
  const t = useT()
  const lang = useLang()
  const info = useApp((s) => s.workshop[steamId])
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const steamLang = steamLanguage(lang)
  const loc = info?.localized?.[steamLang]

  useEffect(() => {
    setExpanded(false)
    if (useApp.getState().workshop[steamId]?.localized?.[steamLang]) return
    setLoading(true)
    void useApp
      .getState()
      .refreshWorkshop({ ids: [steamId] })
      .finally(() => setLoading(false))
  }, [steamId, steamLang])

  const html = useMemo(() => {
    if (loc?.descriptionHtml) return sanitizeHtml(loc.descriptionHtml)
    if (info?.descriptionBBCode) return bbcodeToHtml(info.descriptionBBCode)
    return ''
  }, [loc, info])

  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const check = () => setOverflowing(el.scrollHeight > el.clientHeight + 4)
    check()
    // Images load later and change the height.
    const imgs = [...el.querySelectorAll('img')]
    imgs.forEach((i) => i.addEventListener('load', check))
    return () => imgs.forEach((i) => i.removeEventListener('load', check))
  }, [html])

  const onClick = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a')
    if (!a) return
    e.preventDefault()
    const href = a.getAttribute('href')
    if (href) void api.openExternal(unwrapSteamLink(href))
  }

  return (
    <section className="ws-desc">
      <h4>
        <Icon name="globe" size={13} /> {t('workshopDescription')}
      </h4>
      {html ? (
        <>
          <div
            ref={boxRef}
            className={`ws-html ${expanded ? 'expanded' : ''} ${overflowing && !expanded ? 'clipped' : ''}`}
            onClick={onClick}
            dangerouslySetInnerHTML={{ __html: html }}
          />
          {(overflowing || expanded) && (
            <button className="link-btn" onClick={() => setExpanded(!expanded)}>
              <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={12} />
              {expanded ? t('showLess') : t('showMore')}
            </button>
          )}
        </>
      ) : loading ? (
        <p className="muted small">
          <span className="mini-spinner" /> {t('workshopLoading')}
        </p>
      ) : info?.error && !info.error.startsWith('result:') ? (
        <p className="muted small">{t('workshopUnavailable')}</p>
      ) : (
        <p className="muted small">{t('noWorkshopDescription')}</p>
      )}
    </section>
  )
}

export function ModDetails({ modId }: { modId: string | null }) {
  const t = useT()
  const lang = useLang()
  const title = useModTitle()
  const mod = useApp((s) => (modId ? s.modsById.get(modId) : undefined))
  const modsById = useApp((s) => s.modsById)
  const playsets = useApp((s) => s.app.playsets)
  const env = useApp((s) => s.env)
  const workshopOn = useApp((s) => s.app.settings.workshopInfo)
  const ws = useApp((s) => (mod?.remoteFileId ? s.workshop[mod.remoteFileId] : undefined))
  const playset = useActivePlayset()
  const conflicts = useApp((s) => s.conflicts)
  const switchPlayset = useApp((s) => s.switchPlayset)
  const summary = useMemo(
    () => (modId ? summarizeConflicts(conflicts?.report.files ?? []).find((x) => x.modId === modId) : undefined),
    [conflicts, modId]
  )

  if (!modId) return <div className="details-empty">{t('noModSelected')}</div>

  if (!mod) {
    return (
      <div className="details">
        <div className="details-hero">
          <Thumb size="100%" className="hero-img" />
        </div>
        <h3>{modId}</h3>
        <span className="badge badge-bad">{t('notInstalled')}</span>
        <p className="muted">{t('notInstalledHint')}</p>
        {/ugc_(\d+)/.test(modId) && (
          <Button icon="external" onClick={() => api.openExternal(workshopUrl(modId.match(/ugc_(\d+)/)![1]))}>
            {t('openWorkshop')}
          </Button>
        )}
      </div>
    )
  }

  const isSteam = mod.source === 'steam' && !!mod.remoteFileId
  const displayTitle = title(mod.id)
  const compat = checkCompatibility(mod.supportedVersion, gameVersionOf(env))
  const order = playset?.mods.filter((m) => m.enabled).map((m) => m.modId) ?? []
  const myIndex = order.indexOf(mod.id)
  const nameIndex = new Map(order.map((id, i) => [modsById.get(id)?.name.trim().toLowerCase() ?? id, i]))
  const steamIndex = new Map<string, number>()
  order.forEach((id, i) => {
    const sid = modsById.get(id)?.remoteFileId
    if (sid && !steamIndex.has(sid)) steamIndex.set(sid, i)
  })
  const modsBySteamId = new Map<string, typeof mod>()
  for (const m of modsById.values()) {
    if (m.remoteFileId && !modsBySteamId.has(m.remoteFileId)) modsBySteamId.set(m.remoteFileId, m)
  }
  const descDeps = mod.dependencies.map((d) => {
    const i = nameIndex.get(d.trim().toLowerCase())
    return { key: `desc:${d}`, label: i !== undefined ? title(order[i]) : d, index: i, fromWorkshop: false }
  })
  const descNames = new Set(mod.dependencies.map((d) => d.trim().toLowerCase()))
  const wsDeps = (workshopOn && isSteam ? (ws?.requiredItems ?? []) : [])
    .filter((r) => {
      if (r.id === mod.remoteFileId || descNames.has(r.title.trim().toLowerCase())) return false
      const inst = modsBySteamId.get(r.id)
      return !(inst && descNames.has(inst.name.trim().toLowerCase()))
    })
    .map((r) => {
      const inst = modsBySteamId.get(r.id)
      return { key: `ws:${r.id}`, label: inst ? title(inst.id) : r.title, index: steamIndex.get(r.id), fromWorkshop: true }
    })
  const depItems = [...descDeps, ...wsDeps]
  const used = playsets.filter((p) => p.mods.some((m) => m.modId === mod.id))
  const dateFmt = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' })
  const preview = workshopOn && isSteam ? ws?.previewUrl : undefined

  return (
    <div className="details">
      <div className="details-hero">
        <Thumb mod={mod} size="100%" src={preview} className="hero-img" />
      </div>
      <h3 className="details-name" title={displayTitle}>
        {displayTitle}
      </h3>
      {displayTitle !== mod.name && (
        <div className="muted small original-name">
          {t('originalName')}: {mod.name}
        </div>
      )}
      <div className="row-meta details-meta">
        <SourceBadge mod={mod} />
        {mod.version && <span>v{mod.version.replace(/^v/i, '')}</span>}
        {workshopOn && ws?.subscriptions ? <span>· {t('subscribers', { n: formatCount(ws.subscriptions, lang) })}</span> : null}
      </div>

      <div className="details-actions">
        {!mod.missingFiles && (
          <Button icon="folder" size="sm" onClick={() => api.openPath(mod.path)}>
            {t('openFolder')}
          </Button>
        )}
        {isSteam && (
          <>
            <Button icon="external" size="sm" onClick={() => api.openExternal(workshopUrl(mod.remoteFileId!))}>
              {t('openWorkshop')}
            </Button>
            <Button icon="link" size="sm" title={t('openInSteam')} onClick={() => api.openExternal(`steam://url/CommunityFilePage/${mod.remoteFileId}`)} />
          </>
        )}
      </div>

      <dl className="kv">
        <dt>{t('supportedVersion')}</dt>
        <dd>
          <span className={compat === 'mismatch' ? 'bad' : compat === 'ok' ? 'good' : ''}>{mod.supportedVersion || t('unknown')}</span>
        </dd>
        {mod.tags.length > 0 && (
          <>
            <dt>{t('tags')}</dt>
            <dd className="tags">
              {mod.tags.map((tag) => (
                <span key={tag} className="tag">
                  {tag}
                </span>
              ))}
            </dd>
          </>
        )}
        <dt>{t('dependencies')}</dt>
        <dd>
          {depItems.length === 0 ? (
            <span className="muted">{t('noDependencies')}</span>
          ) : (
            <>
              <ul className="deps">
                {depItems.map((d, idx) => {
                  const state = d.index === undefined ? 'missing' : myIndex !== -1 && d.index > myIndex ? 'later' : 'ok'
                  return (
                    <li key={`${d.key}-${idx}`} className={`dep dep-${state}`}>
                      <Icon name={state === 'ok' ? 'check' : 'alert'} size={12} />
                      <span>{d.label}</span>
                      {d.fromWorkshop && <small className="dep-src">{t('depWorkshopTag')}</small>}
                      <small>{state === 'ok' ? t('depFound') : state === 'later' ? t('depLater') : t('depMissing')}</small>
                    </li>
                  )
                })}
              </ul>
              <p className="muted small dep-note">{t('depDisclaimer')}</p>
            </>
          )}
        </dd>
        {summary && (
          <>
            <dt>{t('navConflicts')}</dt>
            <dd>
              <ConflictSummary overrides={summary.overrides} overriddenBy={summary.overriddenBy} />
            </dd>
          </>
        )}
        {mod.remoteFileId && (
          <>
            <dt>{t('workshopId')}</dt>
            <dd className="mono">{mod.remoteFileId}</dd>
          </>
        )}
        {workshopOn && ws?.timeUpdated ? (
          <>
            <dt>{t('workshopUpdated')}</dt>
            <dd>{dateFmt.format(ws.timeUpdated * 1000)}</dd>
          </>
        ) : mod.updatedAt ? (
          <>
            <dt>{t('lastUpdated')}</dt>
            <dd>{dateFmt.format(mod.updatedAt)}</dd>
          </>
        ) : null}
        {workshopOn && ws?.fileSize ? (
          <>
            <dt>{t('fileSize')}</dt>
            <dd>{formatBytes(ws.fileSize)}</dd>
          </>
        ) : null}
        <dt>{t('registryId')}</dt>
        <dd className="mono">{mod.id}</dd>
        <dt>{t('folder')}</dt>
        <dd className="mono path" title={mod.path}>
          {mod.path || '—'}
        </dd>
        <dt>{t('usedInPlaysets')}</dt>
        <dd>
          {used.length === 0 ? (
            <span className="muted">{t('notUsed')}</span>
          ) : (
            <div className="tags">
              {used.map((p) => (
                <button key={p.id} className={`tag tag-link ${p.id === playset?.id ? 'on' : ''}`} onClick={() => void switchPlayset(p.id)}>
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </dd>
      </dl>

      {workshopOn && isSteam && <WorkshopDescription steamId={mod.remoteFileId!} />}
    </div>
  )
}
