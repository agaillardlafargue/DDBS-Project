import { keepPreviousData } from '@tanstack/react-query'
import { Filter, Newspaper, RotateCcw, Route } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { ArticleCard } from '@/components/news/article-card'
import { ServerChips } from '@/components/news/article-bits'
import { SegmentedFilter, SelectFilter, TextFilter } from '@/components/news/filters'
import { EmptyState, ErrorNotice, PartialNotice } from '@/components/news/notices'
import { Pagination } from '@/components/news/pagination'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useApi } from '@/hooks/use-api'
import { useSearchState } from '@/hooks/use-search-state'
import type { ListResponse } from '@/lib/api'
import { formatNumber, LANGUAGES } from '@/lib/format'
import { usePageSections } from '@/lib/page-sections'
import type { Article } from '@/lib/types'

const PAGE_SIZE = 20
const FILTERS = ['category', 'language', 'title', 'articleTags', 'authors', 'aid', 'sort'] as const

const SORTS: Record<string, { label: string; sort: string; order: string }> = {
  newest: { label: 'Newest first', sort: 'timestamp', order: 'desc' },
  oldest: { label: 'Oldest first', sort: 'timestamp', order: 'asc' },
  title: { label: 'Title, A to Z', sort: 'title', order: 'asc' },
  'title-desc': { label: 'Title, Z to A', sort: 'title', order: 'desc' },
}

/** Why the answer came from these servers, in the words of the placement rules. */
function routingNote(category: string, servers: string[]) {
  if (category === 'technology') return 'Technology articles are stored only on DBMS2.'
  if (category === 'science') {
    return servers.length === 1
      ? 'Science articles are on both servers, so one of them is enough.'
      : 'Science articles are on both servers.'
  }
  return servers.length === 1
    ? 'DBMS2 holds every article (science and technology), so it answers alone.'
    : 'DBMS2 was unavailable, so the copies of science articles on DBMS1 were used.'
}

export function ArticlesPage() {
  usePageSections([
    { id: 'filters', label: 'Filters' },
    { id: 'results', label: 'Results' },
  ])
  const { values, page, update, clear, active } = useSearchState(FILTERS)
  const sort = SORTS[values.sort] ?? SORTS.newest

  const query = useApi<ListResponse<Article>>(
    '/api/articles',
    {
      category: values.category,
      language: values.language,
      title: values.title,
      articleTags: values.articleTags,
      authors: values.authors,
      aid: values.aid,
      sort: sort.sort,
      order: sort.order,
      offset: (page - 1) * PAGE_SIZE,
      limit: PAGE_SIZE,
    },
    { label: 'Article search', placeholderData: keepPreviousData },
  )
  const data = query.data
  const filtered = active - (values.sort ? 1 : 0) > 0

  return (
    <>
      <PageHeader
        title="Articles"
        crumbs={[{ label: 'Articles' }]}
        description="Search the articles of both servers. Science articles are stored on both, technology articles only on DBMS2."
      />

      <section id="filters" className="mb-6 scroll-mt-6 rounded-lg border bg-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold">
            <Filter className="size-4 text-primary" /> Filters
            <span className="text-sm font-normal text-muted-foreground">exact values, e.g. title14, tags28, author1464</span>
          </h2>
          {active > 0 && (
            <Button variant="ghost" className="h-9 text-[15px]" onClick={clear}>
              <RotateCcw /> Clear all
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <SegmentedFilter
            label="Category"
            value={values.category}
            options={[{ value: '', label: 'All' }, { value: 'science', label: 'Science' }, { value: 'technology', label: 'Technology' }]}
            onChange={(category) => update({ category })}
          />
          <SelectFilter
            label="Language"
            value={values.language}
            options={Object.entries(LANGUAGES).map(([value, label]) => ({ value, label }))}
            onChange={(language) => update({ language })}
            className="w-36"
          />
          <SelectFilter
            label="Sort"
            value={values.sort || 'newest'}
            anyLabel={null}
            options={Object.entries(SORTS).map(([value, { label }]) => ({ value, label }))}
            onChange={(next) => update({ sort: next === 'newest' ? '' : next })}
            className="w-44"
          />
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
          <TextFilter label="Title" value={values.title} placeholder="e.g. title14" onChange={(title) => update({ title })} />
          <TextFilter label="Tag" value={values.articleTags} placeholder="e.g. tags28" onChange={(articleTags) => update({ articleTags })} />
          <TextFilter label="Author" value={values.authors} placeholder="e.g. author1464" onChange={(authors) => update({ authors })} />
          <TextFilter label="Article number" value={values.aid} placeholder="e.g. 14" onChange={(aid) => update({ aid })} />
        </div>
      </section>

      <section id="results" className="scroll-mt-6 space-y-5">
        {data && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-tint px-4 py-3 text-[15px]">
            <Route className="size-4 text-accent-foreground" />
            <span>
              <span className="font-semibold">{formatNumber(data.total)}</span> {data.total === 1 ? 'article' : 'articles'} · answered by
            </span>
            <ServerChips servers={data.servers} />
            <span className="text-muted-foreground">{routingNote(values.category, data.servers)}</span>
          </div>
        )}
        {data?.partial && <PartialNotice>A server did not answer: technology articles may be missing.</PartialNotice>}
        {query.error && <ErrorNotice error={query.error} />}

        {query.isPending ? (
          <div className="grid gap-5 xl:grid-cols-2">
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-36 rounded-lg" />)}
          </div>
        ) : data && data.items.length === 0 ? (
          <EmptyState
            icon={<Newspaper />}
            title="No article matches"
            action={filtered && <Button variant="outline" className="h-10 px-4 text-[15px]" onClick={clear}><RotateCcw /> Clear the filters</Button>}
          >
            Filters compare exact values: "title1" finds only the article titled title1.
          </EmptyState>
        ) : (
          data && (
            <>
              <div className={`grid gap-5 xl:grid-cols-2 ${query.isPlaceholderData ? 'opacity-60' : ''}`}>
                {data.items.map((article) => <ArticleCard key={article.aid} article={article} />)}
              </div>
              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                total={data.total}
                onChange={(next) => {
                  update({ page: next })
                  document.getElementById('results')?.scrollIntoView({ behavior: 'smooth' })
                }}
              />
            </>
          )
        )}
      </section>
    </>
  )
}
