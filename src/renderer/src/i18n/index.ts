import type { Language } from '../../../shared/types'
import { useApp } from '../store'
import en, { type StringKey } from './en'
import zh from './zh-CN'

export type ResolvedLanguage = 'en' | 'zh-CN'
const dictionaries: Record<ResolvedLanguage, Record<StringKey, string>> = { en, 'zh-CN': zh }

export function resolveLanguage(lang: Language): ResolvedLanguage {
  if (lang === 'en' || lang === 'zh-CN') return lang
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

export type Translate = (key: StringKey, vars?: Record<string, string | number>) => string

export function translate(lang: ResolvedLanguage, key: StringKey, vars?: Record<string, string | number>): string {
  let s = dictionaries[lang][key] ?? en[key] ?? key
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v))
  return s
}

/** Turns an error message from the main process ("code" or "code:detail") into readable text. */
export function translateError(lang: ResolvedLanguage, message: string): string {
  const code = message.split(':')[0]
  const key = `err_${code}` as StringKey
  if (key in en) return translate(lang, key)
  return translate(lang, 'errorWith', { message })
}

export function useLang(): ResolvedLanguage {
  return resolveLanguage(useApp((s) => s.app.settings.language))
}

export function useT(): Translate {
  const lang = useLang()
  return (key, vars) => translate(lang, key, vars)
}

export type { StringKey }
