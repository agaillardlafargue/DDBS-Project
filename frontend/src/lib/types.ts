// Rows returned by the API.

export type Category = 'science' | 'technology'

export type Article = {
  id: string
  aid: string
  timestamp: number
  title: string
  category: Category
  abstract: string
  articleTags: string
  authors: string
  language: string
  text: string
  image: string[]
  video: string[]
}

/** Be-Read totals of an article, over all its reads. */
export type BeReadCounts = { readNum: number; commentNum: number; agreeNum: number; shareNum: number }
export type BeRead = BeReadCounts & {
  timestamp: number
  readUidList: string[]
  commentUidList: string[]
  agreeUidList: string[]
  shareUidList: string[]
}

/** URLs of an article's files in HDFS, streamed by the API. */
export type Media = { text: string | null; images: string[]; videos: string[] }

export type Granularity = 'daily' | 'weekly' | 'monthly'
export type Period = { granularity: Granularity; start: string; end: string; timestamp: number }

export type TopItem = {
  rank: number
  aid: string
  periodReads: number | null // null when a server was down
  beRead: BeReadCounts | null
  article: Article | null // null when its server was down
  media: Media | null
}

export type ArticleDetails = Article & { beRead: BeRead | null; media: Media }

export type Read = {
  id: string
  timestamp: number
  uid: string
  aid: string
  readTimeLength: number
  agreeOrNot: boolean
  commentOrNot: boolean
  shareOrNot: boolean
  commentDetail: string
}

export type Region = 'Beijing' | 'Hong Kong'

export type User = {
  id: string
  uid: string
  timestamp: number
  name: string
  gender: string
  email: string
  phone: string
  dept: string
  grade: string
  language: string
  region: Region
  role: string
  preferTags: string
  obtainedCredits: number
}

/** A read joined with its user and article (article null if its only server is down). */
export type ReadWithUserArticle = Read & { user: User; article: Article | null }
