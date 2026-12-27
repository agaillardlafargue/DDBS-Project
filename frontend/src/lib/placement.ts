// Placement rules, as in ddbs/catalog.py: where each row is stored.
import type { Category, Granularity, Region } from './types'

export const ARTICLE_SERVERS: Record<Category, string[]> = {
  science: ['dbms1', 'dbms2'],
  technology: ['dbms2'],
}

export const RANK_SERVER: Record<Granularity, string> = {
  daily: 'dbms1',
  weekly: 'dbms2',
  monthly: 'dbms2',
}

export const REGION_SERVER: Record<Region, string> = {
  Beijing: 'dbms1',
  'Hong Kong': 'dbms2',
}
