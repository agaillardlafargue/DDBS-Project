import { CircleAlert, ServerCrash, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

function Notice({ tone, icon, title, children }: { tone: 'warning' | 'error'; icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div
      role="status"
      className={cn(
        'flex gap-3 rounded-md border px-4 py-3 text-[15px]',
        tone === 'warning' ? 'border-warning/40 bg-warning/10' : 'border-destructive/30 bg-destructive/5',
      )}
    >
      <span className={cn('mt-0.5 [&_svg]:size-5', tone === 'warning' ? 'text-warning' : 'text-destructive')}>{icon}</span>
      <div>
        <p className="font-medium">{title}</p>
        {children && <div className="mt-0.5 text-muted-foreground">{children}</div>}
      </div>
    </div>
  )
}

/** Shown when a server needed by the query was down: the answer may be incomplete. */
export function PartialNotice({ children }: { children?: ReactNode }) {
  return (
    <Notice tone="warning" icon={<TriangleAlert />} title="Some servers did not answer">
      {children ?? 'The data below may be incomplete. Check the monitoring page.'}
    </Notice>
  )
}

/** A failed request: servers down (503) or another error. */
export function ErrorNotice({ error }: { error: Error }) {
  if (error instanceof ApiError && error.unavailable) {
    return (
      <Notice tone="error" icon={<ServerCrash />} title="The servers holding this data are down">
        {error.message}
      </Notice>
    )
  }
  return (
    <Notice tone="error" icon={<CircleAlert />} title="The request failed">
      {error.message}
    </Notice>
  )
}

/** Nothing to show, with an optional action. */
export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-lg border border-dashed bg-card px-6 py-14 text-center">
      <span className="mb-4 flex size-12 items-center justify-center rounded-md bg-tint text-primary [&_svg]:size-6">{icon}</span>
      <p className="text-lg font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-md text-[15px] text-muted-foreground">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
