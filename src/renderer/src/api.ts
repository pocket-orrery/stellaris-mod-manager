import type { SmmApi } from '../../shared/api'
import type { Result } from '../../shared/types'
import { createMockApi } from './mockApi'

declare global {
  interface Window {
    api?: SmmApi
  }
}

/** True when running in a plain browser (vite preview) instead of Electron. */
export const isMock = typeof window !== 'undefined' && !window.api
export const api: SmmApi = (typeof window !== 'undefined' ? window.api : undefined) ?? createMockApi()

/** Unwraps a Result, throwing the error message so callers can use try/catch. */
export async function call<T>(p: Promise<Result<T>>): Promise<T> {
  const r = await p
  if (!r.ok) throw new Error(r.error)
  return r.value
}
