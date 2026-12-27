"""Compute Popular-Rank: the top 5 articles of each day, week and month.

Popularity is the number of Read records in the period. Be-Read has no dates, so the
ranking is computed from Read:

1. Each server counts its own reads by period and article.
2. The job adds the full counts of both servers, then keeps the top 5 of each period.
   Merging two local top 5 lists would be wrong: an article can be 6th on both servers
   and still be in the overall top 5.
3. Daily rows go to DBMS1, weekly and monthly rows to DBMS2.

Periods are in UTC, weeks start on Monday, and `timestamp` is the start of the period.
Ties are broken by aid, in numeric order, so results are repeatable.
"""

import heapq
from collections import defaultdict
from datetime import datetime, timezone

from pymongo import ReplaceOne

from ddbs import catalog

TOP = 5
PERIODS = {
    "daily": {"unit": "day"},
    "weekly": {"unit": "week", "startOfWeek": "monday"},
    "monthly": {"unit": "month"},
}


def _partial_counts(granularity):
    """Runs on each server: number of its reads per (period start in ms, aid)."""
    period_start = {"$dateTrunc": {"date": {"$toDate": "$timestamp"}, "timezone": "UTC",
                                   **PERIODS[granularity]}}
    return [{"$group": {"_id": {"period": {"$toLong": period_start}, "aid": "$aid"},
                        "reads": {"$sum": 1}}}]


def _aid_order(aid):
    """Numeric aids in numeric order ('9' before '10'), then any other aid."""
    return (0, int(aid), "") if aid.isdigit() else (1, 0, aid)


def compute(dbs, granularity):
    """Popular-Rank rows of one granularity, sorted by period."""
    counts = defaultdict(int)
    for db in dbs.values():
        for group in db.read.aggregate(_partial_counts(granularity), allowDiskUse=True):
            counts[group["_id"]["period"], group["_id"]["aid"]] += group["reads"]

    by_period = defaultdict(list)
    for (period, aid), reads in counts.items():
        by_period[period].append((-reads, _aid_order(aid), aid))

    rows = []
    for period in sorted(by_period):
        best = heapq.nsmallest(TOP, by_period[period])
        start = datetime.fromtimestamp(period / 1000, tz=timezone.utc)
        rows.append({
            "_id": f"{granularity}:{start:%Y-%m-%d}",
            "timestamp": period,
            "temporalGranularity": granularity,
            "articleAidList": [aid for _, _, aid in best],
        })
    return rows


def write(dbs, granularity, rows):
    """Replaces the rows of one granularity on its server. Returns (server, written, removed)."""
    (server,) = catalog.rank_sites(granularity)
    collection = dbs[server].popular_rank
    if rows:
        collection.bulk_write([ReplaceOne({"_id": r["_id"]}, r, upsert=True) for r in rows], ordered=False)
    removed = collection.delete_many(
        {"temporalGranularity": granularity, "_id": {"$nin": [r["_id"] for r in rows]}}).deleted_count
    return server, len(rows), removed


def run(dbs, granularities=tuple(PERIODS)):
    """Recomputes the rankings. Returns {granularity: (server, rows written, stale rows removed)}."""
    return {g: write(dbs, g, compute(dbs, g)) for g in granularities}
