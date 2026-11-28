import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { formatShortcut, matchesShortcut, type Density, type ModInfo, type PlaysetEntry } from '../../../shared/types'
import { api } from '../api'
import { gameVersionOf, hasIssue, matchesSearch, ROW_THUMB, usePlaysetAnalysis, workshopUrl, type ModIssues } from '../analysis'
import { useT, type Translate } from '../i18n'
import { isDirty, useActivePlayset, useApp, useModTitle } from '../store'
import { AddModsPanel } from './AddModsPanel'
import { IssueBadge, issueBadges, IssuePopover, type IssueKind, type OpenIssue } from './IssuePopover'
import { Icon } from './Icon'
import { ModDetails } from './ModDetails'
import { SidePanel } from './SidePanel'
import { Button, ContextMenu, DensityToggle, EmptyState, Menu, SearchBox, Segmented, SourceBadge, Thumb, type MenuItem } from './ui'

type Filter = 'all' | 'enabled' | 'disabled' | 'issues'

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color'])
function isTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type.toLowerCase())
  return false
}

/** Prominent notice shown while the active playset has unsaved changes. */
export function UnsavedBanner() {
  const t = useT()
  const playset = useActivePlayset()
  const busy = useApp((s) => s.busy)
  const env = useApp((s) => s.env)
  const launcherSync = useApp((s) => s.app.settings.launcherSync)
  const s = useApp.getState
  if (!playset) return null
  if (isDirty(playset)) {
    const never = playset.savedMods == null
    return (
      <div className="unsaved-banner" role="alert">
        <Icon name="alert" size={20} />
        <div className="ub-text">
          <strong>{t('unsavedBannerTitle')}</strong>
          <span>{never ? t('unsavedNewBody') : t('unsavedBannerBody')}</span>
        </div>
        {!never && (
          <Button variant="ghost" onClick={() => s().discardChanges()} disabled={!!busy}>
            {t('discard')}
          </Button>
        )}
        <Button variant="save" icon="check" onClick={() => s().saveActive()} disabled={!!busy}>
          {busy === 'save' ? t('saving') : t('save')}
        </Button>
      </div>
    )
  }
  if (playset.launcherPending && launcherSync && env?.launcherDbExists) {
    return (
      <div className="hint-bar hint-row">
        <span>{t('launcherPendingNote')}</span>
        <Button size="sm" icon="refresh" onClick={() => s().exportToLauncher(playset.id)}>
          {t('retry')}
        </Button>
      </div>
    )
  }
  return null
}

export function PlaysetView() {
  const t = useT()
  const playset = useActivePlayset()
  const modsById = useApp((s) => s.modsById)
  const selection = useApp((s) => s.selection)
  const focused = useApp((s) => s.focused)
  const showAdd = useApp((s) => s.showAdd)
  const history = useApp((s) => (playset ? s.history[playset.id] : undefined))
  const conflicts = useApp((s) => s.conflicts)
  const busy = useApp((s) => s.busy)
  const density = useApp((s) => s.app.settings.density)
  const shortcuts = useApp((s) => s.app.settings.shortcuts)
  const env = useApp((s) => s.env)
  const title = useModTitle()
  const s = useApp.getState
  const analysis = usePlaysetAnalysis()
  const allMods = useApp((s) => s.mods)
  // Dependency names in descriptors are original mod names; show them with display titles.
  const depTitle = useMemo(() => {
    const byName = new Map(allMods.map((m) => [m.name.trim().toLowerCase(), title(m.id)]))
    const bySteam = new Map(allMods.filter((m) => m.remoteFileId).map((m) => [m.remoteFileId!, title(m.id)]))
    return (dep: { name: string; steamId?: string }) =>
      (dep.steamId ? bySteam.get(dep.steamId) : undefined) ?? byName.get(dep.name.trim().toLowerCase()) ?? dep.name
  }, [allMods, title])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [dragId, setDragId] = useState<string | null>(null)
  const [openIssue, setOpenIssue] = useState<OpenIssue | null>(null)
  const [ctx, setCtx] = useState<{ x: number; y: number; modId: string } | null>(null)
  const closeCtx = useCallback(() => setCtx(null), [])
  const closeIssue = useCallback(() => setOpenIssue(null), [])
  const onOpenIssue = useCallback((modId: string, kind: IssueKind, rect: DOMRect) => setOpenIssue({ modId, kind, rect }), [])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const entries = playset?.mods ?? []
  const order = useMemo(() => entries.map((e) => e.modId), [entries])
  const positions = useMemo(() => {
    const map = new Map<string, number>()
    let n = 0
    for (const e of entries) map.set(e.modId, e.enabled ? ++n : 0)
    return map
  }, [entries])

  const visible = useMemo(
    () =>
      entries.filter((e) => {
        const m = modsById.get(e.modId)
        if (!matchesSearch(m, e.modId, query, title(e.modId))) return false
        if (filter === 'enabled') return e.enabled
        if (filter === 'disabled') return !e.enabled
        if (filter === 'issues') return hasIssue(analysis.get(e.modId), m)
        return true
      }),
    [entries, modsById, query, filter, analysis, title]
  )
  const visibleIds = useMemo(() => visible.map((e) => e.modId), [visible])
  const filtering = !!query || filter !== 'all'
  const selected = selection.filter((id) => order.includes(id))
  const sel = selected.length ? selected : focused && order.includes(focused) ? [focused] : []
  const issueCount = entries.filter((e) => hasIssue(analysis.get(e.modId), modsById.get(e.modId))).length
  const enabledCount = entries.filter((e) => e.enabled).length
  // Close the popover once the problem it describes is gone (e.g. after "Enable").
  useEffect(() => {
    if (!openIssue) return
    const still = issueBadges(modsById.get(openIssue.modId), analysis.get(openIssue.modId), gameVersionOf(env), t, depTitle).some((b) => b.kind === openIssue.kind)
    if (!still) setOpenIssue(null)
  }, [analysis, openIssue, modsById, env, t, depTitle])
  const conflictsStale = conflicts && conflicts.orderKey !== entries.filter((e) => e.enabled && modsById.has(e.modId)).map((e) => e.modId).join('|')
  const keyHandlerRef = useRef<(e: globalThis.KeyboardEvent) => void>(() => {})
  useEffect(() => {
    const fn = (e: globalThis.KeyboardEvent) => keyHandlerRef.current(e)
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [])
  keyHandlerRef.current = () => {}

  if (!playset) {
    return (
      <EmptyState icon="layers" title={t('noPlaysetTitle')} body={t('noPlaysetBody')}>
        <Button variant="primary" icon="plus" onClick={() => s().createPlayset(t('defaultPlaysetName'))}>
          {t('newPlayset')}
        </Button>
      </EmptyState>
    )
  }

  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id)
    setDragId(id)
    if (!selection.includes(id)) s().select(id, 'single', visibleIds)
  }

  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null)
    const activeId = String(e.active.id)
    const overId = e.over ? String(e.over.id) : null
    if (!overId || overId === activeId) return
    const moving = selection.includes(activeId) && selection.length > 1 ? order.filter((id) => selection.includes(id)) : [activeId]
    if (moving.includes(overId)) return
    const rest = order.filter((id) => !moving.includes(id))
    const overRestIndex = rest.indexOf(overId)
    const movingDown = order.indexOf(activeId) < order.indexOf(overId)
    s().moveTo(moving, movingDown ? overRestIndex + 1 : overRestIndex)
  }

  const onRowClick = (id: string, ev: MouseEvent) => {
    s().select(id, ev.shiftKey ? 'range' : ev.ctrlKey || ev.metaKey ? 'toggle' : 'single', visibleIds)
  }

  const moveToPrompt = async (ids: string[]) => {
    const v = await s().prompt({ title: t('moveTo'), label: t('moveToPrompt', { max: order.length }), value: String(order.indexOf(ids[0]) + 1) })
    const n = v ? parseInt(v, 10) : NaN
    if (Number.isFinite(n)) s().moveTo(ids, Math.max(0, n - 1))
  }

  const removeSel = async (ids: string[]) => {
    if (ids.length > 1) {
      const ok = await s().confirm({ title: t('remove'), message: t('removeConfirm', { n: ids.length }), danger: true, okLabel: t('remove') })
      if (!ok) return
    }
    s().removeFromPlayset(ids)
  }

  keyHandlerRef.current = (e) => {
    if (!shortcuts.enabled || e.defaultPrevented) return
    if (s().dialog || ctx || openIssue || document.querySelector('[role="menu"], [role="dialog"], .issue-popover')) return
    if (isTextInput(e.target)) return
    if (
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey &&
      (e.key === ' ' || e.key === 'Enter') &&
      e.target instanceof Element &&
      e.target.closest('button, input, a[href], summary, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="radio"]')
    ) {
      return
    }
    const b = shortcuts.bindings
    if (matchesShortcut(e, b.save)) {
      e.preventDefault()
      void s().saveActive()
    } else if (matchesShortcut(e, b.undo)) {
      e.preventDefault()
      s().undo()
    } else if (matchesShortcut(e, b.redo)) {
      e.preventDefault()
      s().redo()
    } else if (matchesShortcut(e, b.selectAll)) {
      e.preventDefault()
      s().setSelection(visibleIds)
    } else if (sel.length && matchesShortcut(e, b.remove)) {
      e.preventDefault()
      void removeSel(sel)
    } else if (sel.length && matchesShortcut(e, b.toggleEnabled)) {
      e.preventDefault()
      const anyDisabled = entries.some((x) => sel.includes(x.modId) && !x.enabled)
      s().setEnabled(sel, anyDisabled)
    } else if (sel.length && !filtering && matchesShortcut(e, b.moveUp)) {
      e.preventDefault()
      s().moveBy(sel, -1)
      s().scrollToFocused()
    } else if (sel.length && !filtering && matchesShortcut(e, b.moveDown)) {
      e.preventDefault()
      s().moveBy(sel, 1)
      s().scrollToFocused()
    } else if (matchesShortcut(e, b.clearSelection)) {
      e.preventDefault()
      s().setSelection([])
    } else if (
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
      visibleIds.length &&
      !(e.target instanceof HTMLElement && e.target.closest('.side-panel'))
    ) {
      e.preventDefault()
      const cur = focused ? visibleIds.indexOf(focused) : -1
      const next = visibleIds[Math.max(0, Math.min(visibleIds.length - 1, cur + (e.key === 'ArrowUp' ? -1 : 1)))]
      s().select(next, e.shiftKey ? 'range' : 'single', visibleIds)
      document.getElementById(`row-${next}`)?.scrollIntoView({ block: 'nearest' })
    }
  }

  const rowMenu = (id: string): (MenuItem | 'sep')[] => {
    const ids = selection.includes(id) ? selected : [id]
    const m = modsById.get(id)
    const anyDisabled = entries.some((x) => ids.includes(x.modId) && !x.enabled)
    return [
      anyDisabled
        ? { label: t('enable'), icon: 'check' as const, onClick: () => s().setEnabled(ids, true) }
        : { label: t('disable'), icon: 'x' as const, onClick: () => s().setEnabled(ids, false) },
      'sep' as const,
      { label: t('moveTop'), icon: 'top' as const, disabled: filtering, onClick: () => s().moveTo(ids, 0) },
      { label: t('moveBottom'), icon: 'bottom' as const, disabled: filtering, onClick: () => s().moveTo(ids, order.length) },
      { label: t('moveTo'), icon: 'sort' as const, disabled: filtering, onClick: () => moveToPrompt(ids) },
      'sep' as const,
      { label: t('openFolder'), icon: 'folder' as const, disabled: ids.length > 1 || !m || m.missingFiles, onClick: () => m && api.openPath(m.path) },
      {
        label: t('openWorkshop'),
        icon: 'external' as const,
        disabled: ids.length > 1 || !m?.remoteFileId || m.source !== 'steam',
        onClick: () => m?.remoteFileId && api.openExternal(workshopUrl(m.remoteFileId))
      },
      'sep' as const,
      { label: t('remove'), icon: 'trash' as const, danger: true, onClick: () => removeSel(ids) }
    ]
  }

  const onRowContextMenu = (id: string, e: MouseEvent) => {
    e.preventDefault()
    if (!selection.includes(id)) s().select(id, 'single', visibleIds)
    setCtx({ x: e.clientX, y: e.clientY, modId: id })
  }

  const dragCount = dragId && selection.includes(dragId) ? selection.length : 1

  return (
    <div className={`playset-view ${showAdd ? 'with-add' : ''}`}>
      <section className="main-col">
        <div className="view-head">
          <div>
            <h2>{playset.name}</h2>
            <p className="muted">
              {t('modsCount', { enabled: enabledCount, total: entries.length })} · {t('loadOrderHint')}
            </p>
          </div>
          <div className="head-actions">
            <Button icon="search" onClick={() => s().analyzeConflicts()} disabled={busy === 'conflicts' || !enabledCount}>
              {busy === 'conflicts' ? t('analyzing') : t('analyzeConflicts')}
            </Button>
            <Button icon="plus" variant={showAdd ? 'default' : 'primary'} onClick={() => s().setShowAdd(!showAdd)}>
              {showAdd ? t('hideAddMods') : t('addMods')}
            </Button>
          </div>
        </div>

        <UnsavedBanner />

        <div className="toolbar">
          <SearchBox value={query} onChange={setQuery} placeholder={t('searchPlaceholder')} />
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: t('filterAll'), count: entries.length },
              { value: 'enabled', label: t('filterEnabled'), count: enabledCount },
              { value: 'disabled', label: t('filterDisabled'), count: entries.length - enabledCount },
              { value: 'issues', label: t('filterIssues'), count: issueCount }
            ]}
          />
          <div className="toolbar-spacer" />
          <DensityToggle />
          <Button
            icon="undo"
            title={shortcuts.enabled && shortcuts.bindings.undo ? `${t('undo')} (${formatShortcut(shortcuts.bindings.undo)})` : t('undo')}
            disabled={!history?.past.length}
            onClick={() => s().undo()}
            variant="ghost"
          />
          <Button
            icon="redo"
            title={shortcuts.enabled && shortcuts.bindings.redo ? `${t('redo')} (${formatShortcut(shortcuts.bindings.redo)})` : t('redo')}
            disabled={!history?.future.length}
            onClick={() => s().redo()}
            variant="ghost"
          />
          <Menu
            icon="sort"
            label={t('sortMenu')}
            items={[
              { label: t('autoSort'), icon: 'link', onClick: () => s().autoSort() },
              { label: t('sortByName'), icon: 'sort', onClick: () => s().sortByName() },
              'sep',
              { label: t('enableAll'), icon: 'check', onClick: () => s().setEnabled(order, true) },
              { label: t('disableAll'), icon: 'x', onClick: () => s().setEnabled(order, false) }
            ]}
          />
        </div>

        {selected.length > 1 && (
          <div className="selection-bar">
            <strong>{t('selectedCount', { n: selected.length })}</strong>
            <Button size="sm" icon="check" onClick={() => s().setEnabled(selected, true)}>
              {t('enable')}
            </Button>
            <Button size="sm" icon="x" onClick={() => s().setEnabled(selected, false)}>
              {t('disable')}
            </Button>
            <Button size="sm" icon="top" disabled={filtering} onClick={() => s().moveTo(selected, 0)}>
              {t('moveTop')}
            </Button>
            <Button size="sm" icon="bottom" disabled={filtering} onClick={() => s().moveTo(selected, order.length)}>
              {t('moveBottom')}
            </Button>
            <Button size="sm" icon="sort" disabled={filtering} onClick={() => moveToPrompt(selected)}>
              {t('moveTo')}
            </Button>
            <Button size="sm" icon="trash" variant="danger" onClick={() => removeSel(selected)}>
              {t('remove')}
            </Button>
            <div className="toolbar-spacer" />
            <Button size="sm" variant="ghost" onClick={() => s().setSelection([])}>
              {t('clearSelection')}
            </Button>
          </div>
        )}

        {filtering && visible.length > 0 && <div className="hint-bar">{t('dragDisabledWhileFiltering')}</div>}
        {conflictsStale && <div className="hint-bar">{t('conflictsStale')}</div>}

        {entries.length === 0 ? (
          <EmptyState icon="layers" title={t('emptyPlaysetTitle')} body={t('emptyPlaysetBody')}>
            <Button variant="primary" icon="plus" onClick={() => s().setShowAdd(true)}>
              {t('addMods')}
            </Button>
            <Button icon="download" onClick={() => s().importPlaysetFile()}>
              {t('importPlaysetFile')}
            </Button>
          </EmptyState>
        ) : visible.length === 0 ? (
          <div className="empty-small">{t('noModsFound')}</div>
        ) : (
          <div className="mod-list" tabIndex={0} role="listbox" aria-multiselectable="true">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}>
              <SortableContext items={visibleIds} strategy={verticalListSortingStrategy}>
                {visible.map((e) => (
                  <ModRow
                    key={e.modId}
                    entry={e}
                    mod={modsById.get(e.modId)}
                    title={title(e.modId)}
                    position={positions.get(e.modId) ?? 0}
                    issues={analysis.get(e.modId)}
                    selected={selection.includes(e.modId)}
                    focused={focused === e.modId}
                    dragDisabled={filtering}
                    dimmed={!!dragId && dragId !== e.modId && selection.includes(dragId) && selection.includes(e.modId)}
                    gameVersion={gameVersionOf(env)}
                    density={density}
                    t={t}
                    onClick={onRowClick}
                    onToggle={(id, v) => s().setEnabled(selection.includes(id) ? selected : [id], v)}
                    menu={rowMenu}
                    onIssue={onOpenIssue}
                    depTitle={depTitle}
                    onContextMenu={onRowContextMenu}
                  />
                ))}
              </SortableContext>
              <DragOverlay dropAnimation={null}>
                {dragId ? (
                  <div className="drag-overlay">
                    <Thumb mod={modsById.get(dragId)} size={28} />
                    <span>{dragCount > 1 ? t('dropHere', { n: dragCount }) : title(dragId)}</span>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
          </div>
        )}
      </section>

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={rowMenu(ctx.modId)} onClose={closeCtx} />}
      {openIssue && <IssuePopover open={openIssue} issues={analysis.get(openIssue.modId)} gameVersion={gameVersionOf(env)} onClose={closeIssue} />}

      <SidePanel>{showAdd ? <AddModsPanel /> : <ModDetails modId={focused && order.includes(focused) ? focused : null} />}</SidePanel>
    </div>
  )
}

interface RowProps {
  entry: PlaysetEntry
  mod: ModInfo | undefined
  title: string
  position: number
  issues: ModIssues | undefined
  selected: boolean
  focused: boolean
  dragDisabled: boolean
  dimmed: boolean
  gameVersion: string
  density: Density
  t: Translate
  onClick: (id: string, e: MouseEvent) => void
  onToggle: (id: string, enabled: boolean) => void
  menu: (id: string) => Parameters<typeof Menu>[0]['items']
  onIssue: (modId: string, kind: IssueKind, rect: DOMRect) => void
  depTitle: (dep: { name: string; steamId?: string }) => string
  onContextMenu: (id: string, e: MouseEvent) => void
}

const ModRow = memo(function ModRow({ entry, mod, title, position, issues, selected, focused, dragDisabled, dimmed, gameVersion, density, t, onClick, onToggle, menu, onIssue, depTitle, onContextMenu }: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: entry.modId, disabled: dragDisabled })
  const style = { transform: CSS.Translate.toString(transform), transition }
  return (
    <div
      ref={setNodeRef}
      id={`row-${entry.modId}`}
      style={style}
      className={`mod-row ${entry.enabled ? '' : 'disabled'} ${selected ? 'selected' : ''} ${focused ? 'focused' : ''} ${isDragging || dimmed ? 'dragging' : ''}`}
      role="option"
      aria-selected={selected}
      onClick={(e) => onClick(entry.modId, e)}
      onContextMenu={(e) => onContextMenu(entry.modId, e)}
    >
      <span className={`grip ${dragDisabled ? 'off' : ''}`} {...attributes} {...listeners} onClick={(e) => e.stopPropagation()}>
        <Icon name="grip" size={14} />
      </span>
      <span className="pos">{entry.enabled ? position : '–'}</span>
      <input
        type="checkbox"
        className="toggle"
        checked={entry.enabled}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onToggle(entry.modId, e.target.checked)}
        aria-label={entry.enabled ? t('disable') : t('enable')}
      />
      <Thumb mod={mod} size={ROW_THUMB[density]} />
      <div className="row-main">
        <div className="row-name" title={title}>
          {title}
        </div>
        <div className="row-meta">
          <SourceBadge mod={mod} />
          {mod?.version && <span>v{mod.version.replace(/^v/i, '')}</span>}
          {mod?.supportedVersion && <span className="muted">· {mod.supportedVersion}</span>}
          {mod?.tags.slice(0, density === 'large' ? 6 : 3).map((tag) => (
            <span key={tag} className="tag tag-sm">
              {tag}
            </span>
          ))}
        </div>
      </div>
      <div className="row-badges">
        {mod?.isArchive && <span className="badge">{t('badgeArchive')}</span>}
        {issueBadges(mod, issues, gameVersion, t, depTitle).map((def) => (
          <IssueBadge key={def.kind} def={def} onOpen={(kind, rect) => onIssue(entry.modId, kind, rect)} />
        ))}
      </div>
      <div className="row-menu" onClick={(e) => e.stopPropagation()}>
        <Menu items={menu(entry.modId)} />
      </div>
    </div>
  )
})
