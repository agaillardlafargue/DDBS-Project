"""Inserts and updates: finds the servers concerned and writes the rows."""

import time
import uuid

from pymongo import ReturnDocument
from pymongo.errors import ConnectionFailure

from ddbs.catalog import REGION_SITE, SERVERS

from .cluster import AllServersDown, Cluster
from .sync import ReplicaSync, WriteResult


class NotFound(Exception):
    """The row to update, or the user or article of a new read, does not exist."""


def _now() -> int:
    return int(time.time() * 1000)


class Writer:
    def __init__(self, cluster: Cluster, sync: ReplicaSync):
        self._cluster = cluster
        self._dbs = cluster.dbs
        self._sync = sync

    # ------------------------------------------------------------------- users

    async def insert_user(self, fields: dict) -> WriteResult:
        uid = str(uuid.uuid4())
        user = {"_id": f"u{uid}", "timestamp": _now(), "uid": uid, **fields}
        server = REGION_SITE[user["region"]]
        try:
            await self._cluster.write(
                server, "user", lambda s: self._dbs[s]["user"].insert_one(user)
            )
        except ConnectionFailure as error:
            raise AllServersDown(server) from error
        return WriteResult(user, [server], [])

    async def update_user(self, uid: str, changes: dict) -> WriteResult:
        server, _ = await self._find("user", "uid", uid)
        try:
            user = await self._cluster.write(
                server,
                "user",
                lambda s: self._update(s, "user", {"uid": uid}, changes),
            )
        except ConnectionFailure as error:
            raise AllServersDown(server) from error
        return WriteResult(user, [server], [])

    # ---------------------------------------------------------------- articles

    async def insert_article(self, fields: dict) -> WriteResult:
        aid = str(uuid.uuid4())
        article = {"_id": f"a{aid}", "timestamp": _now(), "aid": aid, **fields}

        async def insert(server: str) -> dict:
            # Not insert_one: if the connection drops, the same insert may be sent twice.
            await self._dbs[server]["article"].replace_one(
                {"_id": article["_id"]}, article, upsert=True
            )
            return article

        async with self._sync.editing(aid):
            return await self._sync.write_article(aid, article["category"], insert)

    async def update_article(self, aid: str, changes: dict) -> WriteResult:
        async with self._sync.editing(aid):
            _, article = await self._find("article", "aid", aid)
            return await self._sync.write_article(
                aid,
                article["category"],
                lambda s: self._update(s, "article", {"aid": aid}, changes),
            )

    # ------------------------------------------------------------------- reads

    async def insert_read(self, fields: dict) -> WriteResult:
        aid = fields["aid"]
        server, _ = await self._find("user", "uid", fields["uid"])
        async with self._sync.editing(aid):
            _, article = await self._find("article", "aid", aid)
            read = {"_id": f"r{uuid.uuid4()}", "timestamp": _now(), **fields}
            return await self._sync.insert_read(server, read, article["category"])

    # ----------------------------------------------------------------- helpers

    async def _find(self, collection: str, key: str, value: str) -> tuple[str, dict]:
        """A server holding the row, and the row."""
        answers = await self._cluster.ask_all(
            SERVERS, lambda s: self._dbs[s][collection].find_one({key: value})
        )
        for server, row in answers.items():
            if row:
                return server, row
        missing = [server for server in SERVERS if server not in answers]
        if missing:
            raise AllServersDown(", ".join(missing))  # it may be there
        raise NotFound(f"No {collection} with {key} {value}")

    async def _update(
        self, server: str, collection: str, key: dict, changes: dict
    ) -> dict | None:
        return await self._dbs[server][collection].find_one_and_update(
            key, {"$set": changes}, return_document=ReturnDocument.AFTER
        )
