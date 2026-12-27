"""HTTP API."""

import asyncio
import time
from collections.abc import Awaitable
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import Response, StreamingResponse
from pymongo import MongoClient
from pymongo.errors import ConnectionFailure

from ddbs import popular_rank
from ddbs.monitoring import Monitor

from . import config
from .bodies import ArticleChanges, NewArticle, NewRead, NewUser, UserChanges
from .cache import Cache, Usage, usage
from .cluster import AllServersDown, Cluster
from .details import Details, NotFoundError
from .frontend import serve_frontend
from .media import BadRange, Hdfs, HdfsDown, MediaNotFound, byte_range, content_type
from .params import (
    ArticleParams,
    Granularity,
    TopParams,
    ReadParams,
    UserParams,
    UserReadArticleParams,
    UserReadParams,
)
from .router import QueryResult, QueryRouter, with_public_id
from .sync import ReplicaSync, WriteResult
from .top import NoRanking, TopQuery, TopResult
from .writer import NotFound, Writer


@asynccontextmanager
async def lifespan(app: FastAPI):
    caches = {
        server: Cache(server, uri, config.CACHE_SECONDS, config.CACHE_ENABLED)
        for server, uri in config.CACHE_URIS.items()
    }
    cluster = Cluster(
        config.SERVER_URIS, config.DB_NAME, config.SERVER_TIMEOUT_MS, caches
    )
    sync = ReplicaSync(cluster)
    app.state.router = QueryRouter(cluster)
    app.state.writer = Writer(cluster, sync)
    app.state.top = TopQuery(cluster, app.state.router)
    app.state.hdfs = Hdfs(config.HDFS_URL, config.HDFS_MEDIA_DIR)
    app.state.details = Details(cluster, app.state.router)
    app.state.cluster = cluster
    app.state.monitor = Monitor(
        config.SERVER_URIS,
        config.CACHE_URIS,
        config.HDFS_NAMENODE,
        config.DB_NAME,
        timeout_ms=min(config.SERVER_TIMEOUT_MS, 1000),
    )
    app.state.monitor_lock = asyncio.Lock()  # rates compare consecutive snapshots
    app.state.job_lock = asyncio.Lock()
    await sync.start()
    checks = asyncio.create_task(sync.run(config.HEALTH_CHECK_SECONDS))
    yield
    checks.cancel()
    await asyncio.gather(checks, return_exceptions=True)
    await cluster.close()
    await app.state.hdfs.close()
    app.state.monitor.close()


app = FastAPI(title="Distributed news data center", lifespan=lifespan)


async def respond(query: Awaitable[QueryResult]) -> dict:
    """Run a query and build the common response."""
    start = time.perf_counter()
    used = Usage()
    usage.set(used)
    try:
        result = await query
    except AllServersDown as error:
        raise HTTPException(503, f"Servers unavailable: {error}") from error
    body = {
        "items": result.items,
        "total": result.total,
        "servers": result.servers,
        "partial": result.partial,
        "cacheHit": used.only_cache,  # True if MongoDB was not queried
        "elapsedMs": round((time.perf_counter() - start) * 1000, 1),
    }
    if isinstance(result, TopResult):
        body = {"period": result.period} | body
    return body


@app.get("/api/users")
async def list_users(request: Request, params: Annotated[UserParams, Query()]):
    """Search users."""
    router: QueryRouter = request.app.state.router
    return await respond(router.find_users(params.user_filters(), params.page()))


@app.get("/api/articles")
async def list_articles(request: Request, params: Annotated[ArticleParams, Query()]):
    """Search articles."""
    router: QueryRouter = request.app.state.router
    return await respond(router.find_articles(params.article_filters(), params.page()))


@app.get("/api/reads")
async def list_reads(request: Request, params: Annotated[ReadParams, Query()]):
    """Search reads."""
    router: QueryRouter = request.app.state.router
    return await respond(
        router.find_reads(params.region, params.read_filters(), params.page())
    )


@app.get("/api/joins/user-read")
async def join_user_read(request: Request, params: Annotated[UserReadParams, Query()]):
    """Reads with their user. Local join."""
    router: QueryRouter = request.app.state.router
    return await respond(
        router.join_user_read(
            params.region, params.user_filters(), params.read_filters(), params.page()
        )
    )


@app.get("/api/joins/user-read-article")
async def join_user_read_article(
    request: Request, params: Annotated[UserReadArticleParams, Query()]
):
    """Reads with their user and article. Can cross servers.

    `article` is null if the only server holding it is down.
    """
    router: QueryRouter = request.app.state.router
    return await respond(
        router.join_user_read_article(
            params.region,
            params.user_filters(),
            params.read_filters(),
            params.article_filters(),
            params.page(),
        )
    )


@app.get("/api/top")
async def top_articles(request: Request, params: Annotated[TopParams, Query()]):
    """Top 5 articles of a day, week or month, with their details.

    `date` can be any day of the period; without it, the latest period is used.
    `periodReads` counts the reads in the period, `beRead` all the reads ever.
    `media` gives the URLs of the text, images and videos.
    """
    top: TopQuery = request.app.state.top
    try:
        return await respond(top.find(params.granularity, params.date))
    except NoRanking as error:
        raise HTTPException(404, str(error)) from error


@app.get("/api/top/periods")
async def top_periods(request: Request, granularity: Granularity):
    """Start dates of the periods that have a ranking, oldest first."""
    top: TopQuery = request.app.state.top
    try:
        periods = await top.periods(granularity)
    except AllServersDown as error:
        raise HTTPException(503, f"Servers unavailable: {error}") from error
    return {"granularity": granularity, "periods": periods}


@app.get("/api/media/{aid}/{name}")
async def media(
    request: Request, aid: str, name: str, range: Annotated[str | None, Header()] = None
):
    """A text, image or video of an article, streamed from HDFS.

    Supports `Range: bytes=start-end`, which browsers use to move around in a video.
    """
    hdfs: Hdfs = request.app.state.hdfs
    try:
        size = await hdfs.size(aid, name)
        part = byte_range(range, size)
    except MediaNotFound as error:
        raise HTTPException(404, f"No media {error}") from error
    except HdfsDown as error:
        raise HTTPException(503, f"HDFS unavailable: {error}") from error
    except BadRange as error:
        raise HTTPException(416, str(error), {"Content-Range": f"bytes */{size}"}) from error

    headers = {"Accept-Ranges": "bytes", "Cache-Control": "public, max-age=3600"}
    if size == 0:
        return Response(b"", media_type=content_type(name), headers=headers)
    start, end = part or (0, size - 1)
    headers["Content-Length"] = str(end - start + 1)
    if part:
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return StreamingResponse(
        hdfs.read(aid, name, start, end - start + 1),
        status_code=206 if part else 200,
        media_type=content_type(name),
        headers=headers,
    )


@app.get("/api/articles/{aid}")
async def get_article(request: Request, aid: str):
    """One article, with its Be-Read row (`beRead`, null if never read) and media URLs."""
    details: Details = request.app.state.details
    return await respond_one(details.article(aid))


@app.get("/api/users/{uid}")
async def get_user(request: Request, uid: str):
    """One user. Every server is asked, since the region is not known."""
    details: Details = request.app.state.details
    return await respond_one(details.user(uid))


async def respond_one(query: Awaitable[QueryResult]) -> dict:
    """Like `respond`, for a single row: `item` instead of `items` and `total`."""
    try:
        body = await respond(query)
    except NotFoundError as error:
        raise HTTPException(404, str(error)) from error
    body["item"] = body.pop("items")[0]
    del body["total"]
    return body


@app.get("/api/monitoring")
async def monitoring(request: Request):
    """Status of the servers, caches and HDFS (see ddbs/monitoring.py).

    `api` adds what the API knows: servers it considers down, servers whose copies
    are outdated until repaired, and whether each cache is in use.
    """
    cluster: Cluster = request.app.state.cluster
    async with request.app.state.monitor_lock:
        status = await asyncio.to_thread(request.app.state.monitor.collect)
    status["api"] = {
        "down": sorted(cluster.down),
        "stale": sorted(cluster.stale),
        "cacheEnabled": config.CACHE_ENABLED,
        "cacheInUse": {server: cache.usable for server, cache in cluster.caches.items()},
    }
    return status


def compute_rankings(uris: dict[str, str], db_name: str, timeout_ms: int) -> dict:
    clients = {s: MongoClient(uri, serverSelectionTimeoutMS=timeout_ms) for s, uri in uris.items()}
    try:
        for client in clients.values():
            client.admin.command("ping")  # every server is needed: reads are spread
        return popular_rank.run({s: c[db_name] for s, c in clients.items()})
    finally:
        for client in clients.values():
            client.close()


@app.post("/api/jobs/popular-rank")
async def recompute_rankings(request: Request):
    """Recompute the daily, weekly and monthly top 5 from the reads of both servers."""
    lock: asyncio.Lock = request.app.state.job_lock
    if lock.locked():
        raise HTTPException(409, "The rankings are already being computed")
    cluster: Cluster = request.app.state.cluster
    start = time.perf_counter()
    async with lock:
        try:
            summary = await asyncio.to_thread(
                compute_rankings, config.SERVER_URIS, config.DB_NAME, config.SERVER_TIMEOUT_MS
            )
        except ConnectionFailure as error:
            raise HTTPException(503, f"Both servers are needed: {error}") from error
        for cache in cluster.caches.values():
            await cache.forget("popular_rank")
    return {
        "rankings": {
            granularity: {"server": server, "periods": written, "removed": removed}
            for granularity, (server, written, removed) in summary.items()
        },
        "elapsedMs": round((time.perf_counter() - start) * 1000, 1),
    }


async def respond_write(write: Awaitable[WriteResult]) -> dict:
    """Run a write and build the common response."""
    start = time.perf_counter()
    try:
        result = await write
    except NotFound as error:
        raise HTTPException(404, str(error)) from error
    except AllServersDown as error:
        raise HTTPException(503, f"Servers unavailable: {error}") from error
    return {
        "item": with_public_id(result.item),
        "servers": result.written,
        "pendingServers": result.pending,
        "elapsedMs": round((time.perf_counter() - start) * 1000, 1),
    }


@app.post("/api/users", status_code=201)
async def insert_user(request: Request, body: NewUser):
    """Add a user, on the server of their region."""
    writer: Writer = request.app.state.writer
    return await respond_write(writer.insert_user(body.model_dump()))


@app.patch("/api/users/{uid}")
async def update_user(request: Request, uid: str, body: UserChanges):
    """Change some fields of a user. The region cannot change."""
    writer: Writer = request.app.state.writer
    return await respond_write(writer.update_user(uid, body.changes()))


@app.post("/api/articles", status_code=201)
async def insert_article(request: Request, body: NewArticle):
    """Add an article: on both servers for science, on DBMS2 for technology.

    `pendingServers` lists the servers that were down. They get the article later.
    """
    writer: Writer = request.app.state.writer
    return await respond_write(writer.insert_article(body.model_dump()))


@app.patch("/api/articles/{aid}")
async def update_article(request: Request, aid: str, body: ArticleChanges):
    """Change some fields of an article, on every copy. The category cannot change."""
    writer: Writer = request.app.state.writer
    return await respond_write(writer.update_article(aid, body.changes()))


@app.post("/api/reads", status_code=201)
async def insert_read(request: Request, body: NewRead):
    """Add a read on the server of its user, and count it in Be-Read."""
    writer: Writer = request.app.state.writer
    return await respond_write(writer.insert_read(body.model_dump()))


# Last, so that the API routes come first.
serve_frontend(app, config.FRONTEND_DIR)
