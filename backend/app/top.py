"""Top 5 articles of a day, week or month, with their details.

The rankings are computed by ddbs/popular_rank.py and stored on one server: daily on
DBMS1, weekly and monthly on DBMS2. A query:

1. Reads the ranking of the period on its server.
2. Fetches the five articles in one batch, from the same server if it has them, else
   from the other one (technology articles are only on DBMS2).
3. Gets their all-time counts from Be-Read, which follows the same placement.
4. Counts their reads in the period, on both servers, since reads are fragmented by user.

Media are not part of the answer: each article comes with the URLs that serve them.
"""

import calendar
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from pymongo.errors import ConnectionFailure

from ddbs.catalog import SERVERS, article_sites, rank_sites

from .cluster import AllServersDown, Cluster
from .media import media_urls
from .router import QueryResult, QueryRouter

TOP = 5
COUNTS = ("readNum", "commentNum", "agreeNum", "shareNum")


class NoRanking(Exception):
    """There is no ranking for this period."""


# ------------------------------------------------------------------ periods (UTC)

def period_start(granularity: str, day: date) -> date:
    """First day of the day, week (from Monday) or month containing `day`."""
    if granularity == "weekly":
        return day - timedelta(days=day.weekday())
    if granularity == "monthly":
        return day.replace(day=1)
    return day


def period_end(granularity: str, start: date) -> date:
    """First day after the period."""
    if granularity == "weekly":
        return start + timedelta(days=7)
    if granularity == "monthly":
        return start + timedelta(days=calendar.monthrange(start.year, start.month)[1])
    return start + timedelta(days=1)


def to_ms(day: date) -> int:
    return int(datetime(day.year, day.month, day.day, tzinfo=UTC).timestamp() * 1000)


def from_ms(ms: int) -> date:
    return datetime.fromtimestamp(ms / 1000, tz=UTC).date()


# ------------------------------------------------------------------ Be-Read

async def fetch_be_read(
    cluster: Cluster,
    first: str,
    aids: list[str],
    categories: dict[str, str],
    fields: tuple[str, ...] | None = None,
) -> tuple[dict[str, dict], set[str], bool]:
    """Be-Read rows of some articles, from `first` if it has them, else another server.

    Rows follow the placement of their article. Outdated copies (`cluster.stale`) are
    skipped for replicated rows. Returns the rows by aid (only `fields`, or the whole
    row without `_id`), the servers used, and whether a missing row may be on a server
    that is down.
    """

    def readable_on(aid: str) -> list[str]:
        holders = article_sites(categories[aid]) if aid in categories else SERVERS
        if len(holders) == 1:
            return holders  # not replicated, so never outdated
        return [s for s in holders if s not in cluster.stale]

    projection = {name: 1 for name in fields} if fields else None
    found: dict[str, dict] = {}
    used: set[str] = set()
    down = False
    for server in sorted(SERVERS, key=lambda s: s != first):
        wanted = sorted(a for a in aids if a not in found and server in readable_on(a))
        if not wanted:
            continue

        async def query(wanted=wanted, server=server):
            rows = cluster.dbs[server]["be_read"].find({"_id": {"$in": wanted}}, projection)
            return await rows.to_list()

        try:
            rows = await cluster.call(
                server,
                lambda s, q=query, w=wanted: cluster.caches[s].get(
                    ["be_read"], ["be_read", w, fields], q
                ),
            )
        except ConnectionFailure:
            down = True
            continue
        if rows:
            used.add(server)
        for row in rows:
            found[row["_id"]] = {k: v for k, v in row.items() if k not in ("_id", "aid")}
    missing = any(aid not in found for aid in aids)
    return found, used, down and missing


# ------------------------------------------------------------------ query

@dataclass
class TopResult(QueryResult):
    period: dict | None = None


class TopQuery:
    def __init__(self, cluster: Cluster, router: QueryRouter):
        self._cluster = cluster
        self._dbs = cluster.dbs
        self._router = router

    async def periods(self, granularity: str) -> list[str]:
        """Start dates of the periods that have a ranking, oldest first."""
        (server,) = rank_sites(granularity)
        ranks = self._dbs[server]["popular_rank"]

        async def query() -> list[int]:
            rows = ranks.find({"temporalGranularity": granularity}, {"timestamp": 1})
            return [row["timestamp"] for row in await rows.sort("timestamp", 1).to_list()]

        timestamps = await self._on(server, ["popular_rank"], ["periods", granularity], query)
        return [from_ms(ms).isoformat() for ms in timestamps]

    async def find(self, granularity: str, day: date | None) -> TopResult:
        """Top articles of the period containing `day`, or of the latest period."""
        (rank_server,) = rank_sites(granularity)
        ranking = await self._ranking(rank_server, granularity, day)
        aids = ranking["articleAidList"][:TOP]
        start = from_ms(ranking["timestamp"])
        end = period_end(granularity, start)

        articles = await self._router._fetch_articles(rank_server, set(aids), None)
        categories = {aid: a["category"] for aid, a in articles.by_aid.items()}
        be_read, be_read_servers, be_read_partial = await fetch_be_read(
            self._cluster, rank_server, aids, categories, COUNTS
        )
        period_reads, read_servers, reads_partial = await self._period_reads(
            aids, to_ms(start), to_ms(end)
        )

        items = []
        for rank, aid in enumerate(aids, 1):
            article = articles.by_aid.get(aid)
            items.append({
                "rank": rank,
                "aid": aid,
                "periodReads": period_reads.get(aid, 0) if not reads_partial else None,
                "beRead": be_read.get(aid),
                "article": article,
                "media": media_urls(article) if article else None,
            })
        servers = {rank_server} | articles.servers | be_read_servers | read_servers
        return TopResult(
            items=items,
            total=len(items),
            servers=sorted(servers),
            partial=articles.partial or be_read_partial or reads_partial,
            period={
                "granularity": granularity,
                "start": start.isoformat(),
                "end": (end - timedelta(days=1)).isoformat(),  # last day, included
                "timestamp": ranking["timestamp"],
            },
        )

    # ------------------------------------------------------------------ steps

    async def _ranking(self, server: str, granularity: str, day: date | None) -> dict:
        ranks = self._dbs[server]["popular_rank"]
        if day is None:
            question = ["rank", granularity, "latest"]

            async def query():
                rows = ranks.find({"temporalGranularity": granularity})
                found = await rows.sort("timestamp", -1).limit(1).to_list()
                return found[0] if found else None
        else:
            row_id = f"{granularity}:{period_start(granularity, day).isoformat()}"
            question = ["rank", row_id]

            async def query():
                return await ranks.find_one({"_id": row_id})

        ranking = await self._on(server, ["popular_rank"], question, query)
        if ranking is None:
            when = f"the period of {day}" if day else "any period"
            raise NoRanking(f"No {granularity} ranking for {when}")
        return ranking

    async def _period_reads(
        self, aids: list[str], start_ms: int, end_ms: int
    ) -> tuple[dict[str, int], set[str], bool]:
        """Reads of each article in the period, summed over the servers."""
        match = {"aid": {"$in": aids}, "timestamp": {"$gte": start_ms, "$lt": end_ms}}

        async def count_on(server: str) -> list[dict]:
            async def query():
                cursor = await self._dbs[server]["read"].aggregate(
                    [{"$match": match}, {"$group": {"_id": "$aid", "reads": {"$sum": 1}}}]
                )
                return await cursor.to_list()

            return await self._cluster.caches[server].get(
                ["read"], ["period reads", match], query
            )

        try:
            answers = await self._cluster.ask_all(SERVERS, count_on)
        except AllServersDown:
            return {}, set(), True
        counts: dict[str, int] = {}
        for rows in answers.values():
            for row in rows:
                counts[row["_id"]] = counts.get(row["_id"], 0) + row["reads"]
        return counts, set(answers), len(answers) < len(SERVERS)

    async def _on(self, server, tables, question, query):
        """Run a query on one server, through its cache. AllServersDown if it is down."""
        try:
            return await self._cluster.call(
                server, lambda s: self._cluster.caches[s].get(tables, question, query)
            )
        except ConnectionFailure as error:
            raise AllServersDown(server) from error
