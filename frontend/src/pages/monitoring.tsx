import { Activity, CircleCheck, CircleX, Database, HardDrive, Layers, Pause, Play, RefreshCw, Table2, Zap } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { PageHeader, Panel } from '@/components/layout/page-header'
import { ErrorNotice } from '@/components/news/notices'
import { Button } from '@/components/ui/button'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Skeleton } from '@/components/ui/skeleton'
import { useMonitoring, useWorkloadHistory, type WorkloadSample } from '@/hooks/use-monitoring'
import { formatBytes, formatDuration, formatNumber, formatPercent, formatRate } from '@/lib/format'
import { SERVER_NAMES, type CacheStatus, type HdfsStatus, type Monitoring, type ServerStatus } from '@/lib/monitoring'
import { usePageSections } from '@/lib/page-sections'
import { cn } from '@/lib/utils'

const SERVERS = ['dbms1', 'dbms2'] as const
type Server = (typeof SERVERS)[number]

/** One color per server, the same on every chart (validated pair: blue, pink). */
const SERVER_COLOR: Record<Server, string> = { dbms1: 'var(--chart-1)', dbms2: 'var(--chart-2)' }

const TABLES: { key: string; name: string; rule: string }[] = [
  { key: 'user', name: 'User', rule: 'by region: Beijing on DBMS1, Hong Kong on DBMS2' },
  { key: 'article', name: 'Article', rule: 'by category: science on both, technology on DBMS2' },
  { key: 'read', name: 'Read', rule: "with the reader's region, no copy" },
  { key: 'be_read', name: 'Be-Read', rule: 'with its article' },
  { key: 'popular_rank', name: 'Popular-Rank', rule: 'daily on DBMS1, weekly and monthly on DBMS2' },
]

const POLL_MS = 5000

export function MonitoringPage() {
  usePageSections([
    { id: 'status', label: 'Status' },
    { id: 'workload', label: 'Workload' },
    { id: 'placement', label: 'Data placement' },
    { id: 'caches', label: 'Caches' },
    { id: 'hdfs', label: 'HDFS' },
  ])
  const [live, setLive] = useState(true)
  const { data, error, isPending, dataUpdatedAt, refetch, isFetching } = useMonitoring(live ? POLL_MS : false)

  return (
    <>
      <PageHeader
        title="Monitoring"
        crumbs={[{ label: 'Monitoring' }]}
        description="Status, data and workload of each server, the caches and HDFS."
        actions={
          <>
            <LiveIndicator live={live} updatedAt={dataUpdatedAt} />
            <Button variant="outline" className="h-10 px-4 text-[15px]" onClick={() => setLive(!live)}>
              {live ? <Pause /> : <Play />}
              {live ? 'Pause' : 'Resume'}
            </Button>
            {!live && (
              <Button variant="outline" size="icon-lg" className="size-10" aria-label="Refresh now" onClick={() => refetch()}>
                <RefreshCw className={isFetching ? 'animate-spin' : ''} />
              </Button>
            )}
          </>
        }
      />
      {error && !data && <ErrorNotice error={error} />}
      {isPending ? (
        <div className="grid gap-6 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-56 rounded-lg" />)}
        </div>
      ) : (
        data && (
          <div className="space-y-6">
            <section id="status" className="grid scroll-mt-6 gap-6 md:grid-cols-2">
              {SERVERS.map((name) => (
                <ServerCard key={name} name={name} status={data.servers[name]} monitoring={data} />
              ))}
            </section>
            <WorkloadPanel monitoring={data} />
            <PlacementPanel monitoring={data} />
            <CachesPanel monitoring={data} />
            <HdfsPanel hdfs={data.hdfs} />
          </div>
        )
      )}
    </>
  )
}

function LiveIndicator({ live, updatedAt }: { live: boolean; updatedAt: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = updatedAt ? Math.max(0, Math.round((now - updatedAt) / 1000)) : null
  return (
    <span className="mr-2 flex items-center gap-2 text-sm text-muted-foreground">
      <span className={cn('size-2 rounded-full', live ? 'animate-pulse bg-success' : 'bg-muted-foreground/50')} />
      {live ? 'Live' : 'Paused'}
      {seconds !== null && <> · updated {seconds} s ago</>}
    </span>
  )
}

type State = 'up' | 'repairing' | 'down'
const STATE: Record<State, { label: string; icon: ReactNode; className: string }> = {
  up: { label: 'Running', icon: <CircleCheck />, className: 'bg-success/10 text-success' },
  repairing: { label: 'Catching up', icon: <RefreshCw />, className: 'bg-warning/15 text-[#9A6A00]' },
  down: { label: 'Down', icon: <CircleX />, className: 'bg-destructive/10 text-destructive' },
}

/** Status with an icon and a word, never color alone. */
function StatusBadge({ state }: { state: State }) {
  const { label, icon, className } = STATE[state]
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium [&_svg]:size-4', className)}>
      {icon}
      {label}
    </span>
  )
}

function Figure({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold whitespace-nowrap tabular-nums">{value}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

function ServerCard({ name, status, monitoring }: { name: Server; status?: ServerStatus; monitoring: Monitoring }) {
  const state: State = !status?.up ? 'down' : monitoring.api.stale.includes(name) ? 'repairing' : 'up'
  return (
    <div className="@container rounded-lg border bg-card p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h2 className="text-2xl font-bold">{SERVER_NAMES[name]}</h2>
            <p className="text-sm text-muted-foreground">
              {status?.up ? `${status.host} · MongoDB ${status.version}` : 'MongoDB'}
            </p>
          </div>
        </div>
        <StatusBadge state={state} />
      </div>
      {status?.up ? (
        <>
          <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 @2xl:grid-cols-4">
            <Figure label="Operations" value={formatRate(dataOpsNow(status))} note="per second" />
            <Figure label="Connections" value={formatNumber(status.connections.current)} note={`${formatNumber(status.connections.available)} free`} />
            <Figure label="Memory" value={`${formatNumber(status.memoryMB.resident)} MB`} note="resident" />
            <Figure label="Uptime" value={formatDuration(status.uptimeSeconds)} />
          </div>
          <p className={cn('mt-5 border-t pt-4 text-sm', status.pendingRepairs ? 'text-[#9A6A00]' : 'text-muted-foreground')}>
            {status.pendingRepairs
              ? `${formatNumber(status.pendingRepairs)} writes waiting to be copied to this server.`
              : 'All copies up to date.'}
          </p>
        </>
      ) : (
        <p className="mt-6 rounded-md bg-destructive/5 p-4 text-sm text-muted-foreground">
          {status && !status.up ? status.error : 'No answer.'} Queries use the other server; data stored only here is missing from results.
        </p>
      )}
    </div>
  )
}

function dataOpsNow(status: Extract<ServerStatus, { up: true }>) {
  const { total, command } = status.opsPerSecond
  return total === null || total === undefined ? null : Math.max(0, total - (command ?? 0))
}

const chartConfig = {
  dbms1: { label: 'DBMS1', color: SERVER_COLOR.dbms1 },
  dbms2: { label: 'DBMS2', color: SERVER_COLOR.dbms2 },
} satisfies ChartConfig

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function Legend() {
  return (
    <span className="flex items-center gap-4 text-sm">
      {SERVERS.map((name) => (
        <span key={name} className="flex items-center gap-2">
          <span className="h-0.5 w-4 rounded-full" style={{ background: SERVER_COLOR[name], height: 3 }} />
          {SERVER_NAMES[name]}
        </span>
      ))}
    </span>
  )
}

function WorkloadPanel({ monitoring }: { monitoring: Monitoring }) {
  const history = useWorkloadHistory()
  const [asTable, setAsTable] = useState(false)
  return (
    <Panel
      id="workload"
      title="Workload"
      icon={<Activity />}
      actions={
        <div className="flex items-center gap-4">
          <Legend />
          <Button variant="outline" className="h-9" onClick={() => setAsTable(!asTable)}>
            {asTable ? <Activity /> : <Table2 />}
            {asTable ? 'Chart' : 'Table'}
          </Button>
        </div>
      }
    >
      <p className="-mt-2 mb-4 text-[15px] text-muted-foreground">
        Queries, inserts, updates and deletes per second on each server, over the last minutes. Commands such as health
        checks are left out.
      </p>
      {history.length < 2 ? (
        <div className="flex h-64 items-center justify-center rounded-md bg-muted/60 text-[15px] text-muted-foreground">
          Collecting samples: the chart starts after two refreshes.
        </div>
      ) : asTable ? (
        <WorkloadTable history={history} />
      ) : (
        <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full">
          <LineChart data={history} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="0" stroke="var(--border)" />
            <XAxis
              dataKey="time"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              tickFormatter={(t) => clock.format(t)}
              tickLine={false}
              axisLine={false}
              minTickGap={60}
            />
            <YAxis width={44} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v) => formatNumber(v)} />
            <ChartTooltip
              cursor={{ stroke: 'var(--muted-foreground)', strokeWidth: 1 }}
              content={
                <ChartTooltipContent
                  indicator="line"
                  labelFormatter={(_, payload) => clock.format(payload?.[0]?.payload?.time ?? 0)}
                  formatter={(value, name) => (
                    <span className="flex w-full justify-between gap-4">
                      <span className="text-muted-foreground">{SERVER_NAMES[String(name)]}</span>
                      <span className="font-medium tabular-nums">{formatRate(Number(value))} ops/s</span>
                    </span>
                  )}
                />
              }
            />
            {SERVERS.map((name) => (
              <Line
                key={name}
                dataKey={name}
                type="monotone"
                stroke={`var(--color-${name})`}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ChartContainer>
      )}
      <TableWorkload monitoring={monitoring} />
    </Panel>
  )
}

function WorkloadTable({ history }: { history: WorkloadSample[] }) {
  return (
    <div className="max-h-64 overflow-y-auto rounded-md border">
      <table className="w-full text-[15px] tabular-nums">
        <thead className="sticky top-0 bg-card text-sm text-muted-foreground">
          <tr className="border-b">
            <th className="px-4 py-2 text-left font-normal">Time</th>
            <th className="px-4 py-2 text-right font-normal">DBMS1 ops/s</th>
            <th className="px-4 py-2 text-right font-normal">DBMS2 ops/s</th>
          </tr>
        </thead>
        <tbody>
          {[...history].reverse().map((sample) => (
            <tr key={sample.time} className="border-b last:border-0">
              <td className="px-4 py-2">{clock.format(sample.time)}</td>
              <td className="px-4 py-2 text-right">{formatRate(sample.dbms1)}</td>
              <td className="px-4 py-2 text-right">{formatRate(sample.dbms2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Reads and writes per second of each table, on each server. */
function TableWorkload({ monitoring }: { monitoring: Monitoring }) {
  const rate = (server: Server, table: string, kind: 'readsPerSecond' | 'writesPerSecond') => {
    const status = monitoring.servers[server]
    return status?.up ? status.collections[table]?.[kind] : undefined
  }
  return (
    <div className="mt-6 overflow-x-auto">
      <table className="w-full text-[15px] tabular-nums">
        <thead className="text-sm text-muted-foreground">
          <tr>
            <th className="py-2 pr-4 text-left font-normal">By table</th>
            {SERVERS.map((server) => (
              <th key={server} colSpan={2} className="px-4 py-2 text-center font-normal">
                {SERVER_NAMES[server]}
              </th>
            ))}
          </tr>
          <tr className="border-b">
            <th />
            {SERVERS.flatMap((server) => [
              <th key={`${server}r`} className="px-4 pb-2 text-right font-normal">reads/s</th>,
              <th key={`${server}w`} className="px-4 pb-2 text-right font-normal">writes/s</th>,
            ])}
          </tr>
        </thead>
        <tbody>
          {TABLES.map((table) => (
            <tr key={table.key} className="border-b last:border-0">
              <td className="py-2.5 pr-4 font-medium">{table.name}</td>
              {SERVERS.flatMap((server) => [
                <td key={`${server}r`} className="px-4 py-2.5 text-right">{formatRate(rate(server, table.key, 'readsPerSecond'))}</td>,
                <td key={`${server}w`} className="px-4 py-2.5 text-right">{formatRate(rate(server, table.key, 'writesPerSecond'))}</td>,
              ])}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function PlacementPanel({ monitoring }: { monitoring: Monitoring }) {
  const collection = (server: Server, table: string) => {
    const status = monitoring.servers[server]
    return status?.up ? status.collections[table] : undefined
  }
  const totalSize = (server: Server) => {
    const status = monitoring.servers[server]
    if (!status?.up) return null
    return Object.values(status.collections).reduce((sum, c) => sum + c.storageBytes + c.indexBytes, 0)
  }
  return (
    <Panel id="placement" title="Data placement" icon={<Layers />} actions={<Legend />}>
      <p className="-mt-2 mb-5 text-[15px] text-muted-foreground">
        Rows of each table on each server. Bars compare the two servers within a table.
      </p>
      <div className="divide-y">
        {TABLES.map((table) => {
          const rows = SERVERS.map((server) => collection(server, table.key)?.rows ?? 0)
          const max = Math.max(1, ...rows)
          return (
            <div key={table.key} className="grid gap-x-6 gap-y-2 py-4 md:grid-cols-[13rem_1fr]">
              <div>
                <p className="font-semibold">{table.name}</p>
                <p className="text-sm text-muted-foreground">{table.rule}</p>
              </div>
              <div className="space-y-2">
                {SERVERS.map((server) => {
                  const part = collection(server, table.key)
                  return (
                    <div key={server} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-3 text-sm">
                      <span className="text-muted-foreground">{SERVER_NAMES[server]}</span>
                      <div className="h-3 rounded-sm bg-muted">
                        {part && part.rows > 0 && (
                          <div
                            className="h-full rounded-sm"
                            style={{ width: `${Math.max(1, (part.rows / max) * 100)}%`, background: SERVER_COLOR[server] }}
                            title={`${SERVER_NAMES[server]}: ${formatNumber(part.rows)} rows`}
                          />
                        )}
                      </div>
                      <span className="min-w-44 text-right tabular-nums">
                        {part ? (
                          <>
                            <span className="font-medium">{formatNumber(part.rows)}</span>
                            <span className="text-muted-foreground"> rows · {formatBytes(part.storageBytes + part.indexBytes)}</span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">server down</span>
                        )}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-8 gap-y-2 border-t pt-4 text-[15px]">
        {SERVERS.map((server) => {
          const size = totalSize(server)
          return (
            <span key={server}>
              <span className="text-muted-foreground">{SERVER_NAMES[server]} on disk: </span>
              <span className="font-medium">{size === null ? '–' : formatBytes(size)}</span>
              <span className="text-muted-foreground"> (data and indexes)</span>
            </span>
          )
        })}
      </div>
    </Panel>
  )
}

function CachesPanel({ monitoring }: { monitoring: Monitoring }) {
  const { cacheEnabled, cacheInUse } = monitoring.api
  return (
    <Panel id="caches" title="Caches" icon={<Zap />}>
      <p className="-mt-2 mb-5 text-[15px] text-muted-foreground">
        One Redis cache per server keeps recent answers. {cacheEnabled ? 'Writes remove the answers they change.' : 'The API runs with the cache turned off (CACHE_ENABLED=0).'}
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        {SERVERS.map((server) => (
          <CacheCard key={server} server={server} cache={monitoring.servers[server]?.cache ?? null} inUse={cacheInUse[server]} />
        ))}
      </div>
    </Panel>
  )
}

function CacheCard({ server, cache, inUse }: { server: Server; cache: CacheStatus | null; inUse?: boolean }) {
  return (
    <div className="rounded-md bg-muted/60 p-5">
      <div className="flex items-center justify-between">
        <p className="font-semibold">Cache of {SERVER_NAMES[server]}</p>
        <StatusBadge state={cache?.up ? 'up' : 'down'} />
      </div>
      {cache?.up ? (
        <>
          <div className="mt-4 flex items-end gap-3">
            <p className="text-4xl font-bold tabular-nums">{formatPercent(cache.recentHitRate ?? cache.hitRate)}</p>
            <p className="pb-1 text-sm text-muted-foreground">{cache.recentHitRate !== null ? 'hits, last refresh' : 'hits since start'}</p>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-4">
            <Figure label="Answers kept" value={formatNumber(cache.keys)} />
            <Figure label="Memory" value={formatBytes(cache.usedMemoryBytes)} note={`of ${formatBytes(cache.maxMemoryBytes)}`} />
            <Figure label="Hits / misses" value={`${formatNumber(cache.hits)}`} note={`${formatNumber(cache.misses)} misses`} />
          </div>
          {inUse === false && <p className="mt-3 text-sm text-[#9A6A00]">Not used by the API right now.</p>}
        </>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">{cache ? cache.error : 'No answer.'} Queries go to MongoDB directly.</p>
      )}
    </div>
  )
}

function Meter({ used, capacity }: { used: number; capacity: number }) {
  const share = capacity ? used / capacity : 0
  return (
    <div className="h-2.5 rounded-sm bg-muted" role="meter" aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-sm bg-primary" style={{ width: `${Math.max(share > 0 ? 0.8 : 0, share * 100)}%` }} />
    </div>
  )
}

function HdfsPanel({ hdfs }: { hdfs: HdfsStatus }) {
  return (
    <Panel id="hdfs" title="HDFS" icon={<HardDrive />} actions={<StatusBadge state={hdfs.up ? 'up' : 'down'} />}>
      {!hdfs.up ? (
        <p className="text-[15px] text-muted-foreground">{hdfs.error} Article texts, images and videos cannot be shown.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
            <Figure label="Article media" value={formatBytes(hdfs.articles.bytes)} note={`${formatNumber(hdfs.articles.files)} files`} />
            <Figure label="With copies" value={formatBytes(hdfs.articles.bytesWithCopies)} note={`${formatNumber(hdfs.blocks)} blocks`} />
            <Figure label="Datanodes" value={`${hdfs.liveDatanodes} live`} note={hdfs.deadDatanodes ? `${hdfs.deadDatanodes} dead` : 'none dead'} />
            <Figure
              label="Missing copies"
              value={formatNumber(hdfs.underReplicatedBlocks)}
              note={hdfs.underReplicatedBlocks ? 'blocks being copied' : 'every block fully copied'}
            />
          </div>
          <div className="mt-6 space-y-4 border-t pt-5">
            {hdfs.datanodes.map((node) => (
              <div key={node.name} className="grid items-center gap-x-6 gap-y-1 text-sm md:grid-cols-[10rem_1fr_16rem]">
                <span className="flex items-center gap-2 font-medium">
                  <Database className="size-4 text-muted-foreground" /> {node.name}
                </span>
                <Meter used={node.usedBytes} capacity={node.capacityBytes} />
                <span className="text-muted-foreground tabular-nums md:text-right">
                  <span className="font-medium text-foreground">{formatBytes(node.usedBytes)}</span> of {formatBytes(node.capacityBytes)} · {formatNumber(node.blocks)} blocks
                </span>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Capacity is the free disk of the machine running the datanodes, so the bars stay small. Files are stored under /articles/&lt;aid&gt;/.
          </p>
        </>
      )}
    </Panel>
  )
}
