import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Page numbers around the current one, with gaps: 1 … 4 5 6 … 12. */
function pages(current: number, count: number): (number | null)[] {
  const shown = new Set([1, count, current - 1, current, current + 1].filter((p) => p >= 1 && p <= count))
  const sorted = [...shown].sort((a, b) => a - b)
  return sorted.flatMap((p, i) => (i > 0 && p - sorted[i - 1] > 1 ? [null, p] : [p]))
}

export function Pagination({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (page: number) => void }) {
  const count = Math.max(1, Math.ceil(total / pageSize))
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1
  const last = Math.min(total, page * pageSize)
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <p className="text-[15px] text-muted-foreground">
        {formatNumber(first)}–{formatNumber(last)} of {formatNumber(total)}
      </p>
      {count > 1 && (
        <nav className="flex items-center gap-1.5" aria-label="Pages">
          <Button variant="outline" size="icon-lg" className="size-10 bg-card" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)}>
            <ChevronLeft />
          </Button>
          {pages(page, count).map((p, i) =>
            p === null ? (
              <span key={`gap${i}`} className="px-1 text-muted-foreground">…</span>
            ) : (
              <Button
                key={p}
                variant="outline"
                aria-current={p === page ? 'page' : undefined}
                className={cn('h-10 min-w-10 bg-card text-[15px]', p === page && 'border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground')}
                onClick={() => onChange(p)}
              >
                {p}
              </Button>
            ),
          )}
          <Button variant="outline" size="icon-lg" className="size-10 bg-card" aria-label="Next page" disabled={page >= count} onClick={() => onChange(page + 1)}>
            <ChevronRight />
          </Button>
        </nav>
      )}
    </div>
  )
}
