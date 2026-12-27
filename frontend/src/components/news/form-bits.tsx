import { CircleCheck, Clock, Database } from 'lucide-react'
import type { ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { formatNumber } from '@/lib/format'
import { SERVER_NAMES } from '@/lib/monitoring'
import { cn } from '@/lib/utils'
import { ServerChips } from './article-bits'

export function FormField({ label, required, error, hint, children, className, as = 'label' }: {
  label: string
  /** "div" when the field holds several controls (buttons), which a label cannot wrap. */
  as?: 'label' | 'div'
  required?: boolean
  error?: string
  hint?: ReactNode
  children: ReactNode
  className?: string
}) {
  const Tag = as
  return (
    <Tag className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-sm font-medium">
        {label}
        {required && <span className="text-destructive"> *</span>}
      </span>
      {children}
      {error ? <span className="text-sm text-destructive">{error}</span> : hint && <span className="text-sm text-muted-foreground">{hint}</span>}
    </Tag>
  )
}

export function TextInput({ value, onChange, invalid, ...props }: Omit<React.ComponentProps<'input'>, 'onChange' | 'value'> & {
  value: string
  onChange: (value: string) => void
  invalid?: boolean
}) {
  return (
    <Input
      {...props}
      value={value}
      aria-invalid={invalid || undefined}
      onChange={(event) => onChange(event.target.value)}
      className="h-10 bg-background text-[15px]"
    />
  )
}

export function TextArea({ value, onChange, invalid, ...props }: Omit<React.ComponentProps<'textarea'>, 'onChange' | 'value'> & {
  value: string
  onChange: (value: string) => void
  invalid?: boolean
}) {
  return (
    <Textarea
      {...props}
      value={value}
      aria-invalid={invalid || undefined}
      onChange={(event) => onChange(event.target.value)}
      className="min-h-24 bg-background text-[15px]"
    />
  )
}

export function Choice({ value, onChange, options, placeholder = 'Choose…', invalid }: {
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  placeholder?: string
  invalid?: boolean
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-invalid={invalid || undefined} className="h-10! w-full bg-background text-[15px]">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent position="popper" className="max-h-72">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} className="text-[15px]">{option.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Where the row will go, from the placement rules: updates as the form is filled. */
export function PlacementPreview({ title, rows, empty }: { title: string; rows: { label: string; servers: string[] | null }[]; empty: string }) {
  const known = rows.some((row) => row.servers)
  return (
    <div className="rounded-lg border bg-card p-5">
      <h3 className="flex items-center gap-2 font-semibold"><Database className="size-4 text-primary" /> {title}</h3>
      {!known ? (
        <p className="mt-3 text-[15px] text-muted-foreground">{empty}</p>
      ) : (
        <dl className="mt-4 space-y-3">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3 text-[15px]">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd>{row.servers ? <ServerChips servers={row.servers} /> : <span className="text-muted-foreground">–</span>}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

export type WriteResponse<T> = { item: T; servers: string[]; pendingServers: string[]; elapsedMs: number }

/** What the write did: servers written, servers that will get it later. */
export function WriteResultCard({ title, response, link, details }: {
  title: string
  response: WriteResponse<unknown>
  link: ReactNode
  details?: ReactNode
}) {
  const pending = response.pendingServers
  return (
    <div className={cn('rounded-lg border p-5', pending.length ? 'border-warning/40 bg-warning/5' : 'border-success/30 bg-success/5')}>
      <h3 className="flex items-center gap-2 font-semibold">
        {pending.length ? <Clock className="size-5 text-warning" /> : <CircleCheck className="size-5 text-success" />}
        {title}
      </h3>
      <dl className="mt-4 space-y-3 text-[15px]">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted-foreground">Written to</dt>
          <dd><ServerChips servers={response.servers} /></dd>
        </div>
        {pending.length > 0 && (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Pending</dt>
            <dd className="text-right">
              <ServerChips servers={pending} />
              <span className="mt-1 block text-sm text-muted-foreground">
                {pending.map((s) => SERVER_NAMES[s] ?? s).join(', ')} was down: copied when it comes back.
              </span>
            </dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted-foreground">Time</dt>
          <dd className="font-medium tabular-nums">{formatNumber(response.elapsedMs)} ms</dd>
        </div>
      </dl>
      {details && <div className="mt-4 border-t pt-4 text-sm text-muted-foreground">{details}</div>}
      <div className="mt-4">{link}</div>
    </div>
  )
}
