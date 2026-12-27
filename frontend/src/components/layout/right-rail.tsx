import { ArrowUp, Database, Gauge, Timer, Zap } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useCurrentSections } from '@/lib/page-sections'
import { useQueryDetails } from '@/lib/query-details'
import { SERVER_NAMES } from '@/lib/monitoring'
import { cn } from '@/lib/utils'

function ago(at: number, now: number) {
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 5) return 'just now'
  if (seconds < 60) return `${seconds} s ago`
  return `${Math.round(seconds / 60)} min ago`
}

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t px-5 py-3.5 text-[15px]">
      <span className="flex items-center gap-2.5 text-muted-foreground [&_svg]:size-4">
        {icon}
        {label}
      </span>
      <span className="text-right font-medium">{children}</span>
    </div>
  )
}

/** How the last request of the page ran: servers, cache, completeness, time. */
function QueryDetailsCard() {
  const details = useQueryDetails()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [])

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="px-5 pt-5 pb-4">
        <h3 className="text-lg font-bold">Query details</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">{details ? details.label : 'How the last request ran'}</p>
      </div>
      {details ? (
        <>
          <Row icon={<Database />} label="Servers">
            <span className="flex justify-end gap-1.5">
              {details.servers.map((server) => (
                <span key={server} className="rounded-md bg-tint px-2 py-0.5 text-sm text-accent-foreground">
                  {SERVER_NAMES[server] ?? server}
                </span>
              ))}
            </span>
          </Row>
          <Row icon={<Zap />} label="Cache">
            {details.cacheHit ? <span className="text-success">hit</span> : <span>miss</span>}
          </Row>
          <Row icon={<Gauge />} label="Result">
            {details.partial ? <span className="text-warning">partial</span> : <span className="text-success">complete</span>}
          </Row>
          <Row icon={<Timer />} label="Time">
            {details.elapsedMs.toLocaleString()} ms
          </Row>
          <div className="border-t bg-muted/60 px-5 py-3 text-sm text-muted-foreground">Updated {ago(details.at, now)}</div>
        </>
      ) : (
        <div className="border-t px-5 py-4 text-sm text-muted-foreground">No query on this page yet.</div>
      )}
    </div>
  )
}

function OnThisPage() {
  const sections = useCurrentSections()
  if (sections.length === 0) return null
  return (
    <nav className="space-y-1">
      {sections.map((section) => (
        <a
          key={section.id}
          href={`#${section.id}`}
          className={cn(
            'block border-l-2 border-border py-1.5 pl-4 text-[15px] text-foreground/80 transition-colors',
            'hover:border-primary hover:text-foreground',
          )}
        >
          {section.label}
        </a>
      ))}
    </nav>
  )
}

/** Right column, on wide screens only. */
export function RightRail() {
  return (
    <aside className="sticky top-0 hidden h-svh w-80 shrink-0 flex-col gap-6 overflow-y-auto py-8 pr-6 xl:flex">
      <OnThisPage />
      <QueryDetailsCard />
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        className="mt-auto flex h-12 items-center justify-between rounded-md bg-muted px-4 text-[15px] font-medium transition-colors hover:bg-tint"
      >
        Go to the top
        <ArrowUp className="size-4" />
      </button>
    </aside>
  )
}
