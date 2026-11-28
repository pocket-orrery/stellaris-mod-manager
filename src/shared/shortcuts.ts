// Customizable keyboard shortcut definitions, normalization and event matching.

export type ShortcutAction =
  | 'save'
  | 'undo'
  | 'redo'
  | 'moveUp'
  | 'moveDown'
  | 'toggleEnabled'
  | 'remove'
  | 'selectAll'
  | 'clearSelection'

export const SHORTCUT_ACTIONS: readonly ShortcutAction[] = [
  'save',
  'undo',
  'redo',
  'moveUp',
  'moveDown',
  'toggleEnabled',
  'remove',
  'selectAll',
  'clearSelection'
]

export type ShortcutMap = Record<ShortcutAction, string>

export interface ShortcutSettings {
  enabled: boolean
  bindings: ShortcutMap
}

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  save: 'Ctrl+S',
  undo: 'Ctrl+Z',
  redo: 'Ctrl+Y',
  moveUp: 'Alt+ArrowUp',
  moveDown: 'Alt+ArrowDown',
  toggleEnabled: 'Space',
  remove: 'Delete',
  selectAll: 'Ctrl+A',
  clearSelection: 'Escape'
}

export function defaultShortcutSettings(): ShortcutSettings {
  return { enabled: true, bindings: { ...DEFAULT_SHORTCUTS } }
}

export interface ShortcutKeyEvent {
  key: string
  code?: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
}

const MODIFIER_KEYS = new Set(['control', 'ctrl', 'shift', 'alt', 'meta', 'os', 'altgraph', 'command', 'cmd'])

const NAMED_KEYS: Record<string, string> = {
  ' ': 'Space',
  space: 'Space',
  spacebar: 'Space',
  esc: 'Escape',
  escape: 'Escape',
  del: 'Delete',
  delete: 'Delete',
  backspace: 'Backspace',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  arrowup: 'ArrowUp',
  up: 'ArrowUp',
  arrowdown: 'ArrowDown',
  down: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  left: 'ArrowLeft',
  arrowright: 'ArrowRight',
  right: 'ArrowRight',
  plus: 'Plus'
}

function normalizeKeyToken(raw: string): string | null {
  const lower = raw.toLowerCase()
  if (lower in NAMED_KEYS) return NAMED_KEYS[lower]
  const fn = /^f([1-9]|1[0-2])$/i.exec(raw)
  if (fn) return `F${fn[1]}`
  if (/^[a-z]$/i.test(raw)) return raw.toUpperCase()
  if (raw === '+') return 'Plus'
  if (raw.length === 1) {
    const code = raw.charCodeAt(0)
    if (code >= 0x21 && code <= 0x7e) return raw
  }
  return null
}

function formatWithModifiers(ctrl: boolean, alt: boolean, shift: boolean, key: string): string {
  const parts: string[] = []
  if (ctrl) parts.push('Ctrl')
  if (alt) parts.push('Alt')
  if (shift) parts.push('Shift')
  parts.push(key)
  return parts.join('+')
}

/**
 * Normalizes a persisted or user-supplied shortcut string (e.g. `"ctrl + shift + z"` -> `"Ctrl+Shift+Z"`).
 * Returns `""` for intentionally unbound shortcuts and `null` for invalid strings.
 */
export function normalizeShortcut(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return ''

  const tokens = trimmed.split('+').map((t) => t.trim())
  if (tokens.some((t) => !t)) return null

  let ctrl = false
  let alt = false
  let shift = false
  let mainKey: string | null = null

  for (const tok of tokens) {
    const lower = tok.toLowerCase()
    if (lower === 'ctrl' || lower === 'control' || lower === 'cmd' || lower === 'meta') {
      ctrl = true
    } else if (lower === 'alt' || lower === 'option') {
      alt = true
    } else if (lower === 'shift') {
      shift = true
    } else {
      if (mainKey !== null) return null
      const normalized = normalizeKeyToken(tok)
      if (!normalized) return null
      mainKey = normalized
    }
  }

  if (!mainKey) return null
  return formatWithModifiers(ctrl, alt, shift, mainKey)
}

/** Converts a DOM/synthetic keyboard event into a canonical shortcut string, or `null` if incomplete. */
export function shortcutFromEvent(e: ShortcutKeyEvent): string | null {
  const rawKey = e.key ?? ''
  if (!rawKey || MODIFIER_KEYS.has(rawKey.toLowerCase())) return null

  let mainKey: string | null = null
  if (rawKey === ' ' || e.code === 'Space') {
    mainKey = 'Space'
  } else {
    const named = normalizeKeyToken(rawKey)
    if (named && (named.length > 1 || /^[0-9]$/.test(named))) {
      mainKey = named
    } else if (e.code) {
      const letter = /^Key([A-Z])$/.exec(e.code)
      const digit = /^Digit([0-9])$/.exec(e.code)
      if (letter) mainKey = letter[1]
      else if (digit) mainKey = digit[1]
    }
    if (!mainKey) mainKey = named
  }

  if (!mainKey) return null
  return formatWithModifiers(!!(e.ctrlKey || e.metaKey), !!e.altKey, !!e.shiftKey, mainKey)
}

/** Checks whether a keyboard event matches a configured shortcut string. */
export function matchesShortcut(e: ShortcutKeyEvent, binding: string): boolean {
  if (!binding) return false
  const norm = normalizeShortcut(binding)
  if (!norm) return false
  const ev = shortcutFromEvent(e)
  return ev !== null && ev === norm
}

const DISPLAY_MAP: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Escape: 'Esc',
  Plus: '+'
}

/** Formats a canonical shortcut string for display in UI keycaps and tooltips. */
export function formatShortcut(binding: string): string {
  if (!binding) return ''
  return binding
    .split('+')
    .map((part) => DISPLAY_MAP[part] ?? part)
    .join(' + ')
}
