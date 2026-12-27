import { useMonitoring } from '@/hooks/use-monitoring'
import { SERVER_NAMES } from '@/lib/monitoring'
import { cn } from '@/lib/utils'
import { Link } from 'react-router'

type State = 'up' | 'warning' | 'down' | 'unknown'

const DOT: Record<State, string> = {
  up: 'bg-success',
  warning: 'bg-warning',
  down: 'bg-destructive',
  unknown: 'bg-muted-foreground/40',
}

function Row({ label, state, note }: { label: string; state: State; note?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="flex items-center gap-2">
        <span className={cn('size-2 rounded-full', DOT[state])} />
        {label}
      </span>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  )
}

/** Small summary of the cluster at the bottom of the sidebar. Refreshes every 10 s. */
export function ClusterStatus() {
  const { data, isError } = useMonitoring(10_000)
  const servers = Object.entries(data?.servers ?? { dbms1: null, dbms2: null })

  function serverState(name: string): [State, string | undefined] {
    const server = data?.servers[name]
    if (!server) return [isError ? 'down' : 'unknown', undefined]
    if (!server.up) return ['down', 'down']
    if (data.api.stale.includes(name)) return ['warning', 'repairing']
    return ['up', undefined]
  }

  const caches = servers.map(([name]) => data?.servers[name]?.cache)
  const cacheState: State = !data ? 'unknown' : caches.every((c) => c?.up) ? 'up' : caches.some((c) => c?.up) ? 'warning' : 'down'
  const hdfs = data?.hdfs
  const hdfsState: State = !hdfs ? 'unknown' : !hdfs.up ? 'down' : hdfs.deadDatanodes > 0 ? 'warning' : 'up'

  return (
    <Link to="/monitoring" className="block rounded-md border bg-card p-3 transition-colors hover:border-primary/40">
      <div className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Cluster</div>
      <div className="space-y-1.5">
        {servers.map(([name]) => {
          const [state, note] = serverState(name)
          return <Row key={name} label={SERVER_NAMES[name] ?? name} state={state} note={note} />
        })}
        <Row label="Redis caches" state={cacheState} />
        <Row
          label="HDFS"
          state={hdfsState}
          note={hdfs?.up ? `${hdfs.liveDatanodes} datanode${hdfs.liveDatanodes === 1 ? '' : 's'}` : undefined}
        />
      </div>
    </Link>
  )
}
