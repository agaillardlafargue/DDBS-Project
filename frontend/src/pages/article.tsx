import { useQuery } from '@tanstack/react-query'
import { BarChart3, Download, FileText, Film, Images, MessageSquare, Newspaper, Pencil, Share2, ThumbsUp, TimerReset } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useParams } from 'react-router'
import { PageHeader, Panel } from '@/components/layout/page-header'
import { ArticleImage, CategoryChip, ServerChips } from '@/components/news/article-bits'
import { EditArticleForm } from '@/components/news/edit-forms'
import { EmptyState, ErrorNotice, PartialNotice } from '@/components/news/notices'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useApi } from '@/hooks/use-api'
import { ApiError, type ItemResponse, type ListResponse } from '@/lib/api'
import { formatDateTime, formatDay, formatNumber, LANGUAGES, splitList } from '@/lib/format'
import { usePageSections } from '@/lib/page-sections'
import { ARTICLE_SERVERS } from '@/lib/placement'
import type { ArticleDetails, Read } from '@/lib/types'
import { cn } from '@/lib/utils'

const PLAYABLE = /\.(mp4|webm)$/i

export function ArticlePage() {
  const { aid = '' } = useParams()
  const query = useApi<ItemResponse<ArticleDetails>>(`/api/articles/${aid}`, undefined, { label: `Article ${aid}` })
  const article = query.data?.item
  const [editing, setEditing] = useState<string | null>(null) // number of the article being edited

  usePageSections(
    article
      ? [
          { id: 'images', label: 'Images' },
          { id: 'reading', label: 'Reading statistics' },
          { id: 'text', label: 'Text' },
          ...(article.media.videos.length ? [{ id: 'video', label: 'Video' }] : []),
          { id: 'reads', label: 'Latest reads' },
        ]
      : [],
  )

  const crumbs = [{ label: 'Articles', to: '/articles' }, { label: article?.title ?? `Article ${aid}` }]

  if (query.isPending) {
    return (
      <>
        <PageHeader title={<Skeleton className="h-12 w-96" />} crumbs={crumbs} />
        <Skeleton className="h-96 rounded-lg" />
      </>
    )
  }
  if (!article) {
    const missing = query.error instanceof ApiError && query.error.status === 404
    return (
      <>
        <PageHeader title={`Article ${aid}`} crumbs={crumbs} />
        {missing ? (
          <EmptyState icon={<Newspaper />} title="No such article">
            No server holds an article with the number {aid}.
          </EmptyState>
        ) : (
          query.error && <ErrorNotice error={query.error} />
        )}
      </>
    )
  }

  return (
    <>
      <PageHeader
        title={article.title}
        crumbs={crumbs}
        description={article.abstract}
        actions={
          editing !== aid && (
            <Button variant="outline" className="h-10 px-4 text-[15px]" onClick={() => setEditing(aid)}>
              <Pencil /> Edit
            </Button>
          )
        }
      />

      <div className="-mt-3 mb-8 flex flex-wrap items-center gap-x-5 gap-y-3 text-[15px] text-muted-foreground">
        <CategoryChip category={article.category} />
        <span>{splitList(article.authors).join(', ')}</span>
        <span>{LANGUAGES[article.language] ?? article.language}</span>
        <span>{formatDay(article.timestamp)}</span>
        <span className="flex flex-wrap gap-1.5">
          {splitList(article.articleTags).map((tag) => (
            <span key={tag} className="rounded-md bg-muted px-2 py-0.5 text-sm">#{tag}</span>
          ))}
        </span>
        <span className="flex items-center gap-2">
          Stored on <ServerChips servers={ARTICLE_SERVERS[article.category]} />
        </span>
      </div>

      <div className="space-y-6">
        {query.data?.partial && <PartialNotice />}
        {editing === aid && (
          <Panel id="edit" title="Edit the article" icon={<Pencil />}>
            <EditArticleForm key={aid} article={article} onClose={() => setEditing(null)} />
          </Panel>
        )}
        <div className="grid gap-6 2xl:grid-cols-[1.35fr_1fr]">
          <Gallery images={article.media.images} title={article.title} />
          <ReadingStats article={article} />
        </div>
        <ArticleText url={article.media.text} />
        {article.media.videos.length > 0 && <Videos videos={article.media.videos} />}
        <LatestReads aid={article.aid} total={article.beRead?.readNum} />
      </div>
    </>
  )
}

function Gallery({ images, title }: { images: string[]; title: string }) {
  const [selected, setSelected] = useState(0)
  const name = (url: string) => decodeURIComponent(url.split('/').pop() ?? '')
  return (
    <Panel id="images" title="Images" icon={<Images />}>
      {images.length === 0 ? (
        <p className="text-[15px] text-muted-foreground">This article has no image.</p>
      ) : (
        <>
          <ArticleImage key={images[selected]} src={images[selected]} alt={`${title}, image ${selected + 1}`} className="aspect-video w-full rounded-md" />
          <div className="mt-4 flex items-center gap-3">
            {images.map((url, i) => (
              <button
                key={url}
                type="button"
                onClick={() => setSelected(i)}
                aria-label={`Image ${i + 1}`}
                className={cn('overflow-hidden rounded-md ring-2 ring-offset-2 transition', i === selected ? 'ring-primary' : 'ring-transparent opacity-70 hover:opacity-100')}
              >
                <ArticleImage src={url} alt="" className="h-16 w-24" />
              </button>
            ))}
            <span className="ml-auto truncate text-sm text-muted-foreground">HDFS · /articles/…/{name(images[selected])}</span>
          </div>
        </>
      )}
    </Panel>
  )
}

function Stat({ icon, label, value, share }: { icon: ReactNode; label: string; value: number; share?: number }) {
  return (
    <div className="rounded-md bg-muted/70 p-4">
      <p className="flex items-center gap-2 text-sm text-muted-foreground [&_svg]:size-4">
        {icon}
        {label}
      </p>
      <p className="mt-2 text-3xl font-bold">{formatNumber(value)}</p>
      {share !== undefined && <p className="mt-0.5 text-sm text-muted-foreground">{Math.round(share * 100)}% of reads</p>}
    </div>
  )
}

function ReadingStats({ article }: { article: ArticleDetails }) {
  const beRead = article.beRead
  return (
    <Panel id="reading" title="Reading statistics" icon={<BarChart3 />}>
      {!beRead ? (
        <p className="text-[15px] text-muted-foreground">Nobody has read this article yet.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Stat icon={<Newspaper />} label="Reads" value={beRead.readNum} />
            <Stat icon={<MessageSquare />} label="Comments" value={beRead.commentNum} share={beRead.commentNum / beRead.readNum} />
            <Stat icon={<ThumbsUp />} label="Agrees" value={beRead.agreeNum} share={beRead.agreeNum / beRead.readNum} />
            <Stat icon={<Share2 />} label="Shares" value={beRead.shareNum} share={beRead.shareNum / beRead.readNum} />
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            {formatNumber(beRead.readUidList.length)} different readers. From the Be-Read table, stored with the article on{' '}
            <ServerChips servers={ARTICLE_SERVERS[article.category]} className="align-middle" />. Last read on {formatDateTime(beRead.timestamp)}.
          </p>
        </>
      )}
    </Panel>
  )
}

function ArticleText({ url }: { url: string | null }) {
  const text = useQuery({
    queryKey: ['media-text', url],
    queryFn: async () => {
      const response = await fetch(url!)
      if (!response.ok) throw new Error(`The text could not be read from HDFS (HTTP ${response.status})`)
      return response.text()
    },
    enabled: Boolean(url),
    staleTime: Infinity,
  })
  const paragraphs = text.data?.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean) ?? []
  return (
    <Panel id="text" title="Text" icon={<FileText />}>
      {!url ? (
        <p className="text-[15px] text-muted-foreground">This article has no text file.</p>
      ) : text.isPending ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-5 w-full" />)}
        </div>
      ) : text.error ? (
        <ErrorNotice error={text.error} />
      ) : (
        <div className="max-w-3xl space-y-4 text-[17px] leading-relaxed">
          {paragraphs.map((paragraph, i) => (
            <p key={i} className={i === 0 ? 'text-xl font-semibold' : undefined}>{paragraph}</p>
          ))}
        </div>
      )}
    </Panel>
  )
}

function Videos({ videos }: { videos: string[] }) {
  return (
    <Panel id="video" title="Video" icon={<Film />}>
      <div className="space-y-4">
        {videos.map((url) => {
          const name = decodeURIComponent(url.split('/').pop() ?? '')
          return PLAYABLE.test(name) ? (
            <video key={url} src={url} controls preload="metadata" className="aspect-video w-full rounded-md bg-black" />
          ) : (
            <div key={url} className="flex flex-wrap items-center gap-4 rounded-md bg-muted/70 p-4">
              <span className="flex size-12 items-center justify-center rounded-md bg-card text-primary"><Film /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{name}</p>
                <p className="text-sm text-muted-foreground">Browsers cannot play this format. Download it to watch it in a video player.</p>
              </div>
              <a href={url} download className="flex h-10 items-center gap-2 rounded-md border bg-card px-4 text-[15px] font-medium hover:bg-tint">
                <Download className="size-4" /> Download
              </a>
            </div>
          )
        })}
      </div>
    </Panel>
  )
}

function Flag({ on, icon, label }: { on: boolean; icon: ReactNode; label: string }) {
  return (
    <span title={label} aria-label={on ? label : `not ${label}`} className={cn('[&_svg]:size-4', on ? 'text-primary' : 'text-border')}>
      {icon}
    </span>
  )
}

function LatestReads({ aid, total }: { aid: string; total?: number }) {
  const reads = useApi<ListResponse<Read>>(
    '/api/reads',
    { aid, sort: 'timestamp', order: 'desc', limit: 10 },
    { label: `Latest reads of article ${aid}` },
  )
  return (
    <Panel
      id="reads"
      title="Latest reads"
      icon={<TimerReset />}
      actions={reads.data && <ServerChips servers={reads.data.servers} />}
    >
      <p className="-mt-2 mb-4 text-[15px] text-muted-foreground">
        Reads are stored with their reader, so this list merges both servers
        {total !== undefined && <>: the 10 latest of {formatNumber(total)}</>}.
      </p>
      {reads.data?.partial && <div className="mb-4"><PartialNotice /></div>}
      {reads.error ? (
        <ErrorNotice error={reads.error} />
      ) : reads.isPending ? (
        <Skeleton className="h-48 rounded-md" />
      ) : reads.data.items.length === 0 ? (
        <p className="text-[15px] text-muted-foreground">No reads yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[15px]">
            <thead className="text-sm text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-4 font-normal">When</th>
                <th className="py-2 pr-4 font-normal">Reader</th>
                <th className="py-2 pr-4 font-normal">Time spent</th>
                <th className="py-2 pr-4 font-normal">Actions</th>
                <th className="py-2 font-normal">Comment</th>
              </tr>
            </thead>
            <tbody>
              {reads.data.items.map((read) => (
                <tr key={read.id} className="border-b last:border-0">
                  <td className="py-3 pr-4 whitespace-nowrap">{formatDateTime(read.timestamp)}</td>
                  <td className="py-3 pr-4">User {read.uid}</td>
                  <td className="py-3 pr-4">{read.readTimeLength} s</td>
                  <td className="py-3 pr-4">
                    <span className="flex gap-2">
                      <Flag on={read.agreeOrNot} icon={<ThumbsUp />} label="agreed" />
                      <Flag on={read.commentOrNot} icon={<MessageSquare />} label="commented" />
                      <Flag on={read.shareOrNot} icon={<Share2 />} label="shared" />
                    </span>
                  </td>
                  <td className="max-w-xs truncate py-3 text-muted-foreground">{read.commentOrNot ? read.commentDetail : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

