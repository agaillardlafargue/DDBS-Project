import type { Granularity } from './types'

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const dayShort = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const month = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dateTime = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })

/** "2017-10-02" as a UTC date. */
const parse = (iso: string) => new Date(`${iso}T00:00:00Z`)

export const formatDay = (ms: number) => day.format(ms)
export const formatDateTime = (ms: number) => `${dateTime.format(ms)} UTC`
export const formatNumber = (n: number) => n.toLocaleString('en-GB')

/** Label of a ranking period from its first and last day (rankings use UTC days). */
export function formatPeriod(granularity: Granularity, start: string, end?: string) {
  if (granularity === 'daily') return weekday.format(parse(start))
  if (granularity === 'monthly') return month.format(parse(start))
  const last = end ? parse(end) : new Date(parse(start).getTime() + 6 * 86_400_000)
  return `${dayShort.format(parse(start))} – ${day.format(last)}`
}

/** "tags28,tags3" or "author1, author2" as a list. */
export const splitList = (value: string) => value.split(',').map((s) => s.trim()).filter(Boolean)

export const LANGUAGES: Record<string, string> = { en: 'English', zh: 'Chinese' }

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']
/** 1536 → "1.5 KB". */
export function formatBytes(bytes: number) {
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${UNITS[unit]}`
}

/** 93784 → "1 d 2 h". */
export function formatDuration(seconds: number) {
  const d = Math.floor(seconds / 86_400)
  const h = Math.floor((seconds % 86_400) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (d) return `${d} d ${h} h`
  if (h) return `${h} h ${m} min`
  return m ? `${m} min` : `${Math.floor(seconds)} s`
}

/** Operations per second: "0", "0.45", "12.3", "1,234". */
export function formatRate(value: number | null | undefined) {
  if (value === null || value === undefined) return '–'
  if (value === 0) return '0'
  if (value < 1) return value.toFixed(2)
  if (value < 100) return value.toFixed(1)
  return formatNumber(Math.round(value))
}

export const formatPercent = (value: number | null | undefined) =>
  value === null || value === undefined ? '–' : `${Math.round(value * 100)}%`
