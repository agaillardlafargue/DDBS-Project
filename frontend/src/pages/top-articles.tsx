import { keepPreviousData, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Info, RefreshCw, Trophy } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { PageHeader, Panel } from '@/components/layout/page-header'
import { ArticleImage, CategoryChip, ServerChips } from '@/components/news/article-bits'
import { EmptyState, ErrorNotice, PartialNotice } from '@/components/news/notices'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useApi } from '@/hooks/use-api'
import { api, ApiError, type ListResponse } from '@/lib/api'
import { formatNumber, formatPeriod, LANGUAGES, splitList } from '@/lib/format'
import { usePageSections } from '@/lib/page-sections'
import { RANK_SERVER } from '@/lib/placement'
import type { Granularity, Period, TopItem } from '@/lib/types'

type TopResponse = ListResponse<TopItem> & { period: Period }
type PeriodsResponse = { granularity: Granularity; periods: string[] }
type JobResponse = {
  rankings: Record<Granularity, { server: string; periods: number; removed: number }>
  elapsedMs: number
}

const GRANULARITIES: { value: Granularity; label: string; unit: string }[] = [
  { value: 'daily', label: 'Daily', unit: 'this day' },
  { value: 'weekly', label: 'Weekly', unit: 'this week' },
  { value: 'monthly', label: 'Monthly', unit: 'this month' },
]

const isGranularity = (value: string | null): value is Granularity =>
  GRANULARITIES.some((g) => g.value === value)

export function TopArticlesPage() {
  usePageSections([
    { id: 'most-read', label: 'Most read' },
    { id: 'ranks', label: 'Ranks 2 to 5' },
    { id: 'method', label: 'How the ranking works' },
  ])

  // The chosen ranking is kept in the address, so it can be shared and survives a reload.
  const [search, setSearch] = useSearchParams()
  const granularityParam = search.get('granularity')
  const granularity: Granularity = isGranularity(granularityParam) ? granularityParam : 'weekly'
  const date = search.get('date')
  const unit = GRANULARITIES.find((g) => g.value === granularity)!.unit

  const periods = useApi<PeriodsResponse>('/api/top/periods', { granularity })
  const top = useApi<TopResponse>(
    '/api/top',
    { granularity, date },
    { label: `Top 5 · ${granularity}`, placeholderData: keepPreviousData },
  )
  const recompute = useRecompute()

  const current = top.data?.period.start ?? date ?? undefined
  const list = periods.data?.periods ?? []
  const index = current ? list.indexOf(current) : -1
  const go = (next: { granularity?: Granularity; date?: string | null }) => {
    const params = new URLSearchParams()
    params.set('granularity', next.granularity ?? granularity)
    const nextDate = next.granularity ? null : next.date
    if (nextDate) params.set('date', nextDate)
    setSearch(params)
  }

  const noRanking = top.error instanceof ApiError && top.error.status === 404
  const [first, ...rest] = top.data?.items ?? []

  return (
    <>
      <PageHeader
        title="Top articles"
        description="The five most read articles of each day, week and month, counted over the reads of both servers."
        actions={
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" className="h-10 px-4 text-[15px]" onClick={() => recompute.mutate()} disabled={recompute.isPending}>
                <RefreshCw className={recompute.isPending ? 'animate-spin' : ''} />
                Recompute rankings
              </Button>
            </TooltipTrigger>
            <TooltipContent className="max-w-64">
              Runs the Popular-Rank job: counts the reads of each period on both servers and stores the top 5.
            </TooltipContent>
          </Tooltip>
        }
      />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <Tabs value={granularity} onValueChange={(value) => go({ granularity: value as Granularity })}>
          <TabsList className="h-11! bg-card p-1 shadow-xs ring-1 ring-border">
            {GRANULARITIES.map((g) => (
              <TabsTrigger key={g.value} value={g.value} className="px-5 text-[15px] data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                {g.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon-lg" className="size-11 bg-card" aria-label="Previous period" disabled={index <= 0} onClick={() => go({ date: list[index - 1] })}>
            <ChevronLeft />
          </Button>
          <Select value={index >= 0 ? current : undefined} onValueChange={(value) => go({ date: value })} disabled={list.length === 0}>
            <SelectTrigger className="h-11! w-64 bg-card text-[15px]" aria-label="Period">
              <SelectValue placeholder="Choose a period" />
            </SelectTrigger>
            <SelectContent position="popper" className="max-h-80">
              {[...list].reverse().map((start) => (
                <SelectItem key={start} value={start} className="text-[15px]">
                  {formatPeriod(granularity, start)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="icon-lg" className="size-11 bg-card" aria-label="Next period" disabled={index < 0 || index >= list.length - 1} onClick={() => go({ date: list[index + 1] })}>
            <ChevronRight />
          </Button>
        </div>
      </div>

      <div className="space-y-6">
        {top.data?.partial && (
          <PartialNotice>A server did not answer: some articles or read counts are missing.</PartialNotice>
        )}
        {top.error && !noRanking && <ErrorNotice error={top.error} />}

        {noRanking ? (
          <EmptyState
            icon={<Trophy />}
            title="No ranking for this period"
            action={
              <Button className="h-10 px-4 text-[15px]" onClick={() => recompute.mutate()} disabled={recompute.isPending}>
                <RefreshCw className={recompute.isPending ? 'animate-spin' : ''} />
                Compute the rankings
              </Button>
            }
          >
            The rankings are computed from the reads when the data is loaded. Compute them now if reads were added since.
          </EmptyState>
        ) : top.isPending ? (
          <TopSkeleton />
        ) : (
          top.data && (
            <div className={top.isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
              <section id="most-read" className="scroll-mt-6">
                {first && <FeaturedCard item={first} unit={unit} />}
              </section>
              <section id="ranks" className="mt-6 grid scroll-mt-6 gap-6 lg:grid-cols-2">
                {rest.map((item) => (
                  <RankCard key={item.aid} item={item} unit={unit} />
                ))}
              </section>
            </div>
          )
        )}

        <Panel id="method" title="How the ranking works" icon={<Info />}>
          <div className="grid gap-5 text-[15px] text-muted-foreground md:grid-cols-3">
            <p>
              <span className="mb-1 block font-medium text-foreground">Counted on both servers</span>
              Reads are stored with their user: Beijing on DBMS1, Hong Kong on DBMS2. Each period's reads are counted on both and added up.
            </p>
            <p>
              <span className="mb-1 block font-medium text-foreground">Stored by granularity</span>
              Daily rankings are kept on DBMS1, weekly and monthly ones on DBMS2. This one is on <ServerChips servers={[RANK_SERVER[granularity]]} className="align-middle" />.
            </p>
            <p>
              <span className="mb-1 block font-medium text-foreground">Periods in UTC</span>
              Weeks start on Monday. Ties go to the lower article number. The total reads come from the Be-Read table.
            </p>
          </div>
        </Panel>
      </div>
    </>
  )
}

/** Runs the Popular-Rank job, then reloads the rankings. */
function useRecompute() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => api.post<JobResponse>('/api/jobs/popular-rank'),
    onSuccess: (result) => {
      const { daily, weekly, monthly } = result.rankings
      toast.success(`Rankings recomputed in ${formatNumber(Math.round(result.elapsedMs))} ms`, {
        description: `${daily.periods} days, ${weekly.periods} weeks and ${monthly.periods} months.`,
      })
      queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0]).startsWith('/api/top') })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) toast.info('The rankings are already being computed.')
      else toast.error('The rankings could not be computed', { description: error.message })
    },
  })
}

function ReadCounts({ item, unit, large = false }: { item: TopItem; unit: string; large?: boolean }) {
  const total = item.beRead?.readNum
  return (
    <div className={large ? 'flex items-end gap-6' : 'flex items-baseline gap-2 text-sm text-muted-foreground'}>
      {large ? (
        <>
          <div>
            <p className="text-4xl font-bold text-primary">{item.periodReads ?? '?'}</p>
            <p className="text-sm whitespace-nowrap text-muted-foreground">reads {unit}</p>
          </div>
          {item.beRead && (
            <div className="grid grid-cols-4 gap-5 border-l pl-6 text-sm">
              {[
                ['reads', item.beRead.readNum],
                ['comments', item.beRead.commentNum],
                ['agrees', item.beRead.agreeNum],
                ['shares', item.beRead.shareNum],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="text-lg font-semibold">{formatNumber(value as number)}</p>
                  <p className="text-muted-foreground">{label}</p>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <span className="font-semibold text-primary">{item.periodReads ?? '?'} reads</span> {unit}
          {total !== undefined && <span>· {formatNumber(total)} in total</span>}
        </>
      )}
    </div>
  )
}

function FeaturedCard({ item, unit }: { item: TopItem; unit: string }) {
  const { article } = item
  return (
    <Link
      to={`/articles/${item.aid}`}
      className="group grid overflow-hidden rounded-lg border bg-card transition-shadow hover:shadow-md md:grid-cols-[1fr_42%]"
    >
      <div className="flex flex-col p-7">
        <div className="flex items-center gap-2.5">
          <span className="flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-sm font-bold text-primary-foreground">
            <Trophy className="size-4" /> #1
          </span>
          {article && <CategoryChip category={article.category} />}
        </div>
        <h2 className="mt-5 line-clamp-2 text-3xl font-bold tracking-tight group-hover:text-accent-foreground">
          {article?.title ?? `Article ${item.aid}`}
        </h2>
        <p className="mt-3 line-clamp-3 text-base text-muted-foreground">
          {article?.abstract ?? 'The details of this article are on a server that did not answer.'}
        </p>
        {article && (
          <p className="mt-3 text-sm text-muted-foreground">
            {splitList(article.authors).join(', ')} · {LANGUAGES[article.language] ?? article.language}
          </p>
        )}
        <div className="mt-auto pt-7">
          <ReadCounts item={item} unit={unit} large />
        </div>
      </div>
      {/* Positioned so that the text, not the picture, sets the card's height. */}
      <div className="relative h-64 md:h-auto md:min-h-80">
        <ArticleImage src={item.media?.images[0]} alt="" className="absolute inset-0 size-full" />
      </div>
    </Link>
  )
}

function RankCard({ item, unit }: { item: TopItem; unit: string }) {
  const { article } = item
  return (
    <Link to={`/articles/${item.aid}`} className="group flex gap-5 rounded-lg border bg-card p-5 transition-shadow hover:shadow-md">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2.5">
          <span className="text-lg font-bold text-primary">#{item.rank}</span>
          {article && <CategoryChip category={article.category} />}
        </div>
        <h3 className="mt-3 line-clamp-2 text-lg font-semibold group-hover:text-accent-foreground">
          {article?.title ?? `Article ${item.aid}`}
        </h3>
        <div className="mt-auto pt-3">
          <ReadCounts item={item} unit={unit} />
        </div>
      </div>
      <ArticleImage src={item.media?.images[0]} alt="" className="size-28 shrink-0 rounded-md" />
    </Link>
  )
}

function TopSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-80 w-full rounded-lg" />
      <div className="grid gap-6 lg:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-36 rounded-lg" />
        ))}
      </div>
    </div>
  )
}
