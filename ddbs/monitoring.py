"""Collect the running status of the data center.

For each DBMS server: up or down, uptime, connections, memory, operations per second,
rows, size and workload of each fragment, and pending repairs. For each Redis cache:
memory, keys and hit rate. For HDFS: capacity, use per datanode, and the media size.

`Monitor.collect()` returns all of it as one JSON-ready dict. It never raises: a server
that does not answer within the timeout is reported with "up": false. Rates (operations
per second, recent hit rate) compare with the previous call, so they are None on the
first call; keep one Monitor and call it periodically.

Usage:
    python -m ddbs.monitoring              # one snapshot, as tables
    python -m ddbs.monitoring --watch 5    # refresh every 5 seconds
    python -m ddbs.monitoring --json       # the dict returned by collect()

From the API (addresses of backend/app/config.py, blocking calls, so run it in a thread):
    monitor = Monitor(config.SERVER_URIS, config.CACHE_URIS, "localhost:9870", config.DB_NAME)
    status = await asyncio.to_thread(monitor.collect)
"""

import argparse
import json
import os
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import redis
from pymongo import MongoClient

from ddbs import catalog

COLLECTIONS = ["user", "article", "read", "be_read", "popular_rank"]

DEFAULT_CACHES = {
    "dbms1": os.environ.get("DBMS1_CACHE_URI", "redis://redis-dbms1:6379"),
    "dbms2": os.environ.get("DBMS2_CACHE_URI", "redis://redis-dbms2:6379"),
}
DEFAULT_NAMENODE = os.environ.get("HDFS_NAMENODE", "namenode:9870")


def fragments(server):
    """What each collection holds on a server, from the placement rules."""
    regions = [r for r, s in catalog.REGION_SITE.items() if s == server]
    categories = [c for c, sites in catalog.CATEGORY_SITES.items() if server in sites]
    periods = [g for g, s in catalog.GRANULARITY_SITE.items() if s == server]
    return {
        "user": f"region: {', '.join(regions)}",
        "article": f"category: {', '.join(categories)}",
        "read": f"reads by users of {', '.join(regions)}",
        "be_read": f"category: {', '.join(categories)}",
        "popular_rank": f"granularity: {', '.join(periods)}",
    }


def _rate(now, before, seconds):
    if before is None or seconds <= 0:
        return None
    return round(max(now - before, 0) / seconds, 2)


class Monitor:
    def __init__(self, mongo_uris=None, redis_uris=None, namenode=None,
                 db_name=catalog.DB_NAME, timeout_ms=1000):
        self.db_name = db_name
        self.namenode = namenode or DEFAULT_NAMENODE
        self.timeout = timeout_ms / 1000
        self.mongo = {
            server: MongoClient(uri, serverSelectionTimeoutMS=timeout_ms,
                                connectTimeoutMS=timeout_ms, socketTimeoutMS=5 * timeout_ms)
            for server, uri in (mongo_uris or catalog.SITES).items()
        }
        self.redis = {
            server: redis.Redis.from_url(uri, socket_timeout=self.timeout,
                                         socket_connect_timeout=self.timeout)
            for server, uri in (redis_uris or DEFAULT_CACHES).items()
        }
        self._previous = {}  # key -> (time, counters) of the last successful sample

    # ------------------------------------------------------------------ public

    def close(self):
        for client in self.mongo.values():
            client.close()
        for client in self.redis.values():
            client.close()

    def collect(self):
        with ThreadPoolExecutor(max_workers=2 * len(self.mongo) + 1) as pool:
            mongo = {s: pool.submit(self._safe, self._mongo_status, s) for s in self.mongo}
            caches = {s: pool.submit(self._safe, self._redis_status, s) for s in self.redis}
            hdfs = pool.submit(self._safe, self._hdfs_status)
            servers = {s: {**mongo[s].result(), "cache": caches[s].result() if s in caches else None}
                       for s in self.mongo}
            return {"time": int(time.time() * 1000), "servers": servers, "hdfs": hdfs.result()}

    # ------------------------------------------------------------------ MongoDB

    def _mongo_status(self, server):
        client = self.mongo[server]
        db = client[self.db_name]
        status = client.admin.command("serverStatus")
        top = client.admin.command("top")["totals"]
        now = time.monotonic()

        ops = {k: v for k, v in status["opcounters"].items() if isinstance(v, int)}
        ops["total"] = sum(ops.values())
        workload = {}
        for name in COLLECTIONS:
            entry = top.get(f"{self.db_name}.{name}", {})
            workload[name] = (
                sum(entry.get(k, {}).get("count", 0) for k in ("queries", "getmore")),
                sum(entry.get(k, {}).get("count", 0) for k in ("insert", "update", "remove")),
            )
        before_time, before = self._previous.get(("mongo", server), (None, None))
        seconds = now - before_time if before_time else 0
        self._previous["mongo", server] = (now, {"ops": ops, "workload": workload})

        what = fragments(server)
        existing = set(db.list_collection_names())
        collections = {}
        for name in COLLECTIONS:
            stats = {}  # a collection that does not exist yet holds nothing
            if name in existing:
                stats = next(db[name].aggregate([{"$collStats": {"storageStats": {}}}]), {})
            storage = stats.get("storageStats", {})
            reads, writes = workload[name]
            old = before["workload"][name] if before else (None, None)
            collections[name] = {
                "fragment": what[name],
                "rows": storage.get("count", 0),
                "dataBytes": storage.get("size", 0),
                "storageBytes": storage.get("storageSize", 0),
                "indexBytes": storage.get("totalIndexSize", 0),
                "readsPerSecond": _rate(reads, old[0], seconds),
                "writesPerSecond": _rate(writes, old[1], seconds),
            }

        return {
            "up": True,
            "host": status["host"],
            "version": status["version"],
            "uptimeSeconds": int(status["uptime"]),
            "connections": {"current": status["connections"]["current"],
                            "available": status["connections"]["available"]},
            "memoryMB": {"resident": status["mem"]["resident"], "virtual": status["mem"]["virtual"]},
            "opsTotal": ops,
            "opsPerSecond": {k: _rate(v, before["ops"].get(k) if before else None, seconds)
                             for k, v in ops.items()},
            "pendingRepairs": db["pending"].estimated_document_count(),
            "collections": collections,
        }

    # ------------------------------------------------------------------ Redis

    def _redis_status(self, server):
        client = self.redis[server]
        info = client.info()
        now = time.monotonic()
        hits, misses = info["keyspace_hits"], info["keyspace_misses"]
        before_time, before = self._previous.get(("redis", server), (None, None))
        self._previous["redis", server] = (now, (hits, misses))
        recent = None
        if before:
            new_hits, new_misses = hits - before[0], misses - before[1]
            if new_hits + new_misses > 0:
                recent = round(new_hits / (new_hits + new_misses), 3)
        return {
            "up": True,
            "uptimeSeconds": info["uptime_in_seconds"],
            "connectedClients": info["connected_clients"],
            "keys": client.dbsize(),
            "usedMemoryBytes": info["used_memory"],
            "maxMemoryBytes": info["maxmemory"],
            "hits": hits,
            "misses": misses,
            "hitRate": round(hits / (hits + misses), 3) if hits + misses else None,
            "recentHitRate": recent,
        }

    # ------------------------------------------------------------------ HDFS

    def _get_json(self, path):
        with urllib.request.urlopen(f"http://{self.namenode}{path}", timeout=2 * self.timeout) as response:
            return json.load(response)

    def _hdfs_status(self):
        beans = self._get_json("/jmx?qry=Hadoop:service=NameNode,name=FSNamesystem")["beans"][0]
        info = self._get_json("/jmx?qry=Hadoop:service=NameNode,name=NameNodeInfo")["beans"][0]
        try:
            summary = self._get_json("/webhdfs/v1/articles?op=GETCONTENTSUMMARY&user.name=root")["ContentSummary"]
            articles = {"files": summary["fileCount"], "bytes": summary["length"],
                        "bytesWithCopies": summary["spaceConsumed"]}
        except urllib.error.HTTPError:  # no media uploaded yet
            articles = {"files": 0, "bytes": 0, "bytesWithCopies": 0}
        datanodes = [
            {"name": name.split(":")[0], "usedBytes": node["usedSpace"], "capacityBytes": node["capacity"],
             "blocks": node["numBlocks"], "lastContactSeconds": node["lastContact"]}
            for name, node in sorted(json.loads(info["LiveNodes"]).items())
        ]
        return {
            "up": True,
            "capacityBytes": beans["CapacityTotal"],
            "usedBytes": beans["CapacityUsed"],
            "remainingBytes": beans["CapacityRemaining"],
            "liveDatanodes": beans["NumLiveDataNodes"],
            "deadDatanodes": beans["NumDeadDataNodes"],
            "files": beans["FilesTotal"],
            "blocks": beans["BlocksTotal"],
            "underReplicatedBlocks": beans["UnderReplicatedBlocks"],
            "articles": articles,
            "datanodes": datanodes,
        }

    # ------------------------------------------------------------------ helpers

    @staticmethod
    def _safe(function, *args):
        try:
            return function(*args)
        except Exception as error:  # noqa: BLE001 - a status report must not fail
            return {"up": False, "error": f"{type(error).__name__}: {error}"[:300]}


# ---------------------------------------------------------------------- command line

def _size(n):
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if abs(n) < 1024 or unit == "TB":
            return f"{n:.0f} {unit}" if unit == "B" else f"{n:.1f} {unit}"
        n /= 1024


def _show(value):
    return "-" if value is None else value


def print_status(status):
    for server, s in status["servers"].items():
        if not s["up"]:
            print(f"\n{server}: DOWN ({s['error']})")
        else:
            print(f"\n{server}: up {s['uptimeSeconds']} s, {s['connections']['current']} connections, "
                  f"{s['memoryMB']['resident']} MB resident, "
                  f"{_show(s['opsPerSecond']['total'])} ops/s, {s['pendingRepairs']} pending repairs")
            print(f"  {'collection':<13} {'fragment':<34} {'rows':>9} {'data':>9} {'indexes':>9} "
                  f"{'reads/s':>8} {'writes/s':>8}")
            for name, c in s["collections"].items():
                print(f"  {name:<13} {c['fragment']:<34} {c['rows']:>9,} {_size(c['dataBytes']):>9} "
                      f"{_size(c['indexBytes']):>9} {_show(c['readsPerSecond']):>8} {_show(c['writesPerSecond']):>8}")
        cache = s["cache"]
        if cache and cache["up"]:
            print(f"  cache: {cache['keys']} keys, {_size(cache['usedMemoryBytes'])} used, "
                  f"hit rate {_show(cache['hitRate'])} (recent {_show(cache['recentHitRate'])})")
        elif cache:
            print(f"  cache: DOWN ({cache['error']})")

    h = status["hdfs"]
    if not h["up"]:
        print(f"\nHDFS: DOWN ({h['error']})")
        return
    print(f"\nHDFS: {h['liveDatanodes']} live / {h['deadDatanodes']} dead datanodes, "
          f"{_size(h['usedBytes'])} used of {_size(h['capacityBytes'])}, {h['files']:,} files, "
          f"{h['underReplicatedBlocks']} under-replicated blocks")
    print(f"  media: {h['articles']['files']:,} files, {_size(h['articles']['bytes'])} "
          f"({_size(h['articles']['bytesWithCopies'])} with copies)")
    for node in h["datanodes"]:
        print(f"  {node['name']:<10} {_size(node['usedBytes']):>9} used, {node['blocks']:,} blocks, "
              f"last contact {node['lastContactSeconds']} s ago")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--json", action="store_true", help="print the raw dict as JSON")
    parser.add_argument("--watch", type=float, metavar="SECONDS", help="refresh every SECONDS")
    args = parser.parse_args()

    monitor = Monitor()
    while True:
        status = monitor.collect()
        if args.json:
            print(json.dumps(status, indent=2))
        else:
            if args.watch:
                print("\033[2J\033[H", end="")  # clear the terminal
            print(time.strftime("%Y-%m-%d %H:%M:%S"), end="")
            print_status(status)
        if not args.watch:
            break
        time.sleep(args.watch)


if __name__ == "__main__":
    main()
