import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { Density, ModInfo } from '../../../shared/types'
import { api } from '../api'
import { useT } from '../i18n'
import { useApp } from '../store'
import { Icon, type IconName } from './Icon'

export function Button({
  icon,
  children,
  variant = 'default',
  title,
  disabled,
  onClick,
  className = '',
  size
}: {
  icon?: IconName
  children?: ReactNode
  variant?: 'default' | 'primary' | 'ghost' | 'danger' | 'play' | 'save'
  title?: string
  disabled?: boolean
  onClick?: () => void
  className?: string
  size?: 'sm'
}) {
  return (
    <button
      type="button"
      className={`btn btn-${variant} ${size === 'sm' ? 'btn-sm' : ''} ${children ? '' : 'btn-icon'} ${className}`}
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 14 : 16} />}
      {children && <span>{children}</span>}
    </button>
  )
}

export interface MenuItem {
  label: string
  icon?: IconName
  danger?: boolean
  disabled?: boolean
  onClick: () => void
}

/** A button that opens a small dropdown menu. */
export function Menu({
  items,
  label,
  icon = 'more',
  title,
  align = 'right'
}: {
  items: (MenuItem | 'sep')[]
  label?: string
  icon?: IconName
  title?: string
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div className="menu-wrap" ref={ref}>
      <Button icon={icon} title={title} onClick={() => setOpen((o) => !o)} variant="ghost">
        {label}
      </Button>
      {open && (
        <div className={`menu menu-${align}`} role="menu">
          <MenuItems items={items} onPick={() => setOpen(false)} />
        </div>
      )}
    </div>
  )
}

function MenuItems({ items, onPick }: { items: (MenuItem | 'sep')[]; onPick: () => void }) {
  return (
    <>
      {items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="menu-sep" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={`menu-item ${it.danger ? 'danger' : ''}`}
            disabled={it.disabled}
            onClick={() => {
              onPick()
              it.onClick()
            }}
          >
            {it.icon ? <Icon name={it.icon} size={14} /> : <span style={{ width: 14 }} />}
            {it.label}
          </button>
        )
      )}
    </>
  )
}

/** Right-click menu shown at the cursor; flips inward near the window edges. */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: (MenuItem | 'sep')[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8))
    })
  }, [x, y])
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onClose, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('blur', onClose)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onClose, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])
  return (
    <div ref={ref} className="menu menu-context" style={pos} role="menu" onContextMenu={(e) => e.preventDefault()}>
      <MenuItems items={items} onPick={onClose} />
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="search">
      <Icon name="search" size={14} />
      <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
      {value && (
        <button className="search-clear" onClick={() => onChange('')} aria-label="clear">
          <Icon name="x" size={12} />
        </button>
      )}
    </label>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange
}: {
  value: T
  options: { value: T; label: string; count?: number }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && <span className="seg-count">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Thumb({ mod, size = 36, src, className = '' }: { mod?: ModInfo; size?: number | '100%'; src?: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  const [srcFailed, setSrcFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
    setSrcFailed(false)
  }, [mod?.id, src])
  const px = size === '100%' ? undefined : size
  const letters = (mod?.name ?? '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase()
  const style = size === '100%' ? undefined : { width: px, height: px }
  if (src && !srcFailed) {
    return <img className={`thumb ${className}`} src={src} style={style} loading="lazy" alt="" onError={() => setSrcFailed(true)} />
  }
  if (!mod?.picture || failed) {
    return (
      <div className={`thumb thumb-empty ${className}`} style={{ ...style, fontSize: px ? px * 0.36 : 48 }}>
        {letters}
      </div>
    )
  }
  return <img className={`thumb ${className}`} src={api.imageUrl(mod.picture)} style={style} loading="lazy" alt="" onError={() => setFailed(true)} />
}

/** Small / medium / large row size switch. */
export function DensityToggle({ showLabel = true }: { showLabel?: boolean }) {
  const t = useT()
  const density = useApp((s) => s.app.settings.density)
  const setDensity = useApp((s) => s.setDensity)
  return (
    <div className="density">
      {showLabel && <span className="density-label">{t('density')}</span>}
      <Segmented<Density>
        value={density}
        onChange={setDensity}
        options={[
          { value: 'small', label: t('densitySmall') },
          { value: 'medium', label: t('densityMedium') },
          { value: 'large', label: t('densityLarge') }
        ]}
      />
    </div>
  )
}

/**
 * Vertical drag handle that resizes a neighbouring panel. `direction` is +1 when dragging right
 * makes the panel wider (left-hand panels) and -1 for right-hand panels.
 */
export function Resizer({
  value,
  min,
  max,
  direction,
  cssVar,
  onCommit,
  onReset,
  title
}: {
  value: number
  min: number
  max: number
  direction: 1 | -1
  cssVar: string
  onCommit: (v: number) => void
  onReset: () => void
  title: string
}) {
  const [dragging, setDragging] = useState(false)
  const start = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const x0 = e.clientX
    let v = value
    setDragging(true)
    const move = (ev: PointerEvent) => {
      v = Math.round(Math.min(max, Math.max(min, value + (ev.clientX - x0) * direction)))
      document.documentElement.style.setProperty(cssVar, `${v}px`)
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      setDragging(false)
      onCommit(v)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  return (
    <div
      className={`resizer ${dragging ? 'dragging' : ''}`}
      role="separator"
      aria-orientation="vertical"
      title={title}
      onPointerDown={start}
      onDoubleClick={onReset}
    />
  )
}

export function SourceBadge({ mod }: { mod?: ModInfo }) {
  const t = useT()
  if (!mod) return null
  const label = mod.source === 'steam' ? t('sourceSteam') : mod.source === 'pdx' ? t('sourcePdx') : t('sourceLocal')
  return <span className={`src src-${mod.source}`}>{label}</span>
}

export function EmptyState({ icon, title, body, children }: { icon: IconName; title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} size={28} />
      </div>
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {children && <div className="empty-actions">{children}</div>}
    </div>
  )
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts)
  const dismiss = useApp((s) => s.dismissToast)
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => dismiss(t.id)}>
          <Icon name={t.kind === 'error' ? 'alert' : t.kind === 'success' ? 'check' : 'info'} size={16} />
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  )
}

export function DialogHost() {
  const dialog = useApp((s) => s.dialog)
  const close = useApp((s) => s.closeDialog)
  const t = useT()
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (dialog?.kind === 'prompt') {
      setValue(dialog.value)
      setTimeout(() => inputRef.current?.select(), 0)
    }
  }, [dialog])
  if (!dialog) return null
  const cancel = () => {
    if (dialog.kind === 'confirm') dialog.resolve(false)
    else dialog.resolve(null)
    close()
  }
  if (dialog.kind === 'choice') {
    return (
      <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
        <div className="modal" role="dialog" aria-modal="true" onKeyDown={(e) => e.key === 'Escape' && cancel()}>
          <h3>{dialog.title}</h3>
          <p>{dialog.message}</p>
          <div className="modal-actions">
            {dialog.options.map((o, i) => (
              <Button
                key={o.value}
                variant={o.variant ?? 'default'}
                className={i === dialog.options.length - 1 ? 'autofocus' : ''}
                onClick={() => {
                  dialog.resolve(o.value === 'cancel' ? null : o.value)
                  close()
                }}
              >
                {o.label}
              </Button>
            ))}
          </div>
        </div>
      </div>
    )
  }
  const ok = () => {
    if (dialog.kind === 'confirm') dialog.resolve(true)
    else {
      if (!value.trim()) return
      dialog.resolve(value.trim())
    }
    close()
  }
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        onKeyDown={(e) => {
          if (e.key === 'Escape') cancel()
          if (e.key === 'Enter') ok()
        }}
      >
        <h3>{dialog.title}</h3>
        {dialog.kind === 'confirm' ? (
          <p>{dialog.message}</p>
        ) : (
          <label className="field">
            <span>{dialog.label}</span>
            <input ref={inputRef} autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
        )}
        <div className="modal-actions">
          <Button onClick={cancel}>{t('cancel')}</Button>
          <Button variant={dialog.kind === 'confirm' && dialog.danger ? 'danger' : 'primary'} onClick={ok}>
            {(dialog.kind === 'confirm' && dialog.okLabel) || t('ok')}
          </Button>
        </div>
      </div>
    </div>
  )
}
