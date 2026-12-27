"""Connections to the servers (MongoDB and its cache), and what we know about their state."""

import asyncio
from collections.abc import Awaitable, Callable

from pymongo import AsyncMongoClient
from pymongo.errors import ConnectionFailure

from .cache import Cache

# A server that accepted a query but says nothing for this long is considered down.
SLOWEST_QUERY_MS = 30_000


class AllServersDown(Exception):
    """None of the servers needed by an operation can answer."""


class ServerDown(ConnectionFailure):
    """The server is known to be down, so it was not contacted."""


class Cluster:
    def __init__(
        self,
        uris: dict[str, str],
        db_name: str,
        timeout_ms: int,
        caches: dict[str, Cache],
    ):
        self._clients = {
            name: AsyncMongoClient(
                uri,
                serverSelectionTimeoutMS=timeout_ms,
                connectTimeoutMS=timeout_ms,
                socketTimeoutMS=SLOWEST_QUERY_MS,
            )
            for name, uri in uris.items()
        }
        self._ping_timeout = 2 * timeout_ms / 1000
        self.dbs = {name: client[db_name] for name, client in self._clients.items()}
        self.caches = caches

        # Servers that do not answer. They are skipped until `check` reaches them.
        self.down: set[str] = set()
        # Servers that missed writes on replicated data (science articles and their
        # Be-Read rows). These copies must not be read until they are repaired.
        # Data stored on a single server is not affected.
        self.stale: set[str] = set()

    async def close(self) -> None:
        for client in self._clients.values():
            await client.close()
        for cache in self.caches.values():
            await cache.close()

    async def check(self) -> None:
        """Contact every server and cache, and update `down`."""

        async def ping(server: str) -> None:
            try:
                async with asyncio.timeout(self._ping_timeout):
                    await self._clients[server].admin.command("ping")
                self.down.discard(server)
            except (ConnectionFailure, TimeoutError):
                self.down.add(server)

        await asyncio.gather(
            *(ping(server) for server in self._clients),
            *(cache.check() for cache in self.caches.values()),
        )

    async def call[T](self, server: str, query: Callable[[str], Awaitable[T]]) -> T:
        """Run a query on one server. Raises ConnectionFailure if it is down."""
        if server in self.down:
            raise ServerDown(server)
        try:
            return await query(server)
        except ConnectionFailure:
            self.down.add(server)
            raise

    async def write[T](
        self, server: str, table: str, change: Callable[[str], Awaitable[T]]
    ) -> T:
        """Like `call`, for a query that changes a table: also updates the cache."""
        try:
            return await self.call(server, change)
        finally:  # after an error too: the change may have been done
            await self.caches[server].forget(table)

    async def ask_all[T](
        self, servers: list[str], query: Callable[[str], Awaitable[T]]
    ) -> dict[str, T]:
        """Query servers in parallel. Servers that are down are left out."""
        answers = await asyncio.gather(
            *(self.call(server, query) for server in servers), return_exceptions=True
        )
        answered = {}
        for server, answer in zip(servers, answers):
            if isinstance(answer, ConnectionFailure):
                continue
            if isinstance(answer, BaseException):
                raise answer
            answered[server] = answer
        if not answered:
            raise AllServersDown(", ".join(servers))
        return answered
