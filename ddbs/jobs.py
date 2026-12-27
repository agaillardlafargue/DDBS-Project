"""Run the aggregation jobs: Be-Read, then Popular-Rank.

Both read the Read fragments of every server, so both servers must be up.
Run them after a bulk load. Running them again recomputes everything.

Usage (inside the Docker network):
    python -m ddbs.jobs                  # both jobs
    python -m ddbs.jobs be-read
    python -m ddbs.jobs popular-rank
"""

import argparse
import sys
import time

from pymongo import MongoClient

from ddbs import be_read, catalog, popular_rank


def connect():
    clients = {site: MongoClient(uri, serverSelectionTimeoutMS=5000) for site, uri in catalog.SITES.items()}
    for client in clients.values():
        client.admin.command("ping")
    return {site: client[catalog.DB_NAME] for site, client in clients.items()}


def run_be_read(dbs):
    start = time.perf_counter()
    summary, unknown = be_read.run(dbs)
    elapsed = time.perf_counter() - start
    print(f"Be-Read computed in {elapsed:.1f} s")
    for server, (written, stale) in summary.items():
        print(f"  {server}: {written:,} rows written, {stale:,} stale rows removed")
    if unknown:
        print(f"  warning: {len(unknown)} articles have reads but do not exist, e.g. {unknown[:5]}")


def run_popular_rank(dbs):
    start = time.perf_counter()
    summary = popular_rank.run(dbs)
    elapsed = time.perf_counter() - start
    print(f"Popular-Rank computed in {elapsed:.1f} s")
    for granularity, (server, written, stale) in summary.items():
        print(f"  {granularity:<8} on {server}: {written:,} periods, {stale:,} stale rows removed")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("job", nargs="?", default="all", choices=["all", "be-read", "popular-rank"])
    args = parser.parse_args()

    try:
        dbs = connect()
    except Exception as error:  # noqa: BLE001 - report any connection problem plainly
        sys.exit(f"Cannot reach both servers ({error}). Both are needed: reads are spread over them.")

    if args.job in ("all", "be-read"):
        run_be_read(dbs)
    if args.job in ("all", "popular-rank"):
        run_popular_rank(dbs)


if __name__ == "__main__":
    main()
