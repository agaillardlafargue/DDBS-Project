import { useSearchParams } from 'react-router'

/**
 * Filters kept in the address (?category=science&page=2), so a search can be shared and
 * survives a reload. Changing a filter goes back to page 1.
 */
export function useSearchState<K extends string>(keys: readonly K[]) {
  const [search, setSearch] = useSearchParams()
  const values = Object.fromEntries(keys.map((key) => [key, search.get(key) ?? ''])) as Record<K, string>
  const page = Math.max(1, Number(search.get('page')) || 1)

  const update = (changes: Partial<Record<K | 'page', string | number>>) => {
    const next = new URLSearchParams(search)
    for (const [key, value] of Object.entries(changes)) {
      if (value === '' || value === undefined || value === null) next.delete(key)
      else next.set(key, String(value))
    }
    if (!('page' in changes)) next.delete('page')
    if (next.get('page') === '1') next.delete('page')
    setSearch(next, { replace: true })
  }
  const clear = () => setSearch(new URLSearchParams(), { replace: true })
  const active = keys.filter((key) => values[key] !== '').length
  return { values, page, update, clear, active }
}
