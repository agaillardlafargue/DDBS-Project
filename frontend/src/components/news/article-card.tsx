import { Film, Images } from 'lucide-react'
import { Link } from 'react-router'
import { formatDay, LANGUAGES, splitList } from '@/lib/format'
import { firstImage } from '@/lib/media'
import type { Article } from '@/lib/types'
import { ArticleImage, CategoryChip } from './article-bits'

/** An article in a list: chip, title, abstract and details, thumbnail on the right. */
export function ArticleCard({ article }: { article: Article }) {
  return (
    <Link to={`/articles/${article.aid}`} className="group flex gap-5 rounded-lg border bg-card p-5 transition-shadow hover:shadow-md">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2.5">
          <CategoryChip category={article.category} />
          <span className="text-sm text-muted-foreground">No. {article.aid}</span>
        </div>
        <h3 className="mt-3 line-clamp-2 text-lg font-semibold group-hover:text-accent-foreground">{article.title}</h3>
        <p className="mt-1 line-clamp-1 text-[15px] text-muted-foreground">{article.abstract}</p>
        <p className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-sm text-muted-foreground">
          <span>{splitList(article.authors).join(', ')}</span>
          <span>{LANGUAGES[article.language] ?? article.language}</span>
          <span>{formatDay(article.timestamp)}</span>
          <span className="flex items-center gap-1"><Images className="size-3.5" />{article.image.length}</span>
          {article.video.length > 0 && <span className="flex items-center gap-1"><Film className="size-3.5" />{article.video.length}</span>}
        </p>
      </div>
      <ArticleImage src={firstImage(article)} alt="" className="size-28 shrink-0 rounded-md" />
    </Link>
  )
}
