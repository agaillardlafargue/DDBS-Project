import { Search, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

/** A text filter, applied 400 ms after typing stops (or at once with Enter). */
export function TextFilter({ label, value, placeholder, onChange, className }: {
  label: string
  value: string
  placeholder?: string
  onChange: (value: string) => void
  className?: string
}) {
  const [text, setText] = useState(value)
  // Cleared or changed from outside (Clear all, back button): show the new value.
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    setText(value)
  }
  useEffect(() => {
    if (text.trim() === value) return
    const timer = setTimeout(() => onChange(text.trim()), 400)
    return () => clearTimeout(timer)
  }, [text]) // eslint-disable-line react-hooks/exhaustive-deps -- only when the text changes
  return (
    <Field label={label} className={className}>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={text}
          placeholder={placeholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && onChange(text.trim())}
          className="h-10 bg-background pr-8 pl-9 text-[15px]"
        />
        {text && (
          <button type="button" aria-label={`Clear ${label}`} onClick={() => { setText(''); onChange('') }} className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        )}
      </div>
    </Field>
  )
}

const ANY = '__any__'

/** A list filter; the first choice, "Any", removes the filter. */
export function SelectFilter({ label, value, options, onChange, anyLabel = 'Any', className }: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  anyLabel?: string | null
  className?: string
}) {
  return (
    <Field label={label} className={className}>
      <Select value={value || ANY} onValueChange={(next) => onChange(next === ANY ? '' : next)}>
        <SelectTrigger className="h-10! w-full bg-background text-[15px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          {anyLabel !== null && <SelectItem value={ANY} className="text-[15px]">{anyLabel}</SelectItem>}
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} className="text-[15px]">{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

/** Buttons for a few exclusive choices, e.g. All / Science / Technology. */
export function SegmentedFilter({ label, value, options, onChange }: {
  label?: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  const group = (
      <div role="radiogroup" aria-label={label} className="flex h-10 w-fit rounded-md border bg-background p-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              'rounded-sm px-3.5 text-[15px] transition-colors',
              value === option.value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
  )
  return label ? <Field label={label}>{group}</Field> : group
}

/** A day, as yyyy-mm-dd (UTC, like the timestamps of the data). */
export function DateFilter({ label, value, onChange, min, max }: {
  label: string
  value: string
  onChange: (value: string) => void
  min?: string
  max?: string
}) {
  return (
    <Field label={label}>
      <Input type="date" value={value} min={min} max={max} onChange={(event) => onChange(event.target.value)} className="h-10 bg-background text-[15px]" />
    </Field>
  )
}
