// Parser / serializer for Clausewitz-style .mod descriptor files, e.g.
//
//   name="My Mod"
//   version="1.0"
//   tags={ "Gameplay" "Balance" }
//   supported_version="v3.12.*"
//   path="C:/Users/me/Documents/Paradox Interactive/Stellaris/mod/my_mod"
//   remote_file_id="123456789"

export type DescriptorValue = string | string[]
export type Descriptor = Record<string, DescriptorValue>

type Token = { type: 'str'; value: string } | { type: 'sym'; value: '=' | '{' | '}' }

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  const n = text.length
  while (i < n) {
    const c = text[i]
    if (c === '#') {
      while (i < n && text[i] !== '\n') i++
      continue
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\uFEFF') {
      i++
      continue
    }
    if (c === '=' || c === '{' || c === '}') {
      tokens.push({ type: 'sym', value: c })
      i++
      continue
    }
    if (c === '"') {
      i++
      let s = ''
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < n && (text[i + 1] === '"' || text[i + 1] === '\\')) {
          s += text[i + 1]
          i += 2
          continue
        }
        s += text[i]
        i++
      }
      i++ // closing quote
      tokens.push({ type: 'str', value: s })
      continue
    }
    let s = ''
    while (i < n && !/[\s={}#"]/.test(text[i])) {
      s += text[i]
      i++
    }
    tokens.push({ type: 'str', value: s })
  }
  return tokens
}

/** Parses a descriptor. Unknown or malformed parts are skipped rather than throwing. */
export function parseDescriptor(text: string): Descriptor {
  const tokens = tokenize(text)
  const out: Descriptor = {}
  let i = 0
  while (i < tokens.length) {
    const key = tokens[i]
    if (key.type !== 'str') {
      i++
      continue
    }
    if (tokens[i + 1]?.type !== 'sym' || tokens[i + 1].value !== '=') {
      i++
      continue
    }
    const val = tokens[i + 2]
    if (!val) break
    if (val.type === 'sym' && val.value === '{') {
      const list: string[] = []
      let j = i + 3
      let depth = 1
      while (j < tokens.length && depth > 0) {
        const t = tokens[j]
        if (t.type === 'sym' && t.value === '{') depth++
        else if (t.type === 'sym' && t.value === '}') depth--
        else if (t.type === 'str' && depth === 1) list.push(t.value)
        j++
      }
      out[key.value] = list
      i = j
    } else if (val.type === 'str') {
      out[key.value] = val.value
      i += 3
    } else {
      i += 2
    }
  }
  return out
}

export function getString(d: Descriptor, key: string): string | undefined {
  const v = d[key]
  if (typeof v === 'string') return v
  if (Array.isArray(v) && v.length) return v[0]
  return undefined
}

export function getList(d: Descriptor, key: string): string[] {
  const v = d[key]
  if (Array.isArray(v)) return v
  if (typeof v === 'string' && v) return [v]
  return []
}

function quote(s: string): string {
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
}

const KEY_ORDER = [
  'version',
  'tags',
  'name',
  'picture',
  'supported_version',
  'path',
  'archive',
  'remote_file_id',
  'dependencies'
]

export function serializeDescriptor(d: Descriptor): string {
  const keys = Object.keys(d).sort((a, b) => {
    const ia = KEY_ORDER.indexOf(a)
    const ib = KEY_ORDER.indexOf(b)
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
  const lines: string[] = []
  for (const k of keys) {
    const v = d[k]
    if (Array.isArray(v)) {
      lines.push(`${k}={`)
      for (const item of v) lines.push(`\t${quote(item)}`)
      lines.push('}')
    } else {
      lines.push(`${k}=${quote(v)}`)
    }
  }
  return lines.join('\n') + '\n'
}

/** Paradox tools expect forward slashes in descriptor paths, even on Windows. */
export function toDescriptorPath(p: string): string {
  return p.replace(/\\/g, '/')
}
