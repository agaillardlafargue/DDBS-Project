"""Redis cache of one DBMS server.

It stores the answers of that server to our queries. Each answer depends on some
tables, and each table has a random token which is part of the key of its answers:

- A query reads the tokens first, then looks for its answer under these tokens.
- A write changes the row, then deletes the token of its table. The next query creates
  a new token, so the old answers are never found again. They expire on their own.

A query running during a write may store an old answer, but only under the old token.

The cache never makes a request fail. If Redis has a problem, we stop using it until
`check` reaches it again. It then restarts empty, since we may have missed deletions.
"""

import hashlib
import json
import logging
import uuid
from collections.abc import Awaitable, Callable
from contextvars import ContextVar
from dataclasses import dataclass

from redis.asyncio import BlockingConnectionPool, Redis
from redis.asyncio.retry import Retry
from redis.backoff import NoBackoff
from redis.exceptions import RedisError

log = logging.getLogger("uvicorn.error")

# Redis answers in less than 1 ms. Waiting longer would defeat its purpose.
TIMEOUT_SECONDS = 0.5
TOKEN_SECONDS = 3600


@dataclass
class Usage:
    """How the queries of one HTTP request were answered."""

    hits: int = 0
    misses: int = 0

    @property
    def only_cache(self) -> bool:
        return self.hits > 0 and self.misses == 0


# Set for each HTTP request. The tasks it starts share the same object.
usage: ContextVar[Usage] = ContextVar("usage")


class Cache:
    def __init__(self, server: str, uri: str, seconds: int, enabled: bool = True):
        self._server = server
        self._seconds = seconds
        self._enabled = enabled
        self._usable = False  # until the first `check`
        self._prefix = ""
        self._redis = Redis(
            connection_pool=BlockingConnectionPool.from_url(
                uri,
                max_connections=50,
                timeout=TIMEOUT_SECONDS,
                socket_timeout=TIMEOUT_SECONDS,
                socket_connect_timeout=TIMEOUT_SECONDS,
                retry=Retry(NoBackoff(), 0),
                decode_responses=True,
            )
        )

    @property
    def usable(self) -> bool:
        """True if answers are currently read from and stored in Redis."""
        return self._usable

    async def close(self) -> None:
        await self._redis.aclose()
        await self._redis.connection_pool.disconnect()

    async def check(self) -> None:
        """Contact Redis, and start using it (again) if it answers."""
        if not self._enabled:
            return
        try:
            await self._redis.ping()
        except (RedisError, OSError) as error:
            self._stop_using(error)
            return
        if not self._usable:
            self._prefix = f"ddbs:{uuid.uuid4().hex}"  # hides everything stored before
            self._usable = True
            log.info("Cache of %s is in use", self._server)

    async def get[T](
        self,
        tables: list[str],
        question: list,
        query: Callable[[], Awaitable[T]],
        store: bool = True,
    ) -> T:
        """The answer to `question`, from Redis or else by running `query`.

        `question` must identify the query, and `tables` list all the tables it reads.
        Answers must be JSON values. Tuples come back as lists. With `store=False`,
        the cache is not used, but the query is still counted.
        """
        key = await self._key(tables, question) if store else None
        if key:
            stored = await self._try(self._redis.get(key))
            if stored is not None:
                self._count(hit=True)
                return json.loads(stored)
        self._count(hit=False)
        answer = await query()
        if key and self._usable:
            await self._try(self._redis.set(key, json.dumps(answer), ex=self._seconds))
        return answer

    async def forget(self, table: str) -> None:
        """Drop the answers that depend on a table. Call it after each write."""
        if self._usable:
            await self._try(self._redis.delete(f"{self._prefix}:token:{table}"))

    async def _key(self, tables: list[str], question: list) -> str | None:
        """Key of an answer, or None if the cache cannot be used."""
        if not self._usable:
            return None
        prefix = self._prefix  # it may change while we wait
        token_keys = [f"{prefix}:token:{table}" for table in tables]
        tokens = await self._try(self._redis.mget(token_keys))
        if tokens is None:
            return None
        for i, token_key in enumerate(token_keys):
            if tokens[i] is None:
                new = uuid.uuid4().hex
                async with self._redis.pipeline(transaction=True) as pipe:
                    pipe.set(token_key, new, nx=True, ex=TOKEN_SECONDS)
                    pipe.get(token_key)  # another request may have been faster
                    result = await self._try(pipe.execute())
                if result is None:
                    return None
                tokens[i] = result[1]
        content = json.dumps([tokens, question], sort_keys=True)
        return f"{prefix}:answer:{hashlib.sha256(content.encode()).hexdigest()}"

    async def _try[T](self, command: Awaitable[T]) -> T | None:
        try:
            return await command
        except (RedisError, OSError) as error:
            self._stop_using(error)
            return None

    def _stop_using(self, error: Exception) -> None:
        if self._usable:
            log.warning("Cache of %s is not used: %r", self._server, error)
        self._usable = False

    def _count(self, hit: bool) -> None:
        current = usage.get(None)
        if current and hit:
            current.hits += 1
        elif current:
            current.misses += 1
