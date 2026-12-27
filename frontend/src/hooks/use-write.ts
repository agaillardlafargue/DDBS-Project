import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { WriteResponse } from '@/components/news/form-bits'
import { api } from '@/lib/api'
import { SERVER_NAMES } from '@/lib/monitoring'
import { recordQuery } from '@/lib/query-details'

/** Insert (post) or update (patch) a row; show how it was written, and refresh every list. */
export function useWrite<T>(method: 'post' | 'patch', path: string, label: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: unknown) => api[method]<WriteResponse<T>>(path, body),
    onSuccess: (response) => {
      recordQuery(label, {
        servers: response.servers,
        partial: response.pendingServers.length > 0,
        cacheHit: false,
        elapsedMs: response.elapsedMs,
      })
      queryClient.invalidateQueries()
      const names = (servers: string[]) => servers.map((s) => SERVER_NAMES[s] ?? s).join(' and ')
      toast.success(`${label}: saved`, {
        description: `Written to ${names(response.servers)}.${response.pendingServers.length ? ` ${names(response.pendingServers)} was down and will get it later.` : ''}`,
      })
    },
  })
}
