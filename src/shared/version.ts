// Version helpers: compare a mod's supported_version (e.g. "v3.12.*") with the game version.

/** Extracts "3.12.4" from strings such as "Andromeda v3.12.4 (e3b1)" or "v3.12.4". */
export function extractVersion(raw: string | undefined): string {
  if (!raw) return ''
  const m = raw.match(/(\d+(?:\.(?:\d+|\*))+)/)
  return m ? m[1] : ''
}

export type Compatibility = 'ok' | 'mismatch' | 'unknown'

/**
 * Checks whether `supported` (pattern, may contain "*") matches `gameVersion`.
 * Only the segments the pattern specifies are compared, so "v3.12" matches 3.12.4.
 */
export function checkCompatibility(
  supported: string | undefined,
  gameVersion: string | undefined
): Compatibility {
  const pattern = extractVersion(supported)
  const game = extractVersion(gameVersion)
  if (!pattern || !game) return 'unknown'
  const p = pattern.split('.')
  const g = game.split('.')
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '*') return 'ok'
    if (g[i] === undefined) return 'ok'
    if (Number(p[i]) !== Number(g[i])) return 'mismatch'
  }
  return 'ok'
}
