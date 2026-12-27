import { keepPreviousData } from '@tanstack/react-query'
import { ChevronRight, Filter, MessageSquare, Pencil, RotateCcw, Route, Share2, ThumbsUp, UserRound, Users } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/layout/page-header'
import { CategoryChip, RegionChip, ServerChips } from '@/components/news/article-bits'
import { EditUserForm } from '@/components/news/edit-forms'
import { SegmentedFilter, SelectFilter, TextFilter } from '@/components/news/filters'
import { EmptyState, ErrorNotice, PartialNotice } from '@/components/news/notices'
import { Pagination } from '@/components/news/pagination'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useApi } from '@/hooks/use-api'
import { useSearchState } from '@/hooks/use-search-state'
import type { ItemResponse, ListResponse } from '@/lib/api'
import { formatDateTime, formatDay, formatNumber, LANGUAGES, splitList } from '@/lib/format'
import { usePageSections } from '@/lib/page-sections'
import { REGION_SERVER } from '@/lib/placement'
import type { ReadWithUserArticle, Region, User } from '@/lib/types'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 20
const FILTERS = ['region', 'gender', 'dept', 'grade', 'role', 'language', 'name', 'uid', 'sort', 'user'] as const

const SORTS: Record<string, { label: string; sort: string; order: string }> = {
  newest: { label: 'Newest first', sort: 'timestamp', order: 'desc' },
  oldest: { label: 'Oldest first', sort: 'timestamp', order: 'asc' },
  name: { label: 'Name, A to Z', sort: 'name', order: 'asc' },
  credits: { label: 'Most credits', sort: 'obtainedCredits', order: 'desc' },
}

// Values of the generator: 20 departments, 4 grades, 3 roles.
const options = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({ value: `${prefix}${i}`, label: `${prefix}${i}` }))
const DEPTS = options('dept', 20)
const GRADES = options('grade', 5).slice(1)
const ROLES = options('role', 3)

function routingNote(region: string, servers: string[]) {
  if (region) return `Users of ${region} are stored only on ${REGION_SERVER[region as Region] === 'dbms1' ? 'DBMS1' : 'DBMS2'}.`
  return servers.length === 2
    ? 'Users are split by region, so both servers are asked and the answers merged.'
    : 'Only one server answered: the users of the other region are missing.'
}

export function UsersPage() {
  usePageSections([
    { id: 'filters', label: 'Filters' },
    { id: 'results', label: 'Results' },
  ])
  const { values, page, update, clear, active } = useSearchState(FILTERS)
  const sort = SORTS[values.sort] ?? SORTS.newest

  const query = useApi<ListResponse<User>>(
    '/api/users',
    {
      region: values.region,
      gender: values.gender,
      dept: values.dept,
      grade: values.grade,
      role: values.role,
      language: values.language,
      name: values.name,
      uid: values.uid,
      sort: sort.sort,
      order: sort.order,
      offset: (page - 1) * PAGE_SIZE,
      limit: PAGE_SIZE,
    },
    { label: 'User search', placeholderData: keepPreviousData },
  )
  const data = query.data
  const filterCount = active - (values.sort ? 1 : 0) - (values.user ? 1 : 0)
  // Opening a user keeps the page and filters.
  const open = (uid: string) => update({ user: uid, page })

  return (
    <>
      <PageHeader
        title="Users"
        crumbs={[{ label: 'Users' }]}
        description="Users are stored by region: Beijing on DBMS1, Hong Kong on DBMS2. Select a user to see their reads."
      />

      <section id="filters" className="mb-6 scroll-mt-6 rounded-lg border bg-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold">
            <Filter className="size-4 text-primary" /> Filters
            <span className="text-sm font-normal text-muted-foreground">exact values, e.g. user5</span>
          </h2>
          {filterCount > 0 && (
            <Button variant="ghost" className="h-9 text-[15px]" onClick={clear}>
              <RotateCcw /> Clear all
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <SegmentedFilter
            label="Region"
            value={values.region}
            options={[{ value: '', label: 'All' }, { value: 'Beijing', label: 'Beijing' }, { value: 'Hong Kong', label: 'Hong Kong' }]}
            onChange={(region) => update({ region })}
          />
          <SelectFilter label="Gender" value={values.gender} options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} onChange={(gender) => update({ gender })} className="w-32" />
          <SelectFilter label="Language" value={values.language} options={Object.entries(LANGUAGES).map(([value, label]) => ({ value, label }))} onChange={(language) => update({ language })} className="w-32" />
          <SelectFilter
            label="Sort"
            value={values.sort || 'newest'}
            anyLabel={null}
            options={Object.entries(SORTS).map(([value, { label }]) => ({ value, label }))}
            onChange={(next) => update({ sort: next === 'newest' ? '' : next })}
            className="w-40"
          />
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <SelectFilter label="Department" value={values.dept} options={DEPTS} onChange={(dept) => update({ dept })} />
          <SelectFilter label="Grade" value={values.grade} options={GRADES} onChange={(grade) => update({ grade })} />
          <SelectFilter label="Role" value={values.role} options={ROLES} onChange={(role) => update({ role })} />
          <TextFilter label="Name" value={values.name} placeholder="e.g. user5" onChange={(name) => update({ name })} />
          <TextFilter label="User number" value={values.uid} placeholder="e.g. 5" onChange={(uid) => update({ uid })} />
        </div>
      </section>

      <section id="results" className="scroll-mt-6 space-y-5">
        {data && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-tint px-4 py-3 text-[15px]">
            <Route className="size-4 text-accent-foreground" />
            <span>
              <span className="font-semibold">{formatNumber(data.total)}</span> {data.total === 1 ? 'user' : 'users'} · answered by
            </span>
            <ServerChips servers={data.servers} />
            <span className="text-muted-foreground">{routingNote(values.region, data.servers)}</span>
          </div>
        )}
        {data?.partial && <PartialNotice>A server did not answer: the users of its region are missing.</PartialNotice>}
        {query.error && <ErrorNotice error={query.error} />}

        {query.isPending ? (
          <Skeleton className="h-96 rounded-lg" />
        ) : data && data.items.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title="No user matches"
            action={filterCount > 0 && <Button variant="outline" className="h-10 px-4 text-[15px]" onClick={clear}><RotateCcw /> Clear the filters</Button>}
          >
            Filters compare exact values: "user1" finds only the user named user1.
          </EmptyState>
        ) : (
          data && (
            <>
              <div className={cn('overflow-x-auto rounded-lg border bg-card', query.isPlaceholderData && 'opacity-60')}>
                <table className="w-full text-left text-[15px]">
                  <thead className="text-sm text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-5 py-3 font-normal">User</th>
                      <th className="px-3 py-3 font-normal">Region</th>
                      <th className="px-3 py-3 font-normal">Gender</th>
                      <th className="px-3 py-3 font-normal">Department</th>
                      <th className="px-3 py-3 font-normal">Grade</th>
                      <th className="px-3 py-3 font-normal">Role</th>
                      <th className="px-3 py-3 font-normal">Language</th>
                      <th className="px-3 py-3 text-right font-normal">Credits</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((user) => (
                      <tr
                        key={user.uid}
                        onClick={() => open(user.uid)}
                        className={cn('cursor-pointer border-b last:border-0 hover:bg-tint/60', values.user === user.uid && 'bg-tint')}
                      >
                        <td className="px-5 py-3">
                          <button type="button" className="text-left font-medium hover:text-accent-foreground" onClick={(e) => { e.stopPropagation(); open(user.uid) }}>
                            {user.name}
                          </button>
                          <span className="block text-sm text-muted-foreground">No. {user.uid}</span>
                        </td>
                        <td className="px-3 py-3"><RegionChip region={user.region} /></td>
                        <td className="px-3 py-3 capitalize">{user.gender}</td>
                        <td className="px-3 py-3">{user.dept}</td>
                        <td className="px-3 py-3">{user.grade}</td>
                        <td className="px-3 py-3">{user.role}</td>
                        <td className="px-3 py-3">{LANGUAGES[user.language] ?? user.language}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatNumber(user.obtainedCredits)}</td>
                        <td className="pr-4 text-muted-foreground"><ChevronRight className="size-4" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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

      <Sheet open={Boolean(values.user)} onOpenChange={(isOpen) => !isOpen && update({ user: '', page })}>
        <SheetContent className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl!">
          {values.user && <UserPanel key={values.user} uid={values.user} />}
        </SheetContent>
      </Sheet>
    </>
  )
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-[15px] font-medium">{children}</dd>
    </div>
  )
}

/** One user and their latest reads, with the articles (a join that can cross servers). */
function UserPanel({ uid }: { uid: string }) {
  const user = useApi<ItemResponse<User>>(`/api/users/${uid}`, undefined, { label: `User ${uid}` })
  const reads = useApi<ListResponse<ReadWithUserArticle>>(
    '/api/joins/user-read-article',
    { uid, sort: 'timestamp', order: 'desc', limit: 10 },
    { label: `Reads of user ${uid}, with articles` },
  )
  const item = user.data?.item
  const [editing, setEditing] = useState(false)

  return (
    <>
      <SheetHeader className="border-b p-6">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-md bg-tint text-primary"><UserRound /></span>
          <div>
            <SheetTitle className="text-2xl font-bold">{item?.name ?? `User ${uid}`}</SheetTitle>
            <SheetDescription className="text-[15px]">
              {item ? <>No. {item.uid} · stored on <ServerChips servers={[REGION_SERVER[item.region]]} className="align-middle" /></> : 'Loading…'}
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

      <div className="space-y-6 p-6">
        {user.error && <ErrorNotice error={user.error} />}
        {user.isPending ? (
          <Skeleton className="h-40 rounded-md" />
        ) : editing && item ? (
          <EditUserForm user={item} onClose={() => setEditing(false)} />
        ) : (
          item && (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
              <Detail label="Region"><RegionChip region={item.region} /></Detail>
              <Detail label="Gender"><span className="capitalize">{item.gender}</span></Detail>
              <Detail label="Language">{LANGUAGES[item.language] ?? item.language}</Detail>
              <Detail label="Department">{item.dept}</Detail>
              <Detail label="Grade">{item.grade}</Detail>
              <Detail label="Role">{item.role}</Detail>
              <Detail label="Email">{item.email}</Detail>
              <Detail label="Phone">{item.phone}</Detail>
              <Detail label="Credits">{formatNumber(item.obtainedCredits)}</Detail>
              <Detail label="Preferred tags">{splitList(item.preferTags).map((tag) => `#${tag}`).join(' ')}</Detail>
              <Detail label="Registered">{formatDay(item.timestamp)}</Detail>
              <div className="self-end">
                <Button variant="outline" className="h-9 px-3 text-[15px]" onClick={() => setEditing(true)}>
                  <Pencil /> Edit
                </Button>
              </div>
            </dl>
          )
        )}

        <div className="border-t pt-6">
          <div className="mb-1 flex items-center justify-between gap-3">
            <h3 className="text-lg font-bold">Latest reads</h3>
            {reads.data && <ServerChips servers={reads.data.servers} />}
          </div>
          <p className="mb-4 text-sm text-muted-foreground">
            {item?.region === 'Hong Kong'
              ? 'The reads are on DBMS2, which also holds every article: the join stays on one server.'
              : item?.region === 'Beijing'
                ? 'The reads are on DBMS1, with the science articles. Technology articles are only on DBMS2, so the join crosses servers for them.'
                : "The reads are on the user's server; their articles may come from the other one."}
            {reads.data && <> {formatNumber(reads.data.total)} reads in all.</>}
          </p>
          {reads.data?.partial && <div className="mb-4"><PartialNotice>Some articles are on a server that did not answer.</PartialNotice></div>}
          {reads.error ? (
            <ErrorNotice error={reads.error} />
          ) : reads.isPending ? (
            <Skeleton className="h-64 rounded-md" />
          ) : reads.data.items.length === 0 ? (
            <p className="text-[15px] text-muted-foreground">This user has not read anything yet.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {reads.data.items.map((read) => (
                <li key={read.id}>
                  <Link to={`/articles/${read.aid}`} className="flex items-center gap-4 px-4 py-3 hover:bg-tint/60">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {read.article && <CategoryChip category={read.article.category} className="px-2 py-0.5 text-xs" />}
                        <span className="truncate font-medium">{read.article?.title ?? `Article ${read.aid}`}</span>
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {formatDateTime(read.timestamp)} · {read.readTimeLength} s
                      </p>
                    </div>
                    <span className="flex gap-2 [&_svg]:size-4">
                      <ThumbsUp aria-label={read.agreeOrNot ? 'agreed' : 'did not agree'} className={read.agreeOrNot ? 'text-primary' : 'text-border'} />
                      <MessageSquare aria-label={read.commentOrNot ? 'commented' : 'no comment'} className={read.commentOrNot ? 'text-primary' : 'text-border'} />
                      <Share2 aria-label={read.shareOrNot ? 'shared' : 'not shared'} className={read.shareOrNot ? 'text-primary' : 'text-border'} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  )
}
