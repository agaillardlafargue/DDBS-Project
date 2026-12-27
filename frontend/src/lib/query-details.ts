// The last request of the current page, shown in the right column ("Query details").
// A tiny store shared by all components, without a state library.
import { useSyncExternalStore } from 'react'
import type { QueryMeta } from './api'

export type QueryDetails = QueryMeta & { label: string; at: number }

let current: QueryDetails | null = null
const listeners = new Set<() => void>()

export function recordQuery(label: string, meta: QueryMeta, at = Date.now()) {
  current = { label, at, servers: meta.servers, partial: meta.partial, cacheHit: meta.cacheHit, elapsedMs: meta.elapsedMs }
  listeners.forEach((listener) => listener())
}

export function clearQueryDetails() {
  current = null
  listeners.forEach((listener) => listener())
}

export function useQueryDetails() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current,
  )
}
