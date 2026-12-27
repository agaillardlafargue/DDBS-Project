import { Loader2, Save } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useWrite } from '@/hooks/use-write'
import { ARTICLE_SERVERS, REGION_SERVER } from '@/lib/placement'
import {
  changedValues, checkArticle, checkUser, EMPTY_ARTICLE, EMPTY_USER, trimmed, userBody, valuesOf,
  type ArticleValues, type Errors, type UserValues,
} from '@/lib/row-forms'
import type { Article, User } from '@/lib/types'
import { ServerChips } from './article-bits'
import { ErrorNotice } from './notices'
import { ArticleFields, UserFields } from './row-fields'

/** Current values of a form, what changed since it was opened, and its submission. */
function useEdit<T extends Record<string, string>>(
  initial: T,
  check: (values: T) => Errors<keyof T & string>,
  save: (changes: Partial<T>) => void,
) {
  const [before] = useState(initial)
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<Errors<keyof T & string>>({})
  const changes = changedValues(before, values)
  const set = (key: keyof T) => (value: string) => {
    setValues((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    // A field left empty since before the edit is not a mistake of this edit.
    const found = Object.fromEntries(Object.entries(check(values)).filter(([key]) => key in changes)) as typeof errors
    setErrors(found)
    if (Object.keys(found).length === 0) save(changes)
  }
  return { values, errors, set, submit, changed: Object.keys(changes).length }
}

function EditLayout({ children, note, changed, pending, error, onSubmit, onClose }: {
  children: ReactNode
  note: ReactNode
  changed: number
  pending: boolean
  error: Error | null
  onSubmit: (event: FormEvent) => void
  onClose: () => void
}) {
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <p className="text-sm text-muted-foreground">{note}</p>
      {children}
      {error && <ErrorNotice error={error} />}
      <div className="flex items-center gap-3 border-t pt-5">
        <Button type="submit" className="h-10 px-5 text-[15px]" disabled={pending || changed === 0}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          Save changes
        </Button>
        <Button type="button" variant="ghost" className="h-10 text-[15px]" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <span className="ml-auto text-sm text-muted-foreground">
          {changed === 0 ? 'Nothing changed' : changed === 1 ? '1 field changed' : `${changed} fields changed`}
        </span>
      </div>
    </form>
  )
}

export function EditUserForm({ user, onClose }: { user: User; onClose: () => void }) {
  const update = useWrite<User>('patch', `/api/users/${encodeURIComponent(user.uid)}`, `Update of user ${user.name}`)
  const form = useEdit<UserValues>(valuesOf(EMPTY_USER, user), checkUser, (changes) =>
    update.mutate(userBody(changes), { onSuccess: onClose }),
  )
  return (
    <EditLayout
      note={<>Written to <ServerChips servers={[REGION_SERVER[user.region]]} className="align-middle" />. The region cannot change: it would move the user to the other server.</>}
      changed={form.changed}
      pending={update.isPending}
      error={update.error}
      onSubmit={form.submit}
      onClose={onClose}
    >
      <UserFields user={form.values} errors={form.errors} set={form.set} />
    </EditLayout>
  )
}

export function EditArticleForm({ article, onClose }: { article: Article; onClose: () => void }) {
  const update = useWrite<Article>('patch', `/api/articles/${encodeURIComponent(article.aid)}`, `Update of article ${article.title}`)
  const form = useEdit<ArticleValues>(valuesOf(EMPTY_ARTICLE, article), checkArticle, (changes) =>
    update.mutate(trimmed(changes as Record<string, string>), { onSuccess: onClose }),
  )
  const servers = ARTICLE_SERVERS[article.category]
  return (
    <EditLayout
      note={<>Written to {servers.length > 1 && 'both copies, '}<ServerChips servers={servers} className="align-middle" />. The category cannot change: it would move the article.</>}
      changed={form.changed}
      pending={update.isPending}
      error={update.error}
      onSubmit={form.submit}
      onClose={onClose}
    >
      <ArticleFields article={form.values} errors={form.errors} set={form.set} />
    </EditLayout>
  )
}
