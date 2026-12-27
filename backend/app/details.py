"""One article (with its Be-Read row and media URLs) or one user, by id."""

from .cluster import AllServersDown, Cluster
from .media import media_urls
from .router import Page, QueryResult, QueryRouter
from .top import fetch_be_read

ONE = Page(sort="timestamp", descending=False, offset=0, limit=1)


class NotFoundError(Exception):
    pass


class Details:
    def __init__(self, cluster: Cluster, router: QueryRouter):
        self._cluster = cluster
        self._router = router

    async def article(self, aid: str) -> QueryResult:
        """The article, from one copy, with its Be-Read row (null if never read)."""
        result = await self._router.find_articles({"aid": aid}, ONE)
        self._check_found(result, f"article {aid}")
        article = result.items[0]
        rows, servers, partial = await fetch_be_read(
            self._cluster, result.servers[0], [aid], {aid: article["category"]}
        )
        article["beRead"] = rows.get(aid)
        article["media"] = media_urls(article)
        result.servers = sorted(set(result.servers) | servers)
        result.partial = result.partial or partial
        return result

    async def user(self, uid: str) -> QueryResult:
        """The user, looked for on every server since the region is unknown."""
        result = await self._router.find_users({"uid": uid}, ONE)
        self._check_found(result, f"user {uid}")
        return result

    @staticmethod
    def _check_found(result: QueryResult, what: str) -> None:
        if result.items:
            return
        if result.partial:  # it may be on the server that is down
            raise AllServersDown(f"{what} may be on a server that is down")
        raise NotFoundError(f"No {what}")
