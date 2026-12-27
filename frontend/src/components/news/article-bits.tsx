import { ImageOff } from 'lucide-react'
import { useState } from 'react'
import { SERVER_NAMES } from '@/lib/monitoring'
import type { Category } from '@/lib/types'
import { cn } from '@/lib/utils'

const CATEGORY_STYLE: Record<Category, string> = {
  science: 'bg-science-soft text-science',
  technology: 'bg-technology-soft text-technology',
}

/** Category chip, as in the reference cards. */
export function CategoryChip({ category, className }: { category: Category; className?: string }) {
  return (
    <span className={cn('inline-flex rounded-md px-2.5 py-1 text-sm font-medium capitalize', CATEGORY_STYLE[category], className)}>
      {category}
    </span>
  )
}

/** "DBMS1" chips for a list of servers. */
export function ServerChips({ servers, className }: { servers: string[]; className?: string }) {
  return (
    <span className={cn('inline-flex flex-wrap gap-1.5', className)}>
      {servers.map((server) => (
        <span key={server} className="rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {SERVER_NAMES[server] ?? server}
        </span>
      ))}
    </span>
  )
}

/** An image from HDFS; a plain placeholder when there is none or it fails to load. */
export function ArticleImage({ src, alt, className }: { src?: string | null; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return (
      <div className={cn('flex items-center justify-center bg-muted text-muted-foreground', className)}>
        <ImageOff className="size-6" />
      </div>
    )
  }
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className={cn('bg-muted object-cover', className)} />
}

const REGION_STYLE: Record<string, string> = {
  Beijing: 'bg-beijing-soft text-beijing',
  'Hong Kong': 'bg-hongkong-soft text-hongkong',
}

/** Region chip. Its own colors: blue and pink stay reserved for the servers (DBMS1, DBMS2). */
export function RegionChip({ region, className }: { region: string; className?: string }) {
  return (
    <span className={cn('inline-flex rounded-md px-2.5 py-0.5 text-sm font-medium whitespace-nowrap', REGION_STYLE[region] ?? 'bg-muted', className)}>
      {region}
    </span>
  )
}
