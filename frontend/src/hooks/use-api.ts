import { useQuery, type UseQueryOptions } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api, isQueryMeta, type Params } from '@/lib/api'
import { recordQuery } from '@/lib/query-details'

type Options<T> = Omit<UseQueryOptions<T, Error>, 'queryKey' | 'queryFn'> & {
  /** Shown in the Query details panel, e.g. "Top 5 · weekly". Omit to not show it. */
  label?: string
}

/** GET an API path. Responses with query metadata are shown in the Query details panel. */
export function useApi<T>(path: string, params?: Params, { label, ...options }: Options<T> = {}) {
  const result = useQuery<T, Error>({
    queryKey: [path, params ?? {}],
    queryFn: () => api.get<T>(path, params),
    ...options,
  })
  const { data, dataUpdatedAt } = result
  useEffect(() => {
    if (label && isQueryMeta(data)) recordQuery(label, data, dataUpdatedAt)
  }, [label, data, dataUpdatedAt])
  return result
}
