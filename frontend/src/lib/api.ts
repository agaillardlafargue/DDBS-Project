// Client of the FastAPI backend (backend/app/main.py). During development, Vite forwards
// /api to it (vite.config.ts); in the demo, the API serves this app itself.

/** Fields of every query response: how the distributed query ran. */
export type QueryMeta = {
  servers: string[] // servers that provided the data, e.g. ["dbms1", "dbms2"]
  partial: boolean // a needed server was down, so data may be missing
  cacheHit: boolean // answered by Redis without querying MongoDB
  elapsedMs: number
}

export type ListResponse<T> = QueryMeta & { items: T[]; total: number }
export type ItemResponse<T> = QueryMeta & { item: T }

export type Params = Record<string, string | number | boolean | null | undefined>

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
  /** 503: the servers needed by the request are down. */
  get unavailable() {
    return this.status === 503
  }
}

function url(path: string, params?: Params) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value))
  }
  const text = query.toString()
  return text ? `${path}?${text}` : path
}

async function request<T>(method: string, path: string, params?: Params, body?: unknown): Promise<T> {
  const response = await fetch(url(path, params), {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = data?.detail
    const message = typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.map((d) => d.msg).join(', ') : response.statusText
    throw new ApiError(response.status, message || `HTTP ${response.status}`)
  }
  return data as T
}

export const api = {
  get: <T>(path: string, params?: Params) => request<T>('GET', path, params),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, undefined, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, undefined, body),
}

export function isQueryMeta(value: unknown): value is QueryMeta {
  return typeof value === 'object' && value !== null && 'servers' in value && 'elapsedMs' in value
}
