"""Query router: sends each query to the right servers and combines the results.

The two MongoDB servers do not know about each other. All the distributed
logic is on our side. There are two ways to use the servers:

- Fragments (users, reads): ask every server concerned and merge.
- Copies (articles): ask one server, and another one only if it is down.

The answer of each server is kept in its own cache. Merging is always done again.
"""

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from itertools import count

from pymongo.errors import ConnectionFailure

from ddbs.catalog import REGION_SITE, SERVERS, article_sites, user_sites

from .cluster import AllServersDown, Cluster


# Longer lists come from pages far from the start, which are rarely asked twice.
MAX_CACHED_ROWS = 1000


@dataclass
class Page:
    sort: str
    descending: bool
    offset: int
    limit: int

    @property
    def end(self) -> int:
        return self.offset + self.limit

    @property
    def order(self) -> list[tuple[str, int]]:
        """Sort order. `_id` breaks ties, so that pages never overlap."""
        direction = -1 if self.descending else 1
        return [(self.sort, direction), ("_id", direction)]


@dataclass
class QueryResult:
    items: list[dict]
    total: int
    servers: list[str]  # servers that provided the data
    partial: bool  # True if a needed server was down, so data may be missing


@dataclass
class ArticleBatch:
    by_aid: dict[str, dict] = field(default_factory=dict)
    servers: set[str] = field(default_factory=set)
    partial: bool = False


def _all_of(*conditions: dict) -> dict:
    """MongoDB filter requiring all the conditions, ignoring empty ones."""
    conditions = [c for c in conditions if c]
    return {"$and": conditions} if conditions else {}


def with_public_id(row: dict) -> dict:
    """Rows are stored with `_id` only. The API calls it `id`, as the specification does."""
    return {"id": row["_id"]} | {k: v for k, v in row.items() if k not in ("_id", "id")}


class QueryRouter:
    def __init__(self, cluster: Cluster):
        self._cluster = cluster
        self._dbs = cluster.dbs
        self._turn = count()  # to alternate between copies

    # ---------------------------------------------------------------- queries

    async def find_users(self, filters: dict, page: Page) -> QueryResult:
        servers = user_sites(filters.get("region"))
        return await self._merge(
            servers, lambda s: self._find(s, "user", filters, page), page
        )

    async def find_reads(
        self, region: str | None, filters: dict, page: Page
    ) -> QueryResult:
        servers = await self._servers_for_reads(region, filters.get("uid"))
        return await self._merge(
            servers, lambda s: self._find(s, "read", filters, page), page
        )

    async def find_articles(self, filters: dict, page: Page) -> QueryResult:
        server, (rows, total), partial = await self._ask_one_copy(
            filters.get("category"), lambda s: self._find(s, "article", filters, page)
        )
        items = [with_public_id(row) for row in rows[page.offset :]]
        return QueryResult(items, total, [server], partial)

    async def join_user_read(
        self, region: str | None, user_filters: dict, read_filters: dict, page: Page
    ) -> QueryResult:
        """Reads with their user.

        Always a local join: a read is stored on the same server as its user.
        Each server joins its own fragments, and we merge the results.
        """
        servers = await self._servers_for_reads(region, read_filters.get("uid"))
        return await self._merge(
            servers,
            lambda s: self._join_on_server(s, user_filters, read_filters, {}, page),
            page,
        )

    async def join_user_read_article(
        self,
        region: str | None,
        user_filters: dict,
        read_filters: dict,
        article_filters: dict,
        page: Page,
    ) -> QueryResult:
        """Reads with their user and their article.

        This join can cross servers, because DBMS1 has the reads of technology
        articles but not the articles. We use a semi-join, which moves only
        article ids and the articles of the final page:

        1. If there are conditions on articles, find the matching article ids.
        2. Each server joins its users and reads, keeping only these ids.
        3. Merge, cut the page, then fetch the articles of that page.
        """
        servers = await self._servers_for_reads(region, read_filters.get("uid"))
        category = article_filters.get("category")
        article_servers: set[str] = set()
        aids_partial = False

        # If every server has a correct copy, each one finds the ids itself.
        local_filters = article_filters
        everywhere = self._article_servers(category) == SERVERS
        if article_filters and not everywhere:
            server, aids, aids_partial = await self._ask_one_copy(
                category, lambda s: self._matching_aids(s, article_filters)
            )
            article_servers.add(server)
            local_filters = {}
            read_filters = _all_of(read_filters, {"aid": {"$in": aids}})

        result = await self._merge(
            servers,
            lambda s: self._join_on_server(
                s, user_filters, read_filters, local_filters, page
            ),
            page,
        )

        articles = await self._fetch_articles_of(result.items, category)
        for row in result.items:
            row["article"] = articles.by_aid.get(row["aid"])
        used = set(result.servers) | article_servers | articles.servers
        result.servers = sorted(used)
        result.partial = result.partial or aids_partial or articles.partial
        return result

    # ------------------------------------------------------- server selection

    async def _servers_for_reads(
        self, region: str | None, uid: str | None
    ) -> list[str]:
        """Servers holding the reads of a region, of one user, or all reads."""
        if region is not None or uid is None:
            return user_sites(region)
        # The region of this user is unknown: look for the user on every server.
        async def has_user(server: str) -> bool:
            user = self._dbs[server]["user"]
            return await self._cluster.caches[server].get(
                ["user"],
                ["exists", uid],
                lambda: user.count_documents({"uid": uid}, limit=1),
            )

        try:
            found = await self._cluster.ask_all(SERVERS, has_user)
        except AllServersDown:
            return SERVERS
        return [server for server, user in found.items() if user] or SERVERS

    async def _ask_one_copy[T](
        self, category: str | None, query: Callable[[str], Awaitable[T]]
    ) -> tuple[str, T, bool]:
        """Query articles on one server. Returns the server, its answer and `partial`.

        Servers with a full copy are used in turn. If they are all down and any
        category is accepted, the others can still give a part of the articles.
        """
        full = self._article_servers(category)
        turn = next(self._turn) % len(full) if full else 0
        others = []
        if category is None:
            others = [s for s in self._article_servers("science") if s not in full]
        for server in full[turn:] + full[:turn] + others:
            try:
                answer = await self._cluster.call(server, query)
                return server, answer, server not in full
            except ConnectionFailure:
                continue
        raise AllServersDown(", ".join(article_sites(category)))

    def _article_servers(self, category: str | None) -> list[str]:
        """Servers with all the articles of a category, leaving out outdated copies."""
        holders = article_sites(category)
        if category is not None and len(holders) == 1:
            return holders  # not replicated, so never outdated
        return [server for server in holders if server not in self._cluster.stale]

    # ---------------------------------------------------- merging and fetching

    async def _merge(
        self,
        servers: list[str],
        query: Callable[[str], Awaitable[tuple[list[dict], int]]],
        page: Page,
    ) -> QueryResult:
        """Query fragments in parallel and return one sorted page.

        Each server returns its first `offset + limit` rows. We cannot skip rows
        on the servers, because we only know which rows come first overall after
        merging.
        """
        answers = await self._cluster.ask_all(servers, query)
        rows = [row for server_rows, _ in answers.values() for row in server_rows]
        rows.sort(key=lambda row: (row[page.sort], row["_id"]), reverse=page.descending)
        return QueryResult(
            items=[with_public_id(row) for row in rows[page.offset : page.end]],
            total=sum(total for _, total in answers.values()),
            servers=list(answers),
            partial=len(answers) < len(servers),
        )

    async def _fetch_articles_of(
        self, rows: list[dict], category: str | None
    ) -> ArticleBatch:
        """Articles of joined rows, taken from the server of the read if possible."""
        aids_by_server: dict[str, set[str]] = {}
        for row in rows:
            server = REGION_SITE[row["user"]["region"]]
            aids_by_server.setdefault(server, set()).add(row["aid"])

        batches = await asyncio.gather(
            *(
                self._fetch_articles(server, aids, category)
                for server, aids in aids_by_server.items()
            )
        )
        result = ArticleBatch()
        for batch in batches:
            result.by_aid |= batch.by_aid
            result.servers |= batch.servers
            result.partial = result.partial or batch.partial
        return result

    async def _fetch_articles(
        self, first_server: str, aids: set[str], category: str | None
    ) -> ArticleBatch:
        """Articles by id: ask one server, then the other for the missing ones."""
        holders = SERVERS if category is None else article_sites(category)
        batch = ArticleBatch()
        server_down = False

        async def find(server: str) -> list[dict]:
            filters = {"aid": {"$in": sorted(aids - batch.by_aid.keys())}}
            if server in self._cluster.stale:
                filters["category"] = "technology"  # its other articles are outdated
            return await self._cluster.caches[server].get(
                ["article"],
                ["articles", filters],
                lambda: self._dbs[server]["article"].find(filters).to_list(),
            )

        for server in sorted(holders, key=lambda s: s != first_server):
            if not aids - batch.by_aid.keys():
                break
            server_down = server_down or server in self._cluster.stale
            try:
                found = await self._cluster.call(server, find)
            except ConnectionFailure:
                server_down = True
                continue
            if found:
                batch.servers.add(server)
            batch.by_aid |= {a["aid"]: with_public_id(a) for a in found}
        batch.partial = server_down and bool(aids - batch.by_aid.keys())
        return batch

    # ---------------------------------------------------- queries on one server

    async def _find(
        self, server: str, collection: str, filters: dict, page: Page
    ) -> tuple[list[dict], int]:
        """First `page.end` rows of one server, and its number of matching rows."""

        async def query() -> tuple[list[dict], int]:
            found = self._dbs[server][collection].find(filters)
            return await asyncio.gather(
                found.sort(page.order).limit(page.end).to_list(),
                self._count(server, collection, filters),
            )

        question = ["find", collection, filters, page.order, page.end]
        return await self._cluster.caches[server].get(
            [collection], question, query, store=page.end <= MAX_CACHED_ROWS
        )

    async def _matching_aids(self, server: str, article_filters: dict) -> list[str]:
        article = self._dbs[server]["article"]

        async def query() -> list[str]:
            return sorted(await article.distinct("aid", article_filters))

        return await self._cluster.caches[server].get(
            ["article"], ["aids", article_filters], query
        )

    async def _join_on_server(
        self,
        server: str,
        user_filters: dict,
        read_filters: dict,
        article_filters: dict,
        page: Page,
    ) -> tuple[list[dict], int]:
        """Join users and reads of one server: first rows and number of rows.

        Conditions on users and articles are applied first, as lists of ids, so
        that `$lookup` runs only on the rows that are returned.
        """
        filters = [user_filters, read_filters, article_filters]
        tables = ["user", "read"] + (["article"] if article_filters else [])
        return await self._cluster.caches[server].get(
            tables,
            ["join", filters, page.order, page.end],
            lambda: self._run_join(server, *filters, page),
            store=page.end <= MAX_CACHED_ROWS,
        )

    async def _run_join(
        self,
        server: str,
        user_filters: dict,
        read_filters: dict,
        article_filters: dict,
        page: Page,
    ) -> tuple[list[dict], int]:
        db = self._dbs[server]
        conditions = [read_filters]
        if user_filters:
            uids = await db["user"].distinct("uid", user_filters)
            conditions.append({"uid": {"$in": uids}})
        if article_filters:
            aids = await self._matching_aids(server, article_filters)
            conditions.append({"aid": {"$in": aids}})
        match = _all_of(*conditions)

        async def joined_rows() -> list[dict]:
            cursor = await db["read"].aggregate(
                [
                    {"$match": match},
                    {"$sort": dict(page.order)},
                    {"$limit": page.end},
                    {
                        "$lookup": {
                            "from": "user",
                            "localField": "uid",
                            "foreignField": "uid",
                            "as": "user",
                        }
                    },
                    {"$unwind": "$user"},
                ]
            )
            rows = await cursor.to_list()
            for row in rows:
                row["user"] = with_public_id(row["user"])
            return rows

        rows, total = await asyncio.gather(
            joined_rows(), self._count(server, "read", match)
        )
        return rows, total

    async def _count(self, server: str, collection: str, filters: dict) -> int:
        coll = self._dbs[server][collection]
        if not filters:
            return await coll.estimated_document_count()  # instant, no scan
        return await coll.count_documents(filters)
