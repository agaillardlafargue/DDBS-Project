// URLs of the files of an article in HDFS, served by the API (as media_urls in backend/app/media.py).
import type { Article } from './types'

export const mediaUrl = (aid: string, name: string) =>
  `/api/media/${encodeURIComponent(aid)}/${encodeURIComponent(name)}`

export const firstImage = (article: Article) => (article.image[0] ? mediaUrl(article.aid, article.image[0]) : null)
