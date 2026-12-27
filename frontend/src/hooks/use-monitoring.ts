import { useEffect, useSyncExternalStore } from 'react'
import { useApi } from '@/hooks/use-api'
import type { Monitoring } from '@/lib/monitoring'

/** One sample of the workload chart: data operations per second of each server. */
export type WorkloadSample = { time: number; dbms1: number | null; dbms2: number | null }

const KEEP = 72 // samples: 6 minutes at one every 5 s
let samples: WorkloadSample[] = []
const listeners = new Set<() => void>()

/** Queries, inserts, updates, deletes and getmores: commands (health checks, monitoring) excluded. */
function dataOps(monitoring: Monitoring, server: string) {
  const status = monitoring.servers[server]
  if (!status?.up) return null
  const { total, command } = status.opsPerSecond
  return total === null || total === undefined ? null : Math.max(0, total - (command ?? 0))
}

function record(monitoring: Monitoring) {
  if (samples.at(-1)?.time === monitoring.time) return
  const sample = { time: monitoring.time, dbms1: dataOps(monitoring, 'dbms1'), dbms2: dataOps(monitoring, 'dbms2') }
  // The first snapshot of the API has no rate yet.
  if (sample.dbms1 === null && sample.dbms2 === null && samples.length === 0) return
  samples = [...samples, sample].slice(-KEEP)
  listeners.forEach((listener) => listener())
}

/**
 * GET /api/monitoring every `intervalMs`, and keep the workload history. The sidebar polls
 * every 10 s on all pages, so the history is already filled when the monitoring page opens.
 */
export function useMonitoring(intervalMs: number | false) {
  const query = useApi<Monitoring>('/api/monitoring', undefined, { refetchInterval: intervalMs, staleTime: 0 })
  useEffect(() => {
    if (query.data) record(query.data)
  }, [query.data])
  return query
}

export function useWorkloadHistory() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => samples,
  )
}
