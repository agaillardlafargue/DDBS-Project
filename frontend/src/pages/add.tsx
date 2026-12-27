import { ArrowRight, CircleAlert, FilePlus2, Info, Loader2, Plus, UserPlus, BookOpenCheck } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { PageHeader, Panel } from '@/components/layout/page-header'
import { CategoryChip, RegionChip } from '@/components/news/article-bits'
import { SegmentedFilter } from '@/components/news/filters'
import { FormField, PlacementPreview, TextArea, TextInput, WriteResultCard } from '@/components/news/form-bits'
import { ErrorNotice } from '@/components/news/notices'
import { ArticleFields, UserFields } from '@/components/news/row-fields'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useApi } from '@/hooks/use-api'
import { useWrite } from '@/hooks/use-write'
import type { ItemResponse } from '@/lib/api'
import { usePageSections } from '@/lib/page-sections'
import { ARTICLE_SERVERS, REGION_SERVER } from '@/lib/placement'
import { checkArticle, checkUser, EMPTY_ARTICLE, EMPTY_USER, isCount, REQUIRED, trimmed, userBody, type ArticleValues, type Errors, type UserValues } from '@/lib/row-forms'
import type { Article, Category, Read, Region, User } from '@/lib/types'
import { NotFoundPage } from './not-found'

const REGIONS = [{ value: 'Beijing', label: 'Beijing' }, { value: 'Hong Kong', label: 'Hong Kong' }]
const CATEGORIES = [{ value: 'science', label: 'Science' }, { value: 'technology', label: 'Technology' }]

function Actions({ pending, onReset }: { pending: boolean; onReset: () => void }) {
  return (
    <div className="flex items-center gap-3 border-t pt-5">
      <Button type="submit" className="h-10 px-5 text-[15px]" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Plus />}
        Save
      </Button>
      <Button type="button" variant="ghost" className="h-10 text-[15px]" onClick={onReset} disabled={pending}>
        Clear the form
      </Button>
      <span className="ml-auto text-sm text-muted-foreground"><span className="text-destructive">*</span> required</span>
    </div>
  )
}

function FormLayout({ form, side }: { form: ReactNode; side: ReactNode }) {
  return (
    <div className="grid items-start gap-6 2xl:grid-cols-[1fr_22rem]">
      {form}
      <div className="space-y-6 2xl:sticky 2xl:top-6">{side}</div>
    </div>
  )
}

const ADD: Record<string, { title: string; description: string; form: () => ReactNode }> = {
  user: {
    title: 'New user',
    description: 'A user is stored on the server of their region: Beijing on DBMS1, Hong Kong on DBMS2.',
    form: () => <UserForm />,
  },
  article: {
    title: 'New article',
    description: 'Science articles are written to both servers, technology articles to DBMS2 only.',
    form: () => <ArticleForm />,
  },
  read: {
    title: 'New read',
    description: "A read is stored with its user, and counted in the article's Be-Read row on every server holding the article.",
    form: () => <ReadForm />,
  },
}

export function AddPage() {
  const { kind = '' } = useParams()
  const page = ADD[kind]
  usePageSections(page ? [{ id: 'form', label: page.title }, { id: 'placement', label: 'Where it goes' }] : [])
  if (!page) return <NotFoundPage />
  return (
    <>
      <PageHeader title={page.title} crumbs={[{ label: 'Add data' }, { label: page.title }]} description={page.description} />
      {/* A new key per kind: switching forms starts from an empty one. */}
      <div key={kind}>{page.form()}</div>
    </>
  )
}

// ------------------------------------------------------------------ user

function UserForm() {
  const [user, setUser] = useState(EMPTY_USER)
  const [errors, setErrors] = useState<Errors<keyof UserValues>>({})
  const insert = useWrite<User>('post', '/api/users', 'New user')
  const set = (key: keyof UserValues) => (value: string) => {
    setUser((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found = checkUser(user)
    setErrors(found)
    if (Object.keys(found).length) return
    insert.mutate(userBody(user))
  }
  const reset = () => { setUser(EMPTY_USER); setErrors({}); insert.reset() }
  const server = user.region ? REGION_SERVER[user.region as Region] : null
  const saved = insert.data?.item

  return (
    <FormLayout
      form={
        <Panel id="form" title="User" icon={<UserPlus />}>
          <form onSubmit={submit} noValidate className="space-y-5">
            <FormField as="div" label="Region" required error={errors.region} hint="Decides the server.">
              <SegmentedFilter value={user.region} options={REGIONS} onChange={set('region')} />
            </FormField>
            <UserFields user={user} errors={errors} set={set} />
            {insert.error && <ErrorNotice error={insert.error} />}
            <Actions pending={insert.isPending} onReset={reset} />
          </form>
        </Panel>
      }
      side={
        <section id="placement" className="scroll-mt-6 space-y-6">
          {insert.data && saved ? (
            <WriteResultCard
              title={`${saved.name} saved`}
              response={insert.data}
              details={<>Number <span className="font-mono text-foreground">{saved.uid}</span>, given by the server.</>}
              link={<Link to={`/users?user=${saved.uid}`} className="flex items-center gap-1.5 text-[15px] font-medium text-accent-foreground hover:underline">Open the user <ArrowRight className="size-4" /></Link>}
            />
          ) : (
            <PlacementPreview title="Where it goes" empty="Choose a region to see the server." rows={[{ label: 'User', servers: server ? [server] : null }]} />
          )}
          <Note>The user number is chosen by the server. Their reads will be stored on the same server.</Note>
        </section>
      }
    />
  )
}

// ------------------------------------------------------------------ article

function ArticleForm() {
  const [article, setArticle] = useState(EMPTY_ARTICLE)
  const [errors, setErrors] = useState<Errors<keyof ArticleValues>>({})
  const insert = useWrite<Article>('post', '/api/articles', 'New article')
  const set = (key: keyof ArticleValues) => (value: string) => {
    setArticle((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found = checkArticle(article)
    setErrors(found)
    if (Object.keys(found).length) return
    insert.mutate(trimmed(article))
  }
  const reset = () => { setArticle(EMPTY_ARTICLE); setErrors({}); insert.reset() }
  const servers = article.category ? ARTICLE_SERVERS[article.category as Category] : null
  const saved = insert.data?.item

  return (
    <FormLayout
      form={
        <Panel id="form" title="Article" icon={<FilePlus2 />}>
          <form onSubmit={submit} noValidate className="space-y-5">
            <FormField as="div" label="Category" required error={errors.category} hint="Decides the servers.">
              <SegmentedFilter value={article.category} options={CATEGORIES} onChange={set('category')} />
            </FormField>
            <ArticleFields article={article} errors={errors} set={set} />
            {insert.error && <ErrorNotice error={insert.error} />}
            <Actions pending={insert.isPending} onReset={reset} />
          </form>
        </Panel>
      }
      side={
        <section id="placement" className="scroll-mt-6 space-y-6">
          {insert.data && saved ? (
            <WriteResultCard
              title={`${saved.title} saved`}
              response={insert.data}
              details={<>Number <span className="font-mono text-foreground">{saved.aid}</span>, given by the server. <CategoryChip category={saved.category} className="ml-1 px-2 py-0 text-xs" /></>}
              link={<Link to={`/articles/${saved.aid}`} className="flex items-center gap-1.5 text-[15px] font-medium text-accent-foreground hover:underline">Open the article <ArrowRight className="size-4" /></Link>}
            />
          ) : (
            <PlacementPreview
              title="Where it goes"
              empty="Choose a category to see the servers."
              rows={[{ label: 'Article', servers }, { label: 'Its Be-Read row, at its first read', servers }]}
            />
          )}
          <Note>
            Text, images and videos live in HDFS and are uploaded by the loader (<span className="font-mono">ddbs.media</span>). This form stores the article's details; it starts without media.
          </Note>
        </section>
      }
    />
  )
}

// ------------------------------------------------------------------ read

const EMPTY_READ = { uid: '', aid: '', readTimeLength: '', agreeOrNot: false, commentOrNot: false, shareOrNot: false, commentDetail: '' }
type ReadKey = 'uid' | 'aid' | 'readTimeLength' | 'commentDetail'

/** Shows who or what a number refers to, as it is typed. */
function Lookup<T>({ path, render }: { path: string | null; render: (item: T) => ReactNode }) {
  const query = useApi<ItemResponse<T>>(path ?? '', undefined, { enabled: Boolean(path), retry: false })
  if (!path) return null
  if (query.isPending) return <span className="text-sm text-muted-foreground">Looking…</span>
  if (query.error) return <span className="flex items-center gap-1.5 text-sm text-destructive"><CircleAlert className="size-4" />{query.error.message}</span>
  return <span className="flex items-center gap-2 text-sm">{render(query.data.item)}</span>
}

function ReadForm() {
  const [read, setRead] = useState(EMPTY_READ)
  const [errors, setErrors] = useState<Errors<ReadKey>>({})
  const insert = useWrite<Read>('post', '/api/reads', 'New read')
  const set = (key: ReadKey) => (value: string) => {
    setRead((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
  }
  const flag = (key: 'agreeOrNot' | 'commentOrNot' | 'shareOrNot') => (checked: boolean) => setRead((current) => ({ ...current, [key]: checked }))

  // Placement preview: look up the user and the article as they are typed.
  const uid = read.uid.trim()
  const aid = read.aid.trim()
  const user = useApi<ItemResponse<User>>(`/api/users/${encodeURIComponent(uid)}`, undefined, { enabled: Boolean(uid), retry: false })
  const article = useApi<ItemResponse<Article>>(`/api/articles/${encodeURIComponent(aid)}`, undefined, { enabled: Boolean(aid), retry: false })
  const userServer = uid && user.data ? REGION_SERVER[user.data.item.region] : null
  const articleServers = aid && article.data ? ARTICLE_SERVERS[article.data.item.category] : null

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found: Errors<ReadKey> = {}
    if (!uid) found.uid = REQUIRED
    if (!aid) found.aid = REQUIRED
    if (!read.readTimeLength.trim()) found.readTimeLength = REQUIRED
    else if (!isCount(read.readTimeLength)) found.readTimeLength = 'Whole seconds, 0 or more'
    if (read.commentOrNot && !read.commentDetail.trim()) found.commentDetail = 'Write the comment, or untick "Commented"'
    setErrors(found)
    if (Object.keys(found).length) return
    insert.mutate({
      uid,
      aid,
      readTimeLength: Number(read.readTimeLength),
      agreeOrNot: read.agreeOrNot,
      commentOrNot: read.commentOrNot,
      commentDetail: read.commentOrNot ? read.commentDetail.trim() : '',
      shareOrNot: read.shareOrNot,
    })
  }
  const reset = () => { setRead(EMPTY_READ); setErrors({}); insert.reset() }

  return (
    <FormLayout
      form={
        <Panel id="form" title="Read" icon={<BookOpenCheck />}>
          <form onSubmit={submit} noValidate className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <FormField label="User number" required error={errors.uid} hint={<Lookup<User> path={uid ? `/api/users/${encodeURIComponent(uid)}` : null} render={(u) => <>{u.name} <RegionChip region={u.region} /></>} />}>
                <TextInput value={read.uid} onChange={set('uid')} invalid={!!errors.uid} placeholder="e.g. 5" />
              </FormField>
              <FormField label="Article number" required error={errors.aid} hint={<Lookup<Article> path={aid ? `/api/articles/${encodeURIComponent(aid)}` : null} render={(a) => <>{a.title} <CategoryChip category={a.category} className="px-2 py-0 text-xs" /></>} />}>
                <TextInput value={read.aid} onChange={set('aid')} invalid={!!errors.aid} placeholder="e.g. 14" />
              </FormField>
              <FormField label="Reading time, in seconds" required error={errors.readTimeLength}>
                <TextInput value={read.readTimeLength} onChange={set('readTimeLength')} invalid={!!errors.readTimeLength} inputMode="numeric" placeholder="e.g. 45" />
              </FormField>
            </div>
            <div className="flex flex-wrap gap-6">
              {([['agreeOrNot', 'Agreed'], ['commentOrNot', 'Commented'], ['shareOrNot', 'Shared']] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2.5 text-[15px]">
                  <Checkbox checked={read[key]} onCheckedChange={(checked) => flag(key)(checked === true)} className="size-5" />
                  {label}
                </label>
              ))}
            </div>
            {read.commentOrNot && (
              <FormField label="Comment" required error={errors.commentDetail}>
                <TextArea value={read.commentDetail} onChange={set('commentDetail')} invalid={!!errors.commentDetail} />
              </FormField>
            )}
            {insert.error && <ErrorNotice error={insert.error} />}
            <Actions pending={insert.isPending} onReset={reset} />
          </form>
        </Panel>
      }
      side={
        <section id="placement" className="scroll-mt-6 space-y-6">
          {insert.data ? (
            <WriteResultCard
              title="Read saved"
              response={insert.data}
              details={
                <>
                  The read is on {userServer ? userServer.toUpperCase() : "the user's server"}; the article's Be-Read row was counted on{' '}
                  {articleServers ? articleServers.map((s) => s.toUpperCase()).join(' and ') : 'its servers'}.
                </>
              }
              link={<Link to={`/articles/${insert.data.item.aid}#reading`} className="flex items-center gap-1.5 text-[15px] font-medium text-accent-foreground hover:underline">See the article's statistics <ArrowRight className="size-4" /></Link>}
            />
          ) : (
            <PlacementPreview
              title="Where it goes"
              empty="Enter a user and an article to see the servers."
              rows={[
                { label: 'Read, with its user', servers: userServer ? [userServer] : null },
                { label: 'Be-Read count, with the article', servers: articleServers },
              ]}
            />
          )}
          <Note>
            Reads by Beijing users go to DBMS1, by Hong Kong users to DBMS2, with no copy. The article's read, comment, agree and share counts are updated on each server holding it.
          </Note>
        </section>
      }
    />
  )
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2.5 rounded-md bg-tint px-4 py-3 text-sm text-accent-foreground">
      <Info className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  )
}
