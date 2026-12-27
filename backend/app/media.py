"""Article media (text, images, videos), read from HDFS through the HttpFS gateway.

Files are stored as <HDFS_MEDIA_DIR>/<aid>/<file name>.
Requests can ask for a part of a file (HTTP Range), which browsers need to move
around in a video. Media are not cached in Redis.
"""

import mimetypes
import re
from collections.abc import AsyncIterator
from urllib.parse import quote

import httpx

CHUNK_BYTES = 64 * 1024
# aids and file names written by the generator and the API. Rejecting anything else
# also prevents paths such as "..".
SAFE_NAME = re.compile(r"^[A-Za-z0-9_-][A-Za-z0-9._-]*$")
CONTENT_TYPES = {".flv": "video/x-flv", ".txt": "text/plain; charset=utf-8"}


class MediaNotFound(Exception):
    pass


class HdfsDown(Exception):
    pass


class BadRange(Exception):
    """The Range header asks for bytes outside the file."""


def media_urls(article: dict) -> dict:
    """URLs of the API serving an article's text, images and videos."""

    def url(name: str) -> str:
        return f"/api/media/{quote(article['aid'])}/{quote(name)}"

    return {
        "text": url(article["text"]) if article.get("text") else None,
        "images": [url(name) for name in article.get("image", [])],
        "videos": [url(name) for name in article.get("video", [])],
    }


def content_type(name: str) -> str:
    extension = name[name.rfind("."):].lower() if "." in name else ""
    return CONTENT_TYPES.get(extension) or mimetypes.guess_type(name)[0] or "application/octet-stream"


def byte_range(header: str | None, size: int) -> tuple[int, int] | None:
    """(first byte, last byte) asked by a Range header, or None for the whole file.

    Supports one range: "bytes=10-20", "bytes=10-" and "bytes=-20" (the last 20 bytes).
    """
    if not header:
        return None
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header.strip())
    if not match or match.groups() == ("", ""):
        return None  # several ranges or another unit: send the whole file
    first, last = match.groups()
    if first == "":
        start, end = max(size - int(last), 0), size - 1
    else:
        start = int(first)
        end = min(int(last), size - 1) if last else size - 1
    if start >= size or start > end:
        raise BadRange(f"bytes {header} of a file of {size} bytes")
    return start, end


class Hdfs:
    def __init__(self, url: str, media_dir: str):
        self._client = httpx.AsyncClient(base_url=url, timeout=httpx.Timeout(10, read=60))
        self._dir = media_dir.rstrip("/")

    async def close(self) -> None:
        await self._client.aclose()

    def _url(self, aid: str, name: str) -> str:
        if not SAFE_NAME.match(aid) or not SAFE_NAME.match(name):
            raise MediaNotFound(f"{aid}/{name}")
        return f"/webhdfs/v1{self._dir}/{aid}/{name}"

    async def size(self, aid: str, name: str) -> int:
        """Size of a media file in bytes."""
        try:
            response = await self._client.get(
                self._url(aid, name), params={"op": "GETFILESTATUS", "user.name": "root"}
            )
        except httpx.HTTPError as error:
            raise HdfsDown(str(error)) from error
        if response.status_code == 404:
            raise MediaNotFound(f"{aid}/{name}")
        if response.status_code != 200:
            raise HdfsDown(f"HTTP {response.status_code}")
        status = response.json()["FileStatus"]
        if status["type"] != "FILE":
            raise MediaNotFound(f"{aid}/{name}")
        return status["length"]

    async def read(self, aid: str, name: str, offset: int, length: int) -> AsyncIterator[bytes]:
        """The bytes of a media file, from `offset`, as a stream."""
        params = {"op": "OPEN", "user.name": "root", "offset": offset, "length": length}
        async with self._client.stream("GET", self._url(aid, name), params=params) as response:
            if response.status_code != 200:
                raise HdfsDown(f"HTTP {response.status_code}")
            async for chunk in response.aiter_bytes(CHUNK_BYTES):
                yield chunk
