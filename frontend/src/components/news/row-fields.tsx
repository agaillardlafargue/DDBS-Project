import { LANGUAGES } from '@/lib/format'
import type { ArticleValues, Errors, UserValues } from '@/lib/row-forms'
import { Choice, FormField, TextArea, TextInput } from './form-bits'

const LANGUAGE_OPTIONS = Object.entries(LANGUAGES).map(([value, label]) => ({ value, label }))
const options = (prefix: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ value: `${prefix}${from + i}`, label: `${prefix}${from + i}` }))

type Props<T> = { errors: Errors<keyof T & string>; set: (key: keyof T) => (value: string) => void }

/** Every field of a user except the region, which decides the server and cannot change. */
export function UserFields({ user, errors, set }: Props<UserValues> & { user: UserValues }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <FormField label="Name" required error={errors.name}><TextInput value={user.name} onChange={set('name')} invalid={!!errors.name} placeholder="e.g. user100" /></FormField>
      <FormField label="Gender" required error={errors.gender}><Choice value={user.gender} onChange={set('gender')} options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} invalid={!!errors.gender} /></FormField>
      <FormField label="Email" required error={errors.email}><TextInput value={user.email} onChange={set('email')} invalid={!!errors.email} placeholder="e.g. email100" /></FormField>
      <FormField label="Phone" required error={errors.phone}><TextInput value={user.phone} onChange={set('phone')} invalid={!!errors.phone} placeholder="e.g. phone100" /></FormField>
      <FormField label="Department" required error={errors.dept}><Choice value={user.dept} onChange={set('dept')} options={options('dept', 0, 19)} invalid={!!errors.dept} /></FormField>
      <FormField label="Grade" required error={errors.grade}><Choice value={user.grade} onChange={set('grade')} options={options('grade', 1, 4)} invalid={!!errors.grade} /></FormField>
      <FormField label="Role" required error={errors.role}><Choice value={user.role} onChange={set('role')} options={options('role', 0, 2)} invalid={!!errors.role} /></FormField>
      <FormField label="Language" required error={errors.language}><Choice value={user.language} onChange={set('language')} options={LANGUAGE_OPTIONS} invalid={!!errors.language} /></FormField>
      <FormField label="Preferred tags" required error={errors.preferTags} hint="Comma-separated."><TextInput value={user.preferTags} onChange={set('preferTags')} invalid={!!errors.preferTags} placeholder="e.g. tags12,tags30" /></FormField>
      <FormField label="Credits" required error={errors.obtainedCredits}><TextInput value={user.obtainedCredits} onChange={set('obtainedCredits')} invalid={!!errors.obtainedCredits} inputMode="numeric" /></FormField>
    </div>
  )
}

/** Every field of an article except the category, which decides the servers and cannot change. */
export function ArticleFields({ article, errors, set }: Props<ArticleValues> & { article: ArticleValues }) {
  return (
    <>
      <FormField label="Title" required error={errors.title}><TextInput value={article.title} onChange={set('title')} invalid={!!errors.title} placeholder="e.g. title100" /></FormField>
      <FormField label="Abstract" required error={errors.abstract}><TextArea value={article.abstract} onChange={set('abstract')} invalid={!!errors.abstract} /></FormField>
      <div className="grid gap-5 sm:grid-cols-3">
        <FormField label="Tags" required error={errors.articleTags} hint="Comma-separated."><TextInput value={article.articleTags} onChange={set('articleTags')} invalid={!!errors.articleTags} placeholder="e.g. tags28" /></FormField>
        <FormField label="Authors" required error={errors.authors} hint="Comma-separated."><TextInput value={article.authors} onChange={set('authors')} invalid={!!errors.authors} placeholder="e.g. author1464" /></FormField>
        <FormField label="Language" required error={errors.language}><Choice value={article.language} onChange={set('language')} options={LANGUAGE_OPTIONS} invalid={!!errors.language} /></FormField>
      </div>
    </>
  )
}
