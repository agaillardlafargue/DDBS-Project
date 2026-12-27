// Response of GET /api/monitoring (ddbs/monitoring.py + backend/app/main.py).

type Down = { up: false; error: string }

export type CollectionStatus = {
  fragment: string
  rows: number
  dataBytes: number
  storageBytes: number
  indexBytes: number
  readsPerSecond: number | null
  writesPerSecond: number | null
}

export type CacheStatus =
  | Down
  | {
      up: true
      uptimeSeconds: number
      connectedClients: number
      keys: number
      usedMemoryBytes: number
      maxMemoryBytes: number
      hits: number
      misses: number
      hitRate: number | null
      recentHitRate: number | null
    }

export type ServerStatus = (
  | Down
  | {
      up: true
      host: string
      version: string
      uptimeSeconds: number
      connections: { current: number; available: number }
      memoryMB: { resident: number; virtual: number }
      opsTotal: Record<string, number>
      opsPerSecond: Record<string, number | null>
      pendingRepairs: number
      collections: Record<string, CollectionStatus>
    }
) & { cache: CacheStatus | null }

export type HdfsStatus =
  | Down
  | {
      up: true
      capacityBytes: number
      usedBytes: number
      remainingBytes: number
      liveDatanodes: number
      deadDatanodes: number
      files: number
      blocks: number
      underReplicatedBlocks: number
      articles: { files: number; bytes: number; bytesWithCopies: number }
      datanodes: { name: string; usedBytes: number; capacityBytes: number; blocks: number; lastContactSeconds: number }[]
    }

export type Monitoring = {
  time: number
  servers: Record<string, ServerStatus>
  hdfs: HdfsStatus
  api: { down: string[]; stale: string[]; cacheEnabled: boolean; cacheInUse: Record<string, boolean> }
}

export const SERVER_NAMES: Record<string, string> = { dbms1: 'DBMS1', dbms2: 'DBMS2' }
