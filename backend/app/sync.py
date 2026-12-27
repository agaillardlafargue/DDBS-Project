"""Keeps the copies of replicated data identical.

Two kinds of rows exist on both servers: science articles and their Be-Read rows.
Before changing one, we write a note in the `pending` collection of a server. We
delete it once every copy is written. A note that stays means "the copies of this
article may differ": because a server was down, or because the API crashed.

Repairing never replays an operation. It copies the current article, or recounts
Be-Read from the reads, so doing it twice is harmless.

Locks are in memory, so the API must run as a single process.
"""

import asyncio
import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from weakref import WeakValueDictionary

from pymongo.errors import ConnectionFailure

from ddbs.catalog import SERVERS, article_sites

from .cluster import AllServersDown, Cluster

log = logging.getLogger("uvicorn.error")

ARTICLE = "article"
BE_READ = "be_read"


@dataclass
class WriteResult:
    item: dict
    written: list[str]  # servers that have the new version
    pending: list[str]  # servers that were down and will be repaired


class Gate:
    """Many writes can pass together, but `closed` waits for them and blocks new ones."""

    def __init__(self):
        self._changed = asyncio.Condition()
        self._inside = 0
        self._is_closed = False

    @asynccontextmanager
    async def passing(self) -> AsyncIterator[None]:
        async with self._changed:
            await self._changed.wait_for(lambda: not self._is_closed)
            self._inside += 1
        try:
            yield
        finally:
            async with self._changed:
                self._inside -= 1
                self._changed.notify_all()

    @asynccontextmanager
    async def closed(self) -> AsyncIterator[None]:
        async with self._changed:
            await self._changed.wait_for(lambda: not self._is_closed)
            self._is_closed = True
        try:
            async with self._changed:
                await self._changed.wait_for(lambda: self._inside == 0)
            yield
        finally:
            async with self._changed:
                self._is_closed = False
                self._changed.notify_all()


class ReplicaSync:
    def __init__(self, cluster: Cluster):
        self._cluster = cluster
        self._dbs = cluster.dbs
        self._gate = Gate()
        self._locks: WeakValueDictionary[str, asyncio.Lock] = WeakValueDictionary()

    # ----------------------------------------------------------------- writing

    @asynccontextmanager
    async def editing(self, aid: str) -> AsyncIterator[None]:
        """Writes about one article run one at a time, so every copy sees the same order."""
        async with self._gate.passing(), self._lock(aid):
            yield

    async def write_article(
        self, aid: str, category: str, write: Callable[[str], Awaitable[dict | None]]
    ) -> WriteResult:
        """Run `write` on every server holding the article. Needs `editing(aid)`.

        One live copy is enough to accept the write.
        """
        holders = article_sites(category)
        if len(holders) == 1:
            try:
                item = await self._cluster.write(holders[0], ARTICLE, write)
            except ConnectionFailure as error:
                raise AllServersDown(holders[0]) from error
            return WriteResult(item, holders, [])

        # The first copy written also holds the note: a repair copies from there.
        for first in holders:
            if first in self._cluster.stale:
                continue
            try:
                await self._add_note(first, ARTICLE, aid)
                item = await self._cluster.write(first, ARTICLE, write)
                break
            except ConnectionFailure:
                continue
        else:
            raise AllServersDown(", ".join(holders))

        others = [server for server in holders if server != first]
        written, missed, complete = await self._write_copies(others, ARTICLE, write)
        if complete:
            await self._delete_note(first, ARTICLE, aid)
        return WriteResult(item, [first, *written], missed)

    async def insert_read(self, server: str, read: dict, category: str) -> WriteResult:
        """Store a read on its server and count it in Be-Read. Needs `editing(aid)`."""
        aid = read["aid"]
        try:
            await self._add_note(server, BE_READ, aid)
            await self._cluster.write(
                server, "read", lambda s: self._dbs[s]["read"].insert_one(read)
            )
        except ConnectionFailure as error:
            raise AllServersDown(server) from error

        def flag(name: str) -> tuple[int, dict]:
            return int(read[name]), {"$each": [read["uid"]] if read[name] else []}

        comments, commenters = flag("commentOrNot")
        agrees, agreers = flag("agreeOrNot")
        shares, sharers = flag("shareOrNot")
        change = {
            "$set": {"timestamp": read["timestamp"]},
            "$inc": {
                "readNum": 1,
                "commentNum": comments,
                "agreeNum": agrees,
                "shareNum": shares,
            },
            "$addToSet": {
                "readUidList": read["uid"],
                "commentUidList": commenters,
                "agreeUidList": agreers,
                "shareUidList": sharers,
            },
        }

        async def count_read(s: str) -> bool:
            result = await self._dbs[s][BE_READ].update_one({"_id": aid}, change)
            return result.matched_count == 1

        holders = article_sites(category)
        written, missed, complete = await self._write_copies(
            holders, BE_READ, count_read
        )
        if not complete and not missed:
            # No Be-Read row yet: create it by counting every read of the article.
            try:
                await self._recount(aid, category)
                written, complete = holders, True
            except ConnectionFailure:
                missed = [s for s in holders if s not in written]
        if complete:
            await self._delete_note(server, BE_READ, aid)
        return WriteResult(read, sorted({server, *written}), missed)

    async def _write_copies(
        self, servers: list[str], table: str, write: Callable[[str], Awaitable]
    ) -> tuple[list[str], list[str], bool]:
        """Write to servers that have a correct copy.

        Returns the servers written, those that missed the write, and whether every
        copy was really changed (`write` returns a false value if its row is missing).
        """
        written, missed, complete = [], [], True
        for server in servers:
            try:
                if server in self._cluster.stale:
                    raise ConnectionFailure(f"{server} is not repaired yet")
                if await self._cluster.write(server, table, write):
                    written.append(server)
                else:
                    complete = False
            except ConnectionFailure:
                self._cluster.stale.add(server)
                missed.append(server)
                complete = False
        return written, missed, complete

    # --------------------------------------------------------------- repairing

    async def start(self) -> None:
        """First check, before the API answers any request."""
        await self._cluster.check()
        # After a restart, the notes of the live servers tell what the others missed.
        for server in SERVERS:
            try:
                if self._cluster.down and await self._read_notes(server):
                    self._cluster.stale |= self._cluster.down
            except ConnectionFailure:
                pass
        await self._repair_if_possible()

    async def run(self, interval: float) -> None:
        """Check the servers forever, and repair those that come back."""
        while True:
            await asyncio.sleep(interval)
            try:
                before = set(self._cluster.down)
                await self._cluster.check()
                for server in before ^ self._cluster.down:
                    state = "down" if server in self._cluster.down else "back"
                    log.warning("%s is %s", server, state)
                await self._repair_if_possible()
            except Exception:
                log.exception("Server check failed, trying again")

    async def _repair_if_possible(self) -> None:
        if self._cluster.down:
            return
        try:
            repaired = await self._repair_all()
            if self._cluster.stale:
                # Writes accepted during the repair may have left new notes. Block
                # writes for a last short pass, so that nothing is left behind.
                async with self._gate.closed():
                    repaired += await self._repair_all()
                    self._cluster.stale.clear()
        except ConnectionFailure:
            return  # a server went down again: the notes are still there
        if repaired:
            log.warning("Repaired %d rows", repaired)

    async def _repair_all(self) -> int:
        notes = {
            (note["kind"], note["aid"])
            for server in SERVERS
            for note in await self._read_notes(server)
        }
        repaired = 0
        for kind, aid in notes:
            async with self._lock(aid):
                repaired += await self._repair(kind, aid)
        return repaired

    async def _repair(self, kind: str, aid: str) -> bool:
        """Make the copies of one row identical, then delete its notes."""
        notes = {
            server: note
            for server in SERVERS
            if (
                note := await self._cluster.call(
                    server,
                    lambda s: self._dbs[s]["pending"].find_one({"_id": f"{kind}:{aid}"}),
                )
            )
        }
        if not notes:
            return False  # was only a write in progress, now finished

        # The most recent note is on the server that accepted the last write.
        source = max(notes, key=lambda server: notes[server]["at"])
        if kind == BE_READ:
            source = article_sites(None)[0]  # any server with all articles
        article = await self._cluster.call(
            source, lambda s: self._dbs[s][ARTICLE].find_one({"aid": aid})
        )
        if article and kind == ARTICLE:
            for server in article_sites(article["category"]):
                if server != source:
                    await self._replace(server, ARTICLE, article)
        elif article:
            await self._recount(aid, article["category"])
        for server in notes:
            await self._delete_note(server, kind, aid)
        return True

    async def _recount(self, aid: str, category: str) -> None:
        """Rebuild a Be-Read row from the reads, which are spread over all servers."""

        def users_if(flag: str) -> dict:
            return {"$addToSet": {"$cond": [f"${flag}", "$uid", "$$REMOVE"]}}

        def number_of(flag: str) -> dict:
            return {"$sum": {"$cond": [f"${flag}", 1, 0]}}

        pipeline = [
            {"$match": {"aid": aid}},
            {
                "$group": {
                    "_id": None,
                    "timestamp": {"$max": "$timestamp"},
                    "readNum": {"$sum": 1},
                    "readUidList": {"$addToSet": "$uid"},
                    "commentNum": number_of("commentOrNot"),
                    "commentUidList": users_if("commentOrNot"),
                    "agreeNum": number_of("agreeOrNot"),
                    "agreeUidList": users_if("agreeOrNot"),
                    "shareNum": number_of("shareOrNot"),
                    "shareUidList": users_if("shareOrNot"),
                }
            },
        ]

        async def count_on(server: str) -> list[dict]:
            cursor = await self._dbs[server]["read"].aggregate(pipeline)
            return await cursor.to_list()

        parts = []
        for server in SERVERS:  # all are needed: a partial count would be wrong
            parts += await self._cluster.call(server, count_on)
        if not parts:
            return

        row = {"_id": aid, "aid": aid, "timestamp": max(p["timestamp"] for p in parts)}
        for name in ("read", "comment", "agree", "share"):
            row[f"{name}Num"] = sum(p[f"{name}Num"] for p in parts)
            row[f"{name}UidList"] = sorted(
                {uid for p in parts for uid in p[f"{name}UidList"]}
            )
        for server in article_sites(category):
            await self._replace(server, BE_READ, row)

    # ----------------------------------------------------------------- helpers

    def _lock(self, aid: str) -> asyncio.Lock:
        return self._locks.setdefault(aid, asyncio.Lock())

    async def _replace(self, server: str, collection: str, row: dict) -> None:
        await self._cluster.write(
            server,
            collection,
            lambda s: self._dbs[s][collection].replace_one(
                {"_id": row["_id"]}, row, upsert=True
            ),
        )

    async def _read_notes(self, server: str) -> list[dict]:
        return await self._cluster.call(
            server, lambda s: self._dbs[s]["pending"].find().to_list()
        )

    async def _add_note(self, server: str, kind: str, aid: str) -> None:
        note = {"_id": f"{kind}:{aid}", "kind": kind, "aid": aid, "at": time.time_ns()}
        await self._cluster.call(
            server,
            lambda s: self._dbs[s]["pending"].replace_one(
                {"_id": note["_id"]}, note, upsert=True
            ),
        )

    async def _delete_note(self, server: str, kind: str, aid: str) -> None:
        try:
            await self._cluster.call(
                server,
                lambda s: self._dbs[s]["pending"].delete_one({"_id": f"{kind}:{aid}"}),
            )
        except ConnectionFailure:
            pass  # the note stays: the row is checked once more, which is harmless
