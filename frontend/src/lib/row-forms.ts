// Values, checks and request bodies of the user and article forms (add and edit).
import type { Article, User } from './types'

export type Errors<K extends string> = Partial<Record<K, string>>
export const REQUIRED = 'Required'
export const isCount = (text: string) => /^\d+$/.test(text.trim()) && Number(text) <= 2 ** 31 - 1

export const EMPTY_USER = { name: '', gender: '', email: '', phone: '', region: '', dept: '', grade: '', role: '', language: '', preferTags: '', obtainedCredits: '0' }
export type UserValues = typeof EMPTY_USER

export const EMPTY_ARTICLE = { title: '', category: '', abstract: '', articleTags: '', authors: '', language: '' }
export type ArticleValues = typeof EMPTY_ARTICLE

function checkFilled<T extends Record<string, string>>(values: T) {
  const errors: Errors<keyof T & string> = {}
  for (const key of Object.keys(values) as (keyof T & string)[]) if (!values[key].trim()) errors[key] = REQUIRED
  return errors
}

export const checkArticle = (article: ArticleValues) => checkFilled(article)

export function checkUser(user: UserValues) {
  const errors = checkFilled(user)
  if (user.obtainedCredits.trim() && !isCount(user.obtainedCredits)) errors.obtainedCredits = 'A whole number, 0 or more'
  return errors
}

export const trimmed = <T extends Record<string, string>>(values: T) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()])) as T

/** Request body: the API takes the credits as a number. */
export function userBody({ obtainedCredits, ...user }: Partial<UserValues>) {
  return { ...trimmed(user as Record<string, string>), ...(obtainedCredits !== undefined && { obtainedCredits: Number(obtainedCredits) }) }
}

/** The values of a stored row, as shown in a form. */
export function valuesOf<T extends Record<string, string>>(empty: T, row: User | Article) {
  const source = row as unknown as Record<string, unknown>
  return Object.fromEntries(Object.keys(empty).map((key) => [key, String(source[key] ?? '')])) as T
}

/** Only the fields that differ, which are the ones to send in an update. */
export function changedValues<T extends Record<string, string>>(before: T, after: T) {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => value.trim() !== before[key].trim())) as Partial<T>
}
