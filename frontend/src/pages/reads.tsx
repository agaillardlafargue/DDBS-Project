import { keepPreviousData } from '@tanstack/react-query'
import { Combine, Filter, MessageSquare, RotateCcw, Route, Share2, ThumbsUp } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/layout/page-header'
import { CategoryChip, RegionChip, ServerChips } from '@/components/news/article-bits'
import { DateFilter, SegmentedFilter, SelectFilter, TextFilter } from '@/components/news/filters'
import { EmptyState, ErrorNotice, PartialNotice } from '@/components/news/notices'
import { Pagination } from '@/components/news/pagination'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApi } from '@/hooks/use-api'
import { useSearchState } from '@/hooks/use-search-state'
import type { ListResponse, Params } from '@/lib/api'
import { formatDateTime, formatNumber, LANGUAGES } from '@/lib/format'
import { usePageSections } from '@/lib/page-sections'
import type { Article, Read, User } from '@/lib/types'
import { cn } from '@/lib/utils'

type Row = Read & { user?: User; article?: Article | null }
type Tab = 'reads' | 'user-read' | 'user-read-article'

const TABS: { value: Tab; label: string; path: string; query: string }[] = [
  { value: 'reads', label: 'Reads', path: '/api/reads', query: 'Reads' },
  { value: 'user-read', label: 'Reads + users', path: '/api/joins/user-read', query: 'Join: reads and users' },
  { value: 'user-read-article', label: 'Reads + users + articles', path: '/api/joins/user-read-article', query: 'Join: reads, users and articles' },
]

const READ_FILTERS = ['region', 'uid', 'aid', 'agreeOrNot', 'commentOrNot', 'shareOrNot', 'from', 'to', 'sort'] as const
const USER_FILTERS = ['gender', 'dept', 'grade', 'role', 'userLanguage'] as const
const ARTICLE_FILTERS = ['category', 'articleTags', 'authors', 'articleLanguage'] as const
const KEYS = ['tab', ...READ_FILTERS, ...USER_FILTERS, ...ARTICLE_FILTERS] as const

const SORTS: Record<string, { label: string; sort: string; order: string }> = {
  newest: { label: 'Newest first', sort: 'timestamp', order: 'desc' },
  oldest: { label: 'Oldest first', sort: 'timestamp', order: 'asc' },
  longest: { label: 'Longest reading', sort: 'readTimeLength', order: 'desc' },
}

const PAGE_SIZE = 20
const FIRST_DAY = '2017-09-25' // reads of the dataset (UTC)
const LAST_DAY = '2018-01-19'
const DAY_MS = 86_400_000

const options = (prefix: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ value: `${prefix}${from + i}`, label: `${prefix}${from + i}` }))
const YES_NO = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
]
const LANGUAGE_OPTIONS = Object.entries(LANGUAGES).map(([value, label]) => ({ value, label }))

/** How the query used the servers, from the placement rules. */
function routingNote(tab: Tab, region: string, servers: string[]) {
  const asked = servers.length === 2 ? 'both servers were asked and their answers merged' : `only ${servers[0] === 'dbms1' ? 'DBMS1' : 'DBMS2'} was asked`
  if (tab === 'reads') {
    return region ? `Reads are stored with their reader: ${asked}.` : `Reads are split by the reader's region, so ${asked}.`
  }
  if (tab === 'user-read') {
    return `Local join: a read is on the same server as its user, so each server joins its own fragments (${asked}).`
  }
  return region === 'Hong Kong'
    ? 'DBMS2 holds the reads of Hong Kong and every article, so this join stays on DBMS2.'
    : 'Can cross servers: DBMS1 has reads of technology articles but not the articles, which come from DBMS2. Only article numbers and the articles of this page move between servers.'
}

export function ReadsPage() {
  usePageSections([
    { id: 'filters', label: 'Filters' },
    { id: 'results', label: 'Results' },
  ])
  const { values, page, update, clear } = useSearchState(KEYS)
  const tab = TABS.find((t) => t.value === values.tab) ?? TABS[0]
  const withUsers = tab.value !== 'reads'
  const withArticles = tab.value === 'user-read-article'
  const sort = SORTS[values.sort] ?? SORTS.newest

  // Only the filters of this tab: the API refuses unknown parameters.
  const params: Params = {
    region: values.region,
    uid: values.uid,
    aid: values.aid,
    agreeOrNot: values.agreeOrNot,
    commentOrNot: values.commentOrNot,
    shareOrNot: values.shareOrNot,
    since: values.from ? Date.parse(`${values.from}T00:00:00Z`) : undefined,
    until: values.to ? Date.parse(`${values.to}T00:00:00Z`) + DAY_MS : undefined, // the whole last day
    sort: sort.sort,
    order: sort.order,
    offset: (page - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
  }
  if (withUsers) for (const key of USER_FILTERS) params[key] = values[key]
  if (withArticles) for (const key of ARTICLE_FILTERS) params[key] = values[key]

  const query = useApi<ListResponse<Row>>(tab.path, params, { label: tab.query, placeholderData: keepPreviousData })
  const data = query.data
  const shownKeys: readonly string[] = [...READ_FILTERS, ...(withUsers ? USER_FILTERS : []), ...(withArticles ? ARTICLE_FILTERS : [])]
  const filterCount = shownKeys.filter((key) => key !== 'sort' && values[key as (typeof KEYS)[number]]).length

  return (
    <>
      <PageHeader
        title="Reads & joins"
        crumbs={[{ label: 'Reads & joins' }]}
        description="Reads alone, joined with their users, or with their users and articles. Compare how each query uses the servers."
      />

      <Tabs value={tab.value} onValueChange={(value) => update({ tab: value === 'reads' ? '' : value })} className="mb-6">
        <TabsList className="h-11! bg-card p-1 shadow-xs ring-1 ring-border">
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value} className="px-5 text-[15px] data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <section id="filters" className="mb-6 scroll-mt-6 space-y-5 rounded-lg border bg-card p-5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold">
            <Filter className="size-4 text-primary" /> Filters
            <span className="text-sm font-normal text-muted-foreground">exact values · reads from {FIRST_DAY} to {LAST_DAY}, UTC</span>
          </h2>
          {filterCount > 0 && (
            <Button variant="ghost" className="h-9 text-[15px]" onClick={() => { clear(); if (tab.value !== 'reads') update({ tab: tab.value }) }}>
              <RotateCcw /> Clear all
            </Button>
          )}
        </div>

        <FilterGroup title="Reads">
          <div className="flex flex-wrap items-end gap-4">
            <SegmentedFilter
              label="Region of the reader"
              value={values.region}
              options={[{ value: '', label: 'All' }, { value: 'Beijing', label: 'Beijing' }, { value: 'Hong Kong', label: 'Hong Kong' }]}
              onChange={(region) => update({ region })}
            />
            <SelectFilter label="Agreed" value={values.agreeOrNot} options={YES_NO} onChange={(agreeOrNot) => update({ agreeOrNot })} className="w-28" />
            <SelectFilter label="Commented" value={values.commentOrNot} options={YES_NO} onChange={(commentOrNot) => update({ commentOrNot })} className="w-28" />
            <SelectFilter label="Shared" value={values.shareOrNot} options={YES_NO} onChange={(shareOrNot) => update({ shareOrNot })} className="w-28" />
            <SelectFilter
              label="Sort"
              value={values.sort || 'newest'}
              anyLabel={null}
              options={Object.entries(SORTS).map(([value, { label }]) => ({ value, label }))}
              onChange={(next) => update({ sort: next === 'newest' ? '' : next })}
              className="w-44"
            />
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <TextFilter label="User number" value={values.uid} placeholder="e.g. 5" onChange={(uid) => update({ uid })} />
            <TextFilter label="Article number" value={values.aid} placeholder="e.g. 14" onChange={(aid) => update({ aid })} />
            <DateFilter label="From" value={values.from} min={FIRST_DAY} max={LAST_DAY} onChange={(from) => update({ from })} />
            <DateFilter label="To (included)" value={values.to} min={FIRST_DAY} max={LAST_DAY} onChange={(to) => update({ to })} />
          </div>
        </FilterGroup>

        {withUsers && (
          <FilterGroup title="Users">
            <div className="grid gap-4 sm:grid-cols-3 xl:grid-cols-5">
              <SelectFilter label="Gender" value={values.gender} options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} onChange={(gender) => update({ gender })} />
              <SelectFilter label="Department" value={values.dept} options={options('dept', 0, 19)} onChange={(dept) => update({ dept })} />
              <SelectFilter label="Grade" value={values.grade} options={options('grade', 1, 4)} onChange={(grade) => update({ grade })} />
              <SelectFilter label="Role" value={values.role} options={options('role', 0, 2)} onChange={(role) => update({ role })} />
              <SelectFilter label="Language" value={values.userLanguage} options={LANGUAGE_OPTIONS} onChange={(userLanguage) => update({ userLanguage })} />
            </div>
          </FilterGroup>
        )}

        {withArticles && (
          <FilterGroup title="Articles">
            <div className="flex flex-wrap items-end gap-4">
              <SegmentedFilter
                label="Category"
                value={values.category}
                options={[{ value: '', label: 'All' }, { value: 'science', label: 'Science' }, { value: 'technology', label: 'Technology' }]}
                onChange={(category) => update({ category })}
              />
              <SelectFilter label="Language" value={values.articleLanguage} options={LANGUAGE_OPTIONS} onChange={(articleLanguage) => update({ articleLanguage })} className="w-32" />
              <TextFilter label="Tag" value={values.articleTags} placeholder="e.g. tags28" onChange={(articleTags) => update({ articleTags })} className="w-48" />
              <TextFilter label="Author" value={values.authors} placeholder="e.g. author1464" onChange={(authors) => update({ authors })} className="w-52" />
            </div>
          </FilterGroup>
        )}
      </section>

      <section id="results" className="scroll-mt-6 space-y-5">
        {data && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-tint px-4 py-3 text-[15px]">
            <Route className="size-4 text-accent-foreground" />
            <span>
              <span className="font-semibold">{formatNumber(data.total)}</span> {data.total === 1 ? 'read' : 'reads'} in {formatNumber(data.elapsedMs)} ms · answered by
            </span>
            <ServerChips servers={data.servers} />
            <span className="text-muted-foreground">{routingNote(tab.value, values.region, data.servers)}</span>
          </div>
        )}
        {data?.partial && (
          <PartialNotice>
            {withArticles ? 'A server did not answer: some reads or their articles are missing.' : 'A server did not answer: the reads of its region are missing.'}
          </PartialNotice>
        )}
        {query.error && <ErrorNotice error={query.error} />}

        {query.isPending ? (
          <Skeleton className="h-96 rounded-lg" />
        ) : data && data.items.length === 0 ? (
          <EmptyState icon={<Combine />} title="No read matches">
            Try fewer filters. Text filters compare exact values.
          </EmptyState>
        ) : (
          data && (
            <>
              <ReadsTable rows={data.items} withUsers={withUsers} withArticles={withArticles} dimmed={query.isPlaceholderData} />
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

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-t pt-4 first-of-type:border-0 first-of-type:pt-0">
      <legend className="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">{title}</legend>
      {children}
    </fieldset>
  )
}

function Flags({ read }: { read: Read }) {
  return (
    <span className="flex gap-2 [&_svg]:size-4">
      <ThumbsUp aria-label={read.agreeOrNot ? 'agreed' : 'did not agree'} className={read.agreeOrNot ? 'text-primary' : 'text-border'} />
      <MessageSquare aria-label={read.commentOrNot ? 'commented' : 'no comment'} className={read.commentOrNot ? 'text-primary' : 'text-border'} />
      <Share2 aria-label={read.shareOrNot ? 'shared' : 'not shared'} className={read.shareOrNot ? 'text-primary' : 'text-border'} />
    </span>
  )
}

function ReadsTable({ rows, withUsers, withArticles, dimmed }: { rows: Row[]; withUsers: boolean; withArticles: boolean; dimmed: boolean }) {
  const th = 'px-3 py-3 font-normal'
  return (
    <div className={cn('overflow-x-auto rounded-lg border bg-card', dimmed && 'opacity-60')}>
      <table className="w-full text-left text-[15px]">
        <thead className="text-sm text-muted-foreground">
          <tr className="border-b">
            <th className={cn(th, 'pl-5')}>When</th>
            <th className={th}>{withUsers ? 'Reader' : 'User'}</th>
            {withUsers && <th className={th}>Region</th>}
            {withUsers && <th className={th}>Dept · grade</th>}
            <th className={th}>Article</th>
            <th className={cn(th, 'text-right')}>Time</th>
            <th className={th}>Actions</th>
            {!withUsers && <th className={th}>Comment</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((read) => (
            <tr key={read.id} className="border-b last:border-0">
              <td className="py-3 pr-3 pl-5 whitespace-nowrap">{formatDateTime(read.timestamp)}</td>
              <td className="px-3 py-3 whitespace-nowrap">
                <Link to={`/users?user=${read.uid}`} className="font-medium hover:text-accent-foreground">
                  {read.user?.name ?? `User ${read.uid}`}
                </Link>
                {read.user && <span className="block text-sm text-muted-foreground capitalize">{read.user.gender} · {LANGUAGES[read.user.language] ?? read.user.language}</span>}
              </td>
              {withUsers && <td className="px-3 py-3">{read.user && <RegionChip region={read.user.region} />}</td>}
              {withUsers && <td className="px-3 py-3 whitespace-nowrap">{read.user && `${read.user.dept} · ${read.user.grade}`}</td>}
              <td className="px-3 py-3">
                <Link to={`/articles/${read.aid}`} className="flex items-center gap-2 hover:text-accent-foreground">
                  {withArticles && read.article && <CategoryChip category={read.article.category} className="px-2 py-0.5 text-xs" />}
                  <span className="whitespace-nowrap">{read.article?.title ?? `Article ${read.aid}`}</span>
                  {withArticles && read.article === null && <span className="text-sm text-warning">unavailable</span>}
                </Link>
              </td>
              <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{read.readTimeLength} s</td>
              <td className="px-3 py-3"><Flags read={read} /></td>
              {!withUsers && <td className="max-w-56 truncate px-3 py-3 text-muted-foreground">{read.commentOrNot ? read.commentDetail : '–'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
